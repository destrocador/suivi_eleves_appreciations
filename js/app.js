/**
 * app.js — Contrôleur d'interface complet pour les 4 modules :
 *  1. Technologie — Appréciations individuelles (5e / 4e / 3e)
 *  2. Technologie — Appréciation de classe
 *  3. Professeur Principal (5e) — Synthèse individuelle depuis PDF Pronote
 *  4. Professeur Principal (5e) — Appréciation générale de la classe
 */
(function (global) {
  'use strict';

  let state = null;
  let activeTab = 'suivi-classe';
  let activeSuiviSubtab = 'students';
  let editingPPStudentId = null;
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyToClipboard(text) {
    if (!text) {
      showToast('Rien à copier : générez d’abord une appréciation.');
      return false;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      // Fallback file:// ci-dessous
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function updateLinkedFileBadge(status, detail) {
    const badge = $('linked-file-badge');
    if (!badge) return;
    const name = global.AppStorage.getLinkedFileName();
    if (!name) {
      badge.style.display = 'none';
      return;
    }
    badge.style.display = '';
    badge.className = 'linked-file-pill' + (status === 'saving' ? ' saving' : status === 'error' ? ' error' : '');
    if (status === 'saving') {
      badge.textContent = `⏳ Enregistrement (${name})...`;
    } else if (status === 'error') {
      badge.textContent = `⚠️ Erreur écriture (${name})`;
    } else {
      badge.textContent = `✓ Lié : ${name}`;
    }
  }

  function persist() {
    global.AppStorage.saveState(state);
    global.AppStorage.scheduleLinkedBackupWrite(state, updateLinkedFileBadge);
  }

  function switchMainTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tabName));
    if (tabName === 'suivi-classe') renderSuiviPanel();
    if (tabName === 'techno-classe') renderTechnoClassPanel();
    if (tabName === 'pp-classe') renderPPClassPanel();
  }

  function getActiveTechnoClass() {
    let cls = state.technoClasses.find((c) => c.id === state.activeTechnoClassId);
    if (!cls && state.technoClasses.length > 0) {
      cls = state.technoClasses[0];
      state.activeTechnoClassId = cls.id;
    }
    return cls;
  }

  function getClassKey(cls) {
    if (!cls) return '';
    if (cls.classKey && !/^cls_/i.test(cls.classKey)) return cls.classKey;
    const info = global.AppImporters.normalizeClassInfo(cls.name || '');
    cls.classKey = info.classKey || cls.id;
    return cls.classKey;
  }

  function ensureTermArchive(classKey, className, level) {
    state.termArchives = state.termArchives || {};
    if (!state.termArchives[classKey]) {
      state.termArchives[classKey] = {
        className: className || classKey,
        level: level || '5e',
        terms: {},
      };
    }
    return state.termArchives[classKey];
  }

  /**
   * Sauvegarde l'état actuel de la classe dans l'archive de son trimestre courant (pour ne rien perdre en changeant de période).
   */
  function syncArchiveFromClass(cls) {
    if (!cls || !cls.students || !cls.students.length) return;
    const key = getClassKey(cls);
    const term = global.AppImporters.termNumberFromPeriod(cls.period || state.settings.period);
    const arch = ensureTermArchive(key, cls.name, cls.level);
    const prevMeta = arch.terms[String(term)];
    arch.terms[String(term)] = {
      fileName: (prevMeta && prevMeta.fileName) || `${term}T_${key}`,
      students: cls.students.map((s) => ({ ...s })),
      classAppreciation: cls.classAppreciation || '',
    };
  }

  /**
   * Recalcule l'historique multi-trimestres (T1/T2/T3) de chaque élève d'une classe.
   */
  function refreshClassTermHistory(cls, autoSetEvolution) {
    if (!cls || !cls.students) return;
    const key = getClassKey(cls);
    const term = global.AppImporters.termNumberFromPeriod(cls.period || state.settings.period);
    const arch = state.termArchives && state.termArchives[key];
    for (const st of cls.students) {
      st.termHistory = global.AppImporters.computeStudentTermHistory(st, arch, term);
      if (autoSetEvolution && st.termHistory && st.termHistory.suggestedEvolution) {
        st.evolution = st.termHistory.suggestedEvolution;
      }
    }
  }

  function buildStudentLookupMap(students) {
    const map = new Map();
    for (const s of students || []) {
      for (const k of global.AppImporters.studentMatchKeys(s.lastName, s.firstName)) {
        if (!map.has(k)) map.set(k, s);
      }
    }
    return map;
  }

  function findStudentInLookup(map, lastName, firstName) {
    for (const k of global.AppImporters.studentMatchKeys(lastName, firstName)) {
      if (map.has(k)) return map.get(k);
    }
    return null;
  }

  /**
   * Fusionne une nouvelle liste d'élèves importée avec d'éventuelles saisies existantes du même trimestre (bavardages, implication, participation, appréciation validée, etc.).
   */
  function mergeStudentsPreservingEdits(incoming, existing) {
    const existingMap = buildStudentLookupMap(existing);
    return incoming.map((st) => {
      const prev = findStudentInLookup(existingMap, st.lastName, st.firstName);
      if (!prev) return { ...st };
      return {
        ...prev,
        lastName: st.lastName,
        firstName: st.firstName,
        average: st.average,
        gender: prev.gender || st.gender,
      };
    });
  }

  /**
   * Bascule une classe vers un trimestre cible (1, 2 ou 3) en chargeant son relevé archivé s'il existe.
   */
  function switchClassToTerm(cls, targetTerm) {
    if (!cls) return;
    const currentTerm = global.AppImporters.termNumberFromPeriod(cls.period || state.settings.period);
    if (currentTerm !== targetTerm) {
      syncArchiveFromClass(cls);
    }
    cls.period = global.AppImporters.periodLabelFromTerm(targetTerm);
    const key = getClassKey(cls);
    const arch = state.termArchives && state.termArchives[key];
    const termData = arch && arch.terms && arch.terms[String(targetTerm)];
    if (termData && Array.isArray(termData.students) && termData.students.length > 0) {
      cls.students = termData.students.map((s) => ({ ...s }));
      cls.classAppreciation = termData.classAppreciation || '';
      refreshClassTermHistory(cls, true);
    } else {
      refreshClassTermHistory(cls, true);
    }
  }

  function renderHistoryPill(st) {
    const h = st.termHistory;
    if (!h || h.currentTerm < 2 || h.prevAvg === null) return '';
    const fmt = (v) => Number(v).toFixed(1).replace('.', ',');
    const parts = [];
    if (h.t1 !== null && h.currentTerm >= 2) parts.push(`T1: ${fmt(h.t1)}`);
    if (h.t2 !== null && h.currentTerm >= 3) parts.push(`T2: ${fmt(h.t2)}`);
    const sign = h.deltaPrev > 0 ? '+' : '';
    const deltaStr = h.deltaPrev !== null ? `${sign}${fmt(h.deltaPrev)} pts` : '';

    let cls = '';
    if (h.trend === 'hausse_constante' || h.trend === 'hausse_forte' || h.trend === 'hausse' || h.trend === 'rebond') {
      cls = 'up';
    } else if (h.trend === 'baisse_constante' || h.trend === 'baisse_forte' || h.trend === 'baisse') {
      cls = 'down';
    } else if (h.trend === 'maintien_haut') {
      cls = 'steady';
    }

    const trendLabels = {
      hausse_constante: 'Progression continue T1→T3',
      rebond: 'Beau rebond au T3',
      hausse_forte: 'Forte hausse',
      hausse: 'En progrès',
      maintien_haut: 'Haut niveau constant',
      stable: 'Stable',
      baisse: 'Léger recul',
      baisse_forte: 'Baisse sensible',
      baisse_constante: 'Baisse continue T1→T3',
    };
    const title = trendLabels[h.trend] || 'Comparaison trimestres précédents';
    const text = parts.length ? `${parts.join(' → ')} (${deltaStr})` : deltaStr;
    return `<span class="history-pill ${cls}" title="${esc(title)}">📈 ${esc(text)}</span>`;
  }

  function renderTechnoHistoryStatus() {
    const el = $('techno-history-status');
    if (!el) return;
    const cls = getActiveTechnoClass();
    const archives = state.termArchives || {};
    const keys = Object.keys(archives);
    if (!keys.length) {
      el.textContent = '';
      return;
    }
    const activeKey = cls ? getClassKey(cls) : '';
    const activeArch = activeKey ? archives[activeKey] : null;
    const activeTerms = activeArch
      ? Object.keys(activeArch.terms || {})
          .sort()
          .map((t) => 'T' + t)
      : [];
    const curTerm = global.AppImporters.termNumberFromPeriod((cls && cls.period) || state.settings.period);
    const hasPrev = activeArch && ((curTerm >= 2 && activeArch.terms['1']) || (curTerm >= 3 && activeArch.terms['2']));

    if (activeTerms.length) {
      el.innerHTML =
        `✓ Relevés mémorisés pour <strong>${esc(cls.name)}</strong> : <strong>${activeTerms.join(', ')}</strong>` +
        (hasPrev
          ? ` — comparaison automatique active pour le <strong>Trimestre ${curTerm}</strong>.`
          : curTerm === 1
            ? ` — passez en Trimestre 2 ou 3 pour activer la comparaison des progrès.`
            : ` — importez le relevé du trimestre précédent (ex. <code>${curTerm - 1}T_${esc(activeKey)}.xlsx</code>) pour comparer les progrès.`);
    } else {
      el.textContent = `✓ ${keys.length} classe(s) archivée(s) en historique local.`;
    }
  }

  function formatAvg(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return 'Non noté';
    return Number(val).toFixed(2).replace('.', ',') + ' / 20';
  }

  function avgPillClass(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return 'ungraded';
    if (val >= 14) return 'high';
    if (val >= 10) return 'mid';
    return 'low';
  }

  function counterClass(len, limit) {
    if (len > limit) return 'over';
    if (len >= limit * 0.9) return 'warn';
    return '';
  }

  // --- RENDU GLOBAL ---
  function renderAll() {
    syncGlobalControls();
    renderSuiviPanel();
    renderTechnoClassSelector();
    renderStyleExamplesBar();
    renderTechnoStudents();
    renderTechnoClassPanel();
    renderPPStudents();
    renderPPClassPanel();
    updateTabBadges();
    updateLinkedFileBadge('saved');
  }

  function renderStyleExamplesBar() {
    const se = state.styleExamples || { enabled: true, items: [], matiere: 'TECHNOLOGIE' };
    const count = Array.isArray(se.items) ? se.items.length : 0;
    const toggle = $('toggle-use-style-examples');
    const status = $('style-examples-status');
    const clearBtn = $('btn-clear-style-examples');
    if (toggle) {
      toggle.checked = se.enabled !== false;
      toggle.disabled = count === 0;
    }
    if (status) {
      if (count > 0) {
        const activeTxt = se.enabled !== false ? 'actif' : 'en pause';
        const srcTxt = se.source === 'auto' ? 'synchronisé(s) automatiquement' : 'chargé(s)';
        status.textContent = `✓ ${count} exemple(s) ${srcTxt} (${se.matiere || 'TECHNOLOGIE'} — ${activeTxt})`;
        status.style.color = se.enabled !== false ? '#047857' : '#64748b';
        status.style.fontWeight = '600';
      } else {
        status.textContent = 'Aucune base personnelle chargée (générateur intégré actif).';
        status.style.color = '';
        status.style.fontWeight = '';
      }
    }
    if (clearBtn) {
      clearBtn.style.display = count > 0 ? '' : 'none';
    }
    const clsStyleCnt = $('techno-class-style-count');
    if (clsStyleCnt) {
      const nCls = Array.isArray(se.classExamples) ? se.classExamples.length : 0;
      clsStyleCnt.textContent = nCls ? `(${nCls} modèle(s) de classe mémorisé(s))` : '';
    }

    // Barre PP (Onglet 3 & 4)
    const pe = state.ppStyleExamples || { enabled: true, items: [], classExamples: [] };
    const ppCount = Array.isArray(pe.items) ? pe.items.length : 0;
    const ppToggle = $('toggle-use-pp-style');
    const ppStatus = $('pp-style-status');
    const ppClear = $('btn-clear-pp-style');
    if (ppToggle) {
      ppToggle.checked = pe.enabled !== false;
      ppToggle.disabled = ppCount === 0;
    }
    if (ppStatus) {
      if (ppCount > 0) {
        const activeTxt = pe.enabled !== false ? 'actif' : 'en pause';
        const srcTxt = pe.source === 'auto' ? 'synchronisée(s) automatiquement' : 'chargée(s)';
        ppStatus.textContent = `✓ ${ppCount} appréciation(s) générale(s) ${srcTxt} (PP — ${activeTxt})`;
        ppStatus.style.color = pe.enabled !== false ? '#047857' : '#64748b';
        ppStatus.style.fontWeight = '600';
      } else {
        ppStatus.textContent = 'Aucune base PP chargée (générateur intégré actif).';
        ppStatus.style.color = '';
        ppStatus.style.fontWeight = '';
      }
    }
    if (ppClear) {
      ppClear.style.display = ppCount > 0 ? '' : 'none';
    }
    const ppClsCnt = $('pp-class-style-count');
    if (ppClsCnt) {
      const nPpCls = Array.isArray(pe.classExamples) ? pe.classExamples.length : 0;
      ppClsCnt.textContent = nPpCls ? `(${nPpCls} modèle(s) de classe PP mémorisé(s))` : '';
    }
  }

  function syncGlobalControls() {
    $('global-tone').value = state.settings.tone;
    $('global-address-style').value = state.settings.addressStyle || 'mixte';
    $('global-period').value = state.settings.period;
    $('limit-techno-eleve').value = state.settings.limits.technoEleve;
    $('limit-techno-classe').value = state.settings.limits.technoClasse;
    $('limit-pp-eleve').value = state.settings.limits.ppEleve;
    $('limit-pp-classe').value = state.settings.limits.ppClasse;
    $('pp-class-name').value = state.ppClass.name || '5ème A';
    const ppLevelSel = $('pp-level-select');
    if (ppLevelSel) {
      const inferred = state.ppClass.level || global.AppImporters.normalizeClassInfo(state.ppClass.name || '').level || '5e';
      state.ppClass.level = inferred;
      ppLevelSel.value = inferred;
    }
  }

  function updateTabBadges() {
    const cls = getActiveTechnoClass();
    const n = cls ? cls.students.length : 0;
    if ($('count-suivi-eleves')) $('count-suivi-eleves').textContent = n;
    $('count-techno-eleves').textContent = n;
    $('count-pp-eleves').textContent = state.ppClass.students.length;
  }

  // ==================== MODULE 0 : SUIVI DE SÉANCE & CAHIER DE BORD ====================
  function switchSuiviSubtab(subtab) {
    activeSuiviSubtab = subtab;
    document.querySelectorAll('.suivi-subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === subtab));
    document.querySelectorAll('.suivi-subpanel').forEach((p) => p.classList.toggle('active', p.id === 'suivi-sub-' + subtab));
    if (subtab === 'term') renderSuiviBilanTable();
    if (subtab === 'logbook') renderSuiviLogbook();
  }

  function renderSuiviPanel() {
    const cls = getActiveTechnoClass();
    const sel = $('suivi-class-select');
    if (sel) {
      sel.innerHTML = state.technoClasses
        .map((c) => `<option value="${esc(c.id)}" ${c.id === state.activeTechnoClassId ? 'selected' : ''}>${esc(c.name)} (${c.students.length})</option>`)
        .join('');
    }
    if ($('suivi-level-select') && cls) {
      $('suivi-level-select').value = cls.level || '5e';
    }
    const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
    if ($('suivi-sub-term-badge')) $('suivi-sub-term-badge').textContent = termCode;
    if ($('suivi-archive-term-label')) $('suivi-archive-term-label').textContent = termCode;
    if ($('suivi-sub-students-count')) $('suivi-sub-students-count').textContent = cls ? cls.students.length : 0;

    renderSuiviBanner();
    renderSuiviStudentsGrid();
    renderSuiviLogbook();
    renderSuiviBilanTable();
  }

  function renderSuiviBanner() {
    const cls = getActiveTechnoClass();
    const logged = cls ? global.AppSuivi.getLoggedSessionsDesc(cls.sessions) : [];
    if ($('suivi-sub-sessions-count')) $('suivi-sub-sessions-count').textContent = logged.length;
    const latest = logged[0] || null;
    if (!latest) {
      if ($('suivi-banner-date')) $('suivi-banner-date').textContent = '';
      if ($('suivi-banner-chapter')) $('suivi-banner-chapter').style.display = 'none';
      if ($('suivi-banner-stop')) $('suivi-banner-stop').textContent = 'Aucune séance enregistrée pour cette classe.';
      if ($('suivi-banner-hw-wrap')) $('suivi-banner-hw-wrap').style.display = 'none';
      return;
    }
    if ($('suivi-banner-date')) $('suivi-banner-date').textContent = global.AppSuivi.formatDateFR(latest.date);
    const chEl = $('suivi-banner-chapter');
    if (chEl) {
      if (latest.chapter) {
        chEl.textContent = latest.chapter;
        chEl.style.display = '';
      } else {
        chEl.style.display = 'none';
      }
    }
    if ($('suivi-banner-stop')) $('suivi-banner-stop').textContent = latest.stop;
    const hwWrap = $('suivi-banner-hw-wrap');
    if (hwWrap) {
      if (latest.homework) {
        $('suivi-banner-hw').textContent = latest.homework;
        hwWrap.style.display = '';
      } else {
        hwWrap.style.display = 'none';
      }
    }
  }

  function renderSuiviStudentsGrid() {
    const cls = getActiveTechnoClass();
    const grid = $('suivi-students-grid');
    if (!grid) return;
    if (!cls || !cls.students.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <strong>Aucun élève dans cette classe pour le moment.</strong><br>
        Importez une <strong>liste Pronote (CSV/Excel)</strong>, une ancienne sauvegarde <strong>Suivi classe (.json)</strong> ou ouvrez <strong>Gérer classes &amp; élèves</strong> ci-dessus.
      </div>`;
      if ($('suivi-eval-summary')) $('suivi-eval-summary').textContent = '0 / 0 évalué(s)';
      return;
    }

    const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
    const presentCount = global.AppSuivi.countEvaluatedInSession(cls);
    const modifiedCount = global.AppSuivi.countModifiedInSession(cls);
    if ($('suivi-eval-summary')) {
      $('suivi-eval-summary').textContent =
        `${presentCount} / ${cls.students.length} présent(s)` +
        (modifiedCount ? ` • ${modifiedCount} ajusté(s)` : ' • tous par défaut');
    }

    const q = (($('suivi-student-search') && $('suivi-student-search').value) || '').trim().toLowerCase();
    const filtered = cls.students.filter((st) => !q || `${st.lastName} ${st.firstName}`.toLowerCase().includes(q));
    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Aucun élève ne correspond à « ${esc(q)} ».</div>`;
      return;
    }

    const dotRow = (label, field, val, labels) => `
      <div class="suivi-criteria-row">
        <span class="suivi-criteria-label">${label}</span>
        <div class="suivi-dots">
          <button type="button" class="dot-btn suivi-dot ${val === 1 ? 'active-1' : ''}" data-field="${field}" data-val="1" title="${labels[1]}">${labels[1]}</button>
          <button type="button" class="dot-btn suivi-dot ${val === 2 ? 'active-2' : ''}" data-field="${field}" data-val="2" title="${labels[2]}">${labels[2]}</button>
          <button type="button" class="dot-btn suivi-dot ${val === 3 ? 'active-3' : ''}" data-field="${field}" data-val="3" title="${labels[3]}">${labels[3]}</button>
        </div>
      </div>`;

    grid.innerHTML = filtered
      .map((st) => {
        global.AppSuivi.ensureSuiviFields(st);
        const s = st.suiviSession;
        const isAbs = global.AppSuivi.isSessionAbsent(st);
        const isMod = !isAbs && global.AppSuivi.isSessionModified(st);
        const termEntry = st.termStats && st.termStats[termCode];
        const archivedCnt = termEntry ? Number(termEntry.sessionsCount) || 0 : 0;
        const avgBadge =
          st.average !== null && st.average !== undefined
            ? `<span class="avg-pill ${avgPillClass(st.average)}" style="font-size:11px;padding:1px 7px;">${formatAvg(st.average)}</span>`
            : '';
        return `
        <article class="suivi-card ${isMod ? 'evaluated' : ''} ${isAbs ? 'absent-card' : ''}" data-st-id="${esc(st.id)}">
          <div class="suivi-card-head">
            <span class="suivi-card-name">${esc(st.lastName)} ${esc(st.firstName)}</span>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              ${avgBadge}
              ${archivedCnt ? `<span class="muted" style="font-size:11px;font-weight:700;" title="Séances archivées sur ${termCode}">📦 ${archivedCnt}</span>` : ''}
              <button type="button" class="btn-abs suivi-abs-btn ${isAbs ? 'is-absent' : ''}" title="${isAbs ? 'Élève marqué absent (cliquer pour remettre présent)' : 'Marquer absent sur cette séance (exclu de l’archivage)'}">${isAbs ? 'Absent' : 'Abs.'}</button>
            </div>
          </div>
          ${dotRow('Participation', 'participation', s.participation, { 1: 'Insuff.', 2: 'Norm.', 3: 'Active' })}
          ${dotRow('Implication', 'implication', s.implication, { 1: 'Insuff.', 2: 'Norm.', 3: 'Forte' })}
          ${dotRow('Bavardages', 'comportement', s.comportement, { 1: 'Trop', 2: 'Occas.', 3: 'Absent' })}
          <input type="text" class="suivi-note-input" value="${esc(st.extraNote || '')}" placeholder="Observation / remarque (partagée avec le bulletin)...">
        </article>`;
      })
      .join('');
  }

  function renderSuiviLogbook() {
    const cls = getActiveTechnoClass();
    if (!cls) return;
    global.AppSuivi.ensureClassSessions(cls);
    const dateInput = $('suivi-session-date');
    if (dateInput && !dateInput.value) dateInput.value = global.AppSuivi.getTodayISO();

    // Autocomplétion & raccourcis chapitres
    const chapters = global.AppSuivi.getClassChapters(cls);
    const dl = $('suivi-chapters-datalist');
    if (dl) dl.innerHTML = chapters.map((ch) => `<option value="${esc(ch)}"></option>`).join('');
    const qpWrap = $('suivi-quick-chapters-wrap');
    const qp = $('suivi-quick-chapters');
    if (qpWrap && qp) {
      if (chapters.length) {
        qpWrap.style.display = '';
        qp.innerHTML = chapters
          .map((ch) => `<button type="button" class="chapter-pill suivi-chapter-pick" data-chapter="${esc(ch)}">${esc(ch)}</button>`)
          .join('');
      } else {
        qpWrap.style.display = 'none';
      }
    }

    const listEl = $('suivi-sessions-list');
    if (!listEl) return;
    const q = (($('suivi-session-search') && $('suivi-session-search').value) || '').trim().toLowerCase();
    const sessions = global.AppSuivi.getLoggedSessionsDesc(cls.sessions).filter(
      (s) => !q || `${s.chapter} ${s.stop} ${s.homework}`.toLowerCase().includes(q)
    );
    if (!sessions.length) {
      listEl.innerHTML = `<div class="empty-state">Aucune séance enregistrée${q ? ' pour cette recherche' : ' pour cette classe'}.</div>`;
      return;
    }

    listEl.innerHTML = sessions
      .map(
        (s) => `
      <article class="session-item" data-ses-id="${esc(s.id)}">
        <div class="session-item-head">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            <strong>📅 ${esc(global.AppSuivi.formatDateFR(s.date))}</strong>
            ${s.chapter ? `<span class="chapter-pill" style="cursor:default;">${esc(s.chapter)}</span>` : ''}
          </div>
          <div class="toolbar">
            <button type="button" class="btn-xs suivi-ses-edit">✏️ Modifier</button>
            <button type="button" class="btn-xs btn-danger-outline suivi-ses-del">✕</button>
          </div>
        </div>
        <div style="white-space:pre-wrap;line-height:1.45;">${esc(s.stop)}</div>
        ${s.homework ? `<div class="muted" style="margin-top:6px;"><strong>Devoirs :</strong> ${esc(s.homework)}</div>` : ''}
      </article>`
      )
      .join('');
  }

  function renderSuiviBilanTable() {
    const cls = getActiveTechnoClass();
    const tbody = $('suivi-bilan-tbody');
    if (!tbody) return;
    const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
    const termLabel = state.settings.period || 'Trimestre 1';
    if ($('suivi-bilan-title')) $('suivi-bilan-title').textContent = `${termLabel} — ${cls ? cls.name : ''}`;

    if (!cls || !cls.students.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">Aucun élève dans cette classe.</td></tr>`;
      return;
    }

    const includeCurrent = Boolean($('suivi-bilan-include-current') && $('suivi-bilan-include-current').checked);
    let withDataCount = 0;

    const badgeHtml = (crit) => {
      if (!crit || crit.total === 0) return `<span class="bilan-badge lvl-0">—</span>`;
      const detail = `${crit.c1}/${crit.c2}/${crit.c3} (moy. ${String(crit.avg).replace('.', ',')})`;
      return `<span class="bilan-badge lvl-${crit.level}" title="Répartition 1/2/3 : ${detail}">${esc(crit.label)}</span> <span class="muted" style="font-size:11px;">(${crit.total})</span>`;
    };

    tbody.innerHTML = cls.students
      .map((st) => {
        const sum = global.AppSuivi.computeStudentTermSummary(st, termCode, includeCurrent);
        if (sum.hasData) withDataCount++;
        return `
        <tr>
          <td><strong>${esc(st.lastName)} ${esc(st.firstName)}</strong></td>
          <td>${sum.sessionsCount || 0}</td>
          <td>${badgeHtml(sum.bavardages)}</td>
          <td>${badgeHtml(sum.implication)}</td>
          <td>${badgeHtml(sum.participation)}</td>
          <td class="muted">${esc(st.extraNote || '—')}</td>
        </tr>`;
      })
      .join('');

    if ($('suivi-bilan-stats')) {
      $('suivi-bilan-stats').textContent = `${withDataCount} / ${cls.students.length} élève(s) avec suivi renseigné sur ${termLabel} (cliquez sur « Appliquer aux appréciations Technologie » pour synchroniser les bulletins).`;
    }
  }

  function renderManageModal() {
    const cls = getActiveTechnoClass();
    // 1. Classes list
    const clsList = $('manage-classes-list');
    if (clsList) {
      clsList.innerHTML = state.technoClasses
        .map(
          (c) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;background:${c.id === state.activeTechnoClassId ? '#eff6ff' : '#fff'};">
          <div>
            <strong>${esc(c.name)}</strong> <span class="muted">(${esc(c.level || '5e')} • ${c.students.length} élève(s) • ${global.AppSuivi.getLoggedSessionsDesc(c.sessions || []).length} séance(s))</span>
          </div>
          <div class="toolbar">
            <button type="button" class="btn-xs mg-cls-select" data-cls-id="${esc(c.id)}">Ouvrir</button>
            <button type="button" class="btn-xs mg-cls-rename" data-cls-id="${esc(c.id)}">Renommer</button>
            <button type="button" class="btn-xs btn-danger-outline mg-cls-del" data-cls-id="${esc(c.id)}">✕</button>
          </div>
        </div>`
        )
        .join('');
    }
    const dupSrc = $('manage-dup-source');
    if (dupSrc) {
      dupSrc.innerHTML = state.technoClasses
        .map((c) => `<option value="${esc(c.id)}" ${c.id === state.activeTechnoClassId ? 'selected' : ''}>${esc(c.name)}</option>`)
        .join('');
    }

    // 2. Students list (active class)
    if ($('manage-students-class-label')) $('manage-students-class-label').textContent = cls ? cls.name : '';
    const stList = $('manage-students-list');
    if (stList && cls) {
      const otherClasses = state.technoClasses.filter((c) => c.id !== cls.id);
      stList.innerHTML = cls.students.length
        ? cls.students
            .map(
              (st) => `
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding:6px 9px;border:1px solid var(--border);border-radius:7px;margin-bottom:5px;">
            <span><strong>${esc(st.lastName)} ${esc(st.firstName)}</strong> <span class="muted">(${esc(st.gender || 'N')})</span></span>
            <div class="toolbar">
              ${
                otherClasses.length
                  ? `<select class="btn-xs mg-st-transfer" data-st-id="${esc(st.id)}" title="Transférer cet élève vers une autre classe">
                      <option value="">Transférer vers...</option>
                      ${otherClasses.map((oc) => `<option value="${esc(oc.id)}">${esc(oc.name)}</option>`).join('')}
                    </select>`
                  : ''
              }
              <button type="button" class="btn-xs btn-danger-outline mg-st-del" data-st-id="${esc(st.id)}">✕</button>
            </div>
          </div>`
            )
            .join('')
        : `<div class="muted">Aucun élève dans ${esc(cls.name)}.</div>`;
    }

    // 3. Sequences list
    if ($('manage-seq-class-label')) $('manage-seq-class-label').textContent = cls ? cls.name : '';
    const seqList = $('manage-sequences-list');
    if (seqList && cls) {
      const seqs = global.AppSuivi.getClassSequences(cls);
      seqList.innerHTML = seqs.length
        ? seqs
            .map(
              (s) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border:1px solid var(--border);border-radius:7px;margin-bottom:5px;">
            <span><strong>${esc(s.name)}</strong> <span class="muted">(${s.loggedCount} séance(s) effectuée(s))</span></span>
            <button type="button" class="btn-xs btn-danger-outline mg-seq-del" data-seq-name="${esc(s.name)}" title="Supprimer cette séquence (si non utilisée dans l’historique, sinon retire les trames vides)">✕</button>
          </div>`
            )
            .join('')
        : `<div class="muted">Aucune séquence enregistrée pour ${esc(cls.name)}.</div>`;
    }
  }

  // ==================== MODULE 1 : TECHNOLOGIE ÉLÈVES ====================
  function renderTechnoClassSelector() {
    const sel = $('techno-class-select');
    sel.innerHTML = state.technoClasses
      .map((c) => `<option value="${esc(c.id)}" ${c.id === state.activeTechnoClassId ? 'selected' : ''}>${esc(c.name)} (${c.students.length})</option>`)
      .join('');
    const active = getActiveTechnoClass();
    if (active) {
      $('techno-level-select').value = active.level || '5e';
    }
    renderTechnoHistoryStatus();
  }

  function renderTechnoStudents() {
    const cls = getActiveTechnoClass();
    const container = $('techno-students-list');
    if (!cls || cls.students.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>Aucun élève dans cette classe pour le moment.</strong><br>
          Importez un fichier <strong>CSV / Excel Pronote</strong>, ajoutez un élève manuellement ou chargez l’exemple fictif ci-dessus.
        </div>`;
      $('techno-progress-info').textContent = '0 élève';
      return;
    }

    const query = ($('search-techno').value || '').trim().toLowerCase();
    const limit = state.settings.limits.technoEleve;
    const validatedCount = cls.students.filter((s) => s.validated).length;
    $('techno-progress-info').textContent = `${validatedCount} / ${cls.students.length} validé(s)`;

    const filtered = cls.students.filter((s) => {
      if (!query) return true;
      return `${s.lastName} ${s.firstName}`.toLowerCase().includes(query);
    });

    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">Aucun élève ne correspond au filtre « ${esc(query)} ».</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((st) => {
        const sigBav = Number(st.bavardages) === 2;
        const sigImp = Number(st.implication) === 0;
        const len = (st.appreciation || '').length;
        const cClass = counterClass(len, limit);
        const hasAlert = sigBav || sigImp;

        return `
        <article class="student-card ${st.validated ? 'validated' : ''} ${hasAlert ? 'has-alert' : ''}" data-st-id="${esc(st.id)}">
          <div class="student-top">
            <div class="student-identity">
              <span class="student-name">${esc(st.lastName)} ${esc(st.firstName)}</span>
              <span class="avg-pill ${avgPillClass(st.average)}">${formatAvg(st.average)}</span>
              ${renderHistoryPill(st)}
              <select class="st-gender btn-xs" data-field="gender" title="Genre (accords grammaticaux)">
                <option value="F" ${st.gender === 'F' ? 'selected' : ''}>Féminin</option>
                <option value="M" ${st.gender === 'M' ? 'selected' : ''}>Masculin</option>
                <option value="N" ${st.gender === 'N' ? 'selected' : ''}>Neutre</option>
              </select>
              <input type="number" class="st-avg" data-field="average" min="0" max="20" step="0.1" value="${st.average !== null ? st.average : ''}" placeholder="Moy." style="width:68px;padding:3px 6px;font-size:12px;" title="Moyenne sur 20">
            </div>

            <div class="toolbar">
              <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;cursor:pointer;">
                <input type="checkbox" class="st-validated" ${st.validated ? 'checked' : ''}> Validé
              </label>
              <button type="button" class="btn-xs btn-danger-outline st-delete" title="Retirer cet élève">✕</button>
            </div>
          </div>

          <!-- CRITÈRES CLÉS : BAVARDAGES (3 NIVEAUX) & IMPLICATION (3 NIVEAUX) -->
          <div class="criteria-row">
            <div class="criterion-block">
              <span class="criterion-label">Bavardages :</span>
              <div class="seg-control" role="group" aria-label="Bavardages">
                <button type="button" class="seg-btn st-seg ${Number(st.bavardages) === 0 ? 'active-good' : ''}" data-field="bavardages" data-val="0">Aucun</button>
                <button type="button" class="seg-btn st-seg ${Number(st.bavardages) === 1 ? 'active-neutral' : ''}" data-field="bavardages" data-val="1">Occasionnels</button>
                <button type="button" class="seg-btn st-seg ${Number(st.bavardages) === 2 ? 'active-sig' : ''}" data-field="bavardages" data-val="2">⚠️ Trop</button>
              </div>
              ${sigBav ? '<span class="sig-tag">Significatif → inclus</span>' : '<span class="ignored-tag">Non inclus</span>'}
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Implication travail :</span>
              <div class="seg-control" role="group" aria-label="Implication dans le travail">
                <button type="button" class="seg-btn st-seg ${Number(st.implication) === 0 ? 'active-sig' : ''}" data-field="implication" data-val="0">⚠️ Trop peu</button>
                <button type="button" class="seg-btn st-seg ${Number(st.implication) === 1 ? 'active-neutral' : ''}" data-field="implication" data-val="1">Correcte</button>
                <button type="button" class="seg-btn st-seg ${Number(st.implication) === 2 ? 'active-good' : ''}" data-field="implication" data-val="2">Très bonne</button>
              </div>
              ${sigImp ? '<span class="sig-tag">Significatif → inclus</span>' : '<span class="ignored-tag">Non inclus</span>'}
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Participation :</span>
              <select class="st-select" data-field="participation" style="padding:4px 7px;font-size:12px;${Number(st.participation) === 1 ? 'border-color:#dc2626;background:#fef2f2;color:#991b1b;font-weight:600;' : Number(st.participation) === 3 ? 'border-color:#15803d;background:#f0fdf4;color:#166534;font-weight:600;' : ''}" title="Participation orale (Suivi classe : 0=non renseigné, 1=insuffisante, 2=normale, 3=active)">
                <option value="0" ${!Number(st.participation) ? 'selected' : ''}>Non renseignée</option>
                <option value="1" ${Number(st.participation) === 1 ? 'selected' : ''}>⚠️ Insuffisante</option>
                <option value="2" ${Number(st.participation) === 2 ? 'selected' : ''}>Normale</option>
                <option value="3" ${Number(st.participation) === 3 ? 'selected' : ''}>★ Active</option>
              </select>
              ${Number(st.participation) === 1 ? '<span class="sig-tag">Significatif → inclus</span>' : Number(st.participation) === 3 ? '<span class="sig-tag" style="background:#dcfce7;color:#166534;border-color:#86efac;">Significatif → inclus</span>' : '<span class="ignored-tag">Non inclus</span>'}
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Évolution :</span>
              <select class="st-select" data-field="evolution" style="padding:4px 7px;font-size:12px;">
                <option value="stable" ${st.evolution === 'stable' ? 'selected' : ''}>Stable</option>
                <option value="progres" ${st.evolution === 'progres' ? 'selected' : ''}>↗ Progrès</option>
                <option value="baisse" ${st.evolution === 'baisse' ? 'selected' : ''}>↘ En baisse</option>
              </select>
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Point Techno (opt.) :</span>
              <select class="st-select" data-field="competence" style="padding:4px 7px;font-size:12px;">
                <option value="" ${!st.competence ? 'selected' : ''}>Aucun</option>
                <option value="projet" ${st.competence === 'projet' ? 'selected' : ''}>Démarche de projet</option>
                <option value="ilot" ${st.competence === 'ilot' ? 'selected' : ''}>Travail en îlot</option>
                <option value="cao" ${st.competence === 'cao' ? 'selected' : ''}>Modélisation / CAO</option>
                <option value="prog" ${st.competence === 'prog' ? 'selected' : ''}>Programmation / Algo</option>
                <option value="autonomie" ${st.competence === 'autonomie' ? 'selected' : ''}>Autonomie</option>
                <option value="rigueur" ${st.competence === 'rigueur' ? 'selected' : ''}>Soin &amp; rigueur</option>
              </select>
            </div>

            <div class="criterion-block" style="flex:1;min-width:170px;">
              <input type="text" class="st-extra" data-field="extraNote" value="${esc(st.extraNote || '')}" placeholder="Remarque libre (optionnelle)..." style="width:100%;padding:4px 8px;font-size:12px;">
            </div>
          </div>

          <div class="appreciation-box">
            <textarea class="appreciation-textarea st-textarea ${len > limit ? 'over-limit' : ''}" placeholder="Cliquez sur « Générer » pour rédiger l’appréciation de technologie...">${esc(st.appreciation || '')}</textarea>
            <div class="appreciation-footer">
              <span class="char-counter ${cClass}">${len} / ${limit} car.</span>
              <div class="toolbar">
                <button type="button" class="btn-sm st-gen">⚡ Générer</button>
                <button type="button" class="btn-sm st-variant">🔄 Variante</button>
                <button type="button" class="btn-sm st-copy ${st.copied ? 'btn-copied' : ''}">${st.copied ? '✓ Copié' : '📋 Copier'}</button>
              </div>
            </div>
          </div>
        </article>`;
      })
      .join('');
  }

  function regenerateTechnoStudent(student, idx, usedTracker) {
    const cls = getActiveTechnoClass();
    if (!cls) return;
    student.appreciation = global.AppGenTechno.generateTechnoStudent(
      student,
      cls,
      state.settings,
      idx,
      usedTracker,
      state.styleExamples
    );
    student.copied = false;
  }

  // ==================== MODULE 2 : TECHNOLOGIE CLASSE ====================
  function renderTechnoClassPanel() {
    const cls = getActiveTechnoClass();
    if (!cls) return;
    $('techno-class-title-label').textContent = `${cls.name} (${cls.level})`;
    const stats = global.AppGenTechno.computeTechnoClassStats(cls.students);

    const avgDeltaHtml =
      stats.deltaPrev !== null && stats.prevTerm
        ? ` <span style="font-size:12px;font-weight:700;color:${stats.deltaPrev >= 0.4 ? '#15803d' : stats.deltaPrev <= -0.4 ? '#b91c1c' : '#64748b'};">(${stats.deltaPrev > 0 ? '+' : ''}${stats.deltaPrev.toFixed(2).replace('.', ',')} vs T${stats.prevTerm})</span>`
        : '';

    $('techno-class-stats').innerHTML = `
      <div class="stat-tile"><div class="stat-value">${stats.count}</div><div class="stat-label">Élèves</div></div>
      <div class="stat-tile"><div class="stat-value">${stats.avg !== null ? stats.avg.toFixed(2).replace('.', ',') : '—'}${avgDeltaHtml}</div><div class="stat-label">Moyenne classe (/20)</div></div>
      <div class="stat-tile"><div class="stat-value">${stats.highCount} / ${stats.midCount} / ${stats.lowCount}</div><div class="stat-label">≥14 / 10-14 / &lt;10</div></div>
      <div class="stat-tile"><div class="stat-value" style="color:${stats.sigBavCount ? '#b91c1c' : '#15803d'}">${stats.sigBavCount}</div><div class="stat-label">⚠️ Trop de bavardages</div></div>
      <div class="stat-tile"><div class="stat-value" style="color:${stats.sigLowImpCount ? '#b91c1c' : '#15803d'}">${stats.sigLowImpCount}</div><div class="stat-label">⚠️ Trop peu impliqués</div></div>
    `;

    $('techno-class-ambiance').value = (cls.classOptions && cls.classOptions.ambiance) || 'auto';
    $('techno-class-extra').value = (cls.classOptions && cls.classOptions.extraNote) || '';
    $('techno-class-textarea').value = cls.classAppreciation || '';
    updateClassCounter('techno-class-textarea', 'techno-class-counter', state.settings.limits.technoClasse);
  }

  function updateClassCounter(textareaId, counterId, limit) {
    const ta = $(textareaId);
    const counter = $(counterId);
    if (!ta || !counter) return;
    const len = ta.value.length;
    counter.textContent = `${len} / ${limit} car.`;
    counter.className = 'char-counter ' + counterClass(len, limit);
    ta.classList.toggle('over-limit', len > limit);
  }

  // ==================== MODULE 3 : PP 5ÈME SYNTHÈSES ÉLÈVES ====================
  function renderPPStudents() {
    const students = state.ppClass.students;
    const container = $('pp-students-list');
    const limit = state.settings.limits.ppEleve;

    if (!students.length) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>Aucun élève de 5ème importé pour le moment.</strong><br>
          Importez votre <strong>PDF de pré-bulletins Pronote</strong> (ou cliquez sur « Charger un exemple 5e fictif » pour tester immédiatement).
        </div>`;
      $('pp-progress-info').textContent = '0 élève';
      return;
    }

    const query = ($('search-pp').value || '').trim().toLowerCase();
    const validatedCount = students.filter((s) => s.validated).length;
    $('pp-progress-info').textContent = `${validatedCount} / ${students.length} validé(s)`;

    const filtered = students.filter((s) => {
      if (!query) return true;
      return `${s.lastName} ${s.firstName}`.toLowerCase().includes(query);
    });

    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">Aucun élève ne correspond au filtre « ${esc(query)} ».</div>`;
      return;
    }

    const mentionChoices = [
      '',
      'Félicitations',
      'Compliments',
      'Encouragements',
      'Mise en garde travail',
      'Mise en garde comportement',
      'Mise en garde travail et comportement',
    ];

    container.innerHTML = filtered
      .map((st) => {
        const analysis = st.nlpAnalysis || (global.AppNLP ? global.AppNLP.analyzeStudentSubjects(st) : null);
        st.nlpAnalysis = analysis;
        const sigBav = Number(st.bavardages) === 2;
        const sigImp = Number(st.implication) === 0;
        const len = (st.appreciation || '').length;
        const cClass = counterClass(len, limit);

        // Badges NLP récurrents
        let nlpHtml = '';
        if (analysis) {
          const tags = [];
          for (const t of analysis.posThemes.slice(0, 3)) {
            if (t.count >= 2) tags.push(`<span class="nlp-tag pos">+ ${esc(t.label)} (${t.count})</span>`);
          }
          for (const t of analysis.negThemes.slice(0, 3)) {
            if (t.count >= 2) tags.push(`<span class="nlp-tag neg">! ${esc(t.label)} (${t.count})</span>`);
          }
          if (analysis.poleContrast) {
            tags.push(`<span class="nlp-tag info">Pôle fort : ${esc(analysis.poleContrast.strong)}</span>`);
          }
          if (tags.length) nlpHtml = `<div class="nlp-tags">${tags.join('')}</div>`;
        }

        // Tableau repliable des appréciations des collègues
        const subjRows = (st.subjects || [])
          .map(
            (s) => `
            <tr>
              <td style="white-space:nowrap;font-weight:600;">${esc(s.name)}</td>
              <td style="white-space:nowrap;">${s.average !== null && s.average !== undefined ? Number(s.average).toFixed(1).replace('.', ',') : '—'}</td>
              <td>${esc(s.comment || '')}</td>
            </tr>`
          )
          .join('');

        return `
        <article class="student-card ${st.validated ? 'validated' : ''} ${sigBav || sigImp ? 'has-alert' : ''}" data-pp-id="${esc(st.id)}">
          <div class="student-top">
            <div class="student-identity">
              <span class="student-name">${esc(st.lastName)} ${esc(st.firstName)}</span>
              <span class="avg-pill ${avgPillClass(st.generalAverage)}">Moy. gén. : ${formatAvg(st.generalAverage)}</span>
              <select class="pp-gender btn-xs" data-field="gender">
                <option value="F" ${st.gender === 'F' ? 'selected' : ''}>Féminin</option>
                <option value="M" ${st.gender === 'M' ? 'selected' : ''}>Masculin</option>
                <option value="N" ${st.gender === 'N' ? 'selected' : ''}>Neutre</option>
              </select>
              <input type="number" class="pp-avg" data-field="generalAverage" min="0" max="20" step="0.1" value="${st.generalAverage !== null ? st.generalAverage : ''}" placeholder="Moy." style="width:68px;padding:3px 6px;font-size:12px;">
            </div>
            <div class="toolbar">
              <button type="button" class="btn-xs pp-edit-subjects">✏️ Matières (${(st.subjects || []).length})</button>
              <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;cursor:pointer;">
                <input type="checkbox" class="pp-validated" ${st.validated ? 'checked' : ''}> Validé
              </label>
              <button type="button" class="btn-xs btn-danger-outline pp-delete" title="Retirer cet élève">✕</button>
            </div>
          </div>

          ${nlpHtml}

          <details class="colleagues-details">
            <summary>Voir les ${(st.subjects || []).length} appréciation(s) des collègues extraites du PDF</summary>
            ${
              subjRows
                ? `<table class="colleagues-table"><thead><tr><th>Discipline</th><th>Moy.</th><th>Appréciation du collègue</th></tr></thead><tbody>${subjRows}</tbody></table>`
                : `<div style="padding:10px;" class="muted">Aucune matière enregistrée. Cliquez sur « ✏️ Matières » pour en ajouter.</div>`
            }
          </details>

          <div class="criteria-row">
            <div class="criterion-block">
              <span class="criterion-label">Bavardages :</span>
              <div class="seg-control">
                <button type="button" class="seg-btn pp-seg ${Number(st.bavardages) === 0 ? 'active-good' : ''}" data-field="bavardages" data-val="0">Aucun</button>
                <button type="button" class="seg-btn pp-seg ${Number(st.bavardages) === 1 ? 'active-neutral' : ''}" data-field="bavardages" data-val="1">Occasionnels</button>
                <button type="button" class="seg-btn pp-seg ${Number(st.bavardages) === 2 ? 'active-sig' : ''}" data-field="bavardages" data-val="2">⚠️ Trop</button>
              </div>
              ${sigBav ? '<span class="sig-tag">Significatif → inclus</span>' : '<span class="ignored-tag">Non inclus</span>'}
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Implication travail :</span>
              <div class="seg-control">
                <button type="button" class="seg-btn pp-seg ${Number(st.implication) === 0 ? 'active-sig' : ''}" data-field="implication" data-val="0">⚠️ Trop peu</button>
                <button type="button" class="seg-btn pp-seg ${Number(st.implication) === 1 ? 'active-neutral' : ''}" data-field="implication" data-val="1">Correcte</button>
                <button type="button" class="seg-btn pp-seg ${Number(st.implication) === 2 ? 'active-good' : ''}" data-field="implication" data-val="2">Très bonne</button>
              </div>
              ${sigImp ? '<span class="sig-tag">Significatif → inclus</span>' : '<span class="ignored-tag">Non inclus</span>'}
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Ton :</span>
              <select class="pp-select" data-field="tone" title="Ton individuel pour ce bulletin (remplace le ton global)" style="padding:4px 7px;font-size:12px;">
                <option value="auto" ${!st.tone || st.tone === 'auto' ? 'selected' : ''}>Global (auto)</option>
                <option value="bienveillant" ${st.tone === 'bienveillant' ? 'selected' : ''}>Bienveillant</option>
                <option value="equilibre" ${st.tone === 'equilibre' ? 'selected' : ''}>Équilibré</option>
                <option value="encourageant" ${st.tone === 'encourageant' ? 'selected' : ''}>Encourageant</option>
                <option value="exigeant" ${st.tone === 'exigeant' ? 'selected' : ''}>Exigeant</option>
              </select>
            </div>

            <div class="criterion-block">
              <span class="criterion-label">Mention :</span>
              <select class="pp-select" data-field="mention" style="padding:4px 7px;font-size:12px;">
                ${mentionChoices
                  .map((m) => `<option value="${esc(m)}" ${st.mention === m ? 'selected' : ''}>${m || '— Aucune —'}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="criterion-block" style="flex:1;min-width:170px;">
              <input type="text" class="pp-extra" data-field="extraNote" value="${esc(st.extraNote || '')}" placeholder="Remarque PP libre (opt.)..." style="width:100%;padding:4px 8px;font-size:12px;">
            </div>
          </div>

          <div class="appreciation-box">
            <textarea class="appreciation-textarea pp-textarea ${len > limit ? 'over-limit' : ''}" placeholder="Cliquez sur « Synthétiser » pour rédiger l’appréciation générale...">${esc(st.appreciation || '')}</textarea>
            <div class="appreciation-footer">
              <span class="char-counter ${cClass}">${len} / ${limit} car.</span>
              <div class="toolbar">
                <button type="button" class="btn-sm pp-gen">⚡ Synthétiser</button>
                <button type="button" class="btn-sm pp-variant">🔄 Variante</button>
                <button type="button" class="btn-sm pp-copy ${st.copied ? 'btn-copied' : ''}">${st.copied ? '✓ Copié' : '📋 Copier'}</button>
              </div>
            </div>
          </div>
        </article>`;
      })
      .join('');
  }

  function regeneratePPStudent(student, idx, usedTracker) {
    student.appreciation = global.AppGenPP.generatePPStudent(
      student,
      state.ppClass,
      state.settings,
      idx,
      usedTracker,
      state.ppStyleExamples
    );
    student.copied = false;
  }

  // ==================== MODULE 4 : PP SYNTHÈSE GÉNÉRALE & CONSEIL DE CLASSE ====================
  function renderPPClassPanel() {
    $('pp-class-title-label').textContent = state.ppClass.name || '5ème A';
    const stats = global.AppGenPP.computePPClassStats(state.ppClass.students);
    const subjList = Array.isArray(state.ppClass.classSubjectSyntheses) ? state.ppClass.classSubjectSyntheses : [];

    // 1. Affichage des synthèses par matière des collègues + thèmes convergents
    const themesEl = $('pp-class-subjects-themes');
    const listEl = $('pp-class-subjects-list');
    if (themesEl && listEl) {
      if (!subjList.length) {
        themesEl.innerHTML = '';
        listEl.innerHTML = `<div class="muted" style="font-size:12.5px;">Aucune synthèse par matière importée pour le moment. Importez le PDF Pronote ou collez les appréciations de classe de vos collègues ci-dessus.</div>`;
      } else {
        const analysis = global.AppNLP ? global.AppNLP.analyzeStudentSubjects({ subjects: subjList }) : null;
        const tags = [];
        if (analysis) {
          for (const t of (analysis.posThemes || []).slice(0, 4)) {
            tags.push(`<span class="nlp-tag pos">+ ${esc(t.label)} (${t.count} mat.)</span>`);
          }
          for (const t of (analysis.negThemes || []).slice(0, 4)) {
            tags.push(`<span class="nlp-tag neg">! ${esc(t.label)} (${t.count} mat.)</span>`);
          }
          if (analysis.poleContrast) {
            tags.push(`<span class="nlp-tag info">Pôle fort : ${esc(analysis.poleContrast.strong)}</span>`);
          }
        }
        themesEl.innerHTML = tags.length ? `<div class="nlp-tags">${tags.join('')}</div>` : '';

        listEl.innerHTML = `
          <table class="colleagues-table">
            <thead>
              <tr>
                <th>Discipline (${subjList.length})</th>
                <th>Moy.</th>
                <th>Synthèse de classe du collègue</th>
                <th style="width:36px;"></th>
              </tr>
            </thead>
            <tbody>
              ${subjList
                .map(
                  (s) => `
                <tr>
                  <td style="white-space:nowrap;font-weight:600;">${esc(s.name)}${s.teacher ? `<div class="muted" style="font-size:11px;font-weight:400;">${esc(s.teacher)}</div>` : ''}</td>
                  <td style="white-space:nowrap;">${typeof s.average === 'number' && Number.isFinite(s.average) ? s.average.toFixed(2).replace('.', ',') : '—'}</td>
                  <td>${esc(s.comment || '')}</td>
                  <td><button type="button" class="btn-xs btn-danger-outline pp-cls-subj-del" data-subj-id="${esc(s.id)}" title="Retirer cette matière">✕</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }
    }

    // 2. Rapport exhaustif du conseil de classe
    const councilTa = $('pp-council-textarea');
    const councilCnt = $('pp-council-counter');
    if (councilTa) {
      councilTa.value = state.ppClass.councilReport || '';
      if (councilCnt) councilCnt.textContent = `${councilTa.value.length} caractère(s)`;
    }

    // 3. Stats & appréciation Pronote de classe
    $('pp-class-stats').innerHTML = `
      <div class="stat-tile"><div class="stat-value">${stats.writtenCount} / ${stats.count}</div><div class="stat-label">Appréciations gén. rédigées</div></div>
      <div class="stat-tile"><div class="stat-value">${subjList.length}</div><div class="stat-label">Synthèses par matière</div></div>
      <div class="stat-tile"><div class="stat-value">${stats.avg !== null ? stats.avg.toFixed(2).replace('.', ',') : '—'}</div><div class="stat-label">Moyenne générale (/20)</div></div>
      <div class="stat-tile"><div class="stat-value" style="color:#15803d">${stats.mentions.felicitations} / ${stats.mentions.compliments} / ${stats.mentions.encouragements}</div><div class="stat-label">Fél. / Compl. / Enc.</div></div>
      <div class="stat-tile"><div class="stat-value" style="color:${stats.sigBavCount + stats.sigLowImpCount ? '#b45309' : '#15803d'}">${stats.sigBavCount} / ${stats.sigLowImpCount}</div><div class="stat-label">⚠️ Bav. / ⚠️ Imp. faible</div></div>
    `;

    $('pp-class-extra').value = (state.ppClass.classOptions && state.ppClass.classOptions.extraNote) || '';
    $('pp-class-textarea').value = state.ppClass.classAppreciation || '';
    updateClassCounter('pp-class-textarea', 'pp-class-counter', state.settings.limits.ppClasse);
  }

  // ==================== EXPORTS EXCEL & CSV ====================
  function exportTechno(format) {
    const cls = getActiveTechnoClass();
    if (!cls || !cls.students.length) {
      showToast('Aucun élève à exporter.');
      return;
    }
    const bavLabels = ['Aucun', 'Occasionnels', 'Trop (Significatif)'];
    const impLabels = ['Trop peu (Significatif)', 'Correcte', 'Très bonne'];
    const rows = [
      ['Nom', 'Prénom', 'Moyenne', 'Bavardages', 'Implication', 'Appréciation Technologie', 'Caractères', 'Validé'],
      ...cls.students.map((s) => [
        s.lastName,
        s.firstName,
        s.average !== null ? s.average : '',
        bavLabels[Number(s.bavardages)] || '',
        impLabels[Number(s.implication)] || '',
        s.appreciation || '',
        (s.appreciation || '').length,
        s.validated ? 'Oui' : 'Non',
      ]),
    ];
    if (cls.classAppreciation) {
      rows.push([]);
      rows.push(['APPRÉCIATION DE CLASSE', cls.name, '', '', '', cls.classAppreciation, cls.classAppreciation.length, '']);
    }
    const safeName = (cls.name || 'techno').replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (format === 'xlsx') {
      const blob = global.XlsxLite.buildXlsxBlob(`Techno_${cls.level}`, rows);
      global.AppStorage.downloadBlob(blob, `appreciations-techno-${safeName}.xlsx`);
    } else {
      const blob = global.XlsxLite.buildCsvBlob(rows, ';');
      global.AppStorage.downloadBlob(blob, `appreciations-techno-${safeName}.csv`);
    }
    showToast(`Export ${format.toUpperCase()} téléchargé localement.`);
  }

  function exportPP(format) {
    const students = state.ppClass.students;
    if (!students.length) {
      showToast('Aucun élève PP à exporter.');
      return;
    }
    const rows = [
      ['Nom', 'Prénom', 'Moyenne générale', 'Mention', 'Appréciation générale (PP)', 'Caractères', 'Validé'],
      ...students.map((s) => [
        s.lastName,
        s.firstName,
        s.generalAverage !== null ? s.generalAverage : '',
        s.mention || '',
        s.appreciation || '',
        (s.appreciation || '').length,
        s.validated ? 'Oui' : 'Non',
      ]),
    ];
    if (state.ppClass.classAppreciation) {
      rows.push([]);
      rows.push(['APPRÉCIATION GÉNÉRALE CLASSE', state.ppClass.name, '', '', state.ppClass.classAppreciation, state.ppClass.classAppreciation.length, '']);
    }
    const safeName = (state.ppClass.name || '5e').replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (format === 'xlsx') {
      const blob = global.XlsxLite.buildXlsxBlob(`PP_${safeName}`, rows);
      global.AppStorage.downloadBlob(blob, `appreciations-pp-${safeName}.xlsx`);
    } else {
      const blob = global.XlsxLite.buildCsvBlob(rows, ';');
      global.AppStorage.downloadBlob(blob, `appreciations-pp-${safeName}.csv`);
    }
    showToast(`Export ${format.toUpperCase()} téléchargé localement.`);
  }

  // ==================== GESTIONNAIRES D'ÉVÉNEMENTS ====================
  function bindEvents() {
    // Onglets principaux
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchMainTab(btn.dataset.tab));
    });

    // Réglages globaux en-tête
    $('global-tone').addEventListener('change', (e) => {
      state.settings.tone = e.target.value;
      persist();
      showToast('Ton mis à jour : ' + e.target.options[e.target.selectedIndex].text);
    });

    $('global-address-style').addEventListener('change', (e) => {
      state.settings.addressStyle = e.target.value;
      persist();
      showToast('Style d’adresse : ' + e.target.options[e.target.selectedIndex].text);
    });

    $('global-period').addEventListener('change', (e) => {
      const newPeriod = e.target.value;
      const targetTerm = global.AppImporters.termNumberFromPeriod(newPeriod);
      state.settings.period = newPeriod;
      for (const cls of state.technoClasses) {
        switchClassToTerm(cls, targetTerm);
      }
      state.ppClass.period = newPeriod;
      persist();
      renderAll();
      showToast(`Période sélectionnée : ${newPeriod}`);
    });

    // Fichier local lié (Edge / Chrome File System Access API), Session JSON & RGPD
    async function loadJsonTextSmart(txt, fileName) {
      let raw;
      try {
        raw = JSON.parse(txt);
      } catch (e) {
        throw new Error('Fichier JSON invalide : ' + e.message);
      }
      if (raw && (raw.technoClasses || raw.ppClass)) {
        state = global.AppStorage.parseSessionJson(txt);
        persist();
        renderAll();
        showToast(`Sauvegarde complète chargée (${fileName || 'session.json'}).`);
      } else if (raw && Array.isArray(raw.classes)) {
        await handleSuiviClasseImportText(txt, fileName || 'suivi-classes.json');
      } else {
        throw new Error('Format JSON non reconnu (attendu : sauvegarde unifiée ou sauvegarde Suivi classe).');
      }
    }

    $('btn-link-file').addEventListener('click', () => {
      if (!global.AppStorage.supportsFileLink()) {
        alert(
          'La liaison directe sur un fichier unique nécessite Edge ou Chrome (sur PC).\nSur iPad / Safari, utilisez les boutons « 💾 Sauvegarder » et « 📂 Ouvrir » directement dans votre dossier Nuage (Nextcloud) ou OneDrive.'
        );
        return;
      }
      const current = global.AppStorage.getLinkedFileName();
      const statusEl = $('link-file-modal-status');
      const unlinkBtn = $('btn-link-unlink');
      if (statusEl) {
        statusEl.innerHTML = current
          ? `Fichier actuellement lié : <strong>${esc(current)}</strong> (sauvegarde automatique active). Vous pouvez en choisir un autre ou le détacher ci-dessous.`
          : `Liez un unique fichier <code>suivi-et-appreciations.json</code> dans votre dossier synchronisé <strong>Nuage (Nextcloud)</strong> ou <strong>OneDrive</strong> : chaque modification y sera enregistrée automatiquement.`;
      }
      if (unlinkBtn) unlinkBtn.style.display = current ? '' : 'none';
      $('modal-link-file').classList.add('open');
    });

    $('btn-link-open-existing').addEventListener('click', async () => {
      try {
        const res = await global.AppStorage.linkExistingBackupFile();
        if (!res) return;
        $('modal-link-file').classList.remove('open');
        await loadJsonTextSmart(res.text, res.name);
        updateLinkedFileBadge('saved', res.name);
        showToast(`✓ Fichier lié : ${res.name} (sauvegarde automatique active).`);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        alert('Impossible d’ouvrir et lier ce fichier : ' + (err && err.message ? err.message : err));
      }
    });

    $('btn-link-create-new').addEventListener('click', async () => {
      try {
        const name = await global.AppStorage.linkNewBackupFile(state);
        $('modal-link-file').classList.remove('open');
        updateLinkedFileBadge('saved', name);
        showToast(`✓ Nouveau fichier lié : ${name} (sauvegarde automatique active).`);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        alert('Impossible de créer et lier le fichier : ' + (err && err.message ? err.message : err));
      }
    });

    $('btn-link-unlink').addEventListener('click', () => {
      global.AppStorage.unlinkBackupFile();
      updateLinkedFileBadge();
      $('modal-link-file').classList.remove('open');
      showToast('Fichier local détaché.');
    });

    $('btn-export-session').addEventListener('click', async () => {
      if (global.AppStorage.getLinkedFileName()) {
        try {
          updateLinkedFileBadge('saving');
          await global.AppStorage.writeLinkedBackupFile(state);
          updateLinkedFileBadge('saved');
          showToast(`✓ Enregistré directement dans ${global.AppStorage.getLinkedFileName()}.`);
          return;
        } catch (err) {
          updateLinkedFileBadge('error');
        }
      }
      global.AppStorage.exportSessionJson(state);
      showToast('Sauvegarde locale téléchargée (.json).');
    });

    $('btn-import-session').addEventListener('click', () => $('input-session-file').click());
    $('input-session-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const txt = await file.text();
        await loadJsonTextSmart(txt, file.name);
      } catch (err) {
        alert('Impossible de lire le fichier : ' + (err && err.message ? err.message : err));
      }
    });

    $('btn-wipe-rgpd').addEventListener('click', () => {
      if (!confirm('Effacer immédiatement TOUTES les classes, noms d’élèves, séances et appréciations stockés dans ce navigateur ?\n(Pensez à sauvegarder votre session en .json avant si besoin.)')) {
        return;
      }
      global.AppStorage.unlinkBackupFile();
      state = global.AppStorage.wipeAllLocalData();
      renderAll();
      showToast('Toutes les données locales ont été effacées (RGPD).');
    });

    // ==================== EVENTS MODULE 0 (SUIVI & CAHIER DE BORD) ====================
    $('suivi-class-select').addEventListener('change', (e) => {
      const prevCls = getActiveTechnoClass();
      if (prevCls) syncArchiveFromClass(prevCls);
      state.activeTechnoClassId = e.target.value;
      const nextCls = getActiveTechnoClass();
      if (nextCls && nextCls.period) {
        state.settings.period = nextCls.period;
        refreshClassTermHistory(nextCls, false);
      }
      persist();
      renderAll();
    });

    $('suivi-level-select').addEventListener('change', (e) => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.level = e.target.value;
      persist();
      renderAll();
    });

    $('btn-suivi-goto-techno').addEventListener('click', () => switchMainTab('techno-eleves'));

    document.querySelectorAll('.suivi-subtab').forEach((btn) => {
      btn.addEventListener('click', () => switchSuiviSubtab(btn.dataset.subtab));
    });

    $('btn-suivi-quick-stop').addEventListener('click', () => {
      switchSuiviSubtab('logbook');
      const stopEl = $('suivi-session-stop');
      if (stopEl) stopEl.focus();
    });

    $('btn-suivi-import-roster').addEventListener('click', () => $('input-suivi-roster').click());
    $('input-suivi-roster').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) await handlePronoteRosterImport(file);
    });

    $('btn-suivi-import-legacy').addEventListener('click', () => $('input-suivi-legacy').click());
    $('input-suivi-legacy').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) await handleSuiviClasseImport(file);
    });

    $('suivi-student-search').addEventListener('input', () => renderSuiviStudentsGrid());

    // Pastilles tactiles, bouton Absent & observation en direct dans Suivi Rapide
    $('suivi-students-grid').addEventListener('click', (e) => {
      const card = e.target.closest('.suivi-card');
      const cls = getActiveTechnoClass();
      if (!card || !cls) return;
      const st = cls.students.find((s) => s.id === card.dataset.stId);
      if (!st) return;
      global.AppSuivi.ensureSuiviFields(st);

      const absBtn = e.target.closest('.suivi-abs-btn');
      if (absBtn) {
        if (global.AppSuivi.isSessionAbsent(st)) {
          st.suiviSession = global.AppSuivi.createDefaultSession();
        } else {
          st.suiviSession = { participation: 0, implication: 0, comportement: 0, absent: true };
        }
        persist();
        renderSuiviStudentsGrid();
        return;
      }

      const dot = e.target.closest('.suivi-dot');
      if (!dot) return;
      const field = dot.dataset.field;
      const val = parseInt(dot.dataset.val, 10) || 0;
      const wasAbs = global.AppSuivi.isSessionAbsent(st);
      if (wasAbs) {
        st.suiviSession = global.AppSuivi.createDefaultSession();
        st.suiviSession[field] = val;
      } else {
        st.suiviSession[field] = st.suiviSession[field] === val ? 0 : val;
        if (!st.suiviSession.participation && !st.suiviSession.implication && !st.suiviSession.comportement) {
          st.suiviSession.absent = true;
        } else {
          st.suiviSession.absent = false;
        }
      }
      persist();
      renderSuiviStudentsGrid();
    });

    $('suivi-students-grid').addEventListener('input', (e) => {
      if (!e.target.classList.contains('suivi-note-input')) return;
      const card = e.target.closest('.suivi-card');
      const cls = getActiveTechnoClass();
      if (!card || !cls) return;
      const st = cls.students.find((s) => s.id === card.dataset.stId);
      if (!st) return;
      st.extraNote = e.target.value;
      persist();
    });

    $('btn-suivi-archive-session').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
      const evalCount = global.AppSuivi.countEvaluatedInSession(cls);
      if (!evalCount) {
        showToast('Tous les élèves sont marqués absents sur cette séance.');
        return;
      }
      if (
        !confirm(
          `Archiver la séance pour ${evalCount} élève(s) présent(s) de ${cls.name} dans le bilan ${termCode} ?\n\nLes indicateurs des appréciations Technologie seront mis à jour automatiquement, puis les pastilles reviendront sur les valeurs par défaut (Normale / Normale / Absent).`
        )
      ) {
        return;
      }
      const res = global.AppSuivi.archiveClassSession(cls, termCode);
      if ($('toggle-autogen-techno') && $('toggle-autogen-techno').checked) {
        const usedTracker = new Set();
        cls.students.forEach((st, idx) => {
          if (!st.validated && st.average !== null) {
            regenerateTechnoStudent(st, idx, usedTracker);
          }
        });
      }
      syncArchiveFromClass(cls);
      persist();
      renderAll();
      showToast(`✓ Séance archivée en ${termCode} pour ${res.archivedStudents} élève(s) — appréciations synchronisées !`);
    });

    $('btn-suivi-reset-dots').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      const modCount = global.AppSuivi.countModifiedInSession(cls);
      if (!modCount) {
        showToast('Toute la classe est déjà sur les valeurs par défaut (Normale / Normale / Absent).');
        return;
      }
      if (!confirm(`Remettre ${modCount} élève(s) ajusté(s) sur les valeurs par défaut (Participation normale, Implication normale, Bavardages absent) sans archiver ?`)) return;
      global.AppSuivi.resetClassSessionDots(cls);
      persist();
      renderSuiviStudentsGrid();
      showToast('Pastilles remises par défaut (Normale / Normale / Absent).');
    });

    // Cahier de bord : enregistrer / éditer / supprimer séance
    $('suivi-quick-chapters').addEventListener('click', (e) => {
      const pill = e.target.closest('.suivi-chapter-pick');
      if (!pill) return;
      $('suivi-session-chapter').value = pill.dataset.chapter || '';
      $('suivi-session-stop').focus();
    });

    $('btn-suivi-cancel-edit').addEventListener('click', () => {
      $('suivi-session-edit-id').value = '';
      $('suivi-session-form-title').textContent = 'Enregistrer une séance';
      $('btn-suivi-cancel-edit').style.display = 'none';
      $('suivi-session-date').value = global.AppSuivi.getTodayISO();
      $('suivi-session-chapter').value = '';
      $('suivi-session-stop').value = '';
      $('suivi-session-homework').value = '';
    });

    $('suivi-session-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const cls = getActiveTechnoClass();
      if (!cls) return;
      global.AppSuivi.ensureClassSessions(cls);
      const stop = ($('suivi-session-stop').value || '').trim();
      if (!stop) return;
      const date = $('suivi-session-date').value || global.AppSuivi.getTodayISO();
      const chapter = ($('suivi-session-chapter').value || '').trim();
      const homework = ($('suivi-session-homework').value || '').trim();
      const editId = $('suivi-session-edit-id').value;

      if (editId) {
        const target = cls.sessions.find((s) => s.id === editId);
        if (target) {
          target.date = date;
          target.chapter = chapter;
          target.stop = stop;
          target.homework = homework;
        }
        $('suivi-session-edit-id').value = '';
        $('suivi-session-form-title').textContent = 'Enregistrer une séance';
        $('btn-suivi-cancel-edit').style.display = 'none';
        showToast('Séance mise à jour dans le cahier de bord.');
      } else {
        cls.sessions.push({
          id: global.AppStorage.uid('ses'),
          date,
          chapter,
          stop,
          homework,
        });
        showToast('Séance enregistrée dans le cahier de bord !');
      }
      $('suivi-session-stop').value = '';
      $('suivi-session-homework').value = '';
      persist();
      renderSuiviBanner();
      renderSuiviLogbook();
    });

    $('suivi-session-search').addEventListener('input', () => renderSuiviLogbook());

    $('suivi-sessions-list').addEventListener('click', (e) => {
      const item = e.target.closest('.session-item');
      const cls = getActiveTechnoClass();
      if (!item || !cls) return;
      const sesId = item.dataset.sesId;
      const ses = (cls.sessions || []).find((s) => s.id === sesId);
      if (!ses) return;

      if (e.target.closest('.suivi-ses-edit')) {
        $('suivi-session-edit-id').value = ses.id;
        $('suivi-session-date').value = ses.date;
        $('suivi-session-chapter').value = ses.chapter || '';
        $('suivi-session-stop').value = ses.stop || '';
        $('suivi-session-homework').value = ses.homework || '';
        $('suivi-session-form-title').textContent = 'Modifier la séance';
        $('btn-suivi-cancel-edit').style.display = '';
        $('suivi-session-stop').focus();
        return;
      }

      if (e.target.closest('.suivi-ses-del')) {
        if (!confirm('Supprimer cette séance du cahier de bord ?')) return;
        cls.sessions = cls.sessions.filter((s) => s.id !== sesId);
        persist();
        renderSuiviBanner();
        renderSuiviLogbook();
        showToast('Séance supprimée.');
      }
    });

    // Bilan Trimestriel -> Bulletins Technologie
    $('suivi-bilan-include-current').addEventListener('change', () => renderSuiviBilanTable());

    $('btn-suivi-apply-to-bulletins').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls || !cls.students.length) return;
      const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
      const includeCurrent = Boolean($('suivi-bilan-include-current').checked);
      const res = global.AppSuivi.applyTermToClassBulletins(cls, termCode, includeCurrent);
      if ($('toggle-autogen-techno') && $('toggle-autogen-techno').checked) {
        const usedTracker = new Set();
        cls.students.forEach((st, idx) => {
          if (!st.validated && st.average !== null) {
            regenerateTechnoStudent(st, idx, usedTracker);
          }
        });
      }
      syncArchiveFromClass(cls);
      persist();
      renderAll();
      switchMainTab('techno-eleves');
      showToast(`✓ Bilan ${termCode} appliqué à ${res.updatedCount} élève(s) dans Technologie !`);
    });

    $('btn-suivi-reset-term').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      const termCode = global.AppSuivi.sanitizeTerm(state.settings.period);
      if (!confirm(`Effacer le cumul des séances archivées de ${cls.name} pour ${termCode} ?`)) return;
      global.AppSuivi.resetClassTermStats(cls, termCode);
      persist();
      renderSuiviPanel();
      showToast(`Bilan ${termCode} réinitialisé pour ${cls.name}.`);
    });

    // Modale Gérer classes, élèves & séquences
    $('btn-suivi-manage-classes').addEventListener('click', () => {
      renderManageModal();
      $('modal-suivi-manage').classList.add('open');
    });

    document.querySelectorAll('.manage-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.mtab;
        document.querySelectorAll('.manage-subtab').forEach((b) => b.classList.toggle('btn-primary', b === btn));
        ['classes', 'students', 'sequences'].forEach((k) => {
          const p = $('manage-panel-' + k);
          if (p) p.style.display = k === t ? '' : 'none';
        });
        renderManageModal();
      });
    });

    $('btn-manage-create-class').addEventListener('click', () => {
      const raw = ($('manage-new-class-name').value || '').trim();
      if (!raw) return;
      const info = global.AppImporters.normalizeClassInfo(raw);
      const newCls = global.AppStorage.createDefaultTechnoClass(info.className || raw, info.level, state.settings.period, info.classKey);
      state.technoClasses.push(newCls);
      state.activeTechnoClassId = newCls.id;
      $('manage-new-class-name').value = '';
      persist();
      renderAll();
      renderManageModal();
      showToast(`Classe « ${newCls.name} » créée.`);
    });

    $('btn-manage-sort-college').addEventListener('click', () => {
      state.technoClasses.sort((a, b) => global.AppSuivi.compareClassNamesCollege(a.name, b.name));
      persist();
      renderAll();
      renderManageModal();
      showToast('Classes triées (6e → 3e).');
    });

    $('btn-manage-sort-alpha').addEventListener('click', () => {
      state.technoClasses.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr', { numeric: true }));
      persist();
      renderAll();
      renderManageModal();
      showToast('Classes triées (A → Z).');
    });

    $('manage-classes-list').addEventListener('click', (e) => {
      const selBtn = e.target.closest('.mg-cls-select');
      const renBtn = e.target.closest('.mg-cls-rename');
      const delBtn = e.target.closest('.mg-cls-del');
      if (selBtn) {
        state.activeTechnoClassId = selBtn.dataset.clsId;
        persist();
        renderAll();
        renderManageModal();
      } else if (renBtn) {
        const cls = state.technoClasses.find((c) => c.id === renBtn.dataset.clsId);
        if (!cls) return;
        const nextName = prompt('Nouveau nom de la classe :', cls.name);
        if (!nextName || !nextName.trim()) return;
        const info = global.AppImporters.normalizeClassInfo(nextName.trim());
        cls.name = info.className || nextName.trim();
        if (info.classKey) cls.classKey = info.classKey;
        if (info.level) cls.level = info.level;
        persist();
        renderAll();
        renderManageModal();
      } else if (delBtn) {
        if (state.technoClasses.length <= 1) {
          alert('Vous devez conserver au moins une classe.');
          return;
        }
        const cls = state.technoClasses.find((c) => c.id === delBtn.dataset.clsId);
        if (!cls || !confirm(`Supprimer définitivement la classe « ${cls.name} » ?`)) return;
        state.technoClasses = state.technoClasses.filter((c) => c.id !== cls.id);
        if (state.activeTechnoClassId === cls.id) state.activeTechnoClassId = state.technoClasses[0].id;
        persist();
        renderAll();
        renderManageModal();
      }
    });

    $('btn-manage-duplicate').addEventListener('click', () => {
      const srcId = $('manage-dup-source').value;
      const targetName = ($('manage-dup-target').value || '').trim();
      const srcCls = state.technoClasses.find((c) => c.id === srcId);
      if (!srcCls || !targetName) {
        alert('Choisissez une classe source et saisissez le nom de la nouvelle classe.');
        return;
      }
      const keepDetails = Boolean($('manage-dup-keep-details').checked);
      const dup = global.AppSuivi.duplicateClassStructure(srcCls, targetName, keepDetails, state.settings.period);
      state.technoClasses.push(dup);
      state.activeTechnoClassId = dup.id;
      $('manage-dup-target').value = '';
      persist();
      renderAll();
      renderManageModal();
      showToast(`Structure dupliquée vers « ${dup.name} » (sans élèves).`);
    });

    $('btn-manage-sort-students').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.students.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fr'));
      persist();
      renderAll();
      renderManageModal();
      showToast('Élèves triés A → Z.');
    });

    $('btn-manage-bulk-add').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      const lines = ($('manage-bulk-students').value || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const existingMap = buildStudentLookupMap(cls.students);
      let added = 0;
      for (const line of lines) {
        const { lastName, firstName } = global.AppImporters.splitPronoteFullName(line);
        if (!lastName && !firstName) continue;
        if (findStudentInLookup(existingMap, lastName, firstName)) continue;
        const st = {
          id: global.AppStorage.uid('st'),
          lastName,
          firstName,
          gender: global.AppImporters.guessGender(firstName),
          average: null,
          bavardages: 0,
          implication: 1,
          participation: 0,
          suiviSession: global.AppSuivi.createDefaultSession(),
          termStats: {},
          evolution: 'stable',
          competence: '',
          extraNote: '',
          appreciation: '',
          variantIndex: 0,
          validated: false,
          copied: false,
        };
        cls.students.push(st);
        for (const k of global.AppImporters.studentMatchKeys(st.lastName, st.firstName)) existingMap.set(k, st);
        added++;
      }
      $('manage-bulk-students').value = '';
      persist();
      renderAll();
      renderManageModal();
      showToast(`${added} élève(s) ajouté(s) à ${cls.name}.`);
    });

    $('manage-students-list').addEventListener('click', (e) => {
      const delBtn = e.target.closest('.mg-st-del');
      if (!delBtn) return;
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.students = cls.students.filter((s) => s.id !== delBtn.dataset.stId);
      persist();
      renderAll();
      renderManageModal();
    });

    $('manage-students-list').addEventListener('change', (e) => {
      if (!e.target.classList.contains('mg-st-transfer')) return;
      const targetClsId = e.target.value;
      const stId = e.target.dataset.stId;
      const srcCls = getActiveTechnoClass();
      const dstCls = state.technoClasses.find((c) => c.id === targetClsId);
      if (!srcCls || !dstCls) return;
      const idx = srcCls.students.findIndex((s) => s.id === stId);
      if (idx === -1) return;
      const [moved] = srcCls.students.splice(idx, 1);
      dstCls.students.push(moved);
      persist();
      renderAll();
      renderManageModal();
      showToast(`${moved.lastName} ${moved.firstName} transféré(e) vers ${dstCls.name}.`);
    });

    $('btn-manage-add-sequences').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      global.AppSuivi.ensureClassSessions(cls);
      const lines = ($('manage-bulk-sequences').value || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const existing = new Set(global.AppSuivi.getClassChapters(cls).map((c) => c.toLowerCase()));
      let added = 0;
      const today = global.AppSuivi.getTodayISO();
      for (const ch of lines) {
        if (existing.has(ch.toLowerCase())) continue;
        cls.sessions.push({ id: global.AppStorage.uid('ses'), date: today, chapter: ch, stop: '', homework: '' });
        existing.add(ch.toLowerCase());
        added++;
      }
      $('manage-bulk-sequences').value = '';
      persist();
      renderSuiviLogbook();
      renderManageModal();
      showToast(`${added} séquence(s) ajoutée(s).`);
    });

    $('manage-sequences-list').addEventListener('click', (e) => {
      const delBtn = e.target.closest('.mg-seq-del');
      if (!delBtn) return;
      const cls = getActiveTechnoClass();
      if (!cls) return;
      const target = (delBtn.dataset.seqName || '').toLowerCase();
      cls.sessions = (cls.sessions || []).filter((s) => {
        if (String(s.chapter || '').trim().toLowerCase() !== target) return true;
        return String(s.stop || '').trim().length > 0;
      });
      persist();
      renderSuiviLogbook();
      renderManageModal();
      showToast('Trame de séquence retirée.');
    });

    // Modale Réglages
    $('btn-open-settings').addEventListener('click', () => {
      $('th-felicitations').value = state.settings.mentionThresholds.felicitations;
      $('th-compliments').value = state.settings.mentionThresholds.compliments;
      $('th-encouragements').value = state.settings.mentionThresholds.encouragements;
      $('setting-autosave').checked = state.settings.autoSaveLocal !== false;
      $('modal-settings').classList.add('open');
    });
    $('btn-save-settings').addEventListener('click', () => {
      state.settings.mentionThresholds.felicitations = parseFloat($('th-felicitations').value) || 16;
      state.settings.mentionThresholds.compliments = parseFloat($('th-compliments').value) || 14;
      state.settings.mentionThresholds.encouragements = parseFloat($('th-encouragements').value) || 12;
      state.settings.autoSaveLocal = $('setting-autosave').checked;
      persist();
      $('modal-settings').classList.remove('open');
      showToast('Réglages enregistrés.');
    });

    // Fermeture modales
    document.querySelectorAll('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.modal).classList.remove('open'));
    });

    // Limites de caractères (champs + presets)
    const limitInputs = [
      ['limit-techno-eleve', 'technoEleve', () => renderTechnoStudents()],
      ['limit-techno-classe', 'technoClasse', () => renderTechnoClassPanel()],
      ['limit-pp-eleve', 'ppEleve', () => renderPPStudents()],
      ['limit-pp-classe', 'ppClasse', () => renderPPClassPanel()],
    ];
    for (const [id, key, refresh] of limitInputs) {
      $(id).addEventListener('change', (e) => {
        const val = Math.max(100, Math.min(2000, parseInt(e.target.value, 10) || 400));
        state.settings.limits[key] = val;
        e.target.value = val;
        persist();
        refresh();
      });
    }
    document.querySelectorAll('.limit-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.target;
        const val = parseInt(btn.dataset.val, 10);
        state.settings.limits[key] = val;
        persist();
        syncGlobalControls();
        renderTechnoStudents();
        renderTechnoClassPanel();
        renderPPStudents();
        renderPPClassPanel();
        showToast(`Limite réglée à ${val} caractères.`);
      });
    });

    // ==================== EVENTS MODULE 1 (TECHNO ÉLÈVES) ====================
    $('techno-class-select').addEventListener('change', (e) => {
      const prevCls = getActiveTechnoClass();
      if (prevCls) syncArchiveFromClass(prevCls);
      state.activeTechnoClassId = e.target.value;
      const nextCls = getActiveTechnoClass();
      if (nextCls && nextCls.period) {
        state.settings.period = nextCls.period;
        refreshClassTermHistory(nextCls, false);
      }
      persist();
      renderAll();
    });

    $('techno-level-select').addEventListener('change', (e) => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.level = e.target.value;
      persist();
      renderTechnoClassPanel();
    });

    $('btn-new-techno-class').addEventListener('click', () => {
      const name = prompt('Nom de la nouvelle classe (ex. 4ème B, 3ème A) :', '4ème A');
      if (!name || !name.trim()) return;
      const info = global.AppImporters.normalizeClassInfo(name.trim());
      const newCls = global.AppStorage.createDefaultTechnoClass(info.className || name.trim(), info.level, state.settings.period, info.classKey);
      state.technoClasses.push(newCls);
      state.activeTechnoClassId = newCls.id;
      persist();
      renderAll();
      showToast(`Classe « ${newCls.name} » créée.`);
    });

    $('btn-delete-techno-class').addEventListener('click', () => {
      if (state.technoClasses.length <= 1) {
        const cls = getActiveTechnoClass();
        if (confirm(`Vider la liste des élèves de ${cls.name} ?`)) {
          cls.students = [];
          cls.classAppreciation = '';
          persist();
          renderAll();
        }
        return;
      }
      const cls = getActiveTechnoClass();
      if (!confirm(`Supprimer définitivement la classe « ${cls.name} » ?`)) return;
      state.technoClasses = state.technoClasses.filter((c) => c.id !== cls.id);
      state.activeTechnoClassId = state.technoClasses[0].id;
      persist();
      renderAll();
    });

    // Import dossier multi-trimestres (releves/Trimestre_1, Trimestre_2, Trimestre_3)
    $('btn-import-techno-folder').addEventListener('click', () => $('input-techno-folder').click());
    $('input-techno-folder').addEventListener('change', async (e) => {
      const files = e.target.files;
      if (files && files.length) await handleTechnoFolderImport(files);
      e.target.value = '';
    });

    // Import CSV / Excel (clic + drag & drop) & Suivi classe (.json)
    $('btn-import-techno-file').addEventListener('click', () => $('input-techno-file').click());
    $('input-techno-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) await handleTechnoFileImport(file);
    });

    $('btn-import-suivi-classe').addEventListener('click', () => $('input-suivi-classe').click());
    $('input-suivi-classe').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) await handleSuiviClasseImport(file);
    });

    const technoDrop = $('techno-dropzone');
    technoDrop.addEventListener('dragover', (e) => { e.preventDefault(); technoDrop.classList.add('dragover'); });
    technoDrop.addEventListener('dragleave', () => technoDrop.classList.remove('dragover'));
    technoDrop.addEventListener('drop', async (e) => {
      e.preventDefault();
      technoDrop.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (!file) return;
      if (/\.json$/i.test(file.name || '')) {
        await handleSuiviClasseImport(file);
      } else {
        await handleTechnoFileImport(file);
      }
    });

    $('btn-add-techno-student').addEventListener('click', () => {
      const full = prompt('Nom et prénom de l’élève (ex. MARTIN Lucas) :');
      if (!full || !full.trim()) return;
      const avgStr = prompt('Moyenne en Technologie sur 20 (laisser vide si non connue) :', '');
      const { lastName, firstName } = global.AppImporters.splitPronoteFullName(full);
      const cls = getActiveTechnoClass();
      cls.students.push({
        id: global.AppStorage.uid('st'),
        lastName,
        firstName,
        gender: global.AppImporters.guessGender(firstName),
        average: global.AppImporters.parseFrenchNumber(avgStr),
        bavardages: 0,
        implication: 1,
        participation: 0,
        suiviSession: global.AppSuivi.createDefaultSession(),
        termStats: {},
        evolution: 'stable',
        competence: '',
        extraNote: '',
        appreciation: '',
        variantIndex: 0,
        validated: false,
        copied: false,
      });
      persist();
      renderAll();
    });

    $('btn-load-demo-techno').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      const demo = global.AppDemo.buildDemoTechnoClass(cls ? cls.level : '5e');
      cls.name = demo.name;
      cls.classKey = demo.classKey;
      cls.level = demo.level;
      cls.period = demo.period;
      state.settings.period = demo.period;
      state.termArchives = state.termArchives || {};
      state.termArchives[demo.classKey] = demo.archive;
      cls.students = demo.students;
      refreshClassTermHistory(cls, true);
      const usedTracker = new Set();
      cls.students.forEach((s, idx) => regenerateTechnoStudent(s, idx, usedTracker));
      cls.classAppreciation = global.AppGenTechno.generateTechnoClass(cls, state.settings, state.styleExamples);
      syncArchiveFromClass(cls);
      persist();
      renderAll();
      showToast('Exemple fictif T1–T3 chargé (affiché au Trimestre 2 avec comparaison T1) !');
    });

    $('btn-gen-all-techno').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls || !cls.students.length) return;
      let count = 0;
      const usedTracker = new Set();
      cls.students.forEach((s, idx) => {
        if (!s.validated) {
          regenerateTechnoStudent(s, idx, usedTracker);
          count++;
        }
      });
      persist();
      renderTechnoStudents();
      renderTechnoClassPanel();
      showToast(`${count} appréciation(s) générée(s) (les élèves validés sont préservés).`);
    });

    $('btn-regen-all-techno').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls || !cls.students.length) return;
      const usedTracker = new Set();
      cls.students.forEach((s, idx) => {
        if (!s.validated) {
          s.variantIndex = (s.variantIndex || 0) + 1;
          regenerateTechnoStudent(s, idx, usedTracker);
        }
      });
      persist();
      renderTechnoStudents();
      showToast('Nouvelles variantes générées.');
    });

    $('search-techno').addEventListener('input', () => renderTechnoStudents());
    $('btn-export-techno-xlsx').addEventListener('click', () => exportTechno('xlsx'));
    $('btn-export-techno-csv').addEventListener('click', () => exportTechno('csv'));

    // Import de la base d'apprentissage personnelle (base_apprentissage_technologie.json)
    $('btn-import-style-examples').addEventListener('click', () => $('input-style-examples').click());
    $('input-style-examples').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = global.AppStorage.parseStyleExamplesJson(text);
        state.styleExamples = parsed;
        persist();
        renderStyleExamplesBar();
        showToast(`${parsed.items.length} exemple(s) personnel(s) chargé(s) (${parsed.matiere}) ! Cliquez sur « Générer toute la classe » pour les appliquer.`);
      } catch (err) {
        alert('Impossible de charger la base d’exemples :\n' + (err && err.message ? err.message : err));
      }
    });
    $('toggle-use-style-examples').addEventListener('change', (e) => {
      if (!state.styleExamples) return;
      state.styleExamples.enabled = Boolean(e.target.checked);
      persist();
      renderStyleExamplesBar();
    });
    $('btn-clear-style-examples').addEventListener('click', () => {
      const dismissedVer =
        (global.PRELOADED_STYLE_EXAMPLES && global.PRELOADED_STYLE_EXAMPLES.derniere_mise_a_jour) ||
        (state.styleExamples && state.styleExamples.updatedAt) ||
        null;
      state.styleExamples = {
        matiere: 'TECHNOLOGIE',
        updatedAt: null,
        enabled: true,
        source: 'none',
        dismissedPreloadVersion: dismissedVer,
        items: [],
      };
      persist();
      renderStyleExamplesBar();
      showToast('Base d’exemples personnelle retirée.');
    });

    // Délégation sur la liste des cartes élèves Technologie
    const technoList = $('techno-students-list');
    technoList.addEventListener('click', async (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const cls = getActiveTechnoClass();
      const idx = cls.students.findIndex((s) => s.id === card.dataset.stId);
      if (idx === -1) return;
      const st = cls.students[idx];

      if (e.target.closest('.st-seg')) {
        const btn = e.target.closest('.st-seg');
        st[btn.dataset.field] = parseInt(btn.dataset.val, 10);
        if ($('toggle-autogen-techno').checked && !st.validated) {
          regenerateTechnoStudent(st, idx);
        }
        persist();
        renderTechnoStudents();
        return;
      }

      if (e.target.closest('.st-gen')) {
        regenerateTechnoStudent(st, idx);
        persist();
        renderTechnoStudents();
        return;
      }

      if (e.target.closest('.st-variant')) {
        st.variantIndex = (st.variantIndex || 0) + 1;
        regenerateTechnoStudent(st, idx);
        persist();
        renderTechnoStudents();
        return;
      }

      if (e.target.closest('.st-copy')) {
        const ok = await copyToClipboard(st.appreciation);
        if (ok) {
          st.copied = true;
          persist();
          renderTechnoStudents();
          showToast(`Copié pour ${st.firstName || st.lastName} — collez dans Pronote (Ctrl+V).`);
        }
        return;
      }

      if (e.target.closest('.st-delete')) {
        if (!confirm(`Retirer ${st.lastName} ${st.firstName} de la liste ?`)) return;
        cls.students.splice(idx, 1);
        persist();
        renderAll();
      }
    });

    technoList.addEventListener('change', (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const cls = getActiveTechnoClass();
      const idx = cls.students.findIndex((s) => s.id === card.dataset.stId);
      if (idx === -1) return;
      const st = cls.students[idx];

      if (e.target.classList.contains('st-validated')) {
        st.validated = e.target.checked;
        persist();
        renderTechnoStudents();
        return;
      }
      const field = e.target.dataset.field;
      if (field === 'average') {
        st.average = global.AppImporters.parseFrenchNumber(e.target.value);
        const key = getClassKey(cls);
        const term = global.AppImporters.termNumberFromPeriod(cls.period || state.settings.period);
        st.termHistory = global.AppImporters.computeStudentTermHistory(st, state.termArchives && state.termArchives[key], term);
        if (st.termHistory && st.termHistory.suggestedEvolution) {
          st.evolution = st.termHistory.suggestedEvolution;
        }
      } else if (field === 'participation') {
        st.participation = parseInt(e.target.value, 10) || 0;
      } else if (field) {
        st[field] = e.target.value;
      }
      if ($('toggle-autogen-techno').checked && !st.validated && field !== 'extraNote') {
        regenerateTechnoStudent(st, idx);
      }
      syncArchiveFromClass(cls);
      persist();
      renderTechnoStudents();
    });

    technoList.addEventListener('input', (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const cls = getActiveTechnoClass();
      const st = cls.students.find((s) => s.id === card.dataset.stId);
      if (!st) return;

      if (e.target.classList.contains('st-textarea')) {
        st.appreciation = e.target.value;
        st.copied = false;
        const limit = state.settings.limits.technoEleve;
        const len = st.appreciation.length;
        const counter = card.querySelector('.char-counter');
        if (counter) {
          counter.textContent = `${len} / ${limit} car.`;
          counter.className = 'char-counter ' + counterClass(len, limit);
        }
        e.target.classList.toggle('over-limit', len > limit);
        persist();
      } else if (e.target.classList.contains('st-extra')) {
        st.extraNote = e.target.value;
        persist();
      }
    });

    // ==================== EVENTS MODULE 2 (TECHNO CLASSE) ====================
    $('techno-class-ambiance').addEventListener('change', (e) => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.classOptions = cls.classOptions || {};
      cls.classOptions.ambiance = e.target.value;
      persist();
    });
    $('techno-class-extra').addEventListener('input', (e) => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.classOptions = cls.classOptions || {};
      cls.classOptions.extraNote = e.target.value;
      persist();
    });
    $('btn-gen-techno-class').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.classAppreciation = global.AppGenTechno.generateTechnoClass(cls, state.settings, state.styleExamples);
      persist();
      renderTechnoClassPanel();
      showToast('Appréciation de classe Technologie générée.');
    });
    $('btn-var-techno-class').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.classVariantIndex = (cls.classVariantIndex || 0) + 1;
      cls.classAppreciation = global.AppGenTechno.generateTechnoClass(cls, state.settings, state.styleExamples);
      persist();
      renderTechnoClassPanel();
    });
    $('btn-save-techno-class-style').addEventListener('click', () => {
      const cls = getActiveTechnoClass();
      const txt = ($('techno-class-textarea').value || '').trim();
      if (!txt) {
        showToast('Rédigez ou générez d’abord une appréciation de classe avant de la mémoriser.');
        return;
      }
      const stats = global.AppGenTechno.computeTechnoClassStats((cls && cls.students) || []);
      state.styleExamples = state.styleExamples || { matiere: 'TECHNOLOGIE', enabled: true, items: [], classExamples: [] };
      state.styleExamples.classExamples = Array.isArray(state.styleExamples.classExamples) ? state.styleExamples.classExamples : [];
      if (!state.styleExamples.classExamples.some((ex) => ex.text === txt)) {
        state.styleExamples.classExamples.push({
          avg: stats.avg,
          level: (cls && cls.level) || '',
          text: txt,
          savedAt: new Date().toISOString().slice(0, 10),
        });
      }
      persist();
      renderStyleExamplesBar();
      showToast('Appréciation de classe Technologie mémorisée dans votre base personnelle !');
    });
    $('techno-class-textarea').addEventListener('input', (e) => {
      const cls = getActiveTechnoClass();
      if (!cls) return;
      cls.classAppreciation = e.target.value;
      updateClassCounter('techno-class-textarea', 'techno-class-counter', state.settings.limits.technoClasse);
      persist();
    });
    $('btn-copy-techno-class').addEventListener('click', async () => {
      const ok = await copyToClipboard($('techno-class-textarea').value);
      if (ok) showToast('Appréciation de classe Technologie copiée !');
    });

    // ==================== EVENTS MODULE 3 (PP 5ÈME ÉLÈVES PDF) ====================
    $('pp-class-name').addEventListener('input', (e) => {
      state.ppClass.name = e.target.value;
      const inferred = global.AppImporters.normalizeClassInfo(e.target.value || '').level;
      if (inferred) {
        state.ppClass.level = inferred;
        const ppLevelSel = $('pp-level-select');
        if (ppLevelSel) ppLevelSel.value = inferred;
      }
      persist();
    });
    if ($('pp-level-select')) {
      $('pp-level-select').addEventListener('change', (e) => {
        state.ppClass.level = e.target.value;
        persist();
      });
    }

    $('btn-import-pp-folder').addEventListener('click', () => $('input-pp-folder').click());
    $('input-pp-folder').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await handlePPPdfImport(files);
    });

    $('btn-import-pp-pdf').addEventListener('click', () => $('input-pp-pdf').click());
    $('input-pp-pdf').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await handlePPPdfImport(files);
    });

    const ppDrop = $('pp-dropzone');
    ppDrop.addEventListener('dragover', (e) => { e.preventDefault(); ppDrop.classList.add('dragover'); });
    ppDrop.addEventListener('dragleave', () => ppDrop.classList.remove('dragover'));
    ppDrop.addEventListener('drop', async (e) => {
      e.preventDefault();
      ppDrop.classList.remove('dragover');
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length) await handlePPPdfImport(files);
    });

    $('btn-open-paste-pdf').addEventListener('click', () => {
      $('paste-pdf-textarea').value = state.ppClass.rawPdfText || '';
      $('modal-paste-pdf').classList.add('open');
    });
    $('btn-parse-pasted-pdf').addEventListener('click', () => {
      const txt = $('paste-pdf-textarea').value.trim();
      if (!txt) return;
      const students = global.AppImporters.parsePronoteBulletinsText(txt, null);
      if (!students.length) {
        alert("Aucun élève ni matière détecté dans le texte collé. Vérifiez que le texte contient des noms de matières (Français, Mathématiques, SVT, Technologie...) et les appréciations.");
        return;
      }
      students.forEach((s) => {
        s.mention = global.AppNLP.suggestMention(s, state.settings.mentionThresholds);
      });
      state.ppClass.rawPdfText = txt;
      state.ppClass.students = students;
      persist();
      $('modal-paste-pdf').classList.remove('open');
      renderAll();
      $('pp-import-status').textContent = `✓ ${students.length} élève(s) extrait(s) depuis le texte collé.`;
      showToast(`${students.length} élève(s) importé(s) !`);
    });

    $('btn-add-pp-student').addEventListener('click', () => {
      const full = prompt('Nom et prénom de l’élève de 5ème (ex. DURAND Emma) :');
      if (!full || !full.trim()) return;
      const avgStr = prompt('Moyenne générale sur 20 (optionnel) :', '');
      const { lastName, firstName } = global.AppImporters.splitPronoteFullName(full);
      const st = {
        id: global.AppStorage.uid('pp'),
        lastName,
        firstName,
        gender: global.AppImporters.guessGender(firstName),
        generalAverage: global.AppImporters.parseFrenchNumber(avgStr),
        bavardages: 0,
        implication: 1,
        tone: 'auto',
        subjects: [],
        nlpAnalysis: null,
        mention: '',
        extraNote: '',
        appreciation: '',
        variantIndex: 0,
        validated: false,
        copied: false,
      };
      st.mention = global.AppNLP.suggestMention(st, state.settings.mentionThresholds);
      state.ppClass.students.push(st);
      persist();
      renderAll();
    });

    $('btn-load-demo-pp').addEventListener('click', () => {
      state.ppClass.name = '5ème A (Démo)';
      state.ppClass.students = global.AppDemo.buildDemoPPStudents(state.settings.mentionThresholds);
      const usedTracker = new Set();
      state.ppClass.students.forEach((s, idx) => regeneratePPStudent(s, idx, usedTracker));
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(state.ppClass, state.settings, state.ppStyleExamples);
      persist();
      renderAll();
      $('pp-import-status').textContent = '✓ Jeu de démonstration 5ème chargé (5 élèves avec appréciations multi-disciplines).';
      showToast('Exemple 5ème PP chargé et synthétisé !');
    });

    $('btn-gen-all-pp').addEventListener('click', () => {
      if (!state.ppClass.students.length) return;
      let count = 0;
      const usedTracker = new Set();
      state.ppClass.students.forEach((s, idx) => {
        if (!s.validated) {
          regeneratePPStudent(s, idx, usedTracker);
          count++;
        }
      });
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(
        state.ppClass,
        state.settings,
        state.ppStyleExamples
      );
      persist();
      renderPPStudents();
      renderPPClassPanel();
      showToast(`${count} appréciation(s) individuelle(s) + synthèse de classe générées.`);
    });

    $('btn-dedup-pp').addEventListener('click', () => {
      if (!state.ppClass.students.length) return;
      const { students, duplicatesRemoved } = global.AppImporters.deduplicatePPStudents(state.ppClass.students);
      if (duplicatesRemoved === 0) {
        showToast('Aucun doublon détecté dans la classe.');
        return;
      }
      state.ppClass.students = students;
      persist();
      renderAll();
      showToast(`${duplicatesRemoved} doublon(s) supprimé(s) — ${students.length} élève(s) unique(s) conservé(s).`);
    });

    $('btn-suggest-mentions-pp').addEventListener('click', () => {
      const usedTracker = new Set();
      state.ppClass.students.forEach((s, idx) => {
        s.mention = global.AppNLP.suggestMention(s, state.settings.mentionThresholds);
        if ($('toggle-autogen-pp').checked && !s.validated) {
          regeneratePPStudent(s, idx, usedTracker);
        }
      });
      persist();
      renderPPStudents();
      renderPPClassPanel();
      showToast('Mentions recalculées selon vos seuils.');
    });

    $('search-pp').addEventListener('input', () => renderPPStudents());
    $('btn-export-pp-xlsx').addEventListener('click', () => exportPP('xlsx'));
    $('btn-export-pp-csv').addEventListener('click', () => exportPP('csv'));

    // Délégation sur la liste PP 5ème
    const ppList = $('pp-students-list');
    ppList.addEventListener('click', async (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const idx = state.ppClass.students.findIndex((s) => s.id === card.dataset.ppId);
      if (idx === -1) return;
      const st = state.ppClass.students[idx];

      if (e.target.closest('.pp-seg')) {
        const btn = e.target.closest('.pp-seg');
        st[btn.dataset.field] = parseInt(btn.dataset.val, 10);
        if ($('toggle-autogen-pp').checked && !st.validated) {
          regeneratePPStudent(st, idx);
        }
        persist();
        renderPPStudents();
        return;
      }

      if (e.target.closest('.pp-gen')) {
        regeneratePPStudent(st, idx);
        persist();
        renderPPStudents();
        return;
      }

      if (e.target.closest('.pp-variant')) {
        st.variantIndex = (st.variantIndex || 0) + 1;
        regeneratePPStudent(st, idx);
        persist();
        renderPPStudents();
        return;
      }

      if (e.target.closest('.pp-copy')) {
        const ok = await copyToClipboard(st.appreciation);
        if (ok) {
          st.copied = true;
          persist();
          renderPPStudents();
          showToast(`Synthèse copiée pour ${st.firstName || st.lastName} — collez dans Pronote.`);
        }
        return;
      }

      if (e.target.closest('.pp-edit-subjects')) {
        editingPPStudentId = st.id;
        $('modal-edit-pp-title').textContent = `Appréciations des collègues — ${st.lastName} ${st.firstName}`;
        $('edit-pp-subjects-textarea').value = (st.subjects || [])
          .map((s) => `${s.name} | ${s.average !== null && s.average !== undefined ? String(s.average).replace('.', ',') : ''} | ${s.comment || ''}`)
          .join('\n');
        $('modal-edit-pp-subjects').classList.add('open');
        return;
      }

      if (e.target.closest('.pp-delete')) {
        if (!confirm(`Retirer ${st.lastName} ${st.firstName} de la classe PP ?`)) return;
        state.ppClass.students.splice(idx, 1);
        persist();
        renderAll();
      }
    });

    ppList.addEventListener('change', (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const idx = state.ppClass.students.findIndex((s) => s.id === card.dataset.ppId);
      if (idx === -1) return;
      const st = state.ppClass.students[idx];

      if (e.target.classList.contains('pp-validated')) {
        st.validated = e.target.checked;
        persist();
        renderPPStudents();
        return;
      }
      const field = e.target.dataset.field;
      if (field === 'generalAverage') {
        st.generalAverage = global.AppImporters.parseFrenchNumber(e.target.value);
      } else if (field === 'participation') {
        st.participation = parseInt(e.target.value, 10) || 0;
      } else if (field) {
        st[field] = e.target.value;
      }
      if ($('toggle-autogen-pp').checked && !st.validated && field !== 'extraNote') {
        regeneratePPStudent(st, idx);
      }
      persist();
      renderPPStudents();
    });

    ppList.addEventListener('input', (e) => {
      const card = e.target.closest('.student-card');
      if (!card) return;
      const st = state.ppClass.students.find((s) => s.id === card.dataset.ppId);
      if (!st) return;

      if (e.target.classList.contains('pp-textarea')) {
        st.appreciation = e.target.value;
        st.copied = false;
        const limit = state.settings.limits.ppEleve;
        const len = st.appreciation.length;
        const counter = card.querySelector('.char-counter');
        if (counter) {
          counter.textContent = `${len} / ${limit} car.`;
          counter.className = 'char-counter ' + counterClass(len, limit);
        }
        e.target.classList.toggle('over-limit', len > limit);
        persist();
      } else if (e.target.classList.contains('pp-extra')) {
        st.extraNote = e.target.value;
        persist();
      }
    });

    // Sauvegarde édition manuelle des matières d'un élève PP
    $('btn-save-pp-subjects').addEventListener('click', () => {
      const idx = state.ppClass.students.findIndex((s) => s.id === editingPPStudentId);
      if (idx === -1) return;
      const st = state.ppClass.students[idx];
      const lines = $('edit-pp-subjects-textarea').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const subjects = [];
      for (const line of lines) {
        const parts = line.split('|').map((p) => p.trim());
        if (parts.length >= 3) {
          subjects.push({
            name: parts[0] || 'Matière',
            average: global.AppImporters.parseFrenchNumber(parts[1]),
            comment: parts.slice(2).join(' | '),
          });
        } else if (parts.length === 2) {
          subjects.push({ name: parts[0], average: null, comment: parts[1] });
        } else {
          subjects.push({ name: 'Matière', average: null, comment: parts[0] });
        }
      }
      st.subjects = subjects;
      st.nlpAnalysis = global.AppNLP.analyzeStudentSubjects(st);
      st.bavardages = st.nlpAnalysis.suggestedBavardages;
      st.implication = st.nlpAnalysis.suggestedImplication;
      if (!st.validated) regeneratePPStudent(st, idx);
      persist();
      $('modal-edit-pp-subjects').classList.remove('open');
      renderAll();
      showToast('Appréciations des collègues mises à jour et ré-analysées.');
    });

    // ==================== EVENTS MODULE 4 (PP SYNTHÈSE GÉNÉRALE & CONSEIL DE CLASSE) ====================
    // 4A. Import PDF / Collage / Ajout manuel des synthèses par matière des collègues
    $('btn-import-pp-class-pdf').addEventListener('click', () => $('input-pp-class-pdf').click());
    $('input-pp-class-pdf').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const stEl = $('pp-class-subjects-status');
      stEl.textContent = `Lecture locale de « ${file.name} » en cours...`;
      try {
        const res = await global.AppImporters.importClassSynthesesPdfFile(file);
        if (!res.subjects.length) {
          stEl.textContent = `PDF lu (${res.pageCount} p.), mais aucune matière n’a été reconnue automatiquement. Inspectez ou ajustez le texte ci-dessous.`;
          $('paste-class-subjects-textarea').value = res.rawText;
          $('modal-paste-class-subjects').classList.add('open');
          return;
        }
        state.ppClass.classSubjectSyntheses = res.subjects;
        state.ppClass.councilReport = global.AppGenPP.generateCouncilReport(state.ppClass, state.settings);
        state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(state.ppClass, state.settings, state.ppStyleExamples);
        persist();
        renderPPClassPanel();
        stEl.textContent = `✓ ${res.subjects.length} synthèse(s) par matière extraite(s) depuis « ${file.name} » — synthèse du conseil générée !`;
        showToast(`${res.subjects.length} matière(s) importée(s) et synthèse du conseil générée !`);
      } catch (err) {
        stEl.textContent = 'Erreur de lecture PDF : ' + err.message;
        alert('Impossible de lire ce PDF : ' + err.message);
      }
    });

    const ppClsDrop = $('pp-class-subjects-dropzone');
    if (ppClsDrop) {
      ppClsDrop.addEventListener('dragover', (e) => { e.preventDefault(); ppClsDrop.classList.add('dragover'); });
      ppClsDrop.addEventListener('dragleave', () => ppClsDrop.classList.remove('dragover'));
      ppClsDrop.addEventListener('drop', async (e) => {
        e.preventDefault();
        ppClsDrop.classList.remove('dragover');
        const file = e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && /\.pdf$/i.test(file.name)) {
          const dt = new DataTransfer();
          dt.items.add(file);
          $('input-pp-class-pdf').files = dt.files;
          $('input-pp-class-pdf').dispatchEvent(new Event('change'));
        }
      });
    }

    $('btn-open-paste-class-subjects').addEventListener('click', () => {
      const existing = Array.isArray(state.ppClass.classSubjectSyntheses) ? state.ppClass.classSubjectSyntheses : [];
      if (existing.length && !$('paste-class-subjects-textarea').value.trim()) {
        $('paste-class-subjects-textarea').value = existing
          .map((s) => `${s.name} | ${typeof s.average === 'number' ? String(s.average).replace('.', ',') : ''} | ${s.comment}`)
          .join('\n');
      }
      $('modal-paste-class-subjects').classList.add('open');
    });

    $('btn-parse-class-subjects').addEventListener('click', () => {
      const txt = $('paste-class-subjects-textarea').value.trim();
      if (!txt) return;
      const parsed = global.AppImporters.parseClassSubjectSynthesesText(txt);
      if (!parsed.length) {
        alert('Aucune matière reconnue. Utilisez le format « Matière | Moyenne | Appréciation » ou « Matière : Appréciation ».');
        return;
      }
      state.ppClass.classSubjectSyntheses = parsed;
      state.ppClass.councilReport = global.AppGenPP.generateCouncilReport(state.ppClass, state.settings);
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(state.ppClass, state.settings, state.ppStyleExamples);
      persist();
      $('modal-paste-class-subjects').classList.remove('open');
      renderPPClassPanel();
      $('pp-class-subjects-status').textContent = `✓ ${parsed.length} synthèse(s) par matière analysée(s) — synthèse du conseil générée !`;
      showToast(`${parsed.length} matière(s) analysée(s) et synthèse du conseil générée !`);
    });

    $('btn-add-pp-class-subject').addEventListener('click', () => {
      const name = prompt('Nom de la discipline (ex. Français, Mathématiques, Technologie) :');
      if (!name || !name.trim()) return;
      const avgStr = prompt('Moyenne de classe dans cette matière (optionnel, ex. 13,2) :', '');
      const comment = prompt(`Synthèse de classe du professeur de ${name.trim()} :`);
      if (!comment || !comment.trim()) return;
      state.ppClass.classSubjectSyntheses = Array.isArray(state.ppClass.classSubjectSyntheses)
        ? state.ppClass.classSubjectSyntheses
        : [];
      state.ppClass.classSubjectSyntheses.push({
        id: global.AppStorage.uid('cls_subj'),
        name: name.trim(),
        average: global.AppImporters.parseFrenchNumber(avgStr),
        teacher: '',
        comment: comment.trim(),
      });
      persist();
      renderPPClassPanel();
      showToast(`Synthèse de ${name.trim()} ajoutée.`);
    });

    $('btn-clear-pp-class-subjects').addEventListener('click', () => {
      if (!state.ppClass.classSubjectSyntheses || !state.ppClass.classSubjectSyntheses.length) return;
      if (!confirm('Vider toutes les synthèses par matière de la classe ?')) return;
      state.ppClass.classSubjectSyntheses = [];
      persist();
      renderPPClassPanel();
      $('pp-class-subjects-status').textContent = '';
      showToast('Synthèses par matière vidées.');
    });

    $('pp-class-subjects-list').addEventListener('click', (e) => {
      const delBtn = e.target.closest('.pp-cls-subj-del');
      if (!delBtn) return;
      const id = delBtn.dataset.subjId;
      state.ppClass.classSubjectSyntheses = (state.ppClass.classSubjectSyntheses || []).filter((s) => s.id !== id);
      persist();
      renderPPClassPanel();
    });

    // 4B. Synthèse exhaustive du Conseil de Classe
    $('btn-gen-council-report').addEventListener('click', () => {
      state.ppClass.councilReport = global.AppGenPP.generateCouncilReport(state.ppClass, state.settings);
      persist();
      renderPPClassPanel();
      showToast('Synthèse exhaustive du conseil de classe générée !');
    });
    $('pp-council-textarea').addEventListener('input', (e) => {
      state.ppClass.councilReport = e.target.value;
      const cnt = $('pp-council-counter');
      if (cnt) cnt.textContent = `${e.target.value.length} caractère(s)`;
      persist();
    });
    $('btn-copy-council-report').addEventListener('click', async () => {
      const ok = await copyToClipboard($('pp-council-textarea').value);
      if (ok) showToast('Compte-rendu complet du conseil de classe copié !');
    });
    $('btn-export-council-report').addEventListener('click', () => {
      const txt = ($('pp-council-textarea').value || '').trim();
      if (!txt) {
        showToast('Générez d’abord la synthèse du conseil avant d’exporter.');
        return;
      }
      const safeName = (state.ppClass.name || 'Classe').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
      global.AppStorage.downloadBlob(blob, `Synthese_Conseil_${safeName}.txt`);
      showToast('Synthèse du conseil exportée en .txt !');
    });

    // 4C. Appréciation générale de classe (Bulletin Pronote)
    $('pp-class-extra').addEventListener('input', (e) => {
      state.ppClass.classOptions = state.ppClass.classOptions || {};
      state.ppClass.classOptions.extraNote = e.target.value;
      persist();
    });
    $('btn-gen-pp-class').addEventListener('click', () => {
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(state.ppClass, state.settings, state.ppStyleExamples);
      persist();
      renderPPClassPanel();
      showToast('Appréciation générale de classe synthétisée !');
    });
    $('btn-var-pp-class').addEventListener('click', () => {
      state.ppClass.classVariantIndex = (state.ppClass.classVariantIndex || 0) + 1;
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(state.ppClass, state.settings, state.ppStyleExamples);
      persist();
      renderPPClassPanel();
    });
    $('btn-save-pp-class-style').addEventListener('click', () => {
      const txt = ($('pp-class-textarea').value || '').trim();
      if (!txt) {
        showToast('Rédigez ou synthétisez d’abord une appréciation générale de classe avant de la mémoriser.');
        return;
      }
      const stats = global.AppGenPP.computePPClassStats(state.ppClass.students || []);
      state.ppStyleExamples = state.ppStyleExamples || { enabled: true, items: [], classExamples: [] };
      state.ppStyleExamples.classExamples = Array.isArray(state.ppStyleExamples.classExamples) ? state.ppStyleExamples.classExamples : [];
      if (!state.ppStyleExamples.classExamples.some((ex) => ex.text === txt)) {
        state.ppStyleExamples.classExamples.push({
          avg: stats.avg,
          text: txt,
          savedAt: new Date().toISOString().slice(0, 10),
        });
      }
      persist();
      renderStyleExamplesBar();
      showToast('Appréciation générale de classe PP mémorisée dans votre base personnelle !');
    });

    // Import / gestion de la base d'apprentissage PP (base_apprentissage_pp_general.json)
    $('btn-import-pp-style').addEventListener('click', () => $('input-pp-style').click());
    $('input-pp-style').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = global.AppStorage.parsePPStyleExamplesJson(text);
        const existingCls =
          state.ppStyleExamples && Array.isArray(state.ppStyleExamples.classExamples)
            ? state.ppStyleExamples.classExamples
            : [];
        state.ppStyleExamples = { ...parsed, classExamples: existingCls };
        persist();
        renderStyleExamplesBar();
        showToast(`${parsed.items.length} appréciation(s) générale(s) PP chargée(s) ! Cliquez sur « Générer toutes les synthèses ».`);
      } catch (err) {
        alert('Impossible de charger la base PP :\n' + (err && err.message ? err.message : err));
      }
    });
    $('toggle-use-pp-style').addEventListener('change', (e) => {
      if (!state.ppStyleExamples) return;
      state.ppStyleExamples.enabled = Boolean(e.target.checked);
      persist();
      renderStyleExamplesBar();
    });
    $('btn-clear-pp-style').addEventListener('click', () => {
      const dismissedVer =
        (global.PRELOADED_PP_STYLE_EXAMPLES && global.PRELOADED_PP_STYLE_EXAMPLES.derniere_mise_a_jour) ||
        (state.ppStyleExamples && state.ppStyleExamples.updatedAt) ||
        null;
      state.ppStyleExamples = {
        updatedAt: null,
        enabled: true,
        source: 'none',
        dismissedPreloadVersion: dismissedVer,
        items: [],
        classExamples: [],
      };
      persist();
      renderStyleExamplesBar();
      showToast('Base d’appréciations générales PP retirée.');
    });
    $('pp-class-textarea').addEventListener('input', (e) => {
      state.ppClass.classAppreciation = e.target.value;
      updateClassCounter('pp-class-textarea', 'pp-class-counter', state.settings.limits.ppClasse);
      persist();
    });
    $('btn-copy-pp-class').addEventListener('click', async () => {
      const ok = await copyToClipboard($('pp-class-textarea').value);
      if (ok) showToast('Appréciation générale de classe copiée !');
    });
  }

  async function handleTechnoFileImport(file) {
    try {
      const res = await global.AppImporters.importSpreadsheetFile(file);
      if (!res.students.length) {
        alert("Aucun élève trouvé dans ce fichier. Vérifiez qu'il contient des noms d'élèves et éventuellement une colonne Moyenne.");
        return;
      }
      const meta = global.AppImporters.parseGradebookFileMeta(file.name, file.webkitRelativePath || '');
      let cls = getActiveTechnoClass();

      // Si le nom du fichier renseigne la classe (ex. 1T_3A_Notes.xlsx -> 3ème A, niveau 3e), basculer/créer la classe
      if (meta.classKey) {
        let targetCls = state.technoClasses.find((c) => getClassKey(c) === meta.classKey);
        if (!targetCls) {
          if (cls && cls.students.length === 0) {
            cls.name = meta.className;
            cls.classKey = meta.classKey;
            cls.level = meta.level;
            targetCls = cls;
          } else {
            targetCls = global.AppStorage.createDefaultTechnoClass(
              meta.className,
              meta.level,
              meta.period || state.settings.period,
              meta.classKey
            );
            state.technoClasses.push(targetCls);
          }
        } else if (meta.level) {
          // Garantit que le niveau reste toujours fidèle au code de la classe (ex. 3A -> 3e)
          targetCls.level = meta.level;
        }
        state.activeTechnoClassId = targetCls.id;
        cls = targetCls;
      }

      const term = meta.term || global.AppImporters.termNumberFromPeriod(cls.period || state.settings.period);
      const periodLabel = global.AppImporters.periodLabelFromTerm(term);
      const key = getClassKey(cls);
      const arch = ensureTermArchive(key, cls.name, cls.level);
      const existingTermData = arch.terms[String(term)];

      // Sauvegarder le trimestre courant avant de basculer si on change de trimestre
      if (global.AppImporters.termNumberFromPeriod(cls.period) !== term && cls.students.length > 0) {
        syncArchiveFromClass(cls);
      }

      const isUngradedPreload = cls.students.length > 0 && cls.students.every((s) => s.average === null);
      const existingBase = existingTermData
        ? existingTermData.students
        : global.AppImporters.termNumberFromPeriod(cls.period) === term || isUngradedPreload
          ? cls.students
          : [];
      const mergedStudents = mergeStudentsPreservingEdits(res.students, existingBase);

      cls.period = periodLabel;
      state.settings.period = periodLabel;
      cls.students = mergedStudents;
      arch.terms[String(term)] = {
        fileName: file.name,
        students: mergedStudents.map((s) => ({ ...s })),
        classAppreciation: (existingTermData && existingTermData.classAppreciation) || '',
      };

      refreshClassTermHistory(cls, true);
      syncArchiveFromClass(cls);
      persist();
      renderAll();

      const hasPrev = (term >= 2 && arch.terms['1']) || (term >= 3 && arch.terms['2']);
      showToast(
        `✓ ${cls.name} (${periodLabel}) : ${mergedStudents.length} élève(s) importé(s)` +
          (hasPrev ? ' • Progrès calculés vs trimestre(s) précédent(s) !' : '')
      );
    } catch (err) {
      alert('Erreur d’import : ' + err.message);
    }
  }

  async function handleTechnoFolderImport(fileList) {
    try {
      const result = await global.AppImporters.importTermFolderFiles(fileList);
      if (!result.imported.length) {
        const detail = result.skipped.length
          ? '\n\nFichiers ignorés :\n' + result.skipped.slice(0, 6).map((s) => `• ${s.fileName} : ${s.reason}`).join('\n')
          : '';
        alert(
          'Aucun relevé de notes reconnu dans ce dossier.\nNommez vos fichiers selon le modèle 1T_3A.xlsx, 2T_3A.xlsx, 3T_5B.csv dans Trimestre_1 / Trimestre_2 / Trimestre_3.' +
            detail
        );
        return;
      }

      // Sauvegarder les classes actuelles dans les archives avant mise à jour
      for (const existingCls of state.technoClasses) {
        syncArchiveFromClass(existingCls);
      }

      let highestTerm = 1;
      const touchedClasses = new Set();

      for (const item of result.imported) {
        const arch = ensureTermArchive(item.classKey, item.className, item.level);
        const existingTermData = arch.terms[String(item.term)];
        const merged = mergeStudentsPreservingEdits(item.students, existingTermData ? existingTermData.students : []);
        arch.terms[String(item.term)] = {
          fileName: item.fileName,
          students: merged.map((s) => ({ ...s })),
          classAppreciation: (existingTermData && existingTermData.classAppreciation) || '',
        };
        if (item.term > highestTerm) highestTerm = item.term;
        touchedClasses.add(item.classKey);

        // S'assurer que la classe existe dans state.technoClasses et que son niveau est exact
        let cls = state.technoClasses.find((c) => getClassKey(c) === item.classKey);
        if (!cls) {
          cls = global.AppStorage.createDefaultTechnoClass(item.className, item.level, global.AppImporters.periodLabelFromTerm(item.term), item.classKey);
          state.technoClasses.push(cls);
        } else if (item.level) {
          cls.level = item.level;
        }
      }

      // Retirer la classe vide par défaut si de vraies classes viennent d'être chargées
      if (state.technoClasses.length > 1) {
        state.technoClasses = state.technoClasses.filter((c) => {
          const k = getClassKey(c);
          return touchedClasses.has(k) || (c.students && c.students.length > 0);
        });
      }

      // Activer le trimestre le plus récent trouvé dans le dossier (ex. T2 si T1 et T2 présents)
      state.settings.period = global.AppImporters.periodLabelFromTerm(highestTerm);
      for (const cls of state.technoClasses) {
        const k = getClassKey(cls);
        const arch = state.termArchives[k];
        if (!arch) continue;
        // Charger le trimestre le plus récent disponible pour cette classe (<= highestTerm)
        const bestTerm = arch.terms[String(highestTerm)]
          ? highestTerm
          : Math.max(...Object.keys(arch.terms).map((n) => parseInt(n, 10)));
        cls.period = global.AppImporters.periodLabelFromTerm(bestTerm);
        cls.students = arch.terms[String(bestTerm)].students.map((s) => ({ ...s }));
        cls.classAppreciation = arch.terms[String(bestTerm)].classAppreciation || '';
        refreshClassTermHistory(cls, true);
      }

      if (!state.technoClasses.some((c) => c.id === state.activeTechnoClassId) && state.technoClasses.length > 0) {
        state.activeTechnoClassId = state.technoClasses[0].id;
      }

      persist();
      renderAll();

      const msg = `✓ ${result.imported.length} relevé(s) chargé(s) pour ${touchedClasses.size} classe(s) — Trimestre ${highestTerm} actif avec suivi des progrès !`;
      showToast(msg);
      if (result.errors.length) {
        alert('Certains fichiers n’ont pas pu être lus :\n' + result.errors.map((e) => `• ${e.fileName} : ${e.message}`).join('\n'));
      }
    } catch (err) {
      alert('Erreur lors du chargement du dossier : ' + err.message);
    }
  }

  async function handlePronoteRosterImport(file) {
    try {
      const res = await global.AppImporters.importPronoteRosterFile(file);
      if (!res.totalStudents) {
        alert('Aucun élève détecté dans ce fichier.');
        return;
      }
      let classesCreated = 0;
      let studentsAdded = 0;
      const touchedKeys = new Set();

      for (const grp of res.classes) {
        let cls = null;
        if (grp.classKey) {
          cls = state.technoClasses.find((c) => getClassKey(c) === grp.classKey);
          if (!cls) {
            cls = global.AppStorage.createDefaultTechnoClass(
              grp.className || grp.classKey,
              grp.level || '5e',
              state.settings.period,
              grp.classKey
            );
            state.technoClasses.push(cls);
            classesCreated++;
          }
        } else {
          cls = getActiveTechnoClass();
        }
        if (!cls) continue;
        touchedKeys.add(getClassKey(cls));
        const existingMap = buildStudentLookupMap(cls.students);
        for (const s of grp.students) {
          if (findStudentInLookup(existingMap, s.lastName, s.firstName)) continue;
          const created = {
            id: global.AppStorage.uid('st'),
            lastName: s.lastName,
            firstName: s.firstName,
            gender: s.gender,
            average: null,
            bavardages: 0,
            implication: 1,
            participation: 0,
            suiviSession: global.AppSuivi.createDefaultSession(),
            termStats: {},
            evolution: 'stable',
            competence: '',
            extraNote: '',
            appreciation: '',
            variantIndex: 0,
            validated: false,
            copied: false,
          };
          cls.students.push(created);
          for (const k of global.AppImporters.studentMatchKeys(created.lastName, created.firstName)) existingMap.set(k, created);
          studentsAdded++;
        }
      }

      if (state.technoClasses.length > 1) {
        state.technoClasses = state.technoClasses.filter((c) => touchedKeys.has(getClassKey(c)) || (c.students && c.students.length > 0));
      }
      state.technoClasses.sort((a, b) => global.AppSuivi.compareClassNamesCollege(a.name, b.name));
      if (!state.technoClasses.some((c) => c.id === state.activeTechnoClassId) && state.technoClasses.length) {
        state.activeTechnoClassId = state.technoClasses[0].id;
      }

      persist();
      renderAll();
      showToast(`✓ Liste Pronote importée : ${studentsAdded} nouvel(le) élève(s), ${classesCreated} classe(s) créée(s).`);
    } catch (err) {
      alert('Erreur lors de l’import de la liste Pronote : ' + (err && err.message ? err.message : err));
    }
  }

  /**
   * Importe une sauvegarde JSON de l'application « Suivi classe »
   * et fusionne bavardages, implication, participation, séances du cahier de bord, bilans trimestriels, genre et remarques.
   */
  async function handleSuiviClasseImport(file) {
    try {
      const text = await file.text();
      await handleSuiviClasseImportText(text, file.name);
    } catch (err) {
      alert('Impossible d’importer cette sauvegarde « Suivi classe » :\n' + (err && err.message ? err.message : err));
    }
  }

  async function handleSuiviClasseImportText(text, fileName) {
    try {
      const parsed = global.AppImporters.parseSuiviClasseJson(text);

      let classesMatched = 0;
      let classesCreated = 0;
      let studentsUpdated = 0;
      let studentsAdded = 0;
      let studentsWithRatings = 0;
      let regeneratedCount = 0;
      const touchedKeys = new Set();
      const ratedClassesSummary = [];
      let preferredActiveClassId = null;

      const autoGen = $('toggle-autogen-techno') && $('toggle-autogen-techno').checked;
      const activeBefore = getActiveTechnoClass();

      function countStudentOverlap(existingCls, scStudents) {
        if (!existingCls || !existingCls.students || !existingCls.students.length) return 0;
        const map = buildStudentLookupMap(existingCls.students);
        let hits = 0;
        for (const s of scStudents) {
          if (findStudentInLookup(map, s.lastName, s.firstName)) hits++;
        }
        return hits;
      }

      for (const scCls of parsed.classes) {
        if (!scCls.students.length) continue;

        // 1. Chercher d'abord une classe existante par classKey (en privilégiant la classe active ou une classe déjà notée)
        const keyMatches = state.technoClasses.filter(
          (c) =>
            scCls.classKey &&
            (getClassKey(c) === scCls.classKey ||
              global.AppImporters.normalizeClassInfo(c.name || '').classKey === scCls.classKey)
        );
        let cls =
          keyMatches.find((c) => activeBefore && c.id === activeBefore.id) ||
          keyMatches.find((c) => c.students && c.students.some((s) => s.average !== null)) ||
          null;

        // 2. Repli robuste par chevauchement d'élèves (prioritaire sur un doublon vide/non noté, ex. CSV de 3C chargé dans « 5ème A »)
        if (!cls) {
          let bestCls = null;
          let bestScore = 0;
          for (const candidate of state.technoClasses) {
            const ov = countStudentOverlap(candidate, scCls.students);
            const minNeeded = candidate.students.length <= 3 ? 1 : 2;
            if (ov >= minNeeded) {
              const hasGradesBonus = candidate.students.some((s) => s.average !== null) ? 1000 : 0;
              const activeBonus = activeBefore && candidate.id === activeBefore.id ? 500 : 0;
              const score = ov + hasGradesBonus + activeBonus;
              if (score > bestScore) {
                bestScore = score;
                bestCls = candidate;
              }
            }
          }
          if (bestCls) {
            cls = bestCls;
            if (scCls.classKey) {
              cls.classKey = scCls.classKey;
              cls.name = scCls.className;
              cls.level = scCls.level;
            }
          }
        }

        if (!cls && keyMatches.length) {
          cls = keyMatches[0];
        }

        if (!cls) {
          cls = global.AppStorage.createDefaultTechnoClass(
            scCls.className,
            scCls.level,
            state.settings.period,
            scCls.classKey
          );
          state.technoClasses.push(cls);
          classesCreated++;
        } else {
          if (scCls.level) cls.level = scCls.level;
          classesMatched++;
        }

        touchedKeys.add(getClassKey(cls));
        if (scCls.isActive) {
          preferredActiveClassId = cls.id;
        }

        const existingMap = buildStudentLookupMap(cls.students);
        global.AppSuivi.ensureClassSessions(cls);

        // Fusionner les séances du cahier de bord sans doublon
        if (Array.isArray(scCls.sessions) && scCls.sessions.length) {
          const existingSesKeys = new Set(
            cls.sessions.map((s) => `${s.date}|${(s.chapter || '').toLowerCase()}|${(s.stop || '').toLowerCase()}`)
          );
          for (const ses of scCls.sessions) {
            const sk = `${ses.date}|${(ses.chapter || '').toLowerCase()}|${(ses.stop || '').toLowerCase()}`;
            if (!existingSesKeys.has(sk)) {
              cls.sessions.push({ ...ses, id: ses.id || global.AppStorage.uid('ses') });
              existingSesKeys.add(sk);
            }
          }
        }

        let clsModified = false;
        let clsRatedCount = 0;
        for (const scSt of scCls.students) {
          if (scSt.hasTrackedData) {
            studentsWithRatings++;
            clsRatedCount++;
          }

          const existing = findStudentInLookup(existingMap, scSt.lastName, scSt.firstName);
          if (existing) {
            global.AppSuivi.ensureSuiviFields(existing);
            if (scSt.gender === 'F' || scSt.gender === 'M') {
              existing.gender = scSt.gender;
            }
            if (scSt.bavardages !== null) existing.bavardages = scSt.bavardages;
            if (scSt.implication !== null) existing.implication = scSt.implication;
            if (scSt.participation !== null) existing.participation = scSt.participation;
            if (scSt.suiviSession) {
              if (scSt.suiviSession.participation) existing.suiviSession.participation = scSt.suiviSession.participation;
              if (scSt.suiviSession.implication) existing.suiviSession.implication = scSt.suiviSession.implication;
              if (scSt.suiviSession.comportement) existing.suiviSession.comportement = scSt.suiviSession.comportement;
            }
            if (scSt.termStats && typeof scSt.termStats === 'object') {
              existing.termStats = { ...(existing.termStats || {}), ...scSt.termStats };
            }
            if (scSt.note) {
              const curNote = (existing.extraNote || '').trim();
              if (!curNote) {
                existing.extraNote = scSt.note;
              } else if (!curNote.includes(scSt.note)) {
                existing.extraNote = curNote + ' ' + scSt.note;
              }
            }
            studentsUpdated++;
            clsModified = true;
          } else {
            const created = {
              id: global.AppStorage.uid('st'),
              lastName: scSt.lastName,
              firstName: scSt.firstName,
              gender: scSt.gender,
              average: null,
              bavardages: scSt.bavardages !== null ? scSt.bavardages : 0,
              implication: scSt.implication !== null ? scSt.implication : 1,
              participation: scSt.participation !== null ? scSt.participation : 0,
              suiviSession:
              scSt.suiviSession &&
              (scSt.suiviSession.participation || scSt.suiviSession.implication || scSt.suiviSession.comportement)
                ? {
                    participation: scSt.suiviSession.participation || 2,
                    implication: scSt.suiviSession.implication || 2,
                    comportement: scSt.suiviSession.comportement || 3,
                    absent: false,
                  }
                : global.AppSuivi.createDefaultSession(),
              termStats: scSt.termStats && typeof scSt.termStats === 'object' ? { ...scSt.termStats } : {},
              evolution: 'stable',
              competence: '',
              extraNote: scSt.note || '',
              appreciation: '',
              variantIndex: 0,
              validated: false,
              copied: false,
            };
            cls.students.push(created);
            for (const k of global.AppImporters.studentMatchKeys(created.lastName, created.firstName)) {
              if (!existingMap.has(k)) existingMap.set(k, created);
            }
            studentsAdded++;
            clsModified = true;
          }
        }

        if (clsRatedCount > 0) {
          ratedClassesSummary.push(`${cls.name} (${clsRatedCount})`);
        }

        if (clsModified && autoGen) {
          const usedTracker = new Set();
          cls.students.forEach((st, idx) => {
            if (!st.validated && st.average !== null) {
              st.appreciation = global.AppGenTechno.generateTechnoStudent(
                st,
                cls,
                state.settings,
                idx,
                usedTracker,
                state.styleExamples
              );
              st.copied = false;
              regeneratedCount++;
            }
          });
        }

        syncArchiveFromClass(cls);
      }

      // Retirer la classe vide par défaut si de vraies classes viennent d'être chargées
      if (state.technoClasses.length > 1) {
        state.technoClasses = state.technoClasses.filter((c) => {
          const k = getClassKey(c);
          return touchedKeys.has(k) || (c.students && c.students.length > 0);
        });
      }

      // Sélectionner automatiquement la classe active de Suivi classe si la classe courante est vide ou a été retirée
      const currentActive = getActiveTechnoClass();
      if (!currentActive || !currentActive.students.length) {
        if (preferredActiveClassId && state.technoClasses.some((c) => c.id === preferredActiveClassId)) {
          state.activeTechnoClassId = preferredActiveClassId;
        } else if (state.technoClasses.length > 0) {
          state.activeTechnoClassId = state.technoClasses[0].id;
        }
      }

      persist();
      renderAll();

      const totalClasses = classesMatched + classesCreated;
      const summaryParts = [];
      summaryParts.push(`${totalClasses} classe(s)`);
      if (studentsUpdated) summaryParts.push(`${studentsUpdated} élève(s) mis à jour`);
      if (studentsAdded) summaryParts.push(`${studentsAdded} élève(s) ajouté(s)`);
      summaryParts.push(`${studentsWithRatings} suivi(s) renseigné(s)`);
      if (regeneratedCount) summaryParts.push(`${regeneratedCount} appréciation(s) régénérée(s)`);
      const ratedDetail = ratedClassesSummary.length
        ? ` — Classes renseignées : ${ratedClassesSummary.join(', ')}`
        : '';

      const statusEl = $('techno-suivi-status');
      if (statusEl) {
        statusEl.innerHTML =
          `✓ <strong>Suivi classe</strong> importé (<code>${esc(fileName || 'suivi.json')}</code>) : ` +
          esc(summaryParts.join(' • ') + ratedDetail) +
          (studentsAdded && !studentsUpdated
            ? ' — vous pouvez maintenant importer vos relevés CSV/Excel de notes : vos critères seront conservés.'
            : '.');
      }

      showToast(`✓ Suivi classe importé : ${summaryParts.join(' • ')}`);
    } catch (err) {
      alert('Impossible d’importer cette sauvegarde « Suivi classe » :\n' + (err && err.message ? err.message : err));
    }
  }

  async function handlePPPdfImport(fileOrList) {
    const status = $('pp-import-status');
    const files = Array.isArray(fileOrList) ? fileOrList : fileOrList ? [fileOrList] : [];
    const pdfFiles = files.filter((f) => f && /\.pdf$/i.test(f.name) && !f.name.startsWith('.') && !f.name.startsWith('~$'));
    if (!pdfFiles.length) {
      alert('Aucun fichier PDF trouvé dans la sélection.');
      return;
    }

    status.textContent =
      pdfFiles.length === 1
        ? `Lecture locale de « ${pdfFiles[0].name} » en cours...`
        : `Lecture locale du lot (${pdfFiles.length} bulletins PDF) + suppression des doublons en cours...`;

    // Détection optionnelle de la classe / période depuis le nom de fichier ou dossier parent
    const firstFile = pdfFiles[0];
    const meta = global.AppImporters.parseGradebookFileMeta(firstFile.name, firstFile.webkitRelativePath || '');
    if (meta.classKey && meta.className && /^[3456]/.test(meta.classKey)) {
      state.ppClass.name = meta.className;
      state.ppClass.level = meta.level;
    }
    if (meta.period) {
      state.ppClass.period = meta.period;
    }

    try {
      const res = await global.AppImporters.importPronotePdfFiles(pdfFiles, (current, total, fileName) => {
        status.textContent = `Lecture locale : ${current} / ${total} PDF (${fileName})...`;
      });
      state.ppClass.rawPdfText = (res.rawText || '').slice(0, 60000);

      if (!res.students.length) {
        status.textContent = `${res.fileCount} PDF lu(s) (${res.totalPages} page(s)), mais aucun bloc élève/matière n’a été reconnu automatiquement. Vous pouvez inspecter le texte via « Coller le texte d’un PDF ».`;
        $('paste-pdf-textarea').value = res.rawText;
        $('modal-paste-pdf').classList.add('open');
        return;
      }

      if (
        state.ppClass.students.length > 0 &&
        !confirm(
          `Remplacer les ${state.ppClass.students.length} élèves PP actuels par les ${res.students.length} élèves uniques extraits de ${res.fileCount} PDF` +
            (res.duplicatesRemoved ? ` (${res.duplicatesRemoved} doublon(s) retiré(s))` : '') +
            ' ?'
        )
      ) {
        status.textContent = 'Import annulé.';
        return;
      }

      // Suggestions de mentions + génération immédiate de toutes les appréciations individuelles et de la classe
      const usedTracker = new Set();
      res.students.forEach((s, idx) => {
        if (!s.tone) s.tone = 'auto';
        s.mention = global.AppNLP.suggestMention(s, state.settings.mentionThresholds);
        regeneratePPStudent(s, idx, usedTracker);
      });
      state.ppClass.students = res.students;
      state.ppClass.classAppreciation = global.AppGenPP.generatePPClass(
        state.ppClass,
        state.settings,
        state.ppStyleExamples
      );
      persist();
      renderAll();

      const dupTxt = res.duplicatesRemoved
        ? ` • ${res.duplicatesRemoved} doublon(s) parents supprimé(s)`
        : '';
      const errTxt = res.errors.length ? ` • ${res.errors.length} erreur(s)` : '';
      status.textContent = `✓ ${res.students.length} élève(s) unique(s) extrait(s) depuis ${res.fileCount} PDF (${res.totalPages} p.)${dupTxt}${errTxt} — toutes les appréciations générées !`;
      showToast(
        `${res.students.length} élève(s) importé(s)` +
          (res.duplicatesRemoved ? ` (${res.duplicatesRemoved} doublon(s) supprimé(s))` : '') +
          ' et toutes les appréciations générées !'
      );
    } catch (err) {
      status.textContent = 'Erreur de lecture PDF : ' + err.message;
      alert('Impossible de lire ces PDF : ' + err.message);
    }
  }

  // Initialisation au chargement du DOM
  document.addEventListener('DOMContentLoaded', () => {
    state = global.AppStorage.loadState();
    bindEvents();
    renderAll();
  });
})(window);
