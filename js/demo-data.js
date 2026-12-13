/**
 * demo-data.js — Jeux de démonstration 100 % fictifs pour tester immédiatement l'application
 * sans importer de vraies données élèves.
 */
(function (global) {
  'use strict';

  function buildDemoTechnoClass(level) {
    const uid = global.AppStorage.uid;
    const is3e = level === '3e';
    const is4e = level === '4e';
    const classKey = is3e ? '3A' : is4e ? '4C' : '5A';
    const name = is3e ? '3ème A (Démo)' : is4e ? '4ème C (Démo)' : '5ème A (Démo)';

    const base = [
      { lastName: 'BERNARD', firstName: 'Chloé', gender: 'F', t1: 17.1, t2: 17.4, t3: 17.8, bavardages: 0, implication: 2, competence: 'projet' },
      { lastName: 'MOREAU', firstName: 'Lucas', gender: 'M', t1: 12.6, t2: 14.8, t3: 16.1, bavardages: 1, implication: 2, competence: 'prog' },
      { lastName: 'PETIT', firstName: 'Inès', gender: 'F', t1: 14.6, t2: 13.2, t3: 14.5, bavardages: 2, implication: 1, competence: '' },
      { lastName: 'ROUX', firstName: 'Enzo', gender: 'M', t1: 12.4, t2: 10.2, t3: 9.1, bavardages: 2, implication: 0, competence: '' },
      { lastName: 'FOURNIER', firstName: 'Lina', gender: 'F', t1: 10.5, t2: 11.8, t3: 13.4, bavardages: 0, implication: 1, competence: 'ilot' },
      { lastName: 'GIRARD', firstName: 'Nolan', gender: 'M', t1: 8.8, t2: 8.5, t3: 10.4, bavardages: 1, implication: 0, competence: '' },
      { lastName: 'LEFEBVRE', firstName: 'Manon', gender: 'F', t1: 15.6, t2: 15.9, t3: 16.2, bavardages: 0, implication: 2, competence: 'cao' },
    ];

    function makeTermStudents(termKey) {
      return base.map((b) => ({
        id: uid('st'),
        lastName: b.lastName,
        firstName: b.firstName,
        gender: b.gender,
        average: b[termKey],
        bavardages: b.bavardages,
        implication: b.implication,
        evolution: 'stable',
        competence: b.competence,
        extraNote: '',
        appreciation: '',
        variantIndex: 0,
        validated: false,
        copied: false,
        termHistory: null,
      }));
    }

    const terms = {
      '1': { fileName: `1T_${classKey}.xlsx`, students: makeTermStudents('t1') },
      '2': { fileName: `2T_${classKey}.xlsx`, students: makeTermStudents('t2') },
      '3': { fileName: `3T_${classKey}.xlsx`, students: makeTermStudents('t3') },
    };

    return {
      id: uid('cls'),
      name,
      classKey,
      level: level || '5e',
      period: 'Trimestre 2',
      students: terms['2'].students.map((s) => ({ ...s })),
      archive: { className: name, level: level || '5e', terms },
      classAppreciation: '',
      classVariantIndex: 0,
      classOptions: { ambiance: 'auto', extraNote: '' },
    };
  }

  function buildDemoPPStudents(thresholds) {
    const uid = global.AppStorage.uid;
    const raw = [
      {
        lastName: 'BERNARD', firstName: 'Chloé', gender: 'F', generalAverage: 17.2,
        subjects: [
          { name: 'Français', average: 17.5, comment: 'Excellent trimestre, travail sérieux et très soigné. Participation active et pertinente.' },
          { name: 'Mathématiques', average: 18.0, comment: 'Très solide, élève autonome, rigoureuse et agréable en classe.' },
          { name: 'Histoire-Géographie', average: 16.5, comment: 'Très bon trimestre, travail régulier et esprit d’analyse déjà fin.' },
          { name: 'Anglais', average: 17.0, comment: 'Excellente participation orale, attitude exemplaire, aucun bavardage.' },
          { name: 'SVT', average: 16.8, comment: 'Élève curieuse, rigoureuse et très sérieuse. Bravo !' },
          { name: 'Technologie', average: 17.4, comment: 'Excellente maîtrise de la démarche de projet, très autonome en îlot.' },
        ],
      },
      {
        lastName: 'MOREAU', firstName: 'Lucas', gender: 'M', generalAverage: 14.3,
        subjects: [
          { name: 'Français', average: 12.2, comment: 'Ensemble correct, élève sérieux mais encore un peu discret à l’oral. Manque parfois de rigueur à l’écrit.' },
          { name: 'Mathématiques', average: 16.0, comment: 'Très bon trimestre, de réelles facilités et un travail sérieux.' },
          { name: 'Histoire-Géographie', average: 13.0, comment: 'Bon trimestre, attitude positive et en progrès sur la méthode.' },
          { name: 'Anglais', average: 12.5, comment: 'Résultats convenables, doit oser prendre la parole plus souvent.' },
          { name: 'SVT', average: 15.6, comment: 'Très satisfaisant, élève attentif et en progrès constants.' },
          { name: 'Technologie', average: 16.2, comment: 'Très bonne implication en programmation, autonome et moteur.' },
        ],
      },
      {
        lastName: 'PETIT', firstName: 'Inès', gender: 'F', generalAverage: 12.6,
        subjects: [
          { name: 'Français', average: 13.0, comment: 'De bonnes capacités mais trop de bavardages en cours qui gênent la concentration.' },
          { name: 'Mathématiques', average: 11.8, comment: 'Ensemble correct, mais élève bavarde qui se laisse distraire par ses camarades.' },
          { name: 'Histoire-Géographie', average: 13.2, comment: 'Bon potentiel et bonne participation, attention toutefois aux bavardages fréquents.' },
          { name: 'Anglais', average: 13.8, comment: 'Aisance à l’oral, mais doit canaliser son agitation et ses bavardages.' },
          { name: 'SVT', average: 11.5, comment: 'Résultats corrects, manque parfois d’organisation dans le cahier.' },
          { name: 'Technologie', average: 12.4, comment: 'Résultats convenables, mais des bavardages trop présents en îlot.' },
        ],
      },
      {
        lastName: 'ROUX', firstName: 'Enzo', gender: 'M', generalAverage: 9.4,
        subjects: [
          { name: 'Français', average: 8.5, comment: 'Trimestre insuffisant. Manque d’implication dans le travail et trop de bavardages en classe.' },
          { name: 'Mathématiques', average: 9.0, comment: 'Résultats fragiles, devoirs non faits régulièrement et attitude dissipée.' },
          { name: 'Histoire-Géographie', average: 9.5, comment: 'Peu investi en classe, bavardages incessants qui nuisent au travail.' },
          { name: 'Anglais', average: 10.2, comment: 'Des capacités mais manque de travail personnel et manque de concentration.' },
          { name: 'SVT', average: 9.2, comment: 'Travail insuffisant et trop passif. Oublis de matériel fréquents.' },
          { name: 'Technologie', average: 10.0, comment: 'Trop de bavardages et un investissement trop faible malgré des capacités.' },
        ],
      },
      {
        lastName: 'FOURNIER', firstName: 'Lina', gender: 'F', generalAverage: 11.5,
        subjects: [
          { name: 'Français', average: 11.8, comment: 'Élève sérieuse et volontaire, en nets progrès au fil du trimestre.' },
          { name: 'Mathématiques', average: 10.4, comment: 'Encore quelques fragilités mais un travail régulier et des efforts payants.' },
          { name: 'Histoire-Géographie', average: 12.0, comment: 'Attitude agréable et respectueuse, travail appliqué. Doit oser participer davantage.' },
          { name: 'Anglais', average: 11.5, comment: 'Discrète à l’oral mais sérieuse, progrès encourageants.' },
          { name: 'SVT', average: 11.8, comment: 'Travail sérieux et régulier, attitude très positive en classe.' },
          { name: 'Technologie', average: 11.6, comment: 'Élève calme et coopérative en îlot, progression encourageante.' },
        ],
      },
    ];

    return raw.map((item) => {
      const st = {
        id: uid('pp'),
        ...item,
        bavardages: 0,
        implication: 1,
        nlpAnalysis: null,
        mention: '',
        extraNote: '',
        appreciation: '',
        variantIndex: 0,
        validated: false,
        copied: false,
      };
      if (global.AppNLP) {
        st.nlpAnalysis = global.AppNLP.analyzeStudentSubjects(st);
        st.bavardages = st.nlpAnalysis.suggestedBavardages;
        st.implication = st.nlpAnalysis.suggestedImplication;
        st.mention = global.AppNLP.suggestMention(st, thresholds);
      }
      return st;
    });
  }

  global.AppDemo = {
    buildDemoTechnoClass,
    buildDemoPPStudents,
  };
})(window);
