/**
 * importers.js — Importateurs dédiés Pronote (CSV, Excel .xlsx et PDF de pré-bulletins / bulletins).
 * 100 % local : aucune donnée ne quitte le navigateur.
 */
(function (global) {
  'use strict';

  // Prénoms fréquents pour pré-remplir le genre (toujours modifiable en 1 clic dans l'interface)
  const COMMON_FEMALE_NAMES = new Set([
    'emma', 'jade', 'louise', 'alice', 'chloe', 'lina', 'rose', 'anna', 'mila', 'mia', 'ambre',
    'julia', 'lea', 'manon', 'camille', 'sarah', 'ines', 'zoe', 'eva', 'clara', 'lola', 'maelys',
    'lou', 'romane', 'agathe', 'juliette', 'jeanne', 'charlotte', 'elena', 'lucie', 'ninon',
    'margaux', 'clemence', 'pauline', 'mathilde', 'marie', 'laura', 'lisa', 'oceane', 'anaelle',
    'alicia', 'elise', 'celia', 'sara', 'yasmine', 'nour', 'sofia', 'amelie', 'justine', 'noemie',
    'lilou', 'capucine', 'apollinaire', 'eleonore', 'garance', 'victoire', 'heloise', 'iris',
    'albane', 'lyna', 'maya', 'adele', 'melissa', 'claire', 'morgane', 'elisa', 'lise', 'salome',
    'celine', 'aurelie', 'sophie', 'emilie', 'audrey', 'fanny', 'margot', 'solene', 'tessa',
    'celeste', 'giulia', 'liv', 'alma', 'charlie', 'marion', 'louna', 'maelle', 'elsa', 'hana',
    'aya', 'assia', 'khadija', 'fatima', 'amina', 'meriem', 'salma', 'syrine', 'lina', 'nina',
    'valentina', 'victoria', 'olivia', 'sophia', 'chloé', 'léa', 'inès', 'zoé', 'maëlys', 'élise',
    'clémence', 'noémie', 'amélie', 'océane', 'anaëlle', 'célia', 'héloïse', 'adèle', 'mélissa',
    'salomé', 'maëlle', 'céleste', 'éloïse', 'léna', 'lena', 'anaïs', 'anais', 'loïs', 'thaïs', 'thais',
  ]);

  const COMMON_MALE_NAMES = new Set([
    'gabriel', 'leo', 'raphael', 'arthur', 'louis', 'lucas', 'adam', 'jules', 'hugo', 'mael',
    'liam', 'noah', 'paul', 'ethan', 'tiago', 'gabrielle', 'sacha', 'nathan', 'aaron', 'tom',
    'theo', 'enzo', 'mathis', 'nolan', 'timothee', 'maxime', 'antoine', 'clement', 'baptiste',
    'alexandre', 'romain', 'nicolas', 'julien', 'thomas', 'valentin', 'matteo', 'mateo', 'yanis',
    'rayan', 'mohamed', 'adam', 'amir', 'ilyes', 'imran', 'ayoub', 'mehdi', 'karim', 'sofiane',
    'victor', 'martin', 'oscar', 'leon', 'gaspard', 'marius', 'augustin', 'eliott', 'robin',
    'axel', 'evan', 'noa', 'samuel', 'benjamin', 'simon', 'adrien', 'quentin', 'florian', 'dylan',
    'kevin', 'pierre', 'jean', 'charles', 'henri', 'edouard', 'bastien', 'dorian', 'kylian',
    'killian', 'loan', 'lohan', 'malo', 'nino', 'owen', 'tristan', 'corentin', 'remy', 'remi',
    'léo', 'raphaël', 'maël', 'théo', 'clément', 'timothée', 'mattéo', 'matéo', 'léon', 'rémi',
    'rémy', 'noé', 'noe', 'esteban', 'titouan', 'youssef', 'bilal', 'hamza', 'nael', 'naël',
    'elias', 'isaac', 'joseph', 'david', 'daniel', 'michel', 'marc', 'vincent', 'damien', 'gael',
    'gaël', 'loic', 'loïc', 'yann', 'allan', 'alan', 'brice', 'cedric', 'cédric', 'fabien',
  ]);

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function guessGender(firstName) {
    const clean = normalizeText(firstName).split(/[\s-]+/)[0];
    if (!clean) return 'N';
    if (COMMON_FEMALE_NAMES.has(clean)) return 'F';
    if (COMMON_MALE_NAMES.has(clean)) return 'M';
    if (clean.endsWith('ine') || clean.endsWith('elle') || clean.endsWith('ette') || clean.endsWith('ie')) {
      return 'F';
    }
    return 'N';
  }

  function parseFrenchNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    const s = String(val || '')
      .trim()
      .replace(/\s+/g, '')
      .replace(/\/20$/i, '')
      .replace(',', '.');
    if (!s || /^(abs\.?|absent[e]?|disp\.?|dispens[eé]e?|n\.?not\.?|nonnot[eé]e?|nonevalu[eé]e?|n\.?e\.?|ne|nn|n\.?r\.?|inap\.?|-|—|nc|na)$/i.test(s)) return null;
    const n = parseFloat(s);
    if (!Number.isFinite(n) || n < 0 || n > 20.5) return null;
    return Math.round(n * 100) / 100;
  }

  /**
   * Sépare une cellule combinée Pronote ("MARTIN Lucas", "DE LA TOUR Marie-Claire")
   */
  function splitPronoteFullName(full) {
    const clean = String(full || '').replace(/\s+/g, ' ').trim();
    if (!clean) return { lastName: '', firstName: '' };
    // Cas "DUPONT, Lucas"
    if (clean.includes(',')) {
      const [ln, fn] = clean.split(',').map((s) => s.trim());
      return { lastName: ln.toUpperCase(), firstName: fn };
    }
    const parts = clean.split(' ');
    if (parts.length === 1) return { lastName: parts[0].toUpperCase(), firstName: '' };

    // Dans Pronote, le NOM est généralement en MAJUSCULES en début de chaîne
    const lastParts = [];
    let i = 0;
    while (i < parts.length - 1) {
      const p = parts[i];
      const hasLower = /[a-zàâäéèêëîïôöùûüç]/.test(p);
      if (!hasLower && /[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]/.test(p)) {
        lastParts.push(p);
        i++;
      } else {
        break;
      }
    }
    if (lastParts.length > 0 && i < parts.length) {
      return {
        lastName: lastParts.join(' '),
        firstName: parts.slice(i).join(' '),
      };
    }
    // Sinon, dernier mot = prénom ou premier mot = nom
    return {
      lastName: parts[0].toUpperCase(),
      firstName: parts.slice(1).join(' '),
    };
  }

  // --- 1. IMPORT CSV / EXCEL PRONOTE (Technologie) ---
  function findHeaderRowIndex(rows) {
    const headerKeywords = ['nom', 'eleve', 'prenom', 'moyenne', 'note', 'classe', 'bavardage', 'implication'];
    let bestIdx = 0;
    let bestScore = -1;
    const limit = Math.min(rows.length, 10);
    for (let r = 0; r < limit; r++) {
      const row = rows[r];
      let score = 0;
      for (const cell of row) {
        const n = normalizeText(cell);
        if (!n) continue;
        for (const kw of headerKeywords) {
          if (n === kw || n.includes(kw)) score += 2;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = r;
      }
    }
    return bestScore >= 2 ? bestIdx : 0;
  }

  function detectColumnMapping(headers, sampleRows) {
    const mapping = {
      fullName: -1,
      lastName: -1,
      firstName: -1,
      average: -1,
      gender: -1,
      bavardages: -1,
      implication: -1,
    };

    headers.forEach((h, idx) => {
      const n = normalizeText(h);
      if (!n) return;
      if ((n === 'eleve' || n === 'eleves' || n.includes('nom prenom') || n.includes('nom et prenom')) && mapping.fullName === -1) {
        mapping.fullName = idx;
      } else if ((n === 'nom' || n.startsWith('nom ')) && !n.includes('prenom') && mapping.lastName === -1) {
        mapping.lastName = idx;
      } else if ((n === 'prenom' || n.startsWith('prenom')) && mapping.firstName === -1) {
        mapping.firstName = idx;
      } else if ((n.includes('moyenne') || n === 'moy' || n === 'moy.' || n.includes('note') || n.includes('techno')) && !n.includes('classe') && mapping.average === -1) {
        mapping.average = idx;
      } else if ((n === 'sexe' || n === 'genre' || n === 'civilite') && mapping.gender === -1) {
        mapping.gender = idx;
      } else if (n.includes('bavard') && mapping.bavardages === -1) {
        mapping.bavardages = idx;
      } else if ((n.includes('implic') || n.includes('travail')) && mapping.implication === -1) {
        mapping.implication = idx;
      }
    });

    // Si seulement colonne Nom (sans Prénom) et contient des espaces ("MARTIN Lucas") -> fullName
    if (mapping.fullName === -1 && mapping.lastName !== -1 && mapping.firstName === -1) {
      const withSpace = sampleRows.filter((r) => String(r[mapping.lastName] || '').trim().includes(' ')).length;
      if (withSpace >= Math.max(1, Math.floor(sampleRows.length * 0.5))) {
        mapping.fullName = mapping.lastName;
        mapping.lastName = -1;
      }
    }

    // Fallback première colonne texte si aucun nom détecté
    if (mapping.fullName === -1 && mapping.lastName === -1) {
      mapping.fullName = 0;
    }

    // Fallback colonne moyenne : première colonne contenant majoritairement des notes sur 20
    if (mapping.average === -1 && sampleRows.length > 0) {
      for (let c = 0; c < headers.length; c++) {
        if (c === mapping.fullName || c === mapping.lastName || c === mapping.firstName) continue;
        const validNums = sampleRows.filter((r) => parseFrenchNumber(r[c]) !== null).length;
        if (validNums >= Math.max(1, Math.floor(sampleRows.length * 0.5))) {
          mapping.average = c;
          break;
        }
      }
    }

    return mapping;
  }

  function parseLevelFlag(raw, kind) {
    const n = normalizeText(raw);
    if (!n) return kind === 'bavardages' ? 0 : 1;
    if (kind === 'bavardages') {
      if (n === '2' || n.includes('trop') || n.includes('excess') || n.includes('fort') || n.includes('beaucoup') || n === 'oui') return 2;
      if (n === '1' || n.includes('modere') || n.includes('occas') || n.includes('moyen') || n.includes('un peu')) return 1;
      return 0;
    } else {
      if (n === '0' || n.includes('peu') || n.includes('insuff') || n.includes('faible') || n === 'non') return 0;
      if (n === '2' || n.includes('tres') || n.includes('fort') || n.includes('bonne') || n.includes('regul') || n === 'oui') return 2;
      return 1;
    }
  }

  function buildStudentsFromTable(rows, forcedMapping) {
    if (!rows || rows.length < 2) {
      throw new Error('Le fichier ne contient pas assez de lignes (en-tête + au moins un élève).');
    }
    const headerIdx = findHeaderRowIndex(rows);
    const headers = rows[headerIdx].map((h, i) => (h ? String(h).trim() : 'Colonne ' + (i + 1)));
    const dataRows = rows.slice(headerIdx + 1).filter((r) => r.some((c) => String(c || '').trim() !== ''));
    const mapping = forcedMapping || detectColumnMapping(headers, dataRows.slice(0, 10));

    const students = [];
    for (const r of dataRows) {
      let lastName = '';
      let firstName = '';
      if (mapping.fullName !== -1 && r[mapping.fullName]) {
        ({ lastName, firstName } = splitPronoteFullName(r[mapping.fullName]));
      } else {
        lastName = mapping.lastName !== -1 ? String(r[mapping.lastName] || '').trim().toUpperCase() : '';
        firstName = mapping.firstName !== -1 ? String(r[mapping.firstName] || '').trim() : '';
      }

      // Ignorer les lignes de résumé Pronote ("Moyenne de la classe", "Effectif", etc.)
      const combinedNorm = normalizeText(lastName + ' ' + firstName);
      if (
        !combinedNorm ||
        /^moyenne\b/.test(combinedNorm) ||
        /^effectif\b/.test(combinedNorm) ||
        /^total\b/.test(combinedNorm) ||
        /^classe\b/.test(combinedNorm)
      ) {
        continue;
      }

      let gender = 'N';
      if (mapping.gender !== -1 && r[mapping.gender]) {
        const g = normalizeText(r[mapping.gender]);
        if (g.startsWith('f')) gender = 'F';
        else if (g.startsWith('m') || g.startsWith('g')) gender = 'M';
      } else {
        gender = guessGender(firstName);
      }

      const avg = mapping.average !== -1 ? parseFrenchNumber(r[mapping.average]) : null;
      const bavardages = mapping.bavardages !== -1 ? parseLevelFlag(r[mapping.bavardages], 'bavardages') : 0;
      const implication = mapping.implication !== -1 ? parseLevelFlag(r[mapping.implication], 'implication') : 1;

      students.push({
        id: global.AppStorage.uid('st'),
        lastName,
        firstName,
        gender,
        average: avg,
        bavardages, // 0: Aucun/Calme, 1: Occasionnels, 2: Trop de bavardages (SIGNIFICATIF)
        implication, // 0: Trop peu impliqué (SIGNIFICATIF), 1: Correcte, 2: Très bonne
        evolution: 'stable',
        competence: '',
        extraNote: '',
        appreciation: '',
        variantIndex: 0,
        validated: false,
        copied: false,
      });
    }

    return { headers, dataRows, mapping, students };
  }

  async function importSpreadsheetFile(file) {
    const name = file.name.toLowerCase();
    const buf = await file.arrayBuffer();
    let rows = [];
    if (name.endsWith('.xlsx')) {
      const wb = await global.XlsxLite.readXlsx(buf);
      if (!wb.sheets.length) throw new Error('Aucune feuille trouvée dans le classeur Excel.');
      rows = wb.sheets[0].rows;
    } else if (name.endsWith('.xls')) {
      throw new Error(
        "L'ancien format binaire .xls (Excel 97-2003) n'est pas lu directement hors-ligne. Dans Excel ou Pronote, exportez en .xlsx ou .csv (UTF-8 ou Windows)."
      );
    } else {
      const text = global.XlsxLite.decodeTextBuffer(buf);
      rows = global.XlsxLite.parseCsvText(text).rows;
    }
    return buildStudentsFromTable(rows);
  }

  // --- 1bis. CONVENTION DE NOMMAGE MULTI-TRIMESTRES (ex. 1T_3A.xlsx, 2T_5B.csv, 3T_4C.xlsx) ---

  function termNumberFromPeriod(period) {
    const p = normalizeText(period);
    if (p.includes('3') || p.includes('troisieme')) return 3;
    if (p.includes('2') || p.includes('deuxieme') || p.includes('second')) return 2;
    return 1;
  }

  function periodLabelFromTerm(term) {
    if (Number(term) === 3) return 'Trimestre 3';
    if (Number(term) === 2) return 'Trimestre 2';
    return 'Trimestre 1';
  }

  function stripNonClassTokens(raw) {
    let s = String(raw || '')
      .replace(/\.[^.]+$/, '')
      .replace(/\s*\(d[eé]mo\)\s*/i, '')
      // Retire les années scolaires (2025, 2026, 2025-2026) pour ne jamais confondre un chiffre d'année avec un niveau (5e/6e)
      .replace(/(?:^|[\s_\-])20\d{2}(?:[\s_\-]*20\d{2})?(?=$|[\s_\-])/g, ' ')
      .trim();

    // Retire en boucle les suffixes/préfixes descriptifs (_Notes, _Techno, _Releve, _Pronote, _Bulletins...)
    const tokenRe = /(?:^|[\s_\-]+)(?:techno(?:logie)?|notes?|relev[eé]s?|pronote|[eé]l[eè]ves?|bulletins?|moyennes?|appreciations?|appr[eé]ciations?|classe|pp|synthese|synth[eè]se)(?=$|[\s_\-]+)/i;
    let prev = '';
    while (s !== prev) {
      prev = s;
      s = s.replace(tokenRe, ' ').replace(/^[\s_\-]+|[\s_\-]+$/g, '').trim();
    }
    return s;
  }

  function normalizeClassInfo(raw) {
    const clean = stripNonClassTokens(raw);
    if (!clean) return { classKey: '', className: '', level: '5e' };

    // 1. Motif explicite : "3A", "3ème A", "3e_A", "5EME B", "4e2", "5ème 1", "6D", etc.
    // (?<![0-9]) garantit qu'on ne capture jamais le dernier chiffre d'un nombre (ex. 2025)
    let m = clean.match(/(?:^|[^0-9])([3456])\s*(?:[eè](?:me)?)[\s_\-]*([A-Za-z]|[0-9]{1,2})(?=$|[^A-Za-z0-9])/i);
    if (!m) {
      // Motif court sans "e/ème" : "3A", "5B", "4C", "3_A", "3-A", "31" (3ème 1)
      m = clean.match(/(?:^|[^0-9])([3456])[\s_\-]*([A-Za-z])(?=$|[^A-Za-z0-9])/i);
    }
    if (!m) {
      m = clean.match(/(?:^|[^0-9])([3456])[\s_\-]+([0-9]{1,2})(?=$|[^0-9])/i);
    }
    if (m) {
      const digit = m[1];
      const section = m[2].toUpperCase();
      const level = digit === '3' ? '3e' : digit === '4' ? '4e' : digit === '6' ? '6e' : '5e';
      return {
        classKey: digit + section,
        className: `${digit}ème ${section}`,
        level,
      };
    }

    // 2. Niveau seul (ex. "3ème", "4e")
    const levelOnly = clean.match(/(?:^|[^0-9])([3456])\s*[eè](?:me)?(?=$|[^A-Za-z0-9])/i);
    if (levelOnly) {
      const digit = levelOnly[1];
      const level = digit === '3' ? '3e' : digit === '4' ? '4e' : digit === '6' ? '6e' : '5e';
      return {
        classKey: digit + 'E',
        className: `${digit}ème`,
        level,
      };
    }

    const fallbackKey = normalizeText(clean).replace(/[^a-z0-9]+/g, '').toUpperCase();
    const level = /(?:^|[^0-9])3(?:[^0-9]|$)/.test(clean)
      ? '3e'
      : /(?:^|[^0-9])4(?:[^0-9]|$)/.test(clean)
        ? '4e'
        : /(?:^|[^0-9])6(?:[^0-9]|$)/.test(clean)
          ? '6e'
          : '5e';
    return {
      classKey: fallbackKey,
      className: clean,
      level,
    };
  }

  /**
   * Extrait le trimestre (1, 2, 3) et la classe depuis le nom du fichier
   * (ex. "1T_3A_Notes.xlsx", "1T_3A.xlsx", "2T_5B_Notes.csv", "T3-4A_Notes.xlsx", "3A_1T_Notes.xlsx")
   * et/ou son chemin relatif (ex. "releves/Trimestre_2/2T_3A_Notes.xlsx").
   */
  function parseGradebookFileMeta(fileName, relativePath) {
    const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
    const rel = String(relativePath || '');
    let term = null;
    let classPart = base;

    // 1. Détection robuste du trimestre n'importe où dans le nom (1T, 2T, 3T, T1, T2, T3, Trimestre_1...)
    let m = base.match(/(?:^|[\s_\-])([123])\s*T(?=$|[\s_\-])/i);
    if (m) {
      term = parseInt(m[1], 10);
      classPart = base.replace(m[0], ' ');
    } else if ((m = base.match(/(?:^|[\s_\-])T\s*([123])(?=$|[\s_\-])/i))) {
      term = parseInt(m[1], 10);
      classPart = base.replace(m[0], ' ');
    } else if ((m = base.match(/trim(?:estre)?[\s_\-]*([123])/i))) {
      term = parseInt(m[1], 10);
      classPart = base.replace(m[0], ' ');
    }

    // 2. Complément via le nom du dossier parent ("Trimestre_1", "Trimestre 2", "1T", "T3"...)
    if (term === null && rel) {
      const folderMatch = rel.match(/(?:trimestre[\s_\-]*([123])|(?:^|[\\/])([123])T(?:[\\/]|$)|(?:^|[\\/])T([123])(?:[\\/]|$))/i);
      if (folderMatch) {
        term = parseInt(folderMatch[1] || folderMatch[2] || folderMatch[3], 10);
      }
    }

    const classInfo = normalizeClassInfo(classPart);

    return {
      term, // 1 | 2 | 3 | null
      period: term ? periodLabelFromTerm(term) : null,
      classKey: classInfo.classKey,
      className: classInfo.className,
      level: classInfo.level,
      fileName,
    };
  }

  function normalizeStudentKey(lastName, firstName) {
    return (normalizeText(lastName) + '|' + normalizeText(firstName))
      .replace(/[\s\-']+/g, ' ')
      .trim();
  }

  /**
   * Retourne plusieurs clés de correspondance robustes pour un élève afin de reconnaître
   * « ALMEIDA Tessa », « Tessa ALMEIDA », « ALMEIDA-Tessa » ou un nom complet en une seule colonne.
   */
  function studentMatchKeys(lastName, firstName) {
    const cleanPart = (v) =>
      normalizeText(String(v || '').replace(/\([^)]*\)/g, ' '))
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const ln = cleanPart(lastName);
    const fn = cleanPart(firstName);
    const keys = new Set();
    if (ln || fn) {
      keys.add(`${ln}|${fn}`);
      if (ln && fn) keys.add(`${fn}|${ln}`);
      const tokens = `${ln} ${fn}`.trim().split(/\s+/).filter(Boolean).sort();
      if (tokens.length) keys.add('tok:' + tokens.join(' '));
    }
    return [...keys];
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  /**
   * Calcule l'historique multi-trimestres d'un élève (T1, T2, T3) et sa trajectoire réelle de progrès.
   */
  function computeStudentTermHistory(student, classArchive, currentTerm) {
    const term = Number(currentTerm) || 1;
    const key = normalizeStudentKey(student.lastName, student.firstName);

    function findAvgInTerm(tNum) {
      if (tNum === term) {
        return typeof student.average === 'number' && Number.isFinite(student.average) ? student.average : null;
      }
      if (!classArchive || !classArchive.terms || !classArchive.terms[String(tNum)]) return null;
      const list = classArchive.terms[String(tNum)].students || [];
      // Correspondance exacte NOM|Prénom, puis repli sur NOM seul si prénom abrégé/différent
      let found = list.find((s) => normalizeStudentKey(s.lastName, s.firstName) === key);
      if (!found && student.lastName) {
        const normLast = normalizeText(student.lastName);
        const normFirstPrefix = normalizeText(student.firstName).slice(0, 3);
        found = list.find(
          (s) =>
            normalizeText(s.lastName) === normLast &&
            (!normFirstPrefix || normalizeText(s.firstName).startsWith(normFirstPrefix))
        );
      }
      if (!found) return null;
      return typeof found.average === 'number' && Number.isFinite(found.average) ? found.average : null;
    }

    const t1 = term >= 1 ? findAvgInTerm(1) : null;
    const t2 = term >= 2 ? findAvgInTerm(2) : null;
    const t3 = term >= 3 ? findAvgInTerm(3) : null;
    const currentAvg = term === 1 ? t1 : term === 2 ? t2 : t3;

    // Pas de comparaison possible au T1 ni si l'élève n'a pas de note sur le trimestre courant
    if (term <= 1 || currentAvg === null) {
      return {
        currentTerm: term,
        t1,
        t2,
        t3,
        prevTerm: null,
        prevAvg: null,
        deltaPrev: null,
        deltaFromT1: null,
        trend: null,
        suggestedEvolution: null,
      };
    }

    let prevTerm = null;
    let prevAvg = null;
    if (term === 2 && t1 !== null) {
      prevTerm = 1;
      prevAvg = t1;
    } else if (term === 3) {
      if (t2 !== null) {
        prevTerm = 2;
        prevAvg = t2;
      } else if (t1 !== null) {
        prevTerm = 1;
        prevAvg = t1;
      }
    }

    if (prevAvg === null) {
      return {
        currentTerm: term,
        t1,
        t2,
        t3,
        prevTerm: null,
        prevAvg: null,
        deltaPrev: null,
        deltaFromT1: null,
        trend: null,
        suggestedEvolution: null,
      };
    }

    const deltaPrev = round2(currentAvg - prevAvg);
    const deltaFromT1 = t1 !== null ? round2(currentAvg - t1) : null;

    let trend = 'stable';
    let suggestedEvolution = 'stable';

    if (term === 3 && t1 !== null && t2 !== null) {
      if (t2 >= t1 + 0.3 && currentAvg >= t2 + 0.3 && deltaFromT1 >= 1.4) {
        trend = 'hausse_constante';
        suggestedEvolution = 'progres';
      } else if (t2 <= t1 - 0.8 && currentAvg >= t2 + 1.0) {
        trend = 'rebond';
        suggestedEvolution = 'progres';
      } else if (t2 <= t1 - 0.3 && currentAvg <= t2 - 0.3 && deltaFromT1 <= -1.4) {
        trend = 'baisse_constante';
        suggestedEvolution = 'baisse';
      } else if (t1 >= 14.5 && t2 >= 14.5 && currentAvg >= 14.5 && Math.abs(deltaPrev) < 1.0) {
        trend = 'maintien_haut';
        suggestedEvolution = 'stable';
      } else if (deltaPrev >= 2.0) {
        trend = 'hausse_forte';
        suggestedEvolution = 'progres';
      } else if (deltaPrev >= 0.8) {
        trend = 'hausse';
        suggestedEvolution = 'progres';
      } else if (deltaPrev <= -2.0) {
        trend = 'baisse_forte';
        suggestedEvolution = 'baisse';
      } else if (deltaPrev <= -0.8) {
        trend = 'baisse';
        suggestedEvolution = 'baisse';
      }
    } else {
      // Trimestre 2 (vs T1) ou T3 sans T2
      if (deltaPrev >= 2.0) {
        trend = 'hausse_forte';
        suggestedEvolution = 'progres';
      } else if (deltaPrev >= 0.8) {
        trend = 'hausse';
        suggestedEvolution = 'progres';
      } else if (deltaPrev <= -2.0) {
        trend = 'baisse_forte';
        suggestedEvolution = 'baisse';
      } else if (deltaPrev <= -0.8) {
        trend = 'baisse';
        suggestedEvolution = 'baisse';
      } else if (currentAvg >= 14.5 && prevAvg >= 14.5) {
        trend = 'maintien_haut';
        suggestedEvolution = 'stable';
      }
    }

    return {
      currentTerm: term,
      t1,
      t2,
      t3,
      prevTerm,
      prevAvg,
      deltaPrev,
      deltaFromT1,
      trend,
      suggestedEvolution,
    };
  }

  /**
   * Importe tous les relevés (.xlsx / .csv) d'un dossier (ex. releves/ avec Trimestre_1, Trimestre_2, Trimestre_3).
   */
  async function importTermFolderFiles(fileList) {
    const files = Array.from(fileList || []);
    const imported = [];
    const skipped = [];
    const errors = [];

    for (const file of files) {
      const name = file.name || '';
      const lower = name.toLowerCase();
      // Ignorer fichiers cachés / temporaires Excel (~$) / non-tableurs
      if (name.startsWith('~$') || name.startsWith('.')) continue;
      if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.tsv')) {
        continue;
      }

      const relPath = file.webkitRelativePath || name;
      const meta = parseGradebookFileMeta(name, relPath);
      if (!meta.classKey) {
        skipped.push({ fileName: name, reason: 'Nom de classe non reconnu (attendu ex. 1T_3A.xlsx)' });
        continue;
      }
      if (!meta.term) {
        skipped.push({ fileName: name, reason: 'Trimestre non reconnu dans le nom du fichier ou du dossier (ex. 1T_3A.xlsx)' });
        continue;
      }

      try {
        const res = await importSpreadsheetFile(file);
        if (!res.students.length) {
          skipped.push({ fileName: name, reason: 'Aucun élève détecté dans ce fichier' });
          continue;
        }
        imported.push({
          ...meta,
          students: res.students,
        });
      } catch (err) {
        errors.push({ fileName: name, message: err.message });
      }
    }

    return { imported, skipped, errors };
  }

  // --- 2. IMPORT PDF PRONOTE (Professeur Principal 5ème) ---

  // Liste des disciplines de collège (ordre décroissant de spécificité pour la détection)
  const SUBJECT_PATTERNS = [
    { label: 'Français', re: /^(fran[cç]ais|lettres)\b/i },
    { label: 'Mathématiques', re: /^(math[eé]matiques?|maths?)\b/i },
    { label: 'Histoire-Géographie', re: /^(histoire[\s\-–\/]+g[eé]o(graphie)?(\s*[\-&\/]?\s*emc)?|hist\.?\s*g[eé]o\.?)\b/i },
    { label: 'EMC', re: /^(emc|enseignement\s+moral\s+et\s+civique|[eé]ducation\s+civique)\b/i },
    { label: 'Anglais', re: /^(anglais(\s+lv[12])?|lv1\s*[-:]?\s*anglais|langue\s+vivante\s+1\s*[-:]?\s*anglais)\b/i },
    { label: 'Espagnol', re: /^(espagnol(\s+lv[12])?|lv2\s*[-:]?\s*espagnol)\b/i },
    { label: 'Allemand', re: /^(allemand(\s+lv[12])?|lv[12]\s*[-:]?\s*allemand)\b/i },
    { label: 'Italien', re: /^(italien(\s+lv[12])?|lv2\s*[-:]?\s*italien)\b/i },
    { label: 'SVT', re: /^(s\.?v\.?t\.?|sciences\s+de\s+la\s+vie(\s+et\s+de\s+la\s+terre)?)\b/i },
    { label: 'Physique-Chimie', re: /^(physique[\s\-–\/]+chimie|sciences\s+physiques?)\b/i },
    { label: 'Technologie', re: /^(technologie|techno\.?)\b/i },
    { label: 'EPS', re: /^(e\.?p\.?s\.?|[eé]ducation\s+physique(\s+et\s+sportive)?)\b/i },
    { label: 'Arts plastiques', re: /^(arts?\s+plastiques?)\b/i },
    { label: 'Éducation musicale', re: /^([eé]ducation\s+musicale|musique)\b/i },
    { label: 'Latin / LCA', re: /^(latin|lca|langues?\s+et\s+cultures?\s+de\s+l'antiquit[eé]|grec)\b/i },
    { label: 'Vie scolaire', re: /^(vie\s+scolaire)\b/i },
    { label: 'Sciences', re: /^(sciences(\s+et\s+technologie)?)\b/i },
  ];

  // Lignes d'en-tête / pied de page Pronote à ignorer
  const NOISE_LINE_RE = /^(bulletin\s+(du|scolaire|de\s+notes)|relev[eé]\s+de\s+notes|ann[eé]e\s+scolaire|coll[eè]ge\s+|acad[eé]mie\s+de|minist[eè]re|page\s+\d+|imprim[eé]\s+le|[eé]dit[eé]\s+le|pronote|index\s+[eé]ducation|signature|le\s+chef\s+d'[eé]tablissement|le\s+principal|professeur\s+principal|mati[eè]res?\s+moy|disciplines?\s+moy|moy\.?\s*classe|moy\.?\s*[eé]l[eè]ve|ap[pr]+[eé]ciations?\s*(des\s+professeurs|g[eé]n[eé]rales?)?$|\d+\s+demi-journ[eé]es?|absences?\s*:|retards?\s*:|punitions?\s*:|bilan\s+des\s+acquisitions|mention\s*:|f[eé]licitations\s+compliments|visa\s+des\s+parents|ap[pr]+[eé]ciation\s+g[eé]n[eé]rale|synth[eè]se\s+du\s+conseil)/i;

  function detectSubjectLine(line) {
    const trimmed = line.trim();
    for (const pat of SUBJECT_PATTERNS) {
      const m = trimmed.match(pat.re);
      if (m) {
        const rest = trimmed.slice(m[0].length).trim();
        return { label: pat.label, rest };
      }
    }
    return null;
  }

  function extractStudentNameFromLines(lines) {
    // 1. Motif explicite "Élève : DUPONT Lucas" ou "Nom : DUPONT Lucas"
    for (let i = 0; i < Math.min(lines.length, 15); i++) {
      const l = lines[i].trim();
      const m = l.match(/^(?:[eé]l[eè]ve|nom\s*(?:et\s*pr[eé]nom)?)\s*[:\-]\s*([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][A-Za-zÀ-ÿ'\-\s]{2,50})$/i);
      if (m) {
        const cleaned = m[1].replace(/\s*(?:n[eé]e?\s+le|classe|5[eè]me|4[eè]me|3[eè]me|6[eè]me).*$/i, '').trim();
        if (cleaned.length >= 3) return splitPronoteFullName(cleaned);
      }
    }

    // 2. Motif Pronote classique : ligne juste avant "Né le" / "Née le" ou sur la même ligne
    for (let i = 0; i < Math.min(lines.length, 18); i++) {
      const l = lines[i].trim();
      const sameLine = l.match(/^([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]{2,}(?:[\s\-][A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]{2,})*\s+[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][a-zàâäéèêëîïôöùûüç\-]+(?:\s+[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][a-zàâäéèêëîïôöùûüç\-]+)?)\s+(?:n[eé]\(?e?\)?\s+le|5[eè]|classe)/i);
      if (sameLine) return splitPronoteFullName(sameLine[1]);

      if (/^n[eé]\(?e?\)?\s+le\b/i.test(l) && i > 0) {
        const prev = lines[i - 1].trim();
        if (prev.length >= 4 && prev.length <= 55 && !NOISE_LINE_RE.test(prev)) {
          return splitPronoteFullName(prev);
        }
      }
    }

    // 3. Ligne autonome au format "NOM Prénom" dans les 12 premières lignes
    for (let i = 0; i < Math.min(lines.length, 12); i++) {
      const l = lines[i].trim();
      if (NOISE_LINE_RE.test(l)) continue;
      if (detectSubjectLine(l)) break;
      const m = l.match(/^([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]{2,}(?:[\s\-][A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]{2,})*)\s+([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][a-zàâäéèêëîïôöùûüç\-]+(?:\s+[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][a-zàâäéèêëîïôöùûüç\-]+)?)$/);
      if (m && !/^(BULLETIN|TRIMESTRE|SEMESTRE|COLLEGE|CLASSE|ANNEE|SCOLAIRE|PRONOTE)$/i.test(m[1])) {
        return { lastName: m[1].trim(), firstName: m[2].trim() };
      }
    }

    return null;
  }

  function parseSingleStudentBlock(blockText, fallbackIndex) {
    const lines = blockText
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) return null;

    const nameObj = extractStudentNameFromLines(lines) || {
      lastName: 'ÉLÈVE',
      firstName: '#' + fallbackIndex,
    };

    // Genre si "Née le" ou "Né le" présent dans le bloc
    let gender = guessGender(nameObj.firstName);
    if (/\bn[eé]e\s+le\b/i.test(blockText)) gender = 'F';
    else if (/\bn[eé]\s+le\b/i.test(blockText)) gender = 'M';

    // Moyenne générale explicite
    let generalAverage = null;
    const mgMatch = blockText.match(/moyenne\s+g[eé]n[eé]rale\s*[:\-]?\s*(\d{1,2}[.,]\d{1,2}|\d{1,2})/i);
    if (mgMatch) {
      generalAverage = parseFrenchNumber(mgMatch[1]);
    }

    // Extraction des matières & appréciations des collègues
    const subjects = [];
    let current = null;
    let reachedGeneralSection = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Stopper les matières quand on atteint la section Appréciation générale / Vie scolaire finale
      if (/^(ap[pr]+[eé]ciation\s+g[eé]n[eé]rale|synth[eè]se\s+du\s+conseil|bilan\s+g[eé]n[eé]ral|avis\s+du\s+conseil)/i.test(line)) {
        reachedGeneralSection = true;
        current = null;
        continue;
      }

      const subj = detectSubjectLine(line);
      if (subj) {
        reachedGeneralSection = false;
        current = { name: subj.label, average: null, comment: '' };
        subjects.push(current);

        // Analyser le reste de la ligne : ex. "M. DUPONT 14,50 13,20 Bon trimestre..."
        let rest = subj.rest;
        // Retirer un éventuel nom de professeur en début (M. / Mme / Mlle NOM)
        rest = rest.replace(/^(?:M\.|Mme|Mlle|Mr)\s+[A-ZÀ-ÿ\-]+(?:\s+[A-ZÀ-ÿ\-]+)?\s*/i, '').trim();

        // Extraire la première note sur 20 (moyenne élève) et ignorer moy. classe / min / max
        const numMatches = [...rest.matchAll(/(?:^|\s)(\d{1,2}[.,]\d{1,2}|\d{1,2})(?=\s|$|\/20)/g)];
        if (numMatches.length > 0) {
          const firstNote = parseFrenchNumber(numMatches[0][1]);
          if (firstNote !== null) current.average = firstNote;
          // Retirer les colonnes de notes numériques en début de chaîne (moy élève, moy classe, min, max, coeff)
          rest = rest.replace(/^(?:[\d.,\/]+\s+|abs\.?\s+|disp\.?\s+|n\.?not\.?\s+|[-—]\s+){1,5}/i, '').trim();
        }

        if (rest && rest.length > 2 && !/^[\d.,\s\/\-]+$/.test(rest)) {
          current.comment = rest;
        }
        continue;
      }

      if (reachedGeneralSection || !current) continue;
      if (NOISE_LINE_RE.test(line)) continue;
      // Ignorer une ligne contenant uniquement un nom de prof ("M. MARTIN", "Mme DURAND")
      if (/^(?:M\.|Mme|Mlle|Mr)\s+[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ\s\-]{2,35}$/.test(line)) continue;
      // Si la ligne commence par la note de la matière alors qu'on ne l'avait pas encore
      if (current.average === null) {
        const onlyNums = line.match(/^(\d{1,2}[.,]\d{1,2}|\d{1,2})(?:\s+\d{1,2}[.,]\d{1,2}){0,4}\s*(.*)$/);
        if (onlyNums) {
          const n = parseFrenchNumber(onlyNums[1]);
          if (n !== null) {
            current.average = n;
            const after = (onlyNums[2] || '').trim();
            if (after.length > 2) {
              current.comment = current.comment ? current.comment + ' ' + after : after;
            }
            continue;
          }
        }
      }
      // Ignorer les lignes purement numériques (moyennes min/max/classe isolées)
      if (/^[\d.,\s\/%\-—]+$/.test(line)) continue;

      current.comment = current.comment ? current.comment + ' ' + line : line;
    }

    // Nettoyer les commentaires
    const cleanSubjects = subjects
      .map((s) => ({
        name: s.name,
        average: s.average,
        comment: s.comment.replace(/\s+/g, ' ').trim(),
      }))
      .filter((s) => s.comment.length > 2 || s.average !== null);

    if (!cleanSubjects.length) return null;

    if (generalAverage === null) {
      const avgs = cleanSubjects.map((s) => s.average).filter((v) => v !== null);
      if (avgs.length > 0) {
        generalAverage = Math.round((avgs.reduce((a, b) => a + b, 0) / avgs.length) * 100) / 100;
      }
    }

    return {
      id: global.AppStorage.uid('pp'),
      lastName: nameObj.lastName,
      firstName: nameObj.firstName,
      gender,
      generalAverage,
      bavardages: 0,
      implication: 1,
      tone: 'auto', // 'auto' | 'bienveillant' | 'equilibre' | 'encourageant' | 'exigeant'
      subjects: cleanSubjects,
      nlpAnalysis: null,
      mention: '',
      extraNote: '',
      appreciation: '',
      variantIndex: 0,
      validated: false,
      copied: false,
    };
  }

  /**
   * Découpe un texte multi-élèves (issu d'un PDF Pronote ou d'un copier-coller) en liste d'élèves structurés.
   */
  function parsePronoteBulletinsText(fullText, pagesArray) {
    const students = [];

    // Stratégie 1 : si on a des pages PDF, chaque page (ou regroupement de 2 pages si suite) = 1 élève
    if (Array.isArray(pagesArray) && pagesArray.length > 0) {
      const blocks = [];
      for (const p of pagesArray) {
        const txt = (p.text || '').trim();
        if (!txt) continue;
        const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const hasNewName = Boolean(extractStudentNameFromLines(lines));
        const hasHeader = /bulletin|relev[eé]|[eé]l[eè]ve\s*:|n[eé]\(?e?\)?\s+le/i.test(txt);
        if (blocks.length > 0 && !hasNewName && !hasHeader) {
          // Page de suite du même élève
          blocks[blocks.length - 1] += '\n' + txt;
        } else {
          blocks.push(txt);
        }
      }

      blocks.forEach((b, idx) => {
        const st = parseSingleStudentBlock(b, idx + 1);
        if (st) students.push(st);
      });
    }

    // Stratégie 2 : texte collé ou séparation par marqueurs d'élèves si Stratégie 1 n'a trouvé que 0 ou 1 élève
    if (students.length === 0 && fullText && fullText.trim()) {
      const normalized = fullText.replace(/\r\n/g, '\n');
      // Découper sur les séparateurs explicites ou les en-têtes "Élève :" / "=== " / "--- PAGE ---"
      let rawBlocks = normalized.split(/(?:\n\s*---+\s*PAGE\s*---+\s*\n|\n\s*={3,}\s*\n|(?=\n\s*(?:[eé]l[eè]ve\s*:|bulletin\s+du\s+)))/i);
      rawBlocks = rawBlocks.map((b) => b.trim()).filter((b) => b.length > 20);
      rawBlocks.forEach((b, idx) => {
        const st = parseSingleStudentBlock(b, idx + 1);
        if (st) students.push(st);
      });
    }

    // Pré-analyse NLP et pré-remplissage des 2 curseurs (bavardages / implication)
    if (global.AppNLP) {
      for (const st of students) {
        const analysis = global.AppNLP.analyzeStudentSubjects(st);
        st.nlpAnalysis = analysis;
        // Pré-positionner bavardages et implication selon la fréquence chez les collègues (modifiable avant génération)
        st.bavardages = analysis.suggestedBavardages;
        st.implication = analysis.suggestedImplication;
      }
    }

    return students;
  }

  function extractStudentNameFromPdfFilename(fileName) {
    let stem = String(fileName || '').replace(/\.[^.]+$/, '').trim();
    stem = stem.replace(/^ANON[_\-\s]*/i, '');
    const m = stem.match(/bulletin[\s_\-]+(.+)/i);
    let seg = m ? m[1] : stem;
    // Garde uniquement la partie élève (avant " - Parent ..." et avant date 6-8 chiffres)
    seg = seg.split(/\s+-\s+/)[0];
    seg = seg.split(/\b\d{6,8}\b/)[0].trim();
    seg = seg.replace(/^[\s_\-]+|[\s_\-]+$/g, '');
    if (!seg || seg.length < 3) return null;
    const { lastName, firstName } = splitPronoteFullName(seg);
    if (!lastName && !firstName) return null;
    return { lastName, firstName };
  }

  function isGenericStudentName(st) {
    const ln = String((st && st.lastName) || '').trim();
    const fn = String((st && st.firstName) || '').trim();
    return (!ln && !fn) || /^él[eè]ve\b/i.test(ln) || /^#\d+$/.test(fn);
  }

  function studentContentFingerprint(st) {
    const avg = typeof st.generalAverage === 'number' && Number.isFinite(st.generalAverage)
      ? st.generalAverage.toFixed(2)
      : 'na';
    const subjs = Array.isArray(st.subjects) ? st.subjects : [];
    const sig = subjs
      .slice(0, 4)
      .map((s) => normalizeText(s.name || '') + ':' + normalizeText((s.comment || '').slice(0, 45)))
      .join('|');
    return `${avg}::${subjs.length}::${sig}`;
  }

  function pickRicherStudent(a, b) {
    const scoreA =
      (a.validated ? 100 : 0) +
      (Array.isArray(a.subjects) ? a.subjects.length * 3 : 0) +
      (a.generalAverage !== null && a.generalAverage !== undefined ? 5 : 0) +
      (isGenericStudentName(a) ? 0 : 10);
    const scoreB =
      (b.validated ? 100 : 0) +
      (Array.isArray(b.subjects) ? b.subjects.length * 3 : 0) +
      (b.generalAverage !== null && b.generalAverage !== undefined ? 5 : 0) +
      (isGenericStudentName(b) ? 0 : 10);
    return scoreB > scoreA ? b : a;
  }

  /**
   * Supprime automatiquement les doublons d'élèves (ex. doubles bulletins Pronote pour parents séparés).
   * Déduplique par identité normalisée (NOM|Prénom) ET par empreinte de contenu si un PDF a été anonymisé.
   */
  function deduplicatePPStudents(students) {
    const list = Array.isArray(students) ? students : [];
    const byName = new Map();
    const byFingerprint = new Map();
    const unique = [];
    let duplicatesRemoved = 0;

    for (const st of list) {
      if (!st) continue;
      const generic = isGenericStudentName(st);
      const nameKey = !generic ? normalizeStudentKey(st.lastName, st.firstName) : '';
      const fp = studentContentFingerprint(st);

      let existingIdx = -1;
      if (nameKey && byName.has(nameKey)) {
        existingIdx = byName.get(nameKey);
      } else if (fp && byFingerprint.has(fp) && Array.isArray(st.subjects) && st.subjects.length >= 2) {
        existingIdx = byFingerprint.get(fp);
      }

      if (existingIdx !== -1) {
        unique[existingIdx] = pickRicherStudent(unique[existingIdx], st);
        duplicatesRemoved += 1;
      } else {
        const newIdx = unique.length;
        unique.push(st);
        if (nameKey) byName.set(nameKey, newIdx);
        if (fp && Array.isArray(st.subjects) && st.subjects.length >= 2) {
          byFingerprint.set(fp, newIdx);
        }
      }
    }

    // Tri alphabétique propre par nom de famille puis prénom
    unique.sort((a, b) => {
      const ka = normalizeStudentKey(a.lastName, a.firstName);
      const kb = normalizeStudentKey(b.lastName, b.firstName);
      return ka.localeCompare(kb, 'fr');
    });

    return { students: unique, duplicatesRemoved };
  }

  async function importPronotePdfFile(file) {
    const buf = await file.arrayBuffer();
    const extracted = await global.PdfLite.extractPdfText(buf);
    const students = parsePronoteBulletinsText(extracted.fullText, extracted.pages);
    // Repli sur le nom du fichier si un PDF individuel n'a pas permis de lire le nom dans l'en-tête
    if (students.length === 1 && isGenericStudentName(students[0])) {
      const fromFile = extractStudentNameFromPdfFilename(file.name);
      if (fromFile) {
        students[0].lastName = fromFile.lastName;
        students[0].firstName = fromFile.firstName;
        students[0].gender = guessGender(fromFile.firstName);
      }
    }
    return {
      pageCount: extracted.pageCount,
      rawText: extracted.fullText,
      students,
    };
  }

  /**
   * Importe un lot complet de bulletins PDF (1 fichier multi-élèves OU un dossier entier de 25-35 PDF),
   * rend la main au navigateur entre chaque fichier (non bloquant), supprime automatiquement les doublons
   * (parents séparés) et retourne la classe prête à synthétiser.
   */
  async function importPronotePdfFiles(fileList, onProgress) {
    const files = Array.from(fileList || [])
      .filter((f) => f && /\.pdf$/i.test(f.name) && !f.name.startsWith('.') && !f.name.startsWith('~$'))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

    const allStudents = [];
    const errors = [];
    const rawChunks = [];
    let totalPages = 0;

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      if (typeof onProgress === 'function') {
        onProgress(idx + 1, files.length, file.name);
      }
      // Rendre la main à l'interface navigateur entre chaque PDF pour éviter tout gel de la page
      await new Promise((resolve) => setTimeout(resolve, 0));

      try {
        const res = await importPronotePdfFile(file);
        totalPages += res.pageCount || 0;
        if (res.rawText && rawChunks.length < 3) {
          // Conserve un extrait borné pour la modale de secours sans saturer localStorage
          rawChunks.push(res.rawText.slice(0, 20000));
        }
        if (res.students && res.students.length) {
          allStudents.push(...res.students);
        }
      } catch (err) {
        errors.push({ fileName: file.name, message: err && err.message ? err.message : String(err) });
      }
    }

    const { students, duplicatesRemoved } = deduplicatePPStudents(allStudents);

    return {
      fileCount: files.length,
      totalPages,
      rawText: rawChunks.join('\n\n--- FICHIER SUIVANT ---\n\n').slice(0, 60000),
      students,
      duplicatesRemoved,
      errors,
    };
  }

  /**
   * Parse les synthèses de classe par matière rédigées par chaque professeur (coller texte ou PDF Pronote).
   * Supporte :
   *  - "Matière | 12,8 | Appréciation de classe..." (ou séparateur tabulation / ";")
   *  - "Matière : Appréciation de classe..."
   *  - Export brut multi-lignes Pronote (nom de discipline détecté + moyenne éventuelle + texte sur 1..N lignes)
   */
  function parseClassSubjectSynthesesText(rawText) {
    const lines = String(rawText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const results = [];
    let current = null;

    function pushCurrent() {
      if (!current) return;
      const comment = current.comment.replace(/\s+/g, ' ').trim();
      if (comment.length >= 3 || current.average !== null) {
        results.push({
          id: global.AppStorage.uid('cls_subj'),
          name: current.name,
          average: current.average,
          teacher: current.teacher || '',
          comment,
        });
      }
      current = null;
    }

    for (const line of lines) {
      if (/^---+\s*(page|fichier)/i.test(line)) continue;
      if (/^(matières?|disciplines?|appréciations?\s+(de\s+la\s+classe|générales?|des\s+professeurs)|moyennes?\s+classe|bulletin\s+de\s+classe|conseil\s+de\s+classe|page\s+\d+)/i.test(line)) {
        continue;
      }

      // 1. Format structuré avec "|" ou tabulation : Matière | Moyenne | Appréciation (ou Matière | Appréciation)
      if (line.includes('|') || line.includes('\t')) {
        const sep = line.includes('|') ? '|' : '\t';
        const parts = line.split(sep).map((p) => p.trim()).filter((p) => p.length > 0);
        if (parts.length >= 2) {
          pushCurrent();
          const subjName = parts[0];
          const maybeAvg = parseFrenchNumber(parts[1]);
          if (parts.length >= 3 && maybeAvg !== null && maybeAvg >= 0 && maybeAvg <= 20) {
            current = {
              name: subjName,
              average: maybeAvg,
              teacher: '',
              comment: parts.slice(2).join(' '),
            };
          } else {
            current = {
              name: subjName,
              average: null,
              teacher: '',
              comment: parts.slice(1).join(' '),
            };
          }
          continue;
        }
      }

      // 2. Détection d'une discipline collège connue en début de ligne
      const detected = matchSubjectHeader(line);
      if (detected) {
        pushCurrent();
        let rest = detected.rest || '';
        let avg = null;
        // Extrait une éventuelle moyenne en début de reste ("13,45 Classe sérieuse...")
        const avgMatch = rest.match(/^[:\-]?\s*(\d{1,2}[,.]\d{1,2})(?:\s*\/\s*20)?(?:\s+|$)(.*)$/);
        if (avgMatch) {
          const v = parseFrenchNumber(avgMatch[1]);
          if (v !== null && v >= 0 && v <= 20) {
            avg = v;
            rest = (avgMatch[2] || '').trim();
          }
        }
        rest = rest.replace(/^[:\-]\s*/, '').trim();
        current = {
          name: detected.name,
          average: avg,
          teacher: '',
          comment: rest,
        };
        continue;
      }

      // 3. Format générique "Nom matière : appréciation..." (pour matières/options personnalisées)
      const colonMatch = line.match(/^([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ][A-Za-zÀ-ÖØ-öø-ÿ0-9'’\-\s\/&]{2,34})\s*:\s+(.{6,})$/);
      if (colonMatch && !/^(appréciation|synthèse|bilan|remarque|conseil|mention|moyenne|classe|trimestre|semestre|période|absences?)/i.test(colonMatch[1].trim())) {
        pushCurrent();
        let rest = colonMatch[2].trim();
        let avg = null;
        const avgMatch = rest.match(/^(\d{1,2}[,.]\d{1,2})(?:\s*\/\s*20)?\s*[-–—]?\s+(.*)$/);
        if (avgMatch) {
          const v = parseFrenchNumber(avgMatch[1]);
          if (v !== null && v >= 0 && v <= 20) {
            avg = v;
            rest = avgMatch[2].trim();
          }
        }
        current = {
          name: colonMatch[1].trim(),
          average: avg,
          teacher: '',
          comment: rest,
        };
        continue;
      }

      if (!current) continue;

      // Ligne nom du professeur ("M. DUPONT", "Mme MARTIN")
      if (!current.teacher && /^(?:M\.|Mme|Mr|Mlle)\s+[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'\-\s]{1,35}$/.test(line)) {
        current.teacher = line;
        continue;
      }

      // Moyenne seule sur la ligne suivante
      if (current.average === null) {
        const onlyNum = line.match(/^(\d{1,2}[,.]\d{1,2})(?:\s*\/\s*20)?(?:\s+(.*))?$/);
        if (onlyNum) {
          const v = parseFrenchNumber(onlyNum[1]);
          if (v !== null && v >= 0 && v <= 20) {
            current.average = v;
            const after = (onlyNum[2] || '').trim();
            if (after.length > 2) {
              current.comment = current.comment ? current.comment + ' ' + after : after;
            }
            continue;
          }
        }
      }

      if (/^[\d.,\s\/%\-—]+$/.test(line)) continue;
      current.comment = current.comment ? current.comment + ' ' + line : line;
    }

    pushCurrent();
    return results;
  }

  async function importClassSynthesesPdfFile(file) {
    const buf = await file.arrayBuffer();
    const extracted = await global.PdfLite.extractPdfText(buf);
    const subjects = parseClassSubjectSynthesesText(extracted.fullText);
    return {
      pageCount: extracted.pageCount,
      rawText: extracted.fullText,
      subjects,
    };
  }

  // --- 3. IMPORT SAUVEGARDE « SUIVI CLASSE » (.JSON) ---

  /**
   * Parse une sauvegarde JSON exportée par l'application compagnon « Suivi classe ».
   *
   * Échelles officielles « Suivi classe » :
   *  - participation : 0 = non renseigné | 1 = Insuffisant | 2 = normale | 3 = active
   *  - implication   : 0 = non renseignée | 1 = Insuffisante -> 0 (⚠️ Trop peu)
   *                                       | 2 = normale      -> 1 (Correcte)
   *                                       | 3 = forte        -> 2 (Très bonne)
   *  - comportement  : 0 = non renseigné  | 1 = trop présents -> 2 (⚠️ Trop)
   *    (bavardages)                       | 2 = occasionnels  -> 1 (Occasionnels)
   *                                       | 3 = absents       -> 0 (Aucun)
   *
   * Les valeurs 0 (non renseigné) sont retournées à `null` afin de ne pas écraser
   * des réglages déjà saisis manuellement dans le générateur d'appréciations.
   */
  function parseSuiviRating(raw, kind) {
    if (raw === null || raw === undefined || raw === '') return null;
    const num = Number(raw);
    if (Number.isFinite(num)) {
      if (num === 0) return null; // 0 = non renseigné
      if (kind === 'comportement') {
        if (num === 1) return 2; // trop présents -> ⚠️ Trop
        if (num === 2) return 1; // occasionnels -> Occasionnels
        if (num === 3) return 0; // absents -> Aucun
        return null;
      }
      if (kind === 'implication') {
        if (num === 1) return 0; // insuffisante -> ⚠️ Trop peu
        if (num === 2) return 1; // normale -> Correcte
        if (num === 3) return 2; // forte -> Très bonne
        return null;
      }
      if (kind === 'participation') {
        if (num === 1 || num === 2 || num === 3) return num;
        return null;
      }
    }
    const txt = normalizeText(raw);
    if (!txt || txt.includes('non renseign')) return null;
    if (kind === 'comportement') {
      if (txt.includes('trop') || txt.includes('present') || txt.includes('excess')) return 2;
      if (txt.includes('occas') || txt.includes('modere')) return 1;
      if (txt.includes('absent') || txt.includes('aucun') || txt.includes('calme')) return 0;
    } else if (kind === 'implication') {
      if (txt.includes('insuff') || txt.includes('peu') || txt.includes('faible')) return 0;
      if (txt.includes('fort') || txt.includes('tres') || txt.includes('bonne')) return 2;
      if (txt.includes('normal') || txt.includes('correct')) return 1;
    } else if (kind === 'participation') {
      if (txt.includes('insuff') || txt.includes('faible') || txt.includes('peu')) return 1;
      if (txt.includes('activ') || txt.includes('fort') || txt.includes('bonne')) return 3;
      if (txt.includes('normal') || txt.includes('correct') || txt.includes('moyen')) return 2;
    }
    return null;
  }

  function parseSuiviClasseJson(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('Fichier JSON invalide : ' + e.message);
    }

    let rawClasses = [];
    let activeClassId = null;

    if (Array.isArray(data)) {
      rawClasses = [{ id: null, name: '', students: data }];
    } else if (data && Array.isArray(data.classes)) {
      activeClassId = data.activeClassId || null;
      rawClasses = data.classes;
    } else if (data && (Array.isArray(data.students) || Array.isArray(data.eleves))) {
      rawClasses = [
        {
          id: data.id || null,
          name: data.name || data.className || data.classe || '',
          students: data.students || data.eleves,
        },
      ];
    } else {
      throw new Error(
        'Format « Suivi classe » non reconnu : le fichier doit contenir un tableau "classes" ou "students".'
      );
    }

    const classes = [];

    for (const rawCls of rawClasses) {
      if (!rawCls || typeof rawCls !== 'object') continue;
      const rawName = String(rawCls.name || rawCls.className || rawCls.classe || '').trim();
      const rawStudents = Array.isArray(rawCls.students)
        ? rawCls.students
        : Array.isArray(rawCls.eleves)
          ? rawCls.eleves
          : [];
      if (!rawName && !rawStudents.length) continue;

      const info = normalizeClassInfo(rawName);
      const classKey = info.classKey || (rawName ? rawName.toUpperCase().replace(/\s+/g, '') : '');
      const className = info.className || rawName || 'Classe importée';
      const level = info.level || '5e';

      const students = [];
      for (const s of rawStudents) {
        if (!s || typeof s !== 'object') continue;

        let lastName = String(s.lastName || s.nom || '').trim();
        let firstName = String(s.firstName || s.prenom || '').trim();
        const fullNameRaw = String(s.name || s.eleve || '').trim();
        if ((!lastName || !firstName) && fullNameRaw) {
          const split = splitPronoteFullName(fullNameRaw);
          if (!lastName) lastName = split.lastName;
          if (!firstName) firstName = split.firstName;
        }
        if (!lastName && !firstName) continue;

        const rawSexe = String(s.sexe || s.gender || s.genre || '').trim().toUpperCase();
        const gender =
          rawSexe.startsWith('F') ? 'F' : rawSexe.startsWith('M') || rawSexe.startsWith('G') ? 'M' : guessGender(firstName);

        const rawComp = s.comportement !== undefined ? s.comportement : s.bavardages;
        const bavardages = parseSuiviRating(rawComp, 'comportement');
        const implication = parseSuiviRating(s.implication, 'implication');
        const participation = parseSuiviRating(s.participation, 'participation');

        const rawNote = s.note !== undefined ? s.note : s.remarque !== undefined ? s.remarque : s.extraNote || s.commentaire || '';
        const note = typeof rawNote === 'string' ? rawNote.trim() : '';

        const rawPartNum = Number(s.participation);
        const rawImpNum = Number(s.implication);
        const rawCompNum = Number(rawComp);
        const suiviSession = {
          participation: rawPartNum === 1 || rawPartNum === 2 || rawPartNum === 3 ? rawPartNum : 0,
          implication: rawImpNum === 1 || rawImpNum === 2 || rawImpNum === 3 ? rawImpNum : 0,
          comportement: rawCompNum === 1 || rawCompNum === 2 || rawCompNum === 3 ? rawCompNum : 0,
        };
        const termStats = s.termStats && typeof s.termStats === 'object' ? s.termStats : {};
        const hasTermStats = Object.keys(termStats).length > 0;
        const hasTrackedData =
          bavardages !== null || implication !== null || participation !== null || note.length > 0 || hasTermStats;

        students.push({
          id: s.id || null,
          lastName,
          firstName,
          gender,
          bavardages,
          implication,
          participation,
          suiviSession,
          termStats,
          note,
          hasTrackedData,
        });
      }

      const sessions = Array.isArray(rawCls.sessions)
        ? rawCls.sessions
            .filter((sess) => sess && typeof sess === 'object')
            .map((sess) => ({
              id: String(sess.id || global.AppStorage.uid('ses')),
              date: /^\d{4}-\d{2}-\d{2}$/.test(String(sess.date || '').trim())
                ? String(sess.date).trim()
                : new Date().toISOString().slice(0, 10),
              chapter: String(sess.chapter || '').trim(),
              stop: String(sess.stop || '').trim(),
              homework: String(sess.homework || '').trim(),
            }))
        : [];

      classes.push({
        id: rawCls.id || null,
        rawName,
        classKey,
        className,
        level,
        isActive: Boolean(activeClassId && rawCls.id === activeClassId),
        students,
        sessions,
      });
    }

    if (!classes.length) {
      throw new Error('Aucune classe valide trouvée dans cette sauvegarde « Suivi classe ».');
    }

    return {
      activeClassId,
      activeTerm: data && typeof data.activeTerm === 'string' ? data.activeTerm : null,
      classes,
    };
  }

  /**
   * Parse une liste Pronote multi-classes (CSV ou Excel avec colonnes Nom, Prénom, Classe, Sexe)
   * afin de créer ou compléter toutes les classes d'un coup en début d'année.
   */
  async function importPronoteRosterFile(file) {
    const name = (file.name || '').toLowerCase();
    const buf = await file.arrayBuffer();
    let rows = [];
    if (name.endsWith('.xlsx')) {
      const wb = await global.XlsxLite.readXlsx(buf);
      if (!wb.sheets.length) throw new Error('Aucune feuille trouvée dans le classeur Excel.');
      rows = wb.sheets[0].rows;
    } else {
      const text = global.XlsxLite.decodeTextBuffer(buf);
      rows = global.XlsxLite.parseCsvText(text).rows;
    }
    if (!rows || rows.length < 2) {
      throw new Error('Le fichier ne contient pas assez de lignes.');
    }

    const headerIdx = findHeaderRowIndex(rows);
    const headers = rows[headerIdx].map((h) => normalizeText(h));
    const dataRows = rows.slice(headerIdx + 1).filter((r) => r.some((c) => String(c || '').trim() !== ''));

    let idxFull = -1;
    let idxLast = -1;
    let idxFirst = -1;
    let idxClass = -1;
    let idxSexe = -1;

    headers.forEach((n, idx) => {
      if (!n) return;
      if ((n === 'eleve' || n === 'eleves' || n.includes('nom prenom') || n.includes('nom et prenom')) && idxFull === -1) {
        idxFull = idx;
      } else if ((n === 'nom' || n.startsWith('nom ')) && !n.includes('prenom') && idxLast === -1) {
        idxLast = idx;
      } else if ((n === 'prenom' || n.startsWith('prenom')) && idxFirst === -1) {
        idxFirst = idx;
      } else if ((n === 'classe' || n.includes('classe') || n === 'division') && idxClass === -1) {
        idxClass = idx;
      } else if ((n === 'sexe' || n === 'genre' || n === 'civilite') && idxSexe === -1) {
        idxSexe = idx;
      }
    });

    if (idxFull === -1 && idxLast !== -1 && idxFirst === -1) {
      const withSpace = dataRows.slice(0, 10).filter((r) => String(r[idxLast] || '').trim().includes(' ')).length;
      if (withSpace >= Math.max(1, Math.floor(Math.min(10, dataRows.length) * 0.5))) {
        idxFull = idxLast;
        idxLast = -1;
      }
    }
    if (idxFull === -1 && idxLast === -1) idxFull = 0;

    const groups = new Map();
    let totalStudents = 0;

    for (const r of dataRows) {
      let lastName = '';
      let firstName = '';
      if (idxFull !== -1 && r[idxFull]) {
        ({ lastName, firstName } = splitPronoteFullName(r[idxFull]));
      } else {
        lastName = idxLast !== -1 ? String(r[idxLast] || '').trim().toUpperCase() : '';
        firstName = idxFirst !== -1 ? String(r[idxFirst] || '').trim() : '';
      }
      const normCheck = normalizeText(lastName + ' ' + firstName);
      if (!normCheck || /^(moyenne|effectif|total|classe)\b/.test(normCheck)) continue;

      let gender = 'N';
      if (idxSexe !== -1 && r[idxSexe]) {
        const g = normalizeText(r[idxSexe]);
        if (g.startsWith('f')) gender = 'F';
        else if (g.startsWith('m') || g.startsWith('g')) gender = 'M';
      } else {
        gender = guessGender(firstName);
      }

      const rawClass = idxClass !== -1 ? String(r[idxClass] || '').trim() : '';
      const info = rawClass ? normalizeClassInfo(rawClass) : { classKey: '', className: '', level: '5e' };
      const groupKey = info.classKey || '__ACTIVE__';
      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          classKey: info.classKey || '',
          className: info.className || rawClass || '',
          level: info.level || '5e',
          students: [],
        });
      }
      groups.get(groupKey).students.push({
        lastName,
        firstName,
        gender,
      });
      totalStudents++;
    }

    return {
      totalStudents,
      hasClassColumn: idxClass !== -1,
      classes: [...groups.values()],
    };
  }

  global.AppImporters = {
    normalizeText,
    guessGender,
    parseFrenchNumber,
    splitPronoteFullName,
    importSpreadsheetFile,
    importPronoteRosterFile,
    buildStudentsFromTable,
    termNumberFromPeriod,
    periodLabelFromTerm,
    normalizeClassInfo,
    parseGradebookFileMeta,
    normalizeStudentKey,
    studentMatchKeys,
    computeStudentTermHistory,
    importTermFolderFiles,
    importPronotePdfFile,
    importPronotePdfFiles,
    deduplicatePPStudents,
    parsePronoteBulletinsText,
    parseClassSubjectSynthesesText,
    importClassSynthesesPdfFile,
    parseSuiviClasseJson,
  };
})(window);
