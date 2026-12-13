/**
 * nlp-synthesizer.js — Analyseur linguistique 100 % local (français, vocabulaire collège)
 * Analyse l'ensemble des appréciations des collègues d'un élève pour en extraire :
 *  - Les points forts récurrents (sérieux, participation, autonomie, progrès, esprit d'analyse, soin...)
 *  - Les points de vigilance récurrents (bavardages, manque d'implication, dispersion, organisation, écrit...)
 *  - La gestion des négations ("aucun bavardage", "ne participe pas", "peu investi", "manque de rigueur")
 *  - Les contrastes entre pôles disciplinaires (Scientifique / Littéraire & Langues / Artistique & EPS)
 *  - Une pré-suggestion des niveaux Bavardages (0/1/2) et Implication (0/1/2)
 */
(function (global) {
  'use strict';

  function norm(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  // Pôles disciplinaires collège
  const SUBJECT_POLES = {
    sciences: ['mathematiques', 'physique-chimie', 'svt', 'technologie', 'sciences'],
    lettres: ['francais', 'histoire-geographie', 'emc', 'anglais', 'espagnol', 'allemand', 'italien', 'latin / lca'],
    pratique: ['eps', 'arts plastiques', 'education musicale'],
  };

  function getPole(subjectName) {
    const n = norm(subjectName);
    for (const [pole, list] of Object.entries(SUBJECT_POLES)) {
      if (list.some((s) => n.includes(s) || s.includes(n))) return pole;
    }
    return 'autre';
  }

  // Règles thématiques avec gestion explicite des contre-exemples / négations
  const THEME_RULES = [
    {
      id: 'bavardages',
      polarity: 'neg',
      label: 'bavardages / agitation',
      posRe: /\b(bavard\w*|dissipe\w*|agit[eé]\w*|perturb\w*|turbulent\w*|bruyant\w*|manque de calme|trop de bruit|attitude agit|se laisse distraire par ses camarades)\b/i,
      negateRe: /\b(aucun\w*\s+bavard\w*|pas\s+de\s+bavard\w*|sans\s+bavard\w*|moins\s+de\s+bavard\w*|ne\s+bavarde\s+pas|calme\s+et\s+serieu)\b/i,
    },
    {
      id: 'manque_implication',
      polarity: 'neg',
      label: 'manque d’implication',
      posRe: /\b(manque\s+d['’]implication|peu\s+impliqu\w*|pas\s+assez\s+impliqu\w*|manque\s+d['’]investissement|peu\s+investi\w*|manque\s+de\s+travail|travail\s+insuffisant|ne\s+travaille\s+pas\s+assez|efforts?\s+insuffisants?|trop\s+passi[fv]\w*|passivite|se\s+repose\s+sur\s+ses\s+acquis|travail\s+trop\s+superficiel|doit\s+s['’]investir\s+davantage|manque\s+d['’]efforts?|travail\s+irregulier|devoirs?\s+non\s+faits?|lecons?\s+non\s+apprises?)\b/i,
      negateRe: /\b(bonne\s+implication|tres\s+impliqu\w*|bien\s+investi\w*|travail\s+serieux|travail\s+regulier)\b/i,
    },
    {
      id: 'manque_attention',
      polarity: 'neg',
      label: 'manque de concentration',
      posRe: /\b(inattentif|inattentive|etourdi\w*|manque\s+de\s+concentration|manque\s+d['’]attention|se\s+disperse|dispersion|reveur|reveuse|deconcentr\w*|du\s+mal\s+a\s+rester\s+concentr\w*|peu\s+attentif|peu\s+attentive)\b/i,
      negateRe: /\b(tres\s+attentif|tres\s+attentive|bonne\s+concentration)\b/i,
    },
    {
      id: 'organisation_methode',
      polarity: 'neg',
      label: 'méthode / organisation',
      posRe: /\b(manque\s+de\s+methode|manque\s+de\s+rigueur|manque\s+d['’]organisation|desorganis\w*|oubli\w*\s+(de\s+)?materiel|materiel\s+oublie|cahier\s+incomplet|soin\s+a\s+ameliorer|manque\s+de\s+soin|gagner\s+en\s+rigueur|approfondir|superficiel)\b/i,
      negateRe: /\b(bonne\s+methode|tres\s+organise|grande\s+rigueur)\b/i,
    },
    {
      id: 'participation_faible',
      polarity: 'neg',
      label: 'discrétion à l’oral',
      posRe: /\b(discret|discrete|timide|ne\s+participe\s+pas|participe\s+peu|doit\s+oser|oser\s+prendre\s+la\s+parole|trop\s+en\s+retrait|participation\s+timide|participation\s+a\s+developper)\b/i,
      negateRe: /\b(participe\s+beaucoup|participation\s+active|bonne\s+participation)\b/i,
    },
    {
      id: 'difficultes_scolaires',
      polarity: 'neg',
      label: 'fragilités / difficultés',
      posRe: /\b(difficultes?|fragile\w*|lacunes?|acquis\s+fragiles|resultats?\s+insuffisants?|resultats?\s+justes?|en\s+difficulte|bases?\s+a\s+consolider|comprehension\s+difficile|du\s+mal\s+a)\b/i,
      negateRe: /\b(aucune\s+difficulte|sans\s+difficulte|pas\s+de\s+difficulte)\b/i,
    },
    {
      id: 'baisse',
      polarity: 'neg',
      label: 'baisse de rythme',
      posRe: /\b(baisse|flechissement|relachement|en\s+recul|moins\s+bien|decevant\w*)\b/i,
      negateRe: /\b(aucun\s+relachement|pas\s+de\s+baisse)\b/i,
    },
    {
      id: 'comportement_alerte',
      polarity: 'neg',
      label: 'attitude / respect des règles',
      posRe: /\b(insolent\w*|irrespect\w*|comportement\s+inadapte|attitude\s+desinvolte|desinvolture|refus\s+de\s+travailler|rappel\w*\s+a\s+l['’]ordre|attitude\s+a\s+revoir|comportement\s+a\s+revoir)\b/i,
      negateRe: /\b(comportement\s+exemplaire|attitude\s+irreprochable|respectueux|respectueuse)\b/i,
    },
    // --- POSITIFS ---
    {
      id: 'serieux_travail',
      polarity: 'pos',
      label: 'sérieux et régularité',
      posRe: /\b(serieux|serieuse|travail\s+regulier|travail\s+serieux|travail\s+applique|applique\w*|consciencieu\w*|assidu\w*|volontaire|implique\w*|investi\w*|efforts?\s+reguliers?|travail\s+de\s+qualite|travail\s+soigne)\b/i,
      negateRe: /\b(manque\s+de\s+serieux|peu\s+serieux|peu\s+serieuse|pas\s+serieux|peu\s+impliqu\w*|peu\s+investi\w*|pas\s+assez\s+impliqu\w*|travail\s+irregulier|manque\s+d['’]implication)\b/i,
    },
    {
      id: 'excellence_resultats',
      polarity: 'pos',
      label: 'très bons résultats',
      posRe: /\b(excellent\w*|remarquable\w*|tres\s+bon\s+trimestre|tres\s+bons?\s+resultats?|tres\s+satisfaisant\w*|brillant\w*|solide\w*|grande\s+maitrise|acquis\s+solides|felicitations)\b/i,
      negateRe: /\b(peu\s+satisfaisant|pas\s+satisfaisant|insuffisant)\b/i,
    },
    {
      id: 'participation_active',
      polarity: 'pos',
      label: 'très bonne participation orale',
      posRe: /\b(participe\s+(?:activement|beaucoup|tres\s+bien|regulierement|volontiers|avec\s+pertinence|positivement)|participation\s+(?:active|tres\s+active|positive|tres\s+positive|pertinente|dynamique|reguliere|soutenue|exemplaire|remarquable|moteur)|(?:tres\s+bonne|excellente|bonne|belle|grande)\s+participation|interventions?\s+(?:pertinentes?|regulieres?|constructives?|de\s+qualite)|dynamique\s+a\s+l['’]oral|tres\s+acti[fv]e?\s+a\s+l['’]oral|oral\s+de\s+qualite|tres\s+bon\s+oral|moteur\s+en\s+classe|moteur\s+a\s+l['’]oral)\b/i,
      negateRe: /\b(ne\s+participe\s+pas|participe\s+(?:peu|trop\s+peu)|participation\s+(?:insuffisante|timide|faible|discrete|trop\s+timide|a\s+developper|inexistante)|peu\s+de\s+participation|pas\s+de\s+participation|sans\s+participation|gagnerait\s+a\s+participer)\b/i,
    },
    {
      id: 'attitude_positive',
      polarity: 'pos',
      label: 'attitude positive et respectueuse',
      posRe: /\b(agreable|attitude\s+positive|comportement\s+exemplaire|exemplaire|respectueu\w*|attentif|attentive|calme\s+et|ecoute|bonne\s+attitude|etat\s+d['’]esprit\s+positif|souriant\w*|cooperative|cooperatif|entraide)\b/i,
      negateRe: /\b(peu\s+attentif|peu\s+attentive|inattentif|inattentive|attitude\s+a\s+revoir|attitude\s+desinvolte)\b/i,
    },
    {
      id: 'progres',
      polarity: 'pos',
      label: 'progrès notables',
      posRe: /\b(progres|progression|en\s+progres|a\s+progresse|nette\s+amelioration|encourag\w*|efforts?\s+payants?|en\s+hausse|mieux\s+en\s+fin\s+de)\b/i,
      negateRe: /\b(pas\s+de\s+progres|aucun\s+progres)\b/i,
    },
    {
      id: 'autonomie_methode',
      polarity: 'pos',
      label: 'autonomie et rigueur',
      posRe: /\b(autonome|autonomie|rigoureu\w*|methode|methodique|organise\w*|soigne\w*|esprit\s+d['’]analyse|reflexion\s+fine|curiosite|curieux|curieuse)\b/i,
      negateRe: /\b(manque\s+d['’]autonomie|manque\s+de\s+rigueur|manque\s+de\s+methode|peu\s+autonome|manque\s+d['’]organisation|manque\s+de\s+soin)\b/i,
    },
    {
      id: 'potentiel',
      polarity: 'pos',
      label: 'potentiel / capacités',
      posRe: /\b(capacites?|potentiel|peut\s+mieux\s+faire|capable\s+de\s+mieux|bonnes?\s+capacites?|a\s+les\s+moyens\s+de)\b/i,
      negateRe: null,
    },
  ];

  function analyzeStudentSubjects(student) {
    const subjects = Array.isArray(student.subjects) ? student.subjects : [];
    const themeHits = {};
    for (const rule of THEME_RULES) {
      themeHits[rule.id] = { count: 0, subjects: [], label: rule.label, polarity: rule.polarity };
    }

    const poleStats = {
      sciences: { sum: 0, count: 0 },
      lettres: { sum: 0, count: 0 },
      pratique: { sum: 0, count: 0 },
    };

    for (const subj of subjects) {
      const txt = norm(subj.comment || '');
      const pole = getPole(subj.name);
      if (poleStats[pole] && typeof subj.average === 'number') {
        poleStats[pole].sum += subj.average;
        poleStats[pole].count += 1;
      }

      if (!txt) continue;

      for (const rule of THEME_RULES) {
        if (rule.posRe.test(txt)) {
          if (rule.negateRe && rule.negateRe.test(txt)) {
            continue;
          }
          themeHits[rule.id].count += 1;
          themeHits[rule.id].subjects.push(subj.name);
        }
      }
    }

    // Calcul des moyennes par pôle
    const poleAverages = {};
    for (const [k, st] of Object.entries(poleStats)) {
      poleAverages[k] = st.count > 0 ? Math.round((st.sum / st.count) * 10) / 10 : null;
    }

    // Détection d'un contraste significatif entre pôles (écart >= 2.2 points)
    let poleContrast = null;
    if (poleAverages.sciences !== null && poleAverages.lettres !== null) {
      const diff = poleAverages.sciences - poleAverages.lettres;
      if (diff >= 2.2) {
        poleContrast = { strong: 'scientifiques', weak: 'littéraires et linguistiques', diff };
      } else if (diff <= -2.2) {
        poleContrast = { strong: 'littéraires et linguistiques', weak: 'scientifiques', diff: -diff };
      }
    }

    // Classement des thèmes positifs et négatifs
    const posThemes = Object.entries(themeHits)
      .filter(([, v]) => v.polarity === 'pos' && v.count > 0)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([id, v]) => ({ id, ...v }));

    const negThemes = Object.entries(themeHits)
      .filter(([, v]) => v.polarity === 'neg' && v.count > 0)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([id, v]) => ({ id, ...v }));

    const totalSubjects = Math.max(subjects.length, 1);
    const bavCount = themeHits.bavardages.count;
    const impNegCount = themeHits.manque_implication.count;
    const serPosCount = themeHits.serieux_travail.count;

    // Pré-suggestion des 2 curseurs à 3 niveaux (modifiable manuellement par l'enseignant)
    // Significatif : bavardages === 2 (si >= 3 matières ou >= 30 % des matières)
    let suggestedBavardages = 0;
    if (bavCount >= 3 || (totalSubjects >= 3 && bavCount / totalSubjects >= 0.3)) {
      suggestedBavardages = 2; // Trop de bavardages (SIGNIFICATIF)
    } else if (bavCount >= 1) {
      suggestedBavardages = 1; // Occasionnels
    }

    // Significatif : implication === 0 (si >= 3 matières ou >= 30 % mentionnent manque de travail/implication)
    let suggestedImplication = 1;
    if (impNegCount >= 3 || (totalSubjects >= 3 && impNegCount / totalSubjects >= 0.3)) {
      suggestedImplication = 0; // Trop peu impliqué (SIGNIFICATIF)
    } else if (serPosCount >= 3 || (totalSubjects >= 3 && serPosCount / totalSubjects >= 0.4 && impNegCount === 0)) {
      suggestedImplication = 2; // Très bonne implication
    }

    return {
      subjectCount: subjects.length,
      themeHits,
      posThemes,
      negThemes,
      poleAverages,
      poleContrast,
      suggestedBavardages,
      suggestedImplication,
    };
  }

  function suggestMention(student, thresholds) {
    const t = thresholds || { felicitations: 16, compliments: 14, encouragements: 12 };
    const avg = student.generalAverage;
    const analysis = student.nlpAnalysis || analyzeStudentSubjects(student);
    const strongBav = student.bavardages === 2;
    const lowImp = student.implication === 0;
    const behaviorAlert = analysis.themeHits.comportement_alerte && analysis.themeHits.comportement_alerte.count >= 2;

    if ((strongBav || behaviorAlert) && lowImp) {
      return 'Mise en garde travail et comportement';
    }
    if (behaviorAlert || (strongBav && avg !== null && avg < 11)) {
      return 'Mise en garde comportement';
    }
    if (lowImp && (avg === null || avg < 10.5)) {
      return 'Mise en garde travail';
    }

    if (avg !== null) {
      if (avg >= t.felicitations && !strongBav && !lowImp && !behaviorAlert) {
        return 'Félicitations';
      }
      if (avg >= t.compliments && !strongBav && !lowImp && !behaviorAlert) {
        return 'Compliments';
      }
      if (avg >= t.encouragements && !lowImp) {
        return 'Encouragements';
      }
      // Encouragements valorisant le sérieux ou les progrès même sous le seuil
      if (
        avg >= 10 &&
        !strongBav &&
        !lowImp &&
        ((analysis.themeHits.serieux_travail && analysis.themeHits.serieux_travail.count >= 3) ||
          (analysis.themeHits.progres && analysis.themeHits.progres.count >= 2))
      ) {
        return 'Encouragements';
      }
    }
    return '';
  }

  global.AppNLP = {
    analyzeStudentSubjects,
    suggestMention,
    getPole,
  };
})(window);
