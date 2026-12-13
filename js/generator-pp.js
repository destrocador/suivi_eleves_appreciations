/**
 * generator-pp.js — Générateur rédactionnel naturel pour le Professeur Principal (5ème)
 *  - Module 3 : Appréciation générale individuelle synthétisant les appréciations des collègues (PDF Pronote)
 *  - Module 4 : Appréciation générale de la classe synthétisant l'ensemble des appréciations générales individuelles
 *
 * Règles métier impératives :
 *  - Bavardages (0/1/2) -> pris en compte UNIQUEMENT si niveau 2 (Trop de bavardages = significatif).
 *  - Implication (0/1/2) -> pris en compte UNIQUEMENT si niveau 0 (Trop peu impliqué = significatif).
 *  - Élève sans note ni appréciation exploitable -> « Non évalué(e) ce trimestre. » + alertes significatives / remarque libre / mention éventuelles.
 *  - Anti-répétition à l'échelle de la classe + cohérence de voix (prénom / impersonnel / vouvoiement / tutoiement).
 */
(function (global) {
  'use strict';

  function pick(arr, seed) {
    if (!arr || !arr.length) return '';
    return arr[Math.abs(seed) % arr.length];
  }

  function pickUnique(arr, seed, usedTracker, namespace) {
    if (global.AppGenTechno && global.AppGenTechno.pickUnique) {
      return global.AppGenTechno.pickUnique(arr, seed, usedTracker, namespace);
    }
    return pick(arr, seed);
  }

  function g(gender, masc, fem, neutral) {
    if (gender === 'F') return fem;
    if (gender === 'M') return masc;
    return neutral !== undefined ? neutral : masc;
  }

  function getPeriodLabel(period) {
    const p = String(period || 'Trimestre 1').toLowerCase();
    return p.includes('semestre') ? 'semestre' : 'trimestre';
  }

  function resolvePPLevel(ppClassMeta) {
    if (ppClassMeta && ppClassMeta.level && /^(6e|5e|4e|3e)$/.test(ppClassMeta.level)) {
      return ppClassMeta.level;
    }
    const name = String((ppClassMeta && ppClassMeta.name) || '');
    if (global.AppImporters && global.AppImporters.normalizeClassInfo && name) {
      return global.AppImporters.normalizeClassInfo(name).level || '5e';
    }
    if (/(?:^|[^0-9])3/.test(name)) return '3e';
    if (/(?:^|[^0-9])4/.test(name)) return '4e';
    if (/(?:^|[^0-9])6/.test(name)) return '6e';
    return '5e';
  }

  function getBand(avg) {
    if (avg === null || avg === undefined || Number.isNaN(avg)) return 'unknown';
    if (avg >= 16.5) return 'excellent';
    if (avg >= 14.5) return 'tres_bon';
    if (avg >= 12.5) return 'bon';
    if (avg >= 10.5) return 'satisfaisant';
    if (avg >= 9) return 'fragile';
    return 'insuffisant';
  }

  function formatMentionSentence(mention) {
    const m = String(mention || '').trim();
    if (!m) return '';
    if (m === 'Félicitations') return 'Félicitations du conseil de classe.';
    if (m === 'Compliments') return 'Compliments du conseil de classe.';
    if (m === 'Encouragements') return 'Encouragements du conseil de classe.';
    if (m === 'Mise en garde travail') return 'Mise en garde travail.';
    if (m === 'Mise en garde comportement') return 'Mise en garde comportement.';
    if (m === 'Mise en garde travail et comportement') return 'Mise en garde travail et comportement.';
    return m.endsWith('.') ? m : m + '.';
  }

  function hasSubstantiveColleagueData(student) {
    const subjects = Array.isArray(student.subjects) ? student.subjects : [];
    const nonEvalRe = /^(non\s+[eé]valu[eé]e?|non\s+not[eé]e?|absent[e]?|dispens[eé]e?|n\.?not\.?|abs\.?|disp\.?|n[eé]ant|ras|r\.a\.s\.?|—|-)\.?$/i;
    return subjects.some((s) => {
      if (typeof s.average === 'number' && Number.isFinite(s.average)) return true;
      const c = String(s.comment || '').trim();
      return c.length > 3 && !nonEvalRe.test(c);
    });
  }

  function buildPPAlertSentence(sigBavardages, sigLowImplication, gender, fn, useFn, seed, usedTracker, level) {
    const lvl = level || '5e';
    const e = g(gender, '', 'e', '');
    if (sigBavardages && sigLowImplication) {
      return pickUnique(
        [
          `Les enseignants relèvent de manière convergente des bavardages excessifs et un manque d’implication qui freinent les progrès.`,
          `Des bavardages trop fréquents et un investissement nettement insuffisant nuisent au sérieux du travail dans plusieurs matières.`,
          useFn
            ? `${fn} se disperse trop dans les bavardages et ne s’implique pas assez dans son travail personnel.`
            : `Trop de bavardages en classe et un travail personnel insuffisant empêchent de progresser sereinement.`,
          `L’équipe pédagogique alerte sur des bavardages incessants et un engagement bien trop faible face aux apprentissages.`,
        ],
        seed + 1,
        usedTracker,
        'pp_alert_both'
      );
    }
    if (sigBavardages) {
      return pickUnique(
        [
          `Plusieurs professeurs signalent des bavardages trop fréquents qui nuisent à la concentration en cours.`,
          `L’attitude reste trop bavarde dans plusieurs disciplines, ce qui empêche de tirer pleinement profit des séances.`,
          useFn
            ? `${fn} gagne à canaliser des bavardages encore trop présents dans plusieurs matières.`
            : `Les bavardages trop réguliers constituent le principal frein relevé par l’équipe enseignante.`,
          `L’agitation et les bavardages perturbent encore trop souvent l’écoute en classe.`,
        ],
        seed + 1,
        usedTracker,
        'pp_alert_bav'
      );
    }
    if (sigLowImplication) {
      return pickUnique(
        [
          `L’équipe pédagogique constate un manque d’implication dans le travail qui limite nettement la réussite.`,
          `L’investissement personnel demeure trop insuffisant dans plusieurs matières pour exploiter pleinement ses capacités.`,
          useFn
            ? `${fn} reste trop en retrait dans le travail demandé et doit s’impliquer beaucoup plus régulièrement.`
            : `Un manque d’engagement face au travail scolaire freine l’acquisition des bases de ${lvl}.`,
          `Les professeurs soulignent un travail trop superficiel qui ne permet pas de consolider les acquis.`,
        ],
        seed + 1,
        usedTracker,
        'pp_alert_imp'
      );
    }
    return '';
  }

  /**
   * Met systématiquement en valeur une très bonne participation orale dès qu'elle est notée
   * dans plusieurs matières du bulletin (count >= 2).
   */
  function buildStrongParticipationSentence(partHit, fn, voice, seed, usedTracker) {
    if (!partHit || partHit.count < 2) return '';
    const useFn = voice === 'prenom' && Boolean(fn);
    const many = partHit.count >= 3;
    const list = many
      ? [
          useFn
            ? `${fn} se distingue par une très bonne participation orale, saluée dans de nombreuses disciplines.`
            : `Une très bonne participation orale en classe, remarquée et appréciée dans de nombreuses matières.`,
          `La très bonne participation en classe constitue un véritable point fort souligné par l’ensemble de l’équipe.`,
          `Plusieurs professeurs saluent une participation orale très active, régulière et pertinente.`,
        ]
      : [
          useFn
            ? `${fn} fait preuve d’une très bonne participation orale, soulignée par plusieurs enseignants.`
            : `La très bonne participation en classe est soulignée par plusieurs enseignants.`,
          `Plusieurs professeurs relèvent une participation orale très active et pertinente.`,
          `L’implication orale dynamique et constructive est particulièrement appréciée dans plusieurs matières.`,
        ];
    return pickUnique(list, seed + 5, usedTracker, 'pp_strong_part');
  }

  function buildPPOpening(band, tone, per, gender, fn, voice, sigBav, sigImp, seed, usedTracker, level) {
    const lvl = level || '5e';
    const useFn = voice === 'prenom' && Boolean(fn);
    const deFn = global.AppGenTechno && fn ? global.AppGenTechno.deName(fn) : 'de ' + fn;
    const e = g(gender, '', 'e', '');

    // --- OUVERTURES FUSIONNÉES (résultats + alerte significative) ---
    if (sigImp && (band === 'excellent' || band === 'tres_bon' || band === 'bon')) {
      if (sigBav) {
        const list = [
          useFn
            ? `${fn} obtient des résultats généraux encore satisfaisants grâce à de réelles facilités, mais des bavardages trop fréquents et un manque d’implication freinent nettement son parcours.`
            : `Les résultats d’ensemble restent convenables grâce à de réelles facilités, mais des bavardages excessifs et un manque d’implication limitent clairement la réussite.`,
          `Un potentiel certain dans plusieurs matières, trop souvent gâché par des bavardages répétés et un investissement insuffisant.`,
        ];
        return { text: pickUnique(list, seed, usedTracker, 'pp_fused_both_hi'), alertMerged: true };
      }
      const list = [
        useFn
          ? `${fn} maintient des résultats généraux satisfaisants, mais ceux-ci reposent surtout sur des facilités plutôt que sur une réelle implication.`
          : `Les résultats généraux restent satisfaisants ce ${per}, mais l’équipe souligne un manque d’implication qui empêche d’aller plus loin.`,
        `Un niveau global honorable qui pourrait être bien supérieur avec un investissement plus soutenu dans le travail personnel.`,
      ];
      return { text: pickUnique(list, seed, usedTracker, 'pp_fused_imp_hi'), alertMerged: true };
    }

    if (sigBav && !sigImp && (band === 'excellent' || band === 'tres_bon' || band === 'bon')) {
      const list = [
        useFn
          ? `${fn} réalise un ${band === 'bon' ? 'bon' : 'très bon'} ${per} sur le plan des résultats, mais des bavardages trop présents dans plusieurs matières dispersent encore son attention.`
          : `Des résultats d’ensemble ${band === 'bon' ? 'positifs' : 'très satisfaisants'}, ternis toutefois par des bavardages trop fréquents relevés dans plusieurs cours.`,
        useFn
          ? `Malgré un ${band === 'bon' ? 'bon' : 'très bon'} bilan scolaire, ${fn} reste trop bavard${e} en classe selon plusieurs enseignants.`
          : `Un bon potentiel et des acquis solides, mais une attitude encore trop bavarde qui nuit à la sérénité des cours.`,
      ];
      return { text: pickUnique(list, seed, usedTracker, 'pp_fused_bav_hi'), alertMerged: true };
    }

    if (sigBav && sigImp && (band === 'satisfaisant' || band === 'fragile' || band === 'insuffisant')) {
      const list = [
        useFn
          ? `Le bilan général ${deFn} reste ${band === 'satisfaisant' ? 'très moyen' : 'insuffisant'}, lourdement pénalisé par des bavardages incessants et un manque d’implication dans le travail.`
          : `Un ${per} ${band === 'satisfaisant' ? 'trop juste' : 'insuffisant'} dans l’ensemble : les bavardages excessifs et le manque d’implication pénalisent la majorité des matières.`,
        `Des résultats en deçà des attendus de ${lvl}, conséquence directe d’une attitude trop bavarde et d’un investissement scolaire trop faible.`,
      ];
      return { text: pickUnique(list, seed, usedTracker, 'pp_fused_both_lo'), alertMerged: true };
    }

    // --- OUVERTURES STANDARDS ---
    const openings = {
      excellent: {
        bienveillant: [
          useFn ? `${fn} réalise un excellent ${per} dans l’ensemble des disciplines, salué à l’unanimité par l’équipe pédagogique.` : `Un excellent ${per} dans l’ensemble des disciplines, unanimement salué par l’équipe pédagogique.`,
          `Très belle réussite globale sur cette période : les résultats sont remarquables dans la quasi-totalité des matières.`,
          useFn ? `Bravo à ${fn} pour ce parcours exemplaire en ${lvl}, avec des acquis d’une très grande solidité.` : `Un bilan général remarquable, reflet d’une très grande maîtrise des attendus de ${lvl}.`,
          `Des résultats d’excellence dans l’ensemble du bulletin, portés par une grande finesse de réflexion.`,
        ],
        equilibre: [
          useFn ? `Excellent ${per} d’ensemble pour ${fn} : les résultats sont très solides dans toutes les disciplines.` : `Excellent ${per} d’ensemble, avec des acquis remarquables dans la quasi-totalité des matières.`,
          `Un bilan général de très haut niveau, qui témoigne d’une parfaite appropriation des attendus de ${lvl}.`,
          useFn ? `${fn} signe un ${per} exemplaire, salué par l’ensemble des professeurs.` : `Résultats d’excellence sur tout le bulletin, sans point faible notable.`,
          `Une réussite globale remarquable qui place l’élève parmi les moteurs de la classe.`,
        ],
        encourageant: [
          useFn ? `Un superbe ${per} de ${lvl} pour ${fn}, avec des résultats d’ensemble exemplaires !` : `Un superbe ${per} de ${lvl}, avec des résultats d’ensemble exemplaires !`,
          `Bravo pour cet excellent bilan général, souligné avec enthousiasme par toute l’équipe enseignante !`,
          useFn ? `${fn} accomplit un parcours brillant dans toutes les disciplines ce ${per}.` : `Très belle réussite globale : toutes les matières sont maîtrisées avec aisance.`,
        ],
        exigeant: [
          useFn ? `${fn} réalise un excellent ${per} : les attendus de ${lvl} sont pleinement maîtrisés dans l’ensemble des matières.` : `Excellent ${per} : les exigences de la ${lvl} sont parfaitement maîtrisées dans toutes les disciplines.`,
          `Un très haut niveau d’ensemble, constant d’une matière à l’autre.`,
          `Bilan général irréprochable sur le plan des résultats et des méthodes.`,
        ],
      },
      tres_bon: {
        bienveillant: [
          useFn ? `${fn} réalise un très bon ${per} d’ensemble, avec des résultats solides et réguliers.` : `Un très bon ${per} d’ensemble, avec des résultats solides et réguliers.`,
          `Très bon bilan général sur cette période : l’équipe pédagogique apprécie la qualité du parcours.`,
          useFn ? `De très beaux résultats pour ${fn} dans la grande majorité des matières de ${lvl}.` : `Un ensemble très positif dans la quasi-totalité des disciplines.`,
          `Bilan très satisfaisant, avec des bases bien installées dans l’ensemble du bulletin.`,
        ],
        equilibre: [
          useFn ? `Très bon ${per} pour ${fn} dans l’ensemble des disciplines, avec des acquis bien installés.` : `Très bon ${per} dans l’ensemble des disciplines, avec des acquis solides.`,
          `Un bilan général très satisfaisant et équilibré sur la majorité des matières.`,
          useFn ? `${fn} répond très favorablement aux attendus de la classe de ${lvl}.` : `Des résultats très solides et constants dans presque toutes les disciplines.`,
          `Ensemble très positif qui témoigne d’une belle aisance scolaire.`,
        ],
        encourageant: [
          useFn ? `Très bon ${per} de ${lvl} pour ${fn} ! Les bases sont solides dans l’ensemble des matières.` : `Très bon ${per} de ${lvl} ! Les bases sont solides dans l’ensemble des disciplines.`,
          `De très bons résultats généraux qui récompensent une belle dynamique d’ensemble.`,
          `Un bilan très encourageant et solide sur la quasi-totalité du bulletin.`,
        ],
        exigeant: [
          useFn ? `Très bon ${per} d’ensemble pour ${fn} ; le niveau général répond pleinement aux attentes de la ${lvl}.` : `Très bon ${per} d’ensemble ; le niveau général répond pleinement aux exigences de ${lvl}.`,
          `Résultats très satisfaisants dans la plupart des disciplines, avec encore une marge vers l’excellence.`,
          `Un bilan solide et régulier sur l’ensemble des matières.`,
        ],
      },
      bon: {
        bienveillant: [
          useFn ? `${fn} réalise un bon ${per} d’ensemble, avec des résultats satisfaisants dans la plupart des matières.` : `Un bon ${per} d’ensemble, avec des résultats satisfaisants dans la plupart des disciplines.`,
          `Bilan général positif sur cette période : les acquis essentiels de ${lvl} sont bien en place.`,
          useFn ? `De bons résultats pour ${fn}, qui prend bien ses repères en classe de ${lvl}.` : `Un ensemble positif et encourageant sur la majorité des matières.`,
          `Un bon niveau global, avec des bases saines pour la suite de l’année.`,
        ],
        equilibre: [
          useFn ? `Bon ${per} pour ${fn} dans l’ensemble des disciplines, avec un niveau global satisfaisant.` : `Bon ${per} dans l’ensemble des disciplines, avec un bilan équilibré.`,
          `Un bilan général positif : la majorité des matières donne satisfaction.`,
          useFn ? `${fn} présente un niveau solide et globalement satisfaisant sur ce ${per}.` : `Ensemble satisfaisant dans l’ensemble, avec quelques matières encore perfectibles.`,
          `De bons acquis d’ensemble pour cette période de ${lvl}.`,
        ],
        encourageant: [
          useFn ? `Un bon ${per} d’ensemble pour ${fn} ! Des bases solides qui permettent de viser encore plus haut.` : `Un bon ${per} d’ensemble ! Des bases solides qui permettent d’envisager encore de beaux progrès.`,
          `Bilan général encourageant, porté par une dynamique positive dans plusieurs matières.`,
          `Un bon niveau global qui ouvre de belles perspectives pour la suite de la ${lvl}.`,
        ],
        exigeant: [
          useFn ? `Bon ${per} d’ensemble pour ${fn}, même si certaines disciplines peuvent encore être approfondies.` : `Bon ${per} d’ensemble, mais certains résultats peuvent encore être consolidés.`,
          `Niveau général satisfaisant, avec une marge de progression accessible en gagnant en rigueur.`,
          `Ensemble convenable et solide, qui gagnerait à viser plus haut dans quelques matières.`,
        ],
      },
      satisfaisant: {
        bienveillant: [
          useFn ? `${fn} réalise un ${per} globalement convenable, avec des résultats corrects mais parfois inégaux selon les matières.` : `Un ${per} globalement convenable, avec des résultats corrects mais inégaux selon les disciplines.`,
          `Bilan d’ensemble correct sur la période : l’essentiel est en cours d’acquisition.`,
          useFn ? `Les résultats ${deFn} sont honorables dans l’ensemble, même si plusieurs matières demandent encore à être consolidées.` : `Un ensemble correct qui reste perfectible dans certaines matières.`,
        ],
        equilibre: [
          useFn ? `Un ${per} moyen pour ${fn} dans l’ensemble, avec des résultats contrastés selon les disciplines.` : `Un ${per} moyen dans l’ensemble, avec des résultats contrastés selon les matières.`,
          `Ensemble convenable sur cette période, mais plusieurs disciplines restent à consolider.`,
          useFn ? `Le bilan ${deFn} demeure un peu irrégulier d’une matière à l’autre.` : `Des acquis corrects mais encore inégaux sur l’ensemble du bulletin.`,
        ],
        encourageant: [
          useFn ? `Un ${per} correct pour ${fn} : les bases sont là pour progresser nettement au prochain ${per}.` : `Un ${per} correct dans l’ensemble : les bases sont présentes pour progresser davantage.`,
          `Résultats globalement convenables ; une progression régulière est tout à fait à portée.`,
          `Un bilan honnête qui offre de vraies marges de progression pour la suite de la ${lvl}.`,
        ],
        exigeant: [
          useFn ? `Un ${per} tout juste convenable pour ${fn} : le niveau reste trop irrégulier entre les matières.` : `Un ${per} tout juste convenable : le niveau demeure trop inégal entre les disciplines.`,
          `Résultats moyens dans l’ensemble ; davantage de rigueur est attendu pour consolider l’année de ${lvl}.`,
        ],
      },
      fragile: {
        bienveillant: [
          useFn ? `${fn} connaît un ${per} fragile dans l’ensemble, malgré des points d’appui repérés dans certaines matières.` : `Un ${per} fragile dans l’ensemble, malgré des efforts repérés dans certaines disciplines.`,
          `Les résultats généraux restent encore un peu justes et demandent à être consolidés sereinement.`,
          useFn ? `Le bilan ${deFn} reste fragile ce ${per}, avec des notions de base à renforcer dans plusieurs matières.` : `Des résultats un peu justes sur la période, appelant un travail régulier de consolidation.`,
        ],
        equilibre: [
          useFn ? `Bilan général fragile pour ${fn} : des difficultés apparaissent dans plusieurs disciplines.` : `Bilan général fragile ce ${per} : des difficultés apparaissent dans plusieurs matières.`,
          `Un ${per} trop juste dans l’ensemble, nécessitant un travail de consolidation régulier.`,
          `Des acquis encore trop fragiles sur l’ensemble du bulletin de ${lvl}.`,
        ],
        encourageant: [
          useFn ? `Un ${per} encore fragile pour ${fn}, mais il ne faut pas se décourager : un travail ciblé portera ses fruits.` : `Un ${per} encore fragile, mais rien n’est figé avec un travail méthodique et régulier.`,
          `Les résultats restent justes ; en s’appuyant sur l’aide proposée au collège, une remontée est tout à fait possible.`,
        ],
        exigeant: [
          useFn ? `Un ${per} fragile pour ${fn} : les acquis attendus en ${lvl} ne sont pas suffisamment maîtrisés.` : `Un ${per} fragile : les attendus de ${lvl} ne sont pas encore maîtrisés de façon satisfaisante.`,
          `Bilan général trop juste, un sursaut méthodologique rapide est nécessaire.`,
        ],
      },
      insuffisant: {
        bienveillant: [
          useFn ? `${fn} traverse un ${per} difficile dans l’ensemble des matières : il faudra reprendre calmement les bases et s’appuyer sur l’aide proposée.` : `Un ${per} difficile dans l’ensemble des matières : il faudra reprendre calmement les bases avec un accompagnement régulier.`,
          `Des résultats généraux insuffisants ce ${per}, révélant des fragilités importantes à prendre en compte rapidement.`,
        ],
        equilibre: [
          useFn ? `Bilan général insuffisant pour ${fn} ce ${per} : les difficultés touchent la majorité des disciplines.` : `Bilan général insuffisant ce ${per} : les difficultés concernent la majorité des matières.`,
          `Un ${per} très fragile sur le plan des résultats, qui appelle une remobilisation rapide.`,
        ],
        encourageant: [
          useFn ? `Un ${per} compliqué pour ${fn}, mais une reprise méthodique des bases dès la rentrée peut inverser la tendance.` : `Un ${per} compliqué sur le plan scolaire, mais rien n’est figé avec une reprise régulière des bases.`,
          `Les résultats sont insuffisants ce ${per} ; un nouvel élan et l’appui des enseignants aideront à rebondir.`,
        ],
        exigeant: [
          useFn ? `Bilan général nettement insuffisant pour ${fn} dans la plupart des disciplines.` : `Bilan général nettement insuffisant dans la plupart des disciplines.`,
          `Résultats très en deçà des attendus de ${lvl} ; une réaction ferme et rapide est attendue.`,
        ],
      },
      unknown: {
        bienveillant: [
          useFn ? `Bilan général du ${per} pour ${fn}, établi à partir des retours de l’équipe pédagogique.` : `Bilan général du ${per} établi à partir des retours de l’équipe pédagogique.`,
        ],
        equilibre: [
          useFn ? `Synthèse du ${per} pour ${fn}, d’après les appréciations de l’équipe enseignante.` : `Synthèse du ${per} d’après les appréciations de l’équipe enseignante.`,
        ],
        encourageant: [
          `Bilan du ${per} offrant des repères utiles pour la suite de l’année de ${lvl}.`,
        ],
        exigeant: [
          `Synthèse du ${per} au regard des attendus de la classe de ${lvl}.`,
        ],
      },
    };

    const list = (openings[band] && openings[band][tone]) || (openings[band] && openings[band].equilibre) || openings.satisfaisant.equilibre;
    return {
      text: pickUnique(list, seed, usedTracker, 'pp_open_' + band + '_' + tone),
      alertMerged: false,
    };
  }

  /**
   * Repère d'éventuelles disciplines particulièrement réussies ou en contraste pour enrichir la synthèse PP.
   */
  function buildSubjectContrastSentence(student, analysis, seed, usedTracker) {
    const subjects = (student.subjects || []).filter((s) => typeof s.average === 'number' && Number.isFinite(s.average));
    if (analysis && analysis.poleContrast) {
      const strongSubjs = subjects
        .filter((s) => global.AppNLP && global.AppNLP.getPole(s.name) === (analysis.poleContrast.strong === 'scientifiques' ? 'sciences' : 'lettres'))
        .sort((a, b) => b.average - a.average)
        .slice(0, 2)
        .map((s) => s.name);

      const exampleSuffix = strongSubjs.length >= 2 ? ` (notamment en ${strongSubjs[0]} et en ${strongSubjs[1]})` : '';
      return pickUnique(
        [
          `L’aisance est plus marquée dans les matières ${analysis.poleContrast.strong}${exampleSuffix} que dans les disciplines ${analysis.poleContrast.weak}.`,
          `Un profil plus à l’aise dans le pôle ${analysis.poleContrast.strong === 'scientifiques' ? 'scientifique' : 'littéraire et linguistique'}${exampleSuffix}, tandis que les matières ${analysis.poleContrast.weak} demandent encore davantage d’efforts.`,
        ],
        seed + 4,
        usedTracker,
        'pp_pole'
      );
    }

    // Sinon, mentionner 1 à 2 matières très au-dessus de la moyenne générale si écart net (>= 2.5 pts)
    if (typeof student.generalAverage === 'number' && subjects.length >= 4) {
      const standouts = subjects
        .filter((s) => s.average >= 15.5 && s.average - student.generalAverage >= 2.5)
        .sort((a, b) => b.average - a.average)
        .slice(0, 2)
        .map((s) => s.name);
      if (standouts.length === 1) {
        return `À noter une belle réussite en ${standouts[0]}, qui peut servir de point d’appui.`;
      }
      if (standouts.length === 2) {
        return `À noter de très bons résultats en ${standouts[0]} et en ${standouts[1]}, qui constituent de solides points d’appui.`;
      }
    }
    return '';
  }

  function buildPPClosing(band, hasSignificantIssue, hits, per, voice, seed, usedTracker, level) {
    const lvl = level || '5e';
    const isTu = voice === 'tutoiement';
    const isVous = voice === 'vouvoiement';

    if (!hasSignificantIssue && (band === 'excellent' || band === 'tres_bon')) {
      const list = isTu
        ? [
            `Poursuis avec le même sérieux et la même curiosité au prochain ${per} !`,
            `Continue sur cette très belle voie tout au long de ton année de ${lvl}.`,
          ]
        : isVous
          ? [
              `Poursuivez avec le même sérieux et la même curiosité au prochain ${per} !`,
              `Continuez sur cette excellente voie tout au long de l’année de ${lvl}.`,
            ]
          : [
              `Une très belle dynamique à conserver tout au long de l’année de ${lvl}.`,
              `Un parcours exemplaire à poursuivre avec la même sérénité.`,
              `Une excellente lancée à entretenir au prochain ${per}.`,
            ];
      return pickUnique(list, seed + 3, usedTracker, 'pp_close_hi_' + voice);
    }

    if (hasSignificantIssue) {
      const list = isTu
        ? [
            `Un ressaisissement rapide sur l’attitude et le travail personnel est attendu au prochain ${per}.`,
            `Il faut vite te remobiliser pour réussir la suite de ton année de ${lvl}.`,
          ]
        : isVous
          ? [
              `Un ressaisissement rapide sur le comportement et le travail personnel est attendu au prochain ${per}.`,
              `Une remise en question rapide est indispensable pour réussir la suite de la ${lvl}.`,
            ]
          : [
              `Un ressaisissement rapide sur l’attitude en classe et le travail personnel est attendu dès le prochain ${per}.`,
              `Une remobilisation sérieuse s’impose pour aborder plus positivement la suite de la ${lvl}.`,
            ];
      return pickUnique(list, seed + 3, usedTracker, 'pp_close_iss_' + voice);
    }

    if (hits.participation_faible && hits.participation_faible.count >= 2 && (band === 'bon' || band === 'satisfaisant')) {
      const list = isTu
        ? [`N’hésite pas à prendre davantage confiance et à oser participer à l’oral.`]
        : isVous
          ? [`N’hésitez pas à prendre davantage confiance et à participer en classe.`]
          : [`En osant participer davantage en classe, les progrès se confirmeront encore.`];
      return pickUnique(list, seed + 3, usedTracker, 'pp_close_oral_' + voice);
    }

    const list = isTu
      ? [
          `En gardant un travail personnel régulier, tes progrès se confirmeront au prochain ${per}.`,
          `Poursuis tes efforts avec constance pour bien consolider ton année de ${lvl}.`,
        ]
      : isVous
        ? [
            `En consolidant la régularité du travail personnel, les progrès se confirmeront.`,
            `Poursuivez vos efforts avec constance pour conforter les acquis de ${lvl}.`,
          ]
        : [
            `Un travail personnel régulier permettra de conforter les acquis de ${lvl}.`,
            `En maintenant des efforts constants, la progression se confirmera au prochain ${per}.`,
          ];
    return pickUnique(list, seed + 3, usedTracker, 'pp_close_mid_' + voice);
  }

  /**
   * Sélectionne et adapte l'appréciation générale PP la plus fidèle depuis base_apprentissage_pp_general.json
   * en croisant la moyenne générale ET les thèmes dominants détectés dans toutes les matières des collègues.
   */
  function pickPersonalPPExample(
    student,
    ppClassMeta,
    settings,
    ppStyleExamples,
    analysis,
    band,
    fn,
    voice,
    tone,
    sigBavardages,
    sigLowImplication,
    seed,
    usedTracker
  ) {
    if (!ppStyleExamples || !ppStyleExamples.enabled || !Array.isArray(ppStyleExamples.items) || !ppStyleExamples.items.length) {
      return null;
    }
    const avg = typeof student.generalAverage === 'number' && Number.isFinite(student.generalAverage) ? student.generalAverage : null;
    if (avg === null) return null;

    const targetLevel = resolvePPLevel(ppClassMeta);
    const detectLvl =
      global.AppGenTechno && global.AppGenTechno.detectMentionedLevel
        ? global.AppGenTechno.detectMentionedLevel
        : () => '';

    const withAvg = ppStyleExamples.items.filter((ex) => {
      if (!ex || typeof ex.moyenne_generale !== 'number' || !Number.isFinite(ex.moyenne_generale) || !ex.appreciation_generale) {
        return false;
      }
      const exLevel = ex.niveau || detectLvl(ex.appreciation_generale);
      if (exLevel && exLevel !== targetLevel) return false;
      return true;
    });
    if (!withAvg.length) return null;

    // 1. Filtrage par proximité de moyenne générale (±1.5 pt -> même tranche -> ±2.8 pts)
    let pool = withAvg.filter((ex) => Math.abs(ex.moyenne_generale - avg) <= 1.5);
    if (!pool.length) pool = withAvg.filter((ex) => getBand(ex.moyenne_generale) === band);
    if (!pool.length) pool = withAvg.filter((ex) => Math.abs(ex.moyenne_generale - avg) <= 2.8);
    if (!pool.length) return null;

    // 2. Score multi-critères : proximité moyenne + correspondance des thèmes des collègues
    const hits = (analysis && analysis.themeHits) || {};
    const studentThemes = new Set();
    Object.keys(hits).forEach((k) => {
      if (hits[k] && hits[k].count >= 2) studentThemes.add(k);
    });
    if (sigBavardages) studentThemes.add('bavardages');
    if (sigLowImplication) studentThemes.add('manque_implication');

    const scored = pool.map((ex) => {
      const dist = Math.abs(ex.moyenne_generale - avg);
      const exThemes = Array.isArray(ex.themes_dominants) ? ex.themes_dominants : [];
      let overlap = 0;
      for (const th of exThemes) {
        if (studentThemes.has(th)) overlap += 1;
      }
      // Pénalise si l'exemple mentionne des bavardages alors que l'élève n'a pas l'alerte
      const lowEx = String(ex.appreciation_generale || '').toLowerCase();
      const exHasBav = /bavard|agit[eé]|dissip/.test(lowEx);
      const bavMismatchPenalty = exHasBav && !sigBavardages ? 2.5 : 0;
      // Bonus d'affinité avec le ton individuel choisi pour ce bulletin
      let toneBonus = 0;
      if (tone === 'exigeant' && /insuffisant|exig|imp[eé]rativement|sursaut|davantage|trop juste|manque|rigueur|doit\s+se/.test(lowEx)) {
        toneBonus = 0.8;
      } else if (tone === 'encourageant' && /courage|capable|progr[eè]s|potentiel|confiance|bravo|poursuiv|encourage/.test(lowEx)) {
        toneBonus = 0.8;
      } else if (tone === 'bienveillant' && /agr[eé]able|positif|efforts?|s[eé]rieu|volontaire|appliqu|soucieu/.test(lowEx)) {
        toneBonus = 0.8;
      }
      const score = dist - overlap * 0.9 - toneBonus + bavMismatchPenalty;
      return { ex, score };
    });
    scored.sort((a, b) => a.score - b.score);

    const topCandidates = scored.slice(0, Math.min(8, scored.length)).map((s) => s.ex);
    const vIdx = student.variantIndex || 0;
    if (vIdx >= topCandidates.length && vIdx % (topCandidates.length + 2) >= topCandidates.length) {
      return null;
    }

    const chosen = pickUnique(topCandidates, seed, usedTracker, 'pp_user_style_' + band);
    if (!chosen) return null;

    let text = String(chosen.appreciation_modele || chosen.appreciation_generale || '').trim();
    if (!text) return null;

    // Retire une éventuelle mention déjà collée dans l'exemple pour laisser la mention officielle en fin de synthèse
    text = text.replace(/\s*(Félicitations|Compliments|Encouragements|Tableau d['’]honneur|Mise en garde[^.]*)(\s+du conseil de classe)?\.?\s*$/i, '').trim();

    // Adaptation prénom / impersonnel avec gestion des élisions françaises
    const deFn = global.AppGenTechno && global.AppGenTechno.deName ? global.AppGenTechno.deName : (n) => 'de ' + n;
    if (text.includes('{prenom}')) {
      if (voice === 'prenom' && fn) {
        text = text.replace(/\b([dD])e\s+\{prenom\}/g, (_, d) => (d === 'D' ? 'D' : 'd') + deFn(fn).slice(1));
        text = text.replace(/\{prenom\}/g, fn);
      } else {
        text = text.replace(/\{prenom\}/g, (_, offset) => {
          const before = text.slice(0, offset);
          const atStart = offset === 0 || /[.!?]\s*$/.test(before);
          return atStart ? 'L’élève' : 'l’élève';
        });
      }
    } else if (voice === 'prenom' && fn && !text.includes(fn)) {
      text = text.replace(/\b[lL]['’]élève\b/, fn);
    }

    // Adaptation douce de la période (T1/T2/T3 ou Semestre)
    const rawPeriod = String((ppClassMeta && ppClassMeta.period) || (settings && settings.period) || 'Trimestre 1');
    const lowerPeriod = rawPeriod.toLowerCase();
    if (lowerPeriod.includes('trimestre 2') || lowerPeriod.includes('trimestre 3')) {
      text = text
        .replace(/\bCe premier bilan\b/g, 'Ce bilan')
        .replace(/\bpremier trimestre\b/gi, 'trimestre')
        .replace(/\bsecond trimestre\b/gi, 'trimestre suivant');
    }
    if (lowerPeriod.includes('semestre')) {
      text = text
        .replace(/\bCe trimestre\b/g, 'Ce semestre')
        .replace(/\bce trimestre\b/g, 'ce semestre')
        .replace(/\btrimestre\b/g, 'semestre');
    }

    if (!/[.!?]$/.test(text)) text += '.';

    const low = text.toLowerCase();
    return {
      text,
      mentionsBav: /bavard|agit[eé]|dissip|concentr/.test(low),
      mentionsWork: /insuffisant|manque de travail|travail personnel|implication|investissement|effort|r[eé]gulier/.test(low),
      isComplete: text.length >= 80 || (text.match(/[.!?]/g) || []).length >= 2,
    };
  }

  // --- MODULE 3 : SYNTHÈSE INDIVIDUELLE PP ---
  function generatePPStudent(student, ppClassMeta, settings, studentIndex, usedTracker, ppStyleExamples) {
    // Respect prioritaire du ton individuel choisi sur ce bulletin (sinon ton global)
    const tone =
      (student && student.tone && student.tone !== 'auto' ? student.tone : settings && settings.tone) || 'equilibre';
    const maxChars = (settings && settings.limits && settings.limits.ppEleve) || 450;
    const per = getPeriodLabel(ppClassMeta && ppClassMeta.period);
    const level = resolvePPLevel(ppClassMeta);
    const seed = (studentIndex || 0) * 11 + (student.variantIndex || 0) * 5;

    const analysis = global.AppNLP
      ? global.AppNLP.analyzeStudentSubjects(student)
      : { themeHits: {}, posThemes: [], negThemes: [], poleContrast: null, subjectCount: 0 };
    student.nlpAnalysis = analysis;

    const hits = analysis.themeHits || {};
    const band = getBand(student.generalAverage);
    const fn = global.AppGenTechno ? global.AppGenTechno.cleanFirstName(student.firstName) : String(student.firstName || '').trim();
    const voice = global.AppGenTechno ? global.AppGenTechno.resolveVoice(settings, Boolean(fn), seed) : 'impersonnel';

    // Règle stricte sur les 2 curseurs à 3 niveaux :
    // UNIQUEMENT pris en compte si significatif (bavardages === 2 ou implication === 0)
    const sigBavardages = Number(student.bavardages) === 2;
    const sigLowImplication = Number(student.implication) === 0;
    const hasSignificantIssue = sigBavardages || sigLowImplication;

    const parts = [];

    // Cas particulier : aucune note ni appréciation exploitable (absent, dispensé, nouvel arrivant...)
    if (band === 'unknown' && !hasSubstantiveColleagueData(student)) {
      parts.push({
        order: 1,
        priority: 1,
        text: `Non évalué${g(student.gender, '', 'e', '(e)')} ce ${per}.`,
      });
      const alertText = buildPPAlertSentence(sigBavardages, sigLowImplication, student.gender, fn, false, seed, usedTracker, level);
      if (alertText) {
        parts.push({ order: 2, priority: 1, text: alertText });
      }
      if (student.extraNote && student.extraNote.trim()) {
        let note = student.extraNote.trim();
        if (!/[.!?]$/.test(note)) note += '.';
        parts.push({ order: 6, priority: 2, text: note });
      }
      const mentionSentence = formatMentionSentence(student.mention);
      if (mentionSentence) {
        parts.push({ order: 8, priority: 1, text: mentionSentence });
      }
      return global.AppGenTechno.assembleWithinLimit(parts, maxChars);
    }

    // 1. Synthèse PP personnalisée depuis base_apprentissage_pp_general.json (si chargée et activée)
    const personalPP = pickPersonalPPExample(
      student,
      ppClassMeta,
      settings,
      ppStyleExamples,
      analysis,
      band,
      fn,
      voice,
      tone,
      sigBavardages,
      sigLowImplication,
      seed,
      usedTracker
    );

    if (personalPP) {
      parts.push({ order: 1, priority: 1, text: personalPP.text });

      // Respect strict des alertes significatives (⚠️ Trop de bavardages / ⚠️ Trop peu impliqué)
      const needBav = sigBavardages && !personalPP.mentionsBav;
      const needImp = sigLowImplication && !personalPP.mentionsWork;
      if (needBav || needImp) {
        const alertText = buildPPAlertSentence(needBav, needImp, student.gender, fn, false, seed, usedTracker, level);
        if (alertText) {
          parts.push({ order: 2, priority: 1, text: alertText });
        }
      }

      // Met en valeur la très bonne participation si elle revient dans plusieurs matières et n'est pas déjà citée
      const partHit = hits.participation_active;
      if (partHit && partHit.count >= 2 && !/particip|oral|interven/i.test(personalPP.text)) {
        const partSentence = buildStrongParticipationSentence(partHit, fn, voice, seed, usedTracker);
        if (partSentence) {
          parts.push({ order: 2.5, priority: 1.5, text: partSentence });
        }
      }

      // Contraste disciplinaire s'il reste de la place et que l'exemple n'est pas déjà long
      if (!personalPP.isComplete) {
        const contrastText = buildSubjectContrastSentence(student, analysis, seed, usedTracker);
        if (contrastText) {
          parts.push({ order: 5, priority: 3, text: contrastText });
        }
      }

      // Remarque libre du PP
      if (student.extraNote && student.extraNote.trim()) {
        let note = student.extraNote.trim();
        if (!/[.!?]$/.test(note)) note += '.';
        parts.push({ order: 6, priority: 2, text: note });
      }

      // Mention du conseil de classe (Priorité 1)
      const mentionSentence = formatMentionSentence(student.mention);
      if (mentionSentence) {
        parts.push({ order: 8, priority: 1, text: mentionSentence });
      }

      return global.AppGenTechno.assembleWithinLimit(parts, maxChars);
    }

    // 1 (repli intégré). Phrase d'ouverture (synthèse du niveau global, éventuellement fusionnée avec alerte significative)
    const opening = buildPPOpening(band, tone, per, student.gender, fn, voice, sigBavardages, sigLowImplication, seed, usedTracker, level);
    parts.push({ order: 1, priority: 1, text: opening.text });

    // 2. RÈGLE STRICTE : Bavardages significatifs (niveau 2) & Implication insuffisante (niveau 0), si non déjà fusionnés
    if (hasSignificantIssue && !opening.alertMerged) {
      const alertText = buildPPAlertSentence(
        sigBavardages,
        sigLowImplication,
        student.gender,
        fn,
        voice === 'prenom' && Boolean(fn) && !opening.text.includes(fn),
        seed,
        usedTracker,
        level
      );
      if (alertText) {
        parts.push({ order: 2, priority: 1, text: alertText });
      }
    }

    // 2.5. Très bonne participation orale notée plusieurs fois (prioritaire pour être intégrée systématiquement)
    const strongPartHit = hits.participation_active;
    const hasStrongPart = Boolean(strongPartHit && strongPartHit.count >= 2);
    if (hasStrongPart) {
      const partSentence = buildStrongParticipationSentence(strongPartHit, fn, voice, seed, usedTracker);
      if (partSentence) {
        parts.push({ order: 2.5, priority: 1.5, text: partSentence });
      }
    }

    // 3. Synthèse des points forts récurrents repérés dans les appréciations des collègues
    const strengthSnippets = [];
    if (!sigLowImplication && hits.serieux_travail && hits.serieux_travail.count >= 2) {
      strengthSnippets.push(`un travail sérieux et régulier`);
    }
    if (!sigBavardages && hits.attitude_positive && hits.attitude_positive.count >= 2) {
      strengthSnippets.push(`une attitude positive et respectueuse`);
    }
    if (!hasStrongPart && hits.participation_active && hits.participation_active.count >= 2) {
      strengthSnippets.push(`une participation orale active et pertinente`);
    }
    if (hits.autonomie_methode && hits.autonomie_methode.count >= 2) {
      strengthSnippets.push(`de la rigueur et de l’autonomie`);
    }
    if (hits.progres && hits.progres.count >= 2) {
      strengthSnippets.push(`des progrès encourageants`);
    }

    if (strengthSnippets.length > 0) {
      const topStrengths = strengthSnippets.slice(0, 3);
      const joined =
        topStrengths.length === 1
          ? topStrengths[0]
          : topStrengths.slice(0, -1).join(', ') + ' ainsi que ' + topStrengths[topStrengths.length - 1];
      parts.push({
        order: 3,
        priority: 2,
        text: pickUnique(
          [
            `L’équipe souligne ${joined}.`,
            `Les professeurs apprécient particulièrement ${joined}.`,
            `Les retours des collègues mettent en avant ${joined}.`,
            `On note avec satisfaction ${joined}.`,
          ],
          seed + 2,
          usedTracker,
          'pp_str'
        ),
      });
    }

    // 4. Autres points de vigilance récurrents des collègues (hors bavardages/implication déjà régis par les curseurs !)
    const vigilanceSnippets = [];
    if (hits.comportement_alerte && hits.comportement_alerte.count >= 2) {
      vigilanceSnippets.push(`une attitude en classe à revoir rapidement`);
    }
    if (hits.manque_attention && hits.manque_attention.count >= 2 && !sigBavardages) {
      vigilanceSnippets.push(`une attention encore trop fluctuante`);
    }
    if (hits.organisation_methode && hits.organisation_methode.count >= 2) {
      vigilanceSnippets.push(`un besoin de davantage de méthode et d’organisation`);
    }
    if (hits.participation_faible && hits.participation_faible.count >= 2) {
      vigilanceSnippets.push(`une discrétion encore trop marquée à l’oral`);
    }
    if (hits.baisse && hits.baisse.count >= 2) {
      vigilanceSnippets.push(`un fléchissement en fin de ${per}`);
    }

    if (vigilanceSnippets.length > 0) {
      const joinedV =
        vigilanceSnippets.length === 1
          ? vigilanceSnippets[0]
          : vigilanceSnippets.slice(0, 2).join(' et ');
      const vigTemplates = hasSignificantIssue
        ? [
            `Les enseignants pointent également ${joinedV}.`,
            `S’ajoute à cela ${joinedV}.`,
          ]
        : strengthSnippets.length > 0
          ? [
              `En revanche, il conviendra de veiller à ${joinedV}.`,
              `Seul point de vigilance relevé : ${joinedV}.`,
              `Pour franchir un cap, il faudra corriger ${joinedV}.`,
            ]
          : [
              `L’équipe relève ${joinedV}.`,
              `Il conviendra de veiller à ${joinedV}.`,
            ];
      parts.push({
        order: 4,
        priority: 2,
        text: pickUnique(vigTemplates, seed + 3, usedTracker, 'pp_vig'),
      });
    }

    // 5. Contraste entre pôles disciplinaires ou matières motrices
    const contrastText = buildSubjectContrastSentence(student, analysis, seed, usedTracker);
    if (contrastText) {
      parts.push({ order: 5, priority: 3, text: contrastText });
    }

    // 6. Remarque libre éventuelle du PP
    if (student.extraNote && student.extraNote.trim()) {
      let note = student.extraNote.trim();
      if (!/[.!?]$/.test(note)) note += '.';
      parts.push({ order: 6, priority: 2, text: note });
    }

    // 7. Conseil de conclusion adapté au profil et cohérent avec la voix
    const hasAnyDetectedContent =
      band !== 'unknown' || hasSignificantIssue || strengthSnippets.length > 0 || vigilanceSnippets.length > 0;
    if (hasAnyDetectedContent) {
      const closing = buildPPClosing(band, hasSignificantIssue, hits, per, voice, seed, usedTracker, level);
      if (closing) {
        parts.push({ order: 7, priority: 3, text: closing });
      }
    }

    // 8. Mention du conseil de classe (Priorité 1 pour ne jamais être tronquée)
    const mentionSentence = formatMentionSentence(student.mention);
    if (mentionSentence) {
      parts.push({ order: 8, priority: 1, text: mentionSentence });
    }

    return global.AppGenTechno.assembleWithinLimit(parts, maxChars);
  }

  // --- MODULE 4 : APPRÉCIATION GÉNÉRALE DE LA CLASSE (PP 5ÈME) ---
  // Synthétise l'ensemble des appréciations générales individuelles de la classe !
  function computePPClassStats(students) {
    const count = students.length;
    const avgs = students.map((s) => s.generalAverage).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const avg = avgs.length ? Math.round((avgs.reduce((a, b) => a + b, 0) / avgs.length) * 100) / 100 : null;
    const min = avgs.length ? Math.min(...avgs) : null;
    const max = avgs.length ? Math.max(...avgs) : null;

    const mentions = {
      felicitations: 0,
      compliments: 0,
      encouragements: 0,
      misesEnGarde: 0,
    };
    for (const s of students) {
      const m = String(s.mention || '');
      if (m === 'Félicitations') mentions.felicitations++;
      else if (m === 'Compliments') mentions.compliments++;
      else if (m === 'Encouragements') mentions.encouragements++;
      else if (m.startsWith('Mise en garde')) mentions.misesEnGarde++;
    }

    const sigBavCount = students.filter((s) => Number(s.bavardages) === 2).length;
    const sigLowImpCount = students.filter((s) => Number(s.implication) === 0).length;

    // Analyse linguistique directe des appréciations générales individuelles rédigées !
    const fakeSubjectsFromGenerals = students
      .filter((s) => s.appreciation && s.appreciation.trim().length > 5)
      .map((s, idx) => ({
        name: s.firstName || 'Élève ' + (idx + 1),
        average: s.generalAverage,
        comment: s.appreciation,
      }));

    const generalSynthesisAnalysis = global.AppNLP
      ? global.AppNLP.analyzeStudentSubjects({ subjects: fakeSubjectsFromGenerals })
      : null;

    const positiveMentionsTotal = mentions.felicitations + mentions.compliments + mentions.encouragements;

    return {
      count,
      gradedCount: avgs.length,
      writtenCount: fakeSubjectsFromGenerals.length,
      avg,
      min,
      max,
      spread: min !== null && max !== null ? max - min : 0,
      mentions,
      positiveMentionsTotal,
      sigBavCount,
      sigLowImpCount,
      sigBavRatio: count ? sigBavCount / count : 0,
      sigLowImpRatio: count ? sigLowImpCount / count : 0,
      generalSynthesisAnalysis,
    };
  }

  function generatePPClass(ppClass, settings, ppStyleExamples) {
    const students = ppClass.students || [];
    const subjectSyntheses = Array.isArray(ppClass.classSubjectSyntheses) ? ppClass.classSubjectSyntheses : [];
    const stats = computePPClassStats(students);
    const subjAnalysis =
      subjectSyntheses.length && global.AppNLP
        ? global.AppNLP.analyzeStudentSubjects({ subjects: subjectSyntheses })
        : null;
    const tone = (settings && settings.tone) || 'equilibre';
    const maxChars = (settings && settings.limits && settings.limits.ppClasse) || 600;
    const per = getPeriodLabel(ppClass.period);
    const lvl = resolvePPLevel(ppClass);
    const seed = (ppClass.classVariantIndex || 0) * 5;
    const opts = ppClass.classOptions || {};

    if (stats.count === 0 && subjectSyntheses.length === 0) {
      return `Importez votre PDF Pronote (onglet 3) ou les synthèses par matière de vos collègues ci-dessus pour obtenir la synthèse générale de votre classe de ${lvl}.`;
    }

    // Si on n'a pas encore importé les élèves individuellement mais qu'on a les moyennes par matière des collègues
    let effectiveAvg = stats.avg;
    if (effectiveAvg === null && subjectSyntheses.length) {
      const sAvgs = subjectSyntheses.map((s) => s.average).filter((v) => typeof v === 'number' && Number.isFinite(v));
      if (sAvgs.length) {
        effectiveAvg = Math.round((sAvgs.reduce((a, b) => a + b, 0) / sAvgs.length) * 100) / 100;
      }
    }

    // Priorité aux appréciations générales de classe mémorisées par le PP (si moyenne proche ±1.8 pt)
    const savedClassExamples =
      ppStyleExamples && ppStyleExamples.enabled !== false && Array.isArray(ppStyleExamples.classExamples)
        ? ppStyleExamples.classExamples
        : [];
    if (savedClassExamples.length && stats.avg !== null) {
      const matching = savedClassExamples.filter(
        (ex) => ex && ex.text && (ex.avg === null || Math.abs(ex.avg - stats.avg) <= 1.8)
      );
      const vIdx = ppClass.classVariantIndex || 0;
      if (matching.length && (vIdx < matching.length || vIdx % (matching.length + 2) < matching.length)) {
        const chosen = matching[vIdx % matching.length];
        let txt = String(chosen.text).trim();
        if (per === 'semestre') {
          txt = txt.replace(/\btrimestre\b/g, 'semestre').replace(/\bTrimestre\b/g, 'Semestre');
        }
        const customParts = [{ order: 1, priority: 1, text: txt }];
        if (opts.extraNote && opts.extraNote.trim()) {
          let note = opts.extraNote.trim();
          if (!/[.!?]$/.test(note)) note += '.';
          customParts.push({ order: 4, priority: 2, text: note });
        }
        return global.AppGenTechno.assembleWithinLimit(customParts, maxChars);
      }
    }

    const parts = [];
    const band = getBand(effectiveAvg);
    const genHits = (stats.generalSynthesisAnalysis && stats.generalSynthesisAnalysis.themeHits) || {};
    const subjHits = (subjAnalysis && subjAnalysis.themeHits) || {};

    // 1. Bilan global de la classe
    const openings = {
      excellent: [
        `Un excellent ${per} pour cette classe de ${lvl}, très investie et portée par des résultats remarquables dans la plupart des disciplines.`,
        `Bilan général d’une grande qualité pour cette classe de ${lvl}, qui fait preuve de maturité et d’une dynamique très porteuse.`,
        `La classe de ${lvl} réalise un ${per} exemplaire, salué par l’ensemble de l’équipe pédagogique.`,
      ],
      tres_bon: [
        `Un très bon ${per} d’ensemble pour cette classe de ${lvl}, qui montre du sérieux et une belle dynamique scolaire.`,
        `Très bon bilan général sur cette période : le groupe s’engage positivement dans ses apprentissages.`,
        `Une classe de ${lvl} solide et volontaire, qui obtient de très bons résultats dans la majorité des disciplines.`,
      ],
      bon: [
        `Un bon ${per} dans l’ensemble pour cette classe de ${lvl}, avec une majorité d’élèves sérieux et volontaires.`,
        `Bilan général positif sur ce ${per} : la classe progresse de manière satisfaisante dans ses apprentissages.`,
        `Un groupe globalement constructif qui répond favorablement aux attendus de la classe de ${lvl}.`,
      ],
      satisfaisant: [
        `Un ${per} globalement convenable pour cette classe de ${lvl}, qui gagnerait toutefois en homogénéité et en régularité.`,
        `Ensemble correct sur cette période, avec des profils variés et une réelle marge de progression collective.`,
        `Le bilan de la classe reste moyen dans l’ensemble : des bases existent, mais le rythme de travail demeure inégal.`,
      ],
      fragile: [
        `Un ${per} fragile pour cette classe de ${lvl} : le niveau d’ensemble reste trop juste et appelle un sursaut collectif.`,
        `Bilan général en demi-teinte sur cette période, de nombreux élèves devant encore consolider leurs méthodes de travail.`,
      ],
      insuffisant: [
        `Un ${per} difficile pour l’ensemble de la classe de ${lvl}, qui nécessite une mobilisation collective rapide.`,
        `Le bilan global de la classe est préoccupant ce ${per} et demande une remobilisation générale dès la reprise.`,
      ],
      unknown: [
        `Bilan général du ${per} pour cette classe de ${lvl}, établi à partir de la synthèse des dossiers individuels.`,
      ],
    };
    parts.push({ order: 1, priority: 1, text: pick(openings[band] || openings.satisfaisant, seed) });

    // 2. Synthèse des dynamiques issues des appréciations générales individuelles & mentions
    if (stats.positiveMentionsTotal > 0 && stats.count >= 3) {
      const ratioPos = stats.positiveMentionsTotal / stats.count;
      if (ratioPos >= 0.65) {
        parts.push({
          order: 2,
          priority: 2,
          text: pick(
            [
              `Une large majorité d’élèves est récompensée par le conseil de classe, témoignant d’un solide groupe moteur.`,
              `De nombreux élèves se distinguent par leur sérieux et entraînent l’ensemble de la classe vers le haut.`,
              `La proportion élevée de mentions positives reflète un groupe dynamique et impliqué.`,
            ],
            seed + 1
          ),
        });
      } else if (ratioPos >= 0.35) {
        parts.push({
          order: 2,
          priority: 2,
          text: pick(
            [
              `La classe s’appuie sur une bonne tête de classe sérieuse et impliquée, tandis que d’autres élèves restent encore en retrait ou en difficulté.`,
              `Un noyau d’élèves moteurs tire positivement le groupe, même si plusieurs profils fragiles demandent un suivi attentif.`,
            ],
            seed + 1
          ),
        });
      } else if (stats.spread >= 8) {
        parts.push({
          order: 2,
          priority: 2,
          text: `Le groupe se caractérise par une forte hétérogénéité, entre quelques éléments moteurs et un noyau plus fragile nécessitant un accompagnement soutenu.`,
        });
      }
    }

    // 3. Tendances comportementales & implication significatives synthétisées (élèves + synthèses par matière des collègues)
    const subjThreshold = Math.max(2, Math.ceil(subjectSyntheses.length * 0.25));
    const manyBav =
      stats.sigBavRatio >= 0.22 ||
      (genHits.bavardages && genHits.bavardages.count >= Math.max(3, Math.ceil(stats.count * 0.22))) ||
      (subjHits.bavardages && subjHits.bavardages.count >= subjThreshold);
    const manyLowImp =
      stats.sigLowImpRatio >= 0.22 ||
      (genHits.manque_implication && genHits.manque_implication.count >= Math.max(3, Math.ceil(stats.count * 0.22))) ||
      (subjHits.manque_implication && subjHits.manque_implication.count >= subjThreshold);
    const someWarnings = stats.mentions.misesEnGarde >= 2;

    if (manyBav && manyLowImp) {
      parts.push({
        order: 3,
        priority: 1,
        text: pick(
          [
            `Toutefois, des bavardages récurrents et un manque d’implication chez une partie significative de la classe nuisent à la sérénité et à l’efficacité collective.`,
            `L’agitation sonore et l’investissement insuffisant d’un noyau d’élèves freinent encore trop souvent la dynamique de travail.`,
          ],
          seed + 2
        ),
      });
    } else if (manyBav) {
      parts.push({
        order: 3,
        priority: 1,
        text: pick(
          [
            `Le principal point de vigilance reste les bavardages trop fréquents, qui perturbent l’écoute et la mise au travail dans plusieurs disciplines.`,
            `L’agitation et les bavardages d’un noyau d’élèves pénalisent encore trop souvent l’ambiance de travail.`,
            `Un climat trop bavard dans plusieurs cours nuit à la concentration collective et doit rapidement s’apaiser.`,
          ],
          seed + 2
        ),
      });
    } else if (manyLowImp) {
      parts.push({
        order: 3,
        priority: 1,
        text: pick(
          [
            `L’engagement dans le travail personnel reste insuffisant pour un trop grand nombre d’élèves, ce qui freine la progression globale.`,
            `Un manque d’implication récurrent chez plusieurs élèves limite encore les résultats de la classe.`,
          ],
          seed + 2
        ),
      });
    } else if (someWarnings || stats.sigBavCount > 0 || stats.sigLowImpCount > 0) {
      parts.push({
        order: 3,
        priority: 2,
        text: pick(
          [
            `Malgré une ambiance globalement constructive, quelques élèves devront impérativement gagner en calme et en sérieux pour ne pas perturber le groupe.`,
            `Si la majorité travaille dans un bon état d’esprit, quelques éléments perturbateurs ou trop passifs doivent rapidement se ressaisir.`,
          ],
          seed + 2
        ),
      });
    } else {
      parts.push({
        order: 3,
        priority: 2,
        text: pick(
          [
            `Le climat de classe est agréable, respectueux et particulièrement propice aux apprentissages.`,
            `L’état d’esprit est très positif et l’équipe enseignante souligne le plaisir de travailler avec ce groupe.`,
            `L’ambiance de travail est sereine et bienveillante, ce qui favorise la progression de chacun.`,
          ],
          seed + 2
        ),
      });
    }

    // 4. Autres tendances transversales détectées dans les synthèses individuelles & par matière (participation, méthode, oral, progrès)
    const extraTrends = [];
    if (
      (genHits.organisation_methode && genHits.organisation_methode.count >= Math.max(2, Math.ceil(stats.count * 0.2))) ||
      (subjHits.organisation_methode && subjHits.organisation_methode.count >= 2)
    ) {
      extraTrends.push(`renforcer l’organisation et la rigueur méthodologique`);
    }
    if (
      (genHits.participation_faible && genHits.participation_faible.count >= Math.max(2, Math.ceil(stats.count * 0.2))) ||
      (subjHits.participation_faible && subjHits.participation_faible.count >= 2)
    ) {
      extraTrends.push(`encourager davantage la prise de parole en classe`);
    }
    if (subjHits.participation_active && subjHits.participation_active.count >= 2) {
      parts.push({
        order: 3.5,
        priority: 2,
        text: `La dynamique de participation orale est particulièrement appréciée dans plusieurs disciplines.`,
      });
    }
    if (genHits.progres && genHits.progres.count >= Math.max(2, Math.ceil(stats.count * 0.25))) {
      parts.push({
        order: 4,
        priority: 3,
        text: `De nombreux progrès individuels témoignent d’une évolution encourageante au fil du ${per}.`,
      });
    } else if (extraTrends.length > 0) {
      parts.push({
        order: 4,
        priority: 3,
        text: `Les priorités du prochain ${per} porteront notamment sur la nécessité de ${extraTrends.join(' et de ')}.`,
      });
    }

    // 5. Remarque libre éventuelle
    if (opts.extraNote && opts.extraNote.trim()) {
      let note = opts.extraNote.trim();
      if (!/[.!?]$/.test(note)) note += '.';
      parts.push({ order: 5, priority: 2, text: note });
    }

    // 6. Conclusion collective du conseil de classe
    const closing =
      manyBav || manyLowImp
        ? tone === 'exigeant'
          ? pick(
              [
                `Le conseil de classe attend un climat nettement plus studieux et une implication plus sérieuse dès le prochain ${per}.`,
                `Un ressaisissement collectif sur le calme et la mise au travail est indispensable dès la reprise.`,
              ],
              seed + 3
            )
          : pick(
              [
                `En gagnant en calme et en régularité dans le travail, cette classe de ${lvl} a toutes les qualités pour réussir pleinement son année.`,
                `Avec davantage de sérénité et d’investissement personnel, ce groupe pourra exprimer tout son potentiel.`,
              ],
              seed + 3
            )
        : pick(
            [
              `Le conseil de classe félicite le groupe pour cet état d’esprit et l’encourage à poursuivre ainsi.`,
              `Une très belle dynamique collective à entretenir pour la suite de l’année de ${lvl}.`,
            ],
            seed + 3
          );

    parts.push({ order: 6, priority: 3, text: closing });

    return global.AppGenTechno.assembleWithinLimit(parts, maxChars);
  }

  /**
   * Génère une synthèse exhaustive et structurée pour le Conseil de Classe à partir
   * des synthèses par matière de tous les professeurs (+ bilan chiffré de la classe),
   * permettant d'éviter un tour de table répétitif sans omettre aucune discipline.
   */
  function generateCouncilReport(ppClass, settings) {
    const className = (ppClass && ppClass.name) || 'Classe';
    const lvl = resolvePPLevel(ppClass);
    const period = (ppClass && ppClass.period) || (settings && settings.period) || 'Trimestre 1';
    const per = getPeriodLabel(period);
    const students = (ppClass && ppClass.students) || [];
    const subjects = (ppClass && Array.isArray(ppClass.classSubjectSyntheses) ? ppClass.classSubjectSyntheses : []).filter(
      (s) => s && (s.comment || (typeof s.average === 'number' && Number.isFinite(s.average)))
    );

    if (!subjects.length && !students.length) {
      return `Importez ou collez les synthèses par matière de vos collègues (ci-dessus) pour générer la synthèse exhaustive du conseil de classe.`;
    }

    const stats = computePPClassStats(students);
    const analysis = global.AppNLP
      ? global.AppNLP.analyzeStudentSubjects({ subjects })
      : { themeHits: {}, posThemes: [], negThemes: [], poleAverages: {}, poleContrast: null };

    const lines = [];
    lines.push(`SYNTHÈSE EXHAUSTIVE DU CONSEIL DE CLASSE — ${className.toUpperCase()} (${period})`);
    lines.push(`Document de synthèse PP (évite le tour de table tout en restituant l’ensemble des disciplines)`);
    lines.push('═'.repeat(74));
    lines.push('');

    // 1. BILAN CHIFFRÉ & NIVEAU GLOBAL
    lines.push('1. BILAN CHIFFRÉ ET NIVEAU GLOBAL');
    const gradedSubjs = subjects.filter((s) => typeof s.average === 'number' && Number.isFinite(s.average));
    const avgFromSubjs = gradedSubjs.length
      ? Math.round((gradedSubjs.reduce((a, b) => a + b.average, 0) / gradedSubjs.length) * 100) / 100
      : null;
    const displayAvg = stats.avg !== null ? stats.avg : avgFromSubjs;

    if (displayAvg !== null) {
      const avgStr = displayAvg.toFixed(2).replace('.', ',');
      let line = `• Moyenne générale de la classe : ${avgStr} / 20`;
      if (stats.min !== null && stats.max !== null) {
        line += ` (étendue de ${stats.min.toFixed(2).replace('.', ',')} à ${stats.max.toFixed(2).replace('.', ',')} sur ${stats.count} élèves)`;
      }
      lines.push(line + '.');
    } else if (stats.count > 0) {
      lines.push(`• Effectif analysé : ${stats.count} élèves.`);
    }

    if (stats.count > 0) {
      const m = stats.mentions;
      lines.push(
        `• Répartition des mentions : ${m.felicitations} Félicitations, ${m.compliments} Compliments, ` +
          `${m.encouragements} Encouragements, ${m.misesEnGarde} mise(s) en garde.`
      );
    }

    if (gradedSubjs.length >= 2) {
      const sortedByAvg = gradedSubjs.slice().sort((a, b) => b.average - a.average);
      const topSubjs = sortedByAvg.slice(0, Math.min(3, sortedByAvg.length))
        .map((s) => `${s.name} (${s.average.toFixed(2).replace('.', ',')})`);
      const lowSubjs = sortedByAvg.slice(-Math.min(3, sortedByAvg.length)).reverse()
        .map((s) => `${s.name} (${s.average.toFixed(2).replace('.', ',')})`);
      lines.push(`• Disciplines les plus porteuses : ${topSubjs.join(', ')}.`);
      lines.push(`• Disciplines les plus fragiles : ${lowSubjs.join(', ')}.`);
    }
    if (analysis.poleContrast) {
      lines.push(
        `• Équilibre des pôles : la classe est plus à l’aise dans les matières ${analysis.poleContrast.strong} que dans les matières ${analysis.poleContrast.weak}.`
      );
    }
    lines.push('');

    // 2. POINTS FORTS CONVERGENTS (TOUTES MATIÈRES CONFONDUES)
    lines.push('2. POINTS FORTS CONVERGENTS RELEVÉS PAR L’ÉQUIPE');
    const posConvergent = (analysis.posThemes || []).filter((t) => t.count >= 2);
    const posSingle = (analysis.posThemes || []).filter((t) => t.count === 1);
    if (posConvergent.length) {
      for (const th of posConvergent) {
        lines.push(`• ${th.label.charAt(0).toUpperCase() + th.label.slice(1)} (${th.count} matières) : ${th.subjects.join(', ')}.`);
      }
    } else if (posSingle.length) {
      for (const th of posSingle.slice(0, 4)) {
        lines.push(`• ${th.label.charAt(0).toUpperCase() + th.label.slice(1)} : relevé en ${th.subjects.join(', ')}.`);
      }
    } else {
      lines.push('• Aucun point fort transversal récurrent détecté automatiquement (voir le détail par discipline ci-dessous).');
    }
    lines.push('');

    // 3. POINTS DE VIGILANCE PARTAGÉS
    lines.push('3. POINTS DE VIGILANCE PARTAGÉS PAR LES ENSEIGNANTS');
    const negConvergent = (analysis.negThemes || []).filter((t) => t.count >= 2);
    const negSingle = (analysis.negThemes || []).filter((t) => t.count === 1);
    if (negConvergent.length) {
      for (const th of negConvergent) {
        lines.push(`• ${th.label.charAt(0).toUpperCase() + th.label.slice(1)} (${th.count} matières) : ${th.subjects.join(', ')}.`);
      }
    } else if (negSingle.length) {
      for (const th of negSingle.slice(0, 4)) {
        lines.push(`• ${th.label.charAt(0).toUpperCase() + th.label.slice(1)} : signalé ponctuellement en ${th.subjects.join(', ')}.`);
      }
    } else {
      lines.push('• Aucune alerte transversale majeure relevée par l’équipe sur cette période.');
    }
    lines.push('');

    // 4. RESTITUTION EXHAUSTIVE PAR DISCIPLINE (pour n'oublier aucun collègue)
    if (subjects.length) {
      lines.push(`4. RESTITUTION PAR DISCIPLINE (${subjects.length} MATIÈRE(S))`);
      for (const s of subjects) {
        const avgTag = typeof s.average === 'number' && Number.isFinite(s.average)
          ? ` [${s.average.toFixed(2).replace('.', ',')}/20]`
          : '';
        const profTag = s.teacher ? ` (${s.teacher})` : '';
        lines.push(`• ${s.name}${avgTag}${profTag} : ${s.comment || '(pas de commentaire saisi)'}`);
      }
      lines.push('');
    }

    // 5. PRIORITÉS ET AXES DE TRAVAIL POUR LE TRIMESTRE SUIVANT
    lines.push(`5. AXES PRIORITAIRES PROPOSÉS POUR LE PROCHAIN ${per.toUpperCase()}`);
    const priorities = [];
    const hits = analysis.themeHits || {};
    if (hits.bavardages && hits.bavardages.count >= 2) {
      priorities.push(`Apaiser le climat de classe et réduire les bavardages (point commun à ${hits.bavardages.subjects.join(', ')}).`);
    }
    if (hits.manque_implication && hits.manque_implication.count >= 2) {
      priorities.push(`Renforcer la régularité du travail personnel et l’apprentissage des leçons (${hits.manque_implication.subjects.join(', ')}).`);
    }
    if (hits.organisation_methode && hits.organisation_methode.count >= 2) {
      priorities.push(`Consolider la méthodologie, la rigueur et le soin dans les travaux (${hits.organisation_methode.subjects.join(', ')}).`);
    }
    if (hits.participation_faible && hits.participation_faible.count >= 2) {
      priorities.push(`Encourager davantage la prise de parole en classe (${hits.participation_faible.subjects.join(', ')}).`);
    }
    if (hits.difficultes_scolaires && hits.difficultes_scolaires.count >= 2) {
      priorities.push(`Accompagner les élèves fragiles et consolider les fondamentaux de ${lvl} (${hits.difficultes_scolaires.subjects.join(', ')}).`);
    }
    if (!priorities.length) {
      priorities.push(`Maintenir la dynamique positive et le sérieux de cette classe de ${lvl} pour la suite de l’année.`);
    }
    for (const p of priorities) {
      lines.push(`• ${p}`);
    }
    if (ppClass && ppClass.classOptions && ppClass.classOptions.extraNote && ppClass.classOptions.extraNote.trim()) {
      lines.push(`• Remarque complémentaire PP : ${ppClass.classOptions.extraNote.trim()}`);
    }

    return lines.join('\n');
  }

  global.AppGenPP = {
    generatePPStudent,
    generatePPClass,
    generateCouncilReport,
    computePPClassStats,
  };
})(window);
