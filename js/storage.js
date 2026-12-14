/**
 * storage.js — Gestion 100 % locale des données (mémoire + localStorage optionnel + fichier JSON local).
 * Aucune transmission réseau. Effacement complet RGPD en un clic.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'appreciations_college_pronote_v1';

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function createDefaultTechnoClass(name, level, period, classKey) {
    return {
      id: uid('cls'),
      name: name || '5ème A',
      classKey: classKey || '',
      level: level || '5e',
      period: period || 'Trimestre 1',
      students: [],
      sessions: [],
      classAppreciation: '',
      classVariantIndex: 0,
      classOptions: {
        ambiance: 'auto',
        extraNote: '',
      },
    };
  }

  function normalizeUnifiedClasses(classes) {
    if (!Array.isArray(classes)) return [];
    return classes.map((cls) => ({
      ...cls,
      sessions: Array.isArray(cls.sessions) ? cls.sessions : [],
      students: Array.isArray(cls.students)
        ? cls.students.map((st) => {
            const rawS = st.suiviSession && typeof st.suiviSession === 'object' ? st.suiviSession : null;
            const p = Number(rawS && rawS.participation) || 0;
            const imp = Number(rawS && rawS.implication) || 0;
            const comp = Number(rawS && rawS.comportement) || 0;
            const absent = Boolean(rawS && rawS.absent);
            const normalizedSession = absent
              ? { participation: 0, implication: 0, comportement: 0, absent: true }
              : {
                  participation: p || 2,
                  implication: imp || 2,
                  comportement: comp || 3,
                  absent: false,
                };
            return {
              ...st,
              participation: Number(st.participation) || 0,
              suiviSession: normalizedSession,
              termStats: st.termStats && typeof st.termStats === 'object' ? st.termStats : {},
            };
          })
        : [],
    }));
  }

  function createDefaultState() {
    const firstClass = createDefaultTechnoClass('5ème A', '5e', 'Trimestre 1');
    return {
      version: 1,
      settings: {
        tone: 'equilibre', // 'bienveillant' | 'equilibre' | 'encourageant' | 'exigeant'
        addressStyle: 'mixte', // 'mixte' | 'prenom' | 'impersonnel' | 'vouvoiement' | 'tutoiement'
        period: 'Trimestre 1',
        limits: {
          technoEleve: 400,
          technoClasse: 500,
          ppEleve: 450,
          ppClasse: 600,
        },
        mentionThresholds: {
          felicitations: 16,
          compliments: 14,
          encouragements: 12,
        },
        autoSaveLocal: true,
      },
      technoClasses: [firstClass],
      activeTechnoClassId: firstClass.id,
      termArchives: {}, // { [classKey]: { className, level, terms: { "1": { fileName, students }, "2": ..., "3": ... } } }
      styleExamples: {
        matiere: 'TECHNOLOGIE',
        updatedAt: null,
        enabled: true,
        source: 'none', // 'none' | 'auto' | 'import'
        dismissedPreloadVersion: null,
        items: [],
        classExamples: [],
      },
      ppStyleExamples: {
        updatedAt: null,
        enabled: true,
        source: 'none', // 'none' | 'auto' | 'import'
        dismissedPreloadVersion: null,
        items: [],
        classExamples: [],
      },
      ppClass: {
        name: '5ème A',
        level: '5e',
        period: 'Trimestre 1',
        rawPdfText: '',
        students: [],
        classSubjectSyntheses: [], // [{ id, name, average, teacher, comment }]
        councilReport: '',
        classAppreciation: '',
        classVariantIndex: 0,
        classOptions: {
          extraNote: '',
        },
      },
    };
  }

  function applyPreloadedStyleExamples(state) {
    // 1. Base Technologie
    const pre = global.PRELOADED_STYLE_EXAMPLES;
    if (pre && typeof pre === 'object') {
      try {
        const parsed = parseStyleExamplesData(pre, 'auto');
        const current = state.styleExamples || {};
        const preVersion = parsed.updatedAt || '';
        if (!current.dismissedPreloadVersion || current.dismissedPreloadVersion !== preVersion) {
          const hasItems = Array.isArray(current.items) && current.items.length > 0;
          const isNewerAuto = preVersion && preVersion !== current.updatedAt;
          if (!hasItems || (current.source !== 'import' && isNewerAuto)) {
            state.styleExamples = {
              ...parsed,
              enabled: current.enabled !== undefined ? current.enabled : true,
              dismissedPreloadVersion: null,
              classExamples: Array.isArray(current.classExamples) ? current.classExamples : [],
            };
          }
        }
      } catch (_) {
        // ignore
      }
    }

    // 2. Base Professeur Principal (Appréciations Générales)
    const prePP = global.PRELOADED_PP_STYLE_EXAMPLES;
    if (prePP && typeof prePP === 'object') {
      try {
        const parsedPP = parsePPStyleExamplesData(prePP, 'auto');
        const currentPP = state.ppStyleExamples || {};
        const prePPVersion = parsedPP.updatedAt || '';
        if (!currentPP.dismissedPreloadVersion || currentPP.dismissedPreloadVersion !== prePPVersion) {
          const hasItems = Array.isArray(currentPP.items) && currentPP.items.length > 0;
          const isNewerAuto = prePPVersion && prePPVersion !== currentPP.updatedAt;
          if (!hasItems || (currentPP.source !== 'import' && isNewerAuto)) {
            state.ppStyleExamples = {
              ...parsedPP,
              enabled: currentPP.enabled !== undefined ? currentPP.enabled : true,
              dismissedPreloadVersion: null,
              classExamples: Array.isArray(currentPP.classExamples) ? currentPP.classExamples : [],
            };
          }
        }
      } catch (_) {
        // ignore
      }
    }

    return state;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return applyPreloadedStyleExamples(createDefaultState());
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      const merged = {
        ...def,
        ...parsed,
        settings: {
          ...def.settings,
          ...(parsed.settings || {}),
          limits: { ...def.settings.limits, ...((parsed.settings && parsed.settings.limits) || {}) },
          mentionThresholds: {
            ...def.settings.mentionThresholds,
            ...((parsed.settings && parsed.settings.mentionThresholds) || {}),
          },
        },
        ppClass: {
          ...def.ppClass,
          ...(parsed.ppClass || {}),
          classSubjectSyntheses: Array.isArray(parsed.ppClass && parsed.ppClass.classSubjectSyntheses)
            ? parsed.ppClass.classSubjectSyntheses
            : [],
          classOptions: { ...def.ppClass.classOptions, ...((parsed.ppClass && parsed.ppClass.classOptions) || {}) },
        },
        termArchives: parsed.termArchives && typeof parsed.termArchives === 'object' ? parsed.termArchives : {},
        styleExamples:
          parsed.styleExamples && typeof parsed.styleExamples === 'object'
            ? {
                ...def.styleExamples,
                ...parsed.styleExamples,
                items: Array.isArray(parsed.styleExamples.items) ? parsed.styleExamples.items : [],
                classExamples: Array.isArray(parsed.styleExamples.classExamples) ? parsed.styleExamples.classExamples : [],
              }
            : def.styleExamples,
        ppStyleExamples:
          parsed.ppStyleExamples && typeof parsed.ppStyleExamples === 'object'
            ? {
                ...def.ppStyleExamples,
                ...parsed.ppStyleExamples,
                items: Array.isArray(parsed.ppStyleExamples.items) ? parsed.ppStyleExamples.items : [],
                classExamples: Array.isArray(parsed.ppStyleExamples.classExamples) ? parsed.ppStyleExamples.classExamples : [],
              }
            : def.ppStyleExamples,
      };
      merged.technoClasses = normalizeUnifiedClasses(merged.technoClasses);
      if (!merged.technoClasses.length) {
        merged.technoClasses = def.technoClasses;
      }
      if (!merged.technoClasses.some((c) => c.id === merged.activeTechnoClassId)) {
        merged.activeTechnoClassId = merged.technoClasses[0].id;
      }
      return applyPreloadedStyleExamples(merged);
    } catch (_) {
      return applyPreloadedStyleExamples(createDefaultState());
    }
  }

  function saveState(state) {
    try {
      if (state.settings && state.settings.autoSaveLocal === false) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Quota localStorage dépassé ou navigation privée : on continue en mémoire vive
    }
  }

  function wipeAllLocalData() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      // ignore
    }
    return createDefaultState();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
  }

  // --- Fichier local lié (File System Access API, 100 % local, Edge/Chrome) ---
  let linkedFileHandle = null;
  let linkedFileName = '';
  let linkedWriteTimer = null;

  function supportsFileLink() {
    return (
      typeof global.showSaveFilePicker === 'function' &&
      typeof global.showOpenFilePicker === 'function'
    );
  }

  function getLinkedFileName() {
    return linkedFileName;
  }

  function unlinkBackupFile() {
    linkedFileHandle = null;
    linkedFileName = '';
    if (linkedWriteTimer) {
      clearTimeout(linkedWriteTimer);
      linkedWriteTimer = null;
    }
  }

  async function writeLinkedBackupFile(state) {
    if (!linkedFileHandle) return false;
    const writable = await linkedFileHandle.createWritable();
    await writable.write(JSON.stringify(state, null, 2));
    await writable.close();
    return true;
  }

  function scheduleLinkedBackupWrite(state, onStatus) {
    if (!linkedFileHandle) return;
    if (linkedWriteTimer) clearTimeout(linkedWriteTimer);
    if (typeof onStatus === 'function') onStatus('saving', linkedFileName);
    linkedWriteTimer = setTimeout(async () => {
      linkedWriteTimer = null;
      try {
        await writeLinkedBackupFile(state);
        if (typeof onStatus === 'function') onStatus('saved', linkedFileName);
      } catch (err) {
        if (typeof onStatus === 'function') onStatus('error', err && err.message ? err.message : 'Erreur d’écriture');
      }
    }, 800);
  }

  async function linkNewBackupFile(state) {
    if (!supportsFileLink()) {
      throw new Error('Votre navigateur ne supporte pas la liaison directe de fichier (utilisez Edge ou Chrome, ou cliquez sur « Sauvegarder »).');
    }
    const handle = await global.showSaveFilePicker({
      suggestedName: 'suivi-et-appreciations.json',
      types: [{ description: 'Sauvegarde JSON locale', accept: { 'application/json': ['.json'] } }],
    });
    linkedFileHandle = handle;
    linkedFileName = handle.name || 'suivi-et-appreciations.json';
    await writeLinkedBackupFile(state);
    return linkedFileName;
  }

  async function linkExistingBackupFile() {
    if (!supportsFileLink()) {
      throw new Error('Votre navigateur ne supporte pas la liaison directe de fichier (utilisez Edge ou Chrome, ou cliquez sur « Ouvrir »).');
    }
    const handles = await global.showOpenFilePicker({
      multiple: false,
      types: [{ description: 'Sauvegarde JSON locale', accept: { 'application/json': ['.json'] } }],
    });
    const handle = handles && handles[0];
    if (!handle) return null;
    const file = await handle.getFile();
    const text = await file.text();
    linkedFileHandle = handle;
    linkedFileName = handle.name || file.name || 'suivi-et-appreciations.json';
    return { name: linkedFileName, text };
  }

  function exportSessionJson(state) {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, 'suivi-et-appreciations.json');
  }

  function parseSessionJson(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || (!parsed.technoClasses && !parsed.ppClass)) {
      throw new Error('Fichier de session JSON non reconnu.');
    }
    const def = createDefaultState();
    const merged = {
      ...def,
      ...parsed,
      settings: {
        ...def.settings,
        ...(parsed.settings || {}),
        limits: { ...def.settings.limits, ...((parsed.settings && parsed.settings.limits) || {}) },
        mentionThresholds: {
          ...def.settings.mentionThresholds,
          ...((parsed.settings && parsed.settings.mentionThresholds) || {}),
        },
      },
      ppClass: {
        ...def.ppClass,
        ...(parsed.ppClass || {}),
        classSubjectSyntheses: Array.isArray(parsed.ppClass && parsed.ppClass.classSubjectSyntheses)
          ? parsed.ppClass.classSubjectSyntheses
          : [],
        classOptions: { ...def.ppClass.classOptions, ...((parsed.ppClass && parsed.ppClass.classOptions) || {}) },
      },
      termArchives: parsed.termArchives && typeof parsed.termArchives === 'object' ? parsed.termArchives : {},
      styleExamples:
        parsed.styleExamples && typeof parsed.styleExamples === 'object'
          ? {
              ...def.styleExamples,
              ...parsed.styleExamples,
              items: Array.isArray(parsed.styleExamples.items) ? parsed.styleExamples.items : [],
              classExamples: Array.isArray(parsed.styleExamples.classExamples) ? parsed.styleExamples.classExamples : [],
            }
          : def.styleExamples,
      ppStyleExamples:
        parsed.ppStyleExamples && typeof parsed.ppStyleExamples === 'object'
          ? {
              ...def.ppStyleExamples,
              ...parsed.ppStyleExamples,
              items: Array.isArray(parsed.ppStyleExamples.items) ? parsed.ppStyleExamples.items : [],
              classExamples: Array.isArray(parsed.ppStyleExamples.classExamples) ? parsed.ppStyleExamples.classExamples : [],
            }
          : def.ppStyleExamples,
    };
    merged.technoClasses = normalizeUnifiedClasses(merged.technoClasses);
    if (!merged.technoClasses.length) merged.technoClasses = def.technoClasses;
    return merged;
  }

  function parseStyleExamplesData(parsed, source) {
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.exemples)
        ? parsed.exemples
        : parsed && Array.isArray(parsed.items)
          ? parsed.items
          : null;
    if (!rawList) {
      throw new Error(
        'Fichier JSON non reconnu. Sélectionnez un fichier base_apprentissage_technologie.json généré par l’anonymiseur.'
      );
    }
    const items = [];
    for (const row of rawList) {
      if (!row || typeof row !== 'object') continue;
      const appr = String(row.appreciation || '').trim();
      if (!appr) continue;
      let avg = null;
      if (typeof row.moyenne_eleve === 'number' && !Number.isNaN(row.moyenne_eleve)) {
        avg = row.moyenne_eleve;
      } else if (typeof row.moyenne_eleve_affichage === 'string') {
        const m = row.moyenne_eleve_affichage.match(/(\d{1,2})[,.](\d{1,2})/);
        if (m) avg = parseFloat(`${m[1]}.${m[2]}`);
      }
      items.push({
        id: String(row.id || ''),
        trimestre: String(row.trimestre || ''),
        moyenne_eleve: avg,
        moyenne_classe: String(row.moyenne_classe || ''),
        tranche: String(row.tranche || ''),
        appreciation: appr,
        appreciation_modele: String(row.appreciation_modele || appr).trim(),
      });
    }
    if (!items.length) {
      throw new Error('Aucun exemple d’appréciation exploitable trouvé dans ce fichier JSON.');
    }
    return {
      matiere: String((parsed && parsed.matiere) || 'TECHNOLOGIE'),
      updatedAt: (parsed && parsed.derniere_mise_a_jour) || new Date().toISOString().slice(0, 10),
      enabled: true,
      source: source || 'import',
      dismissedPreloadVersion: null,
      items,
    };
  }

  function parseStyleExamplesJson(text) {
    return parseStyleExamplesData(JSON.parse(text), 'import');
  }

  function parsePPStyleExamplesData(parsed, source) {
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.exemples)
        ? parsed.exemples
        : parsed && Array.isArray(parsed.items)
          ? parsed.items
          : null;
    if (!rawList) {
      throw new Error(
        'Fichier JSON PP non reconnu. Sélectionnez base_apprentissage_pp_general.json généré par l’atelier Bulletins PDF.'
      );
    }
    const items = [];
    for (const row of rawList) {
      if (!row || typeof row !== 'object') continue;
      const appr = String(row.appreciation_generale || row.appreciation || '').trim();
      if (!appr) continue;
      let avg = null;
      if (typeof row.moyenne_generale === 'number' && !Number.isNaN(row.moyenne_generale)) {
        avg = row.moyenne_generale;
      } else if (typeof row.moyenne_generale_affichage === 'string') {
        const m = row.moyenne_generale_affichage.match(/(\d{1,2})[,.](\d{1,2})/);
        if (m) avg = parseFloat(`${m[1]}.${m[2]}`);
      }
      items.push({
        id: String(row.id || ''),
        trimestre: String(row.trimestre || ''),
        moyenne_generale: avg,
        moyenne_classe: String(row.moyenne_classe || ''),
        tranche: String(row.tranche || ''),
        mention: String(row.mention || ''),
        themes_dominants: Array.isArray(row.themes_dominants) ? row.themes_dominants.map(String) : [],
        appreciation_generale: appr,
        appreciation_modele: String(row.appreciation_modele || appr).trim(),
      });
    }
    if (!items.length) {
      throw new Error('Aucune appréciation générale exploitable trouvée dans ce fichier JSON.');
    }
    return {
      updatedAt: (parsed && parsed.derniere_mise_a_jour) || new Date().toISOString().slice(0, 10),
      enabled: true,
      source: source || 'import',
      dismissedPreloadVersion: null,
      items,
      classExamples: Array.isArray(parsed && parsed.classExamples) ? parsed.classExamples : [],
    };
  }

  function parsePPStyleExamplesJson(text) {
    return parsePPStyleExamplesData(JSON.parse(text), 'import');
  }

  global.AppStorage = {
    uid,
    createDefaultTechnoClass,
    normalizeUnifiedClasses,
    createDefaultState,
    loadState,
    saveState,
    wipeAllLocalData,
    downloadBlob,
    supportsFileLink,
    getLinkedFileName,
    unlinkBackupFile,
    linkNewBackupFile,
    linkExistingBackupFile,
    writeLinkedBackupFile,
    scheduleLinkedBackupWrite,
    exportSessionJson,
    parseSessionJson,
    parseStyleExamplesJson,
    parsePPStyleExamplesJson,
  };
})(window);
