/**
 * suivi-classe.js — Module unifié « Suivi de séance, Cahier de bord & Bilan trimestriel ».
 * 100 % local, partagé directement avec state.technoClasses (zéro export/import manuel entre applis).
 */
(function (global) {
  'use strict';

  const VALID_TERMS = ['T1', 'T2', 'T3'];

  function getTodayISO(date) {
    const d = date instanceof Date ? date : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateFR(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function sanitizeTerm(periodOrTerm) {
    const s = String(periodOrTerm || '').trim().toUpperCase();
    if (s === 'T3' || s.includes('3')) return 'T3';
    if (s === 'T2' || s.includes('2')) return 'T2';
    return 'T1';
  }

  function sanitizeLevel(val) {
    const n = Number(val);
    return n === 1 || n === 2 || n === 3 ? n : 0;
  }

  function createEmptyCounts() {
    return { c1: 0, c2: 0, c3: 0 };
  }

  function sanitizeCounts(raw) {
    if (!raw || typeof raw !== 'object') return createEmptyCounts();
    return {
      c1: Math.max(0, Math.floor(Number(raw.c1) || 0)),
      c2: Math.max(0, Math.floor(Number(raw.c2) || 0)),
      c3: Math.max(0, Math.floor(Number(raw.c3) || 0)),
    };
  }

  function createDefaultSession() {
    return { participation: 2, implication: 2, comportement: 3, absent: false };
  }

  function ensureSuiviFields(student) {
    if (!student || typeof student !== 'object') return student;
    if (!student.suiviSession || typeof student.suiviSession !== 'object') {
      student.suiviSession = createDefaultSession();
    } else {
      const p = sanitizeLevel(student.suiviSession.participation);
      const imp = sanitizeLevel(student.suiviSession.implication);
      const comp = sanitizeLevel(student.suiviSession.comportement);
      const absent = Boolean(student.suiviSession.absent);
      if (!absent && p === 0 && imp === 0 && comp === 0) {
        student.suiviSession = createDefaultSession();
      } else {
        student.suiviSession.participation = p;
        student.suiviSession.implication = imp;
        student.suiviSession.comportement = comp;
        student.suiviSession.absent = absent;
      }
    }
    if (!student.termStats || typeof student.termStats !== 'object') {
      student.termStats = {};
    }
    return student;
  }

  function isSessionAbsent(student) {
    ensureSuiviFields(student);
    const s = student.suiviSession;
    return Boolean(s.absent || (s.participation === 0 && s.implication === 0 && s.comportement === 0));
  }

  function isSessionModified(student) {
    ensureSuiviFields(student);
    const s = student.suiviSession;
    return Boolean(s.absent || s.participation !== 2 || s.implication !== 2 || s.comportement !== 3);
  }

  function ensureClassSessions(cls) {
    if (!cls || typeof cls !== 'object') return cls;
    if (!Array.isArray(cls.sessions)) cls.sessions = [];
    return cls;
  }

  /**
   * Calcule la synthèse trimestrielle d'un élève (même formule que Suivi classe)
   * et fournit directement les valeurs cibles pour le générateur d'appréciations Technologie.
   */
  function computeStudentTermSummary(student, term, includeCurrentSession) {
    ensureSuiviFields(student);
    const cleanTerm = sanitizeTerm(term);
    const saved = student.termStats && student.termStats[cleanTerm];

    const counts = {
      participation: sanitizeCounts(saved && saved.participation),
      implication: sanitizeCounts(saved && saved.implication),
      comportement: sanitizeCounts(saved && saved.comportement),
    };
    let sessionsCount = Math.max(0, Math.floor(Number(saved && saved.sessionsCount) || 0));

    if (includeCurrentSession) {
      const p = sanitizeLevel(student.suiviSession.participation);
      const imp = sanitizeLevel(student.suiviSession.implication);
      const comp = sanitizeLevel(student.suiviSession.comportement);
      if (p > 0 || imp > 0 || comp > 0) {
        if (p > 0) counts.participation['c' + p] += 1;
        if (imp > 0) counts.implication['c' + imp] += 1;
        if (comp > 0) counts.comportement['c' + comp] += 1;
        sessionsCount += 1;
      }
    }

    function evaluateCriterion(c, spec) {
      const total = c.c1 + c.c2 + c.c3;
      if (total === 0) {
        return { total: 0, avg: null, level: 0, label: '', bulletinVal: null, ...c };
      }
      const avg = (1 * c.c1 + 2 * c.c2 + 3 * c.c3) / total;
      const alertRatio = c.c1 / total;
      let level;
      if (avg <= 1.65 || alertRatio >= 0.4) {
        level = 1;
      } else if (avg <= 2.45) {
        level = 2;
      } else {
        level = 3;
      }
      return {
        total,
        avg: Math.round(avg * 100) / 100,
        level,
        label: spec[level].label,
        bulletinVal: spec[level].bulletinVal,
        ...c,
      };
    }

    const bavardages = evaluateCriterion(counts.comportement, {
      1: { label: '⚠️ Trop', bulletinVal: 2 },
      2: { label: 'Occasionnels', bulletinVal: 1 },
      3: { label: 'Aucun', bulletinVal: 0 },
    });

    const implication = evaluateCriterion(counts.implication, {
      1: { label: '⚠️ Trop peu', bulletinVal: 0 },
      2: { label: 'Correcte', bulletinVal: 1 },
      3: { label: 'Très bonne', bulletinVal: 2 },
    });

    const participation = evaluateCriterion(counts.participation, {
      1: { label: '⚠️ Insuffisante', bulletinVal: 1 },
      2: { label: 'Normale', bulletinVal: 2 },
      3: { label: '★ Active', bulletinVal: 3 },
    });

    return {
      term: cleanTerm,
      sessionsCount,
      bavardages,
      implication,
      participation,
      hasData: bavardages.total > 0 || implication.total > 0 || participation.total > 0,
    };
  }

  /**
   * Applique une synthèse trimestrielle aux indicateurs du bulletin de l'élève.
   */
  function applySummaryToStudent(student, summary) {
    if (!student || !summary || !summary.hasData) return false;
    let changed = false;
    if (summary.bavardages.bulletinVal !== null) {
      student.bavardages = summary.bavardages.bulletinVal;
      changed = true;
    }
    if (summary.implication.bulletinVal !== null) {
      student.implication = summary.implication.bulletinVal;
      changed = true;
    }
    if (summary.participation.bulletinVal !== null) {
      student.participation = summary.participation.bulletinVal;
      changed = true;
    }
    return changed;
  }

  /**
   * Archive les pastilles de la séance en cours dans le bilan du trimestre (T1/T2/T3),
   * met à jour automatiquement les indicateurs Bulletins de chaque élève concerné,
   * puis remet les pastilles de la séance à zéro pour le cours suivant.
   */
  function archiveClassSession(cls, term) {
    if (!cls || !Array.isArray(cls.students)) return { archivedStudents: 0 };
    const cleanTerm = sanitizeTerm(term);
    let archivedStudents = 0;

    for (const st of cls.students) {
      ensureSuiviFields(st);
      const p = sanitizeLevel(st.suiviSession.participation);
      const imp = sanitizeLevel(st.suiviSession.implication);
      const comp = sanitizeLevel(st.suiviSession.comportement);
      const isAbs = isSessionAbsent(st);

      if (!isAbs && (p > 0 || imp > 0 || comp > 0)) {
        if (!st.termStats[cleanTerm]) {
          st.termStats[cleanTerm] = {
            sessionsCount: 0,
            participation: createEmptyCounts(),
            implication: createEmptyCounts(),
            comportement: createEmptyCounts(),
          };
        }
        const entry = st.termStats[cleanTerm];
        entry.participation = sanitizeCounts(entry.participation);
        entry.implication = sanitizeCounts(entry.implication);
        entry.comportement = sanitizeCounts(entry.comportement);
        entry.sessionsCount = Math.max(0, Math.floor(Number(entry.sessionsCount) || 0)) + 1;

        if (p > 0) entry.participation['c' + p] += 1;
        if (imp > 0) entry.implication['c' + imp] += 1;
        if (comp > 0) entry.comportement['c' + comp] += 1;

        // Mettre à jour immédiatement les indicateurs de l'onglet Appréciations
        const summary = computeStudentTermSummary(st, cleanTerm, false);
        applySummaryToStudent(st, summary);
        archivedStudents++;
      }

      // Réinitialisation sur les valeurs par défaut (Normale / Normale / Absent) pour la séance suivante
      st.suiviSession = createDefaultSession();
    }

    return { archivedStudents };
  }

  function resetClassSessionDots(cls) {
    if (!cls || !Array.isArray(cls.students)) return 0;
    let count = 0;
    for (const st of cls.students) {
      ensureSuiviFields(st);
      if (isSessionModified(st)) {
        st.suiviSession = createDefaultSession();
        count++;
      }
    }
    return count;
  }

  function applyTermToClassBulletins(cls, term, includeCurrentSession) {
    if (!cls || !Array.isArray(cls.students)) return { updatedCount: 0 };
    const cleanTerm = sanitizeTerm(term);
    let updatedCount = 0;
    for (const st of cls.students) {
      const summary = computeStudentTermSummary(st, cleanTerm, Boolean(includeCurrentSession));
      if (applySummaryToStudent(st, summary)) {
        updatedCount++;
      }
    }
    return { updatedCount };
  }

  function resetClassTermStats(cls, term) {
    if (!cls || !Array.isArray(cls.students)) return 0;
    const cleanTerm = sanitizeTerm(term);
    let cleared = 0;
    for (const st of cls.students) {
      ensureSuiviFields(st);
      if (st.termStats && st.termStats[cleanTerm]) {
        delete st.termStats[cleanTerm];
        cleared++;
      }
    }
    return cleared;
  }

  function countEvaluatedInSession(cls) {
    if (!cls || !Array.isArray(cls.students)) return 0;
    let n = 0;
    for (const st of cls.students) {
      if (!isSessionAbsent(st)) n++;
    }
    return n;
  }

  function countModifiedInSession(cls) {
    if (!cls || !Array.isArray(cls.students)) return 0;
    let n = 0;
    for (const st of cls.students) {
      if (isSessionModified(st)) n++;
    }
    return n;
  }

  // --- CAHIER DE BORD & SÉQUENCES ---

  function getSortedSessionsDesc(sessions) {
    if (!Array.isArray(sessions)) return [];
    return sessions
      .map((session, index) => ({ session, index }))
      .sort((a, b) => {
        if (a.session.date !== b.session.date) {
          return a.session.date < b.session.date ? 1 : -1;
        }
        return b.index - a.index;
      })
      .map((item) => item.session);
  }

  function getLoggedSessionsDesc(sessions) {
    return getSortedSessionsDesc(sessions).filter((s) => String(s.stop || '').trim().length > 0);
  }

  function getClassSequences(cls) {
    ensureClassSessions(cls);
    const map = new Map();
    for (const sess of cls.sessions) {
      const ch = String(sess.chapter || '').trim();
      if (!ch) continue;
      const key = ch.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: ch, loggedCount: 0, plannedCount: 0 });
      }
      const entry = map.get(key);
      if (String(sess.stop || '').trim().length > 0) entry.loggedCount += 1;
      else entry.plannedCount += 1;
    }
    return Array.from(map.values());
  }

  function getClassChapters(cls) {
    ensureClassSessions(cls);
    const seen = new Set();
    const chapters = [];
    for (const sess of [...getLoggedSessionsDesc(cls.sessions), ...cls.sessions]) {
      const ch = String(sess.chapter || '').trim();
      if (ch && !seen.has(ch.toLowerCase())) {
        seen.add(ch.toLowerCase());
        chapters.push(ch);
      }
    }
    return chapters;
  }

  function compareClassNamesCollege(nameA, nameB) {
    const rankOf = (name) => {
      const m = String(name || '').trim().match(/^([6543])(?:\D|$)/);
      if (!m) return 99;
      return { 6: 1, 5: 2, 4: 3, 3: 4 }[m[1]] || 99;
    };
    const rA = rankOf(nameA);
    const rB = rankOf(nameB);
    if (rA !== rB) return rA - rB;
    return String(nameA || '').localeCompare(String(nameB || ''), 'fr', { numeric: true, sensitivity: 'base' });
  }

  function duplicateClassStructure(sourceCls, newName, keepDetails, period) {
    ensureClassSessions(sourceCls);
    const info = global.AppImporters.normalizeClassInfo(newName);
    const newCls = global.AppStorage.createDefaultTechnoClass(
      info.className || newName.trim(),
      info.level || sourceCls.level || '5e',
      period || sourceCls.period || 'Trimestre 1',
      info.classKey || ''
    );
    const today = getTodayISO();
    if (keepDetails) {
      newCls.sessions = sourceCls.sessions.map((s) => ({
        id: global.AppStorage.uid('ses'),
        date: s.date || today,
        chapter: s.chapter || '',
        stop: s.stop || '',
        homework: s.homework || '',
      }));
    } else {
      const chapters = getClassChapters(sourceCls);
      newCls.sessions = chapters.map((ch) => ({
        id: global.AppStorage.uid('ses'),
        date: today,
        chapter: ch,
        stop: '',
        homework: '',
      }));
    }
    return newCls;
  }

  global.AppSuivi = {
    VALID_TERMS,
    getTodayISO,
    formatDateFR,
    sanitizeTerm,
    sanitizeLevel,
    createDefaultSession,
    ensureSuiviFields,
    isSessionAbsent,
    isSessionModified,
    ensureClassSessions,
    computeStudentTermSummary,
    applySummaryToStudent,
    archiveClassSession,
    resetClassSessionDots,
    applyTermToClassBulletins,
    resetClassTermStats,
    countEvaluatedInSession,
    countModifiedInSession,
    getSortedSessionsDesc,
    getLoggedSessionsDesc,
    getClassSequences,
    getClassChapters,
    compareClassNamesCollege,
    duplicateClassStructure,
  };
})(window);
