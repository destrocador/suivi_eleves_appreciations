/**
 * generator-techno.js — Générateur rédactionnel naturel pour la Technologie au collège (5e, 4e, 3e — Cycle 4)
 *  - Module 1 : Appréciation individuelle de Technologie par élève
 *  - Module 2 : Appréciation globale de la classe en Technologie
 *
 * Règles métier impératives :
 *  - Bavardages (0 Aucun, 1 Occasionnels, 2 Trop) -> pris en compte UNIQUEMENT au niveau 2 (significatif).
 *  - Implication (0 Trop peu, 1 Correcte, 2 Très bonne) -> pris en compte UNIQUEMENT au niveau 0 (significatif).
 *  - Élève sans note (average === null) -> « Non évalué(e) ce trimestre. » + uniquement alertes significatives ou remarque libre.
 *  - Anti-répétition à l'échelle de la classe + cohérence de voix (prénom / impersonnel / vouvoiement / tutoiement).
 */
(function (global) {
  'use strict';

  function pick(arr, seed) {
    if (!arr || !arr.length) return '';
    const idx = Math.abs(seed) % arr.length;
    return arr[idx];
  }

  /**
   * Sélectionne une formulation sans répétition au sein de la classe quand un usedTracker (Set) est fourni.
   */
  function pickUnique(arr, seed, usedTracker, namespace) {
    if (!arr || !arr.length) return '';
    const start = Math.abs(seed) % arr.length;
    if (!usedTracker) return arr[start];
    for (let offset = 0; offset < arr.length; offset++) {
      const idx = (start + offset) % arr.length;
      const key = (namespace || 'tpl') + ':' + idx;
      if (!usedTracker.has(key)) {
        usedTracker.add(key);
        return arr[idx];
      }
    }
    return arr[start];
  }

  function g(gender, masc, fem, neutral) {
    if (gender === 'F') return fem;
    if (gender === 'M') return masc;
    return neutral !== undefined ? neutral : masc;
  }

  function cleanFirstName(firstName) {
    const raw = String(firstName || '').trim();
    if (!raw || raw.startsWith('#')) return '';
    // Garder la casse naturelle ou capitaliser si tout en majuscules
    if (raw === raw.toUpperCase() && raw.length > 1) {
      return raw
        .toLowerCase()
        .replace(/(^|[\s-])([a-zàâäéèêëîïôöùûüç])/g, (_, sep, ch) => sep + ch.toUpperCase());
    }
    return raw;
  }

  function startsWithVowelSound(name) {
    return /^[aeiouyàâäéèêëîïôöùûüœæh]/i.test(String(name || '').trim());
  }

  function deName(name) {
    return (startsWithVowelSound(name) ? 'd’' : 'de ') + name;
  }

  function getPeriodLabel(period) {
    const p = String(period || 'Trimestre 1').toLowerCase();
    return p.includes('semestre') ? 'semestre' : 'trimestre';
  }

  function getAcademicBand(avg) {
    if (avg === null || avg === undefined || Number.isNaN(avg)) return 'unknown';
    if (avg >= 17) return 'excellent';
    if (avg >= 15) return 'tres_bon';
    if (avg >= 13) return 'bon';
    if (avg >= 11) return 'satisfaisant';
    if (avg >= 9.5) return 'fragile';
    if (avg >= 7.5) return 'insuffisant';
    return 'tres_insuffisant';
  }

  /**
   * Choisit une voix cohérente pour cet élève :
   *  - 'prenom' : personnalisation avec le prénom (3e personne)
   *  - 'impersonnel' : tournure nominale / neutre sans « tu » ni « vous »
   *  - 'vouvoiement' : adresse finale au « vous »
   *  - 'tutoiement' : adresse finale au « tu »
   */
  function resolveVoice(settings, hasFirstName, seed) {
    const pref = (settings && settings.addressStyle) || 'mixte';
    if (pref === 'prenom') return hasFirstName ? 'prenom' : 'impersonnel';
    if (pref === 'impersonnel') return 'impersonnel';
    if (pref === 'vouvoiement') return 'vouvoiement';
    if (pref === 'tutoiement') return 'tutoiement';

    // Mode 'mixte' : alternance naturelle comme un enseignant réel (~35% prénom, ~30% impersonnel, ~20% vouvoiement, ~15% tutoiement)
    const pattern = hasFirstName
      ? ['prenom', 'impersonnel', 'vouvoiement', 'prenom', 'tutoiement', 'impersonnel', 'prenom', 'vouvoiement', 'impersonnel']
      : ['impersonnel', 'vouvoiement', 'impersonnel', 'tutoiement', 'vouvoiement', 'impersonnel'];
    return pattern[Math.abs(seed) % pattern.length];
  }

  // Assemble des phrases par ordre de priorité sans jamais dépasser maxChars
  function assembleWithinLimit(prioritizedParts, maxChars) {
    const limit = Math.max(80, parseInt(maxChars, 10) || 400);
    const included = [];
    const byPriority = [...prioritizedParts]
      .filter((p) => p && p.text && p.text.trim())
      .sort((a, b) => a.priority - b.priority || a.order - b.order);

    for (const part of byPriority) {
      const candidateList = [...included, part].sort((a, b) => a.order - b.order);
      const joined = candidateList.map((p) => p.text.trim()).join(' ');
      if (joined.length <= limit) {
        included.push(part);
      } else if (included.length === 0) {
        const cut = part.text.trim().slice(0, limit - 1).replace(/\s+\S*$/, '') + '.';
        included.push({ ...part, text: cut });
      }
    }

    return included
      .sort((a, b) => a.order - b.order)
      .map((p) => p.text.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/\.\./g, '.')
      .trim();
  }

  function buildSignificantAlertSentence(sigBavardages, sigLowImplication, gender, tone, per, level, fn, useFn, seed, usedTracker) {
    const e = g(gender, '', 'e', '');
    if (sigBavardages && sigLowImplication) {
      const pools = {
        bienveillant: [
          `Des bavardages trop fréquents et un manque d’implication en séance freinent nettement les progrès.`,
          `L’investissement dans les activités reste trop faible, et les bavardages dispersent régulièrement l’attention.`,
          useFn
            ? `${fn} gagne à canaliser ses bavardages et à s’impliquer bien davantage face aux tâches demandées.`
            : `Il faudra réduire les bavardages et s’impliquer davantage dans les activités pour retrouver une vraie dynamique.`,
          `Les bavardages répétés, ajoutés à un travail trop en retrait, empêchent de progresser sereinement.`,
        ],
        equilibre: [
          `Des bavardages trop nombreux et un manque d’implication dans le travail pénalisent clairement la progression.`,
          `L’investissement en classe demeure insuffisant et les bavardages incessants nuisent à l’efficacité des séances.`,
          useFn
            ? `${fn} se disperse trop dans les bavardages et ne s’implique pas suffisamment dans le travail proposé.`
            : `Trop de bavardages et une implication insuffisante empêchent de tirer profit des séances.`,
          `Le manque d’engagement face aux activités, doublé de bavardages récurrents, freine l’acquisition des notions.`,
        ],
        encourageant: [
          `En réduisant les bavardages et en s’impliquant plus activement en séance, les progrès arriveront vite.`,
          `Il y a mieux à faire : moins de bavardages et un investissement plus soutenu permettront de remonter nettement.`,
          useFn
            ? `${fn} a les moyens de mieux réussir, à condition de limiter les bavardages et de s’engager davantage dans le travail.`
            : `Moins de dispersion dans les bavardages et une implication plus régulière suffiraient à relancer la progression.`,
        ],
        exigeant: [
          `Les bavardages excessifs et le manque flagrant d’implication sont incompatibles avec les exigences de la classe de ${level}.`,
          `Un investissement nettement insuffisant et des bavardages permanents bloquent toute progression sur ce ${per}.`,
          useFn
            ? `${fn} doit cesser les bavardages et fournir enfin un travail à la hauteur des attendus.`
            : `Trop de bavardages et un engagement bien trop faible : cette posture doit changer sans délai.`,
        ],
      };
      return pickUnique(pools[tone] || pools.equilibre, seed + 1, usedTracker, 't_alert_both_' + tone);
    }

    if (sigBavardages) {
      const pools = {
        bienveillant: [
          `Des bavardages trop fréquents dispersent toutefois la concentration et gênent le travail de l’îlot.`,
          `Il convient de limiter les bavardages en séance afin de rester pleinement concentré${e} sur les activités.`,
          useFn
            ? `${fn} gagnerait en efficacité en canalisant des bavardages encore trop présents en classe.`
            : `L’efficacité en séance gagnerait beaucoup avec moins de bavardages.`,
          `Attention aux bavardages trop réguliers, qui cassent le rythme des activités pratiques.`,
        ],
        equilibre: [
          `Des bavardages trop importants perturbent la concentration en classe et freinent l’avancement des tâches.`,
          `Les bavardages trop fréquents nuisent à la qualité de l’écoute et au travail de l’îlot.`,
          useFn
            ? `${fn} reste trop bavard${e} en séance, ce qui nuit à son efficacité et à celle de ses camarades.`
            : `Une attitude trop bavarde nuit régulièrement au déroulement des séances.`,
          `Il faut impérativement canaliser les bavardages pour gagner en concentration et en précision.`,
        ],
        encourageant: [
          `En gagnant en calme et en évitant les bavardages, l’efficacité en classe sera nettement meilleure.`,
          `Un peu plus de retenue à l’oral en séance permettra d’exploiter pleinement ses capacités.`,
          useFn
            ? `${fn} peut vraiment mieux faire en canalisant ses bavardages lors des temps de travail.`
            : `Limiter les bavardages reste le principal levier pour progresser sereinement.`,
        ],
        exigeant: [
          `Les bavardages excessifs nuisent au climat de travail et doivent cesser rapidement.`,
          `Une attitude trop bavarde empêche de tirer pleinement profit des séances de technologie.`,
          useFn
            ? `${fn} perturbe trop souvent les séances par ses bavardages : un comportement plus posé est exigé.`
            : `Des bavardages incessants qui nuisent au sérieux du cours et ne peuvent perdurer.`,
        ],
      };
      return pickUnique(pools[tone] || pools.equilibre, seed + 1, usedTracker, 't_alert_bav_' + tone);
    }

    if (sigLowImplication) {
      const pools = {
        bienveillant: [
          `L’implication dans les activités reste trop faible pour permettre une progression régulière.`,
          `Un engagement plus soutenu face aux tâches proposées est nécessaire pour consolider les acquis.`,
          useFn
            ? `${fn} reste trop en retrait dans le travail demandé et doit s’impliquer davantage en séance.`
            : `Il faudrait s’investir plus activement dans les activités menées en classe.`,
          `Le travail manque encore d’engagement personnel pour porter pleinement ses fruits.`,
        ],
        equilibre: [
          `L’implication dans le travail est nettement insuffisante ce ${per}.`,
          `Le manque d’investissement face aux activités proposées freine la maîtrise des démarches.`,
          useFn
            ? `${fn} ne s’implique pas assez dans le travail en classe, ce qui limite clairement sa progression.`
            : `L’engagement dans les tâches demandées reste trop faible au regard des attendus.`,
          `Un travail trop superficiel et un manque d’implication empêchent de consolider les notions.`,
        ],
        encourageant: [
          `Il est essentiel de s’impliquer bien davantage en séance pour révéler tout son potentiel.`,
          `Une participation plus active au travail proposé permettrait rapidement de franchir un cap.`,
          useFn
            ? `${fn} a les ressources pour progresser, mais doit s’engager beaucoup plus sérieusement dans les activités.`
            : `Un investissement plus soutenu dans les projets ferait très vite la différence.`,
        ],
        exigeant: [
          `Le manque d’implication dans le travail est préjudiciable et doit être corrigé sans délai.`,
          `L’investissement en classe est très insuffisant au regard des exigences du niveau ${level}.`,
          useFn
            ? `${fn} fait preuve d’une passivité trop marquée face au travail demandé.`
            : `L’engagement dans les activités reste très en deçà de ce qui est attendu en ${level}.`,
        ],
      };
      return pickUnique(pools[tone] || pools.equilibre, seed + 1, usedTracker, 't_alert_imp_' + tone);
    }

    return '';
  }

  /**
   * Construit l'ouverture (éventuellement fusionnée avec l'alerte significative pour éviter l'effet « collage de blocs »).
   * Retourne { text, alertMerged: boolean }
   */
  function buildTechnoOpening(band, tone, per, level, gender, fn, voice, sigBav, sigImp, seed, usedTracker) {
    const useFn = voice === 'prenom' && Boolean(fn);
    const e = g(gender, '', 'e', '');

    // --- CAS FUSIONNÉS : résultats corrects/bons + alerte significative ---
    if (sigImp && (band === 'excellent' || band === 'tres_bon' || band === 'bon')) {
      const fusedImpHigh = [
        useFn
          ? `${fn} conserve des résultats satisfaisants grâce à de réelles facilités, mais son implication dans le travail reste nettement insuffisante.`
          : `Les résultats demeurent satisfaisants grâce à de réelles facilités, mais l’implication dans le travail reste trop faible.`,
        `Un niveau honorable qui repose surtout sur des acquis préalables : l’engagement face aux activités proposées est insuffisant.`,
        useFn
          ? `${fn} obtient des résultats corrects sans vraiment s’investir ; un engagement plus sérieux permettrait de viser bien plus haut.`
          : `Des résultats convenables qui pourraient être bien meilleurs avec une implication réelle dans le travail demandé.`,
        `Les capacités sont évidentes, mais le manque d’implication en séance empêche d’exploiter pleinement ce potentiel.`,
      ];
      if (sigBav) {
        const fusedBothHigh = [
          useFn
            ? `${fn} maintient un niveau correct grâce à ses facilités, mais des bavardages trop fréquents et un manque d’implication gâchent ce potentiel.`
            : `Malgré des résultats qui restent corrects, les bavardages excessifs et le manque d’implication freinent nettement la progression.`,
          `Des capacités réelles, trop souvent masquées par des bavardages répétés et un investissement insuffisant dans les activités.`,
          useFn
            ? `${fn} pourrait viser l’excellence, mais se disperse dans des bavardages trop présents et ne s’implique pas assez dans le travail.`
            : `Un niveau satisfaisant qui pourrait être bien supérieur sans des bavardages excessifs et un engagement trop faible.`,
        ];
        return { text: pickUnique(fusedBothHigh, seed, usedTracker, 't_fused_both_hi'), alertMerged: true };
      }
      return { text: pickUnique(fusedImpHigh, seed, usedTracker, 't_fused_imp_hi'), alertMerged: true };
    }

    if (sigBav && !sigImp && (band === 'excellent' || band === 'tres_bon' || band === 'bon')) {
      const fusedBavHigh = [
        useFn
          ? `${fn} obtient de ${band === 'bon' ? 'bons' : 'très bons'} résultats, mais des bavardages trop fréquents en séance dispersent encore son attention.`
          : `De ${band === 'bon' ? 'bons' : 'très bons'} résultats sur ce ${per}, ternis toutefois par des bavardages trop présents en classe.`,
        `Les notions sont bien maîtrisées ; c’est d’autant plus dommage que des bavardages excessifs viennent régulièrement perturber la concentration.`,
        useFn
          ? `Malgré un ${band === 'bon' ? 'bon' : 'très bon'} niveau d’ensemble, ${fn} reste trop bavard${e} en cours, ce qui nuit à l’efficacité de l’îlot.`
          : `Un niveau ${band === 'bon' ? 'satisfaisant' : 'très solide'}, qui gagnerait beaucoup en sérénité sans des bavardages trop fréquents.`,
        `La compréhension des activités est au rendez-vous, mais l’attitude demeure trop bavarde en séance.`,
      ];
      return { text: pickUnique(fusedBavHigh, seed, usedTracker, 't_fused_bav_hi'), alertMerged: true };
    }

    // --- CAS FUSIONNÉS : résultats fragiles/insuffisants + alerte significative ---
    if (sigBav && sigImp && (band === 'satisfaisant' || band === 'fragile' || band === 'insuffisant' || band === 'tres_insuffisant')) {
      const fusedBothLow = [
        useFn
          ? `Le bilan ${deName(fn)} reste ${band === 'satisfaisant' ? 'très moyen' : 'insuffisant'}, directement pénalisé par des bavardages excessifs et un manque d’implication.`
          : `Un ${per} ${band === 'satisfaisant' ? 'trop moyen' : 'insuffisant'}, lourdement pénalisé par des bavardages répétés et un manque d’implication dans le travail.`,
        `Trop de bavardages et un investissement trop faible expliquent des résultats en deçà des attendus.`,
        useFn
          ? `${fn} rencontre des difficultés qui tiennent avant tout à des bavardages trop fréquents et à un engagement insuffisant face aux activités.`
          : `Des résultats ${band === 'satisfaisant' ? 'justes' : 'fragiles'}, conséquence directe d’un manque d’implication et de bavardages incessants en séance.`,
        `L’attitude trop bavarde et l’investissement insuffisant empêchent de maîtriser les notions abordées sur ce ${per}.`,
      ];
      return { text: pickUnique(fusedBothLow, seed, usedTracker, 't_fused_both_lo'), alertMerged: true };
    }

    if (sigImp && !sigBav && (band === 'fragile' || band === 'insuffisant' || band === 'tres_insuffisant')) {
      const fusedImpLow = [
        useFn
          ? `Les résultats ${deName(fn)} sont ${band === 'fragile' ? 'fragiles' : 'insuffisants'}, faute d’une implication suffisante dans les activités de classe.`
          : `Des résultats ${band === 'fragile' ? 'trop justes' : 'insuffisants'}, qui reflètent avant tout un manque d’implication dans le travail.`,
        `Le bilan demeure en deçà des attendus : l’investissement dans les tâches proposées est nettement insuffisant.`,
        useFn
          ? `${fn} ne s’implique pas assez dans les séances, ce qui se ressent directement sur la maîtrise des notions.`
          : `Un ${per} ${band === 'fragile' ? 'fragile' : 'difficile'}, marqué par un engagement trop faible face au travail demandé.`,
        `Sans un investissement plus sérieux dans les activités, les acquis de base ne peuvent pas se consolider.`,
      ];
      return { text: pickUnique(fusedImpLow, seed, usedTracker, 't_fused_imp_lo'), alertMerged: true };
    }

    // --- OUVERTURES STANDARDS (sans fusion obligatoire ; variété syntaxique forte) ---
    const pools = {
      excellent: {
        bienveillant: [
          useFn ? `${fn} réalise un excellent ${per}, avec une très grande maîtrise des notions abordées.` : `Un excellent ${per}, marqué par une maîtrise remarquable des notions abordées.`,
          `Très belle réussite sur l’ensemble des activités : les démarches sont comprises avec finesse et aisance.`,
          useFn ? `Bravo à ${fn} pour ce bilan remarquable : les attendus de technologie sont pleinement maîtrisés.` : `Un bilan remarquable, reflet d’une compréhension très fine des systèmes et démarches étudiés.`,
          `Des résultats d’excellence tout au long du ${per}, avec une belle qualité de réflexion.`,
          `Une très belle aisance dans toutes les activités menées ce ${per} en technologie.`,
          useFn ? `${fn} signe un ${per} de très haut niveau, alliant précision et curiosité technique.` : `Un ${per} exemplaire : la compréhension et la mise en pratique sont d’un très haut niveau.`,
        ],
        equilibre: [
          useFn ? `${fn} réalise un excellent ${per} en technologie : l’ensemble des compétences est solidement maîtrisé.` : `Excellent ${per} : l’ensemble des notions et savoir-faire travaillés est très bien maîtrisé.`,
          `Très belles performances tout au long de la période, avec une réelle aisance dans l’analyse technique.`,
          useFn ? `Les résultats ${deName(fn)} sont remarquables et témoignent d’une excellente appropriation des démarches.` : `Un bilan de très haut niveau, appuyé sur des acquis solides et précis.`,
          `Maîtrise remarquable des activités proposées ce ${per}, tant sur la réflexion que sur la réalisation.`,
          `Des résultats d’excellence qui confirment une parfaite compréhension des attendus de ${level}.`,
          useFn ? `${fn} domine avec aisance l’ensemble des notions étudiées sur ce ${per}.` : `Très belle réussite en technologie : les attendus sont atteints avec beaucoup d’aisance.`,
        ],
        encourageant: [
          useFn ? `Félicitations à ${fn} pour cet excellent ${per}, les acquis sont d’une grande solidité !` : `Félicitations pour cet excellent ${per} : les démarches sont maîtrisées avec aisance !`,
          `Un superbe bilan en technologie qui révèle de très belles qualités d’analyse et de méthode.`,
          useFn ? `${fn} brille sur ce ${per} par la qualité de sa compréhension et la précision de ses réalisations.` : `Bravo pour ce très haut niveau de maîtrise maintenu tout au long du ${per} !`,
          `Très belle réussite ! Les compétences visées sont acquises avec beaucoup de facilité.`,
          `Un parcours exemplaire sur cette période, porté par une excellente compréhension technique.`,
        ],
        exigeant: [
          useFn ? `${fn} livre un excellent ${per} : le niveau atteint répond pleinement aux exigences de la ${level}.` : `Excellent ${per} : la rigueur et la maîtrise des notions répondent pleinement aux attendus.`,
          `Des résultats remarquables, témoignant d’une solide compréhension des démarches technologiques.`,
          `Très haut niveau de maîtrise maintenu sur l’ensemble des évaluations et activités du ${per}.`,
          useFn ? `${fn} atteint un niveau d’excellence très convaincant sur l’ensemble des séquences.` : `Bilan de très haute tenue : les connaissances et méthodes sont parfaitement assimilées.`,
          `Une maîtrise complète des attendus de technologie, sans fausse note sur la période.`,
        ],
      },
      tres_bon: {
        bienveillant: [
          useFn ? `${fn} réalise un très bon ${per}, avec des acquis solides et réguliers.` : `Un très bon ${per}, avec des acquis solides et bien en place.`,
          `Bilan très positif en technologie : les notions étudiées sont bien comprises et réinvesties.`,
          useFn ? `De très bons résultats pour ${fn} tout au long de la période, c’est très satisfaisant.` : `De très bons résultats sur l’ensemble des activités, ensemble vraiment satisfaisant.`,
          `Les démarches technologiques sont bien assimilées et mises en œuvre avec justesse.`,
          `Une belle réussite sur ce ${per}, marquée par une compréhension claire des séances.`,
          useFn ? `${fn} montre une belle aisance dans les activités proposées ce ${per}.` : `Très bon bilan d’ensemble : les compétences attendues sont solidement acquises.`,
        ],
        equilibre: [
          useFn ? `Très bon ${per} pour ${fn} : les compétences attendues en technologie sont bien maîtrisées.` : `Très bon ${per}, les notions et méthodes étudiées sont solidement acquises.`,
          `Des résultats très satisfaisants et réguliers sur l’ensemble des séquences de la période.`,
          useFn ? `${fn} s’approprie efficacement les démarches technologiques et obtient de très bons résultats.` : `Très bon ensemble en technologie, avec une bonne maîtrise des outils et des notions.`,
          `Un niveau très solide sur ce ${per} : les attendus sont atteints avec régularité.`,
          `Les activités sont bien comprises et menées avec efficacité.`,
          `Bilan très satisfaisant, qui confirme une bonne aisance dans la discipline.`,
        ],
        encourageant: [
          useFn ? `Très bon ${per} pour ${fn}, bravo pour la qualité et la régularité des résultats !` : `Très bon ${per}, bravo pour ce beau niveau de réussite !`,
          `Une dynamique très positive sur cette période : les notions sont bien en place.`,
          useFn ? `${fn} réalise une très belle période en technologie, pleine de promesses.` : `Belle réussite d’ensemble : les bases sont solides et permettent de viser encore plus haut.`,
          `De très bons résultats qui encouragent vivement à maintenir ce cap !`,
          `Un bilan très encourageant et solide sur l’ensemble des séances.`,
        ],
        exigeant: [
          useFn ? `${fn} obtient un très bon niveau d’ensemble ; quelques approfondissements permettraient de viser l’excellence.` : `Très bon ${per} : les attendus de ${level} sont atteints avec régularité.`,
          `Des résultats très solides sur la période, avec encore une petite marge pour gagner en finesse.`,
          `Très bonne maîtrise globale en technologie ; la précision peut encore être affinée sur les tâches complexes.`,
          useFn ? `Bilan très satisfaisant pour ${fn}, qui répond bien au niveau d’exigence attendu.` : `Un ensemble très solide et constant tout au long du ${per}.`,
        ],
      },
      bon: {
        bienveillant: [
          useFn ? `${fn} réalise un bon ${per}, avec une compréhension satisfaisante des activités.` : `Un bon ${per} en technologie, avec des notions globalement bien assimilées.`,
          `Ensemble positif sur cette période : l’essentiel des démarches est bien compris.`,
          useFn ? `De bons résultats pour ${fn}, qui prend bien ses marques dans les activités proposées.` : `Des résultats positifs et encourageants tout au long du ${per}.`,
          `Un bilan satisfaisant : les bases sont en place et permettent d’aborder la suite sereinement.`,
          `Bonne compréhension générale des notions abordées en séance.`,
          useFn ? `${fn} s’en sort bien sur l’ensemble des séquences de ce ${per}.` : `Un bon ensemble, régulier et constructif sur la période.`,
        ],
        equilibre: [
          useFn ? `Bon ${per} pour ${fn} : les connaissances et savoir-faire essentiels sont acquis.` : `Bon ${per} en technologie, les acquis essentiels sont en place.`,
          `Des résultats satisfaisants dans l’ensemble des activités menées cette période.`,
          useFn ? `${fn} affiche un niveau solide et globalement régulier sur ce ${per}.` : `Un bon niveau d’ensemble, avec une appropriation satisfaisante des méthodes.`,
          `Les attendus du ${per} sont globalement atteints, avec une bonne compréhension des notions.`,
          `Bilan positif : les démarches de base sont comprises et appliquées correctement.`,
          `Un ensemble satisfaisant, qui peut encore gagner en précision sur certains points.`,
        ],
        encourageant: [
          useFn ? `Bon ${per} pour ${fn} ! Les bases sont bien posées pour franchir encore un palier.` : `Bon ${per} ! Les acquis sont bien installés et ouvrent la voie à de beaux progrès.`,
          `Un bilan positif et encourageant, qui montre une bonne compréhension des séances.`,
          useFn ? `${fn} dispose de bases solides en technologie et peut encore progresser.` : `De bons résultats qui encouragent à aller encore un peu plus loin dans la précision.`,
          `Belle dynamique d’ensemble sur cette période, les essentiels sont acquis.`,
        ],
        exigeant: [
          useFn ? `${fn} réalise un bon ${per}, mais davantage de précision permettrait de franchir un palier.` : `Bon ${per} ; un peu plus de rigueur dans les démarches permettrait d’atteindre un niveau supérieur.`,
          `Résultats satisfaisants dans l’ensemble, même si l’exigence peut encore être relevée.`,
          `Un niveau convenable et solide, avec une marge de progression tout à fait accessible.`,
          `Les bases sont acquises, mais certaines productions mériteraient d’être plus approfondies.`,
        ],
      },
      satisfaisant: {
        bienveillant: [
          useFn ? `${fn} réalise un ${per} convenable : les notions de base sont comprises mais restent à consolider.` : `Un ${per} convenable en technologie, avec des acquis corrects à consolider.`,
          `Ensemble correct sur la période, même si certains points demandent encore un peu d’entraînement.`,
          useFn ? `Les résultats ${deName(fn)} sont satisfaisants dans l’ensemble, avec encore quelques hésitations sur la méthode.` : `Un bilan correct : l’essentiel est abordé, mais la régularité peut progresser.`,
          `Des bases présentes qui gagneront en solidité avec un peu plus d’assurance dans les démarches.`,
          `Un ${per} honnête, qui laisse entrevoir de réelles possibilités de progression.`,
        ],
        equilibre: [
          useFn ? `Ensemble convenable pour ${fn} ce ${per}, même si les acquis restent encore inégaux.` : `Ensemble convenable en technologie, mais les acquis restent à consolider.`,
          `Des résultats corrects qui gagneraient à être plus réguliers d’une séance à l’autre.`,
          useFn ? `${fn} comprend l’essentiel des activités, mais manque encore parfois de précision.` : `Un ${per} moyen : l’essentiel est saisi, mais la mise en œuvre manque parfois de rigueur.`,
          `Bilan correct dans l’ensemble ; il faut maintenant gagner en méthode pour stabiliser le niveau.`,
          `Des acquis encore perfectibles sur certains attendus, malgré une compréhension globale correcte.`,
        ],
        encourageant: [
          useFn ? `Un ${per} correct pour ${fn} : les bases sont là pour envisager de beaux progrès.` : `Un ${per} correct : les bases sont en place et permettent de viser mieux.`,
          `Des résultats convenables qui peuvent vite décoller avec un peu plus de méthode.`,
          useFn ? `${fn} a les bases nécessaires pour progresser nettement sur les prochaines séquences.` : `Ensemble encourageant ; gagner en précision permettra de franchir rapidement un cap.`,
          `Un bilan honnête sur lequel il est facile de s’appuyer pour progresser.`,
        ],
        exigeant: [
          useFn ? `Résultats tout juste convenables pour ${fn} : il faut gagner nettement en rigueur et en régularité.` : `Résultats tout juste convenables : les attendus ne sont encore maîtrisés que partiellement.`,
          `Un ${per} moyen, trop inégal selon les activités proposées.`,
          `Ensemble correct sans plus : les démarches doivent être appliquées avec bien plus de précision.`,
          `Le niveau reste trop juste sur les tâches d’analyse ; il faudra élever le degré d’exigence.`,
        ],
      },
      fragile: {
        bienveillant: [
          useFn ? `${fn} connaît un ${per} encore un peu juste : certaines notions restent fragiles et demandent à être reprises.` : `Un ${per} encore un peu juste : plusieurs notions demandent à être consolidées.`,
          `Des résultats fragiles sur cette période, même si des bases existent et peuvent être renforcées.`,
          useFn ? `L’appropriation des démarches reste encore délicate pour ${fn}, qui a besoin de reprendre les bases sereinement.` : `Un bilan fragile en technologie : la mise en œuvre des consignes reste encore hésitante.`,
          `Quelques difficultés persistent dans la compréhension des notions clés de la période.`,
        ],
        equilibre: [
          useFn ? `Le bilan ${deName(fn)} reste fragile ce ${per} : les acquis manquent encore de solidité.` : `Ensemble fragile ce ${per} : plusieurs notions essentielles ne sont pas encore stabilisées.`,
          `Des résultats trop justes sur la période, avec des fragilités dans l’application des méthodes.`,
          useFn ? `${fn} peine encore à mobiliser les notions vues en cours dans les activités pratiques.` : `Un ${per} en demi-teinte, marqué par des acquis trop fragiles en technologie.`,
          `Les résultats demeurent justes ; une reprise méthodique des notions de base s’impose.`,
        ],
        encourageant: [
          useFn ? `Les résultats ${deName(fn)} restent fragiles, mais des progrès sont tout à fait à sa portée.` : `Des résultats encore un peu justes, mais une remontée est largement envisageable.`,
          `Un ${per} fragile qui ne doit pas décourager : en reprenant les bases étape par étape, le niveau progressera.`,
          useFn ? `${fn} rencontre encore quelques fragilités, qu’un travail bien ciblé permettra vite de dépasser.` : `Des acquis encore fragiles ; un appui plus régulier sur les fiches de cours aidera à retrouver confiance.`,
        ],
        exigeant: [
          useFn ? `Résultats trop justes pour ${fn} : les notions fondamentales ne sont pas suffisamment maîtrisées.` : `Résultats trop justes ce ${per} : les attendus de base ne sont pas encore atteints.`,
          `Un ${per} fragile qui appelle un sursaut rapide sur la méthode et la précision.`,
          `Les compétences attendues en ${level} restent trop insuffisamment acquises à ce stade.`,
        ],
      },
      insuffisant: {
        bienveillant: [
          useFn ? `${fn} traverse un ${per} difficile en technologie, avec des notions de base qui restent à acquérir.` : `Un ${per} difficile : plusieurs notions de base restent encore à construire.`,
          `Des difficultés notables apparaissent sur cette période ; il faudra reprendre calmement les consignes et les essentiels.`,
          useFn ? `Les résultats ${deName(fn)} sont insuffisants ce ${per}, malgré la possibilité de reprendre pied pas à pas.` : `Des résultats insuffisants qui nécessitent une reprise progressive des notions fondamentales.`,
        ],
        equilibre: [
          useFn ? `Les résultats ${deName(fn)} sont insuffisants ce ${per} : les compétences attendues ne sont pas acquises.` : `Résultats insuffisants en technologie : les acquis attendus ne sont pas au rendez-vous.`,
          `Un ${per} marqué par des lacunes importantes dans la compréhension des activités.`,
          `Bilan insuffisant sur la période ; un ressaisissement méthodologique est nécessaire.`,
        ],
        encourageant: [
          useFn ? `Un ${per} insuffisant pour ${fn}, mais il est encore temps de réagir en s’appuyant sur les activités de classe.` : `Les résultats sont en dessous des attendus, mais une reprise régulière des bases peut inverser la tendance.`,
          `Des difficultés importantes ce ${per}, qu’il faut aborder étape par étape sans baisser les bras.`,
          useFn ? `${fn} doit reprendre confiance et s’appuyer sur l’aide proposée en classe pour rebondir.` : `Un ${per} compliqué, qui appelle un nouvel élan dès les prochaines séances.`,
        ],
        exigeant: [
          useFn ? `Les résultats ${deName(fn)} sont nettement insuffisants au regard des attendus de ${level}.` : `Résultats nettement insuffisants en technologie sur ce ${per}.`,
          `Un bilan très en deçà des attentes : les bases technologiques font défaut.`,
          `Les attendus du ${per} ne sont pas maîtrisés ; une réaction rapide s’impose.`,
        ],
      },
      tres_insuffisant: {
        bienveillant: [
          useFn ? `${fn} rencontre de grandes difficultés ce ${per} : les notions de base doivent être reprises dès le départ.` : `De grandes difficultés sur ce ${per} : un accompagnement ciblé sur les bases est indispensable.`,
          `Un ${per} très fragile, qui demande de reprendre calmement les fondamentaux séance après séance.`,
        ],
        equilibre: [
          useFn ? `Les résultats ${deName(fn)} sont très insuffisants ce ${per} : les attendus ne sont pas atteints.` : `Résultats très insuffisants ce ${per} : les acquis attendus font largement défaut.`,
          `Un ${per} très en difficulté, nécessitant une remobilisation rapide sur les notions essentielles.`,
        ],
        encourageant: [
          useFn ? `Le ${per} est très compliqué pour ${fn}, mais reprendre les bases pas à pas en classe permettra de retrouver des repères.` : `Des résultats très insuffisants, mais rien n’est figé avec une reprise régulière des bases dès la rentrée.`,
          `Un ${per} difficile : il ne faut pas se décourager et solliciter l’aide en classe dès qu’une notion bloque.`,
        ],
        exigeant: [
          useFn ? `Bilan très insuffisant pour ${fn} : le niveau attendu en ${level} est loin d’être atteint.` : `Bilan très insuffisant en technologie : le niveau attendu est loin d’être atteint.`,
          `Résultats alarmants sur ce ${per} ; une réaction immédiate est attendue.`,
        ],
      },
    };

    const list = (pools[band] && pools[band][tone]) || (pools[band] && pools[band].equilibre) || pools.satisfaisant.equilibre;
    return {
      text: pickUnique(list, seed, usedTracker, 't_open_' + band + '_' + tone),
      alertMerged: false,
    };
  }

  function buildTechnoAdvice(level, band, hasIssue, sigBav, sigImp, tone, voice, seed, usedTracker) {
    // Respect absolu de la cohérence de voix (jamais de mélange tu / vous)
    const isTu = voice === 'tutoiement';
    const isVous = voice === 'vouvoiement';
    // En mode 'prenom' ou 'impersonnel', on privilégie des conclusions impersonnelles naturelles (sans brusque passage à "vous")

    const isHigh = !hasIssue && (band === 'excellent' || band === 'tres_bon');
    const isLow = band === 'fragile' || band === 'insuffisant' || band === 'tres_insuffisant';

    if (level === '3e') {
      if (isHigh) {
        const list = isTu
          ? [
              `Continue ainsi pour aborder le brevet et le lycée avec sérénité !`,
              `Tu es sur une très belle trajectoire en vue du DNB, bravo !`,
            ]
          : isVous
            ? [
                `Poursuivez ainsi pour aborder l’épreuve du brevet et le lycée avec sérénité.`,
                `Continuez sur cette excellente lancée dans la perspective du DNB.`,
              ]
            : [
                `Une dynamique idéale dans la perspective du brevet et de la poursuite au lycée.`,
                `Un très beau cap à maintenir jusqu’au DNB.`,
                `Tous les voyants sont au vert pour aborder sereinement la fin du cycle 4.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_3e_hi_' + voice);
      }
      if (hasIssue) {
        const list = isTu
          ? [
              `Il faut vite te remobiliser pour préparer sérieusement le brevet et ton orientation.`,
              `Un sursaut rapide est attendu pour réussir ton année de 3e.`,
            ]
          : isVous
            ? [
                `Un sursaut rapide est attendu pour préparer sérieusement le brevet et la suite de votre parcours.`,
                `Remobilisez-vous dès maintenant face aux enjeux de la classe de 3e.`,
              ]
            : [
                `Un sursaut rapide est attendu pour préparer sérieusement le DNB et la suite du parcours.`,
                `Une remobilisation s’impose dès maintenant au regard des enjeux de la 3e et du brevet.`,
                `Il faudra vite retrouver une posture plus constructive pour aborder le brevet dans de bonnes conditions.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_3e_iss_' + voice);
      }
      if (isLow) {
        const list = isTu
          ? [
              `Appuie-toi régulièrement sur tes fiches de synthèse et n’hésite pas à demander de l’aide pour préparer le brevet.`,
              `Reprends bien les méthodes et le vocabulaire technique en vue du DNB.`,
            ]
          : isVous
            ? [
                `Appuyez-vous sur les fiches de synthèse et n’hésitez pas à poser des questions pour consolider les acquis du DNB.`,
                `Reprenez régulièrement les méthodes et le vocabulaire technique en vue du brevet.`,
              ]
            : [
                `Il sera important de consolider les méthodes et le vocabulaire technique en vue du DNB.`,
                `Un appui plus régulier sur les fiches de synthèse aidera à mieux préparer le brevet.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_3e_lo_' + voice);
      }
      const list = isTu
        ? [
            `Continue tes efforts pour gagner en précision et aborder le DNB sereinement.`,
            `Poursuis sur cette lancée en approfondissant la rigueur dans les projets de 3e.`,
          ]
        : isVous
          ? [
              `Continuez vos efforts pour gagner en autonomie et consolider les acquis du cycle 4.`,
              `Poursuivez sur cette voie en gagnant encore en rigueur dans les projets de 3e.`,
            ]
          : [
              `Une bonne dynamique à consolider en gagnant encore en autonomie d’ici le brevet.`,
              `Il faudra poursuivre dans cette voie en affinant la rigueur sur les projets de 3e.`,
            ];
      return pickUnique(list, seed, usedTracker, 't_adv_3e_mid_' + voice);
    }

    if (level === '4e') {
      if (isHigh) {
        const list = isTu
          ? [
              `Continue sur cette très belle lancée !`,
              `Poursuis ainsi, ta démarche de projet est très bien engagée.`,
            ]
          : isVous
            ? [
                `Poursuivez ainsi, la démarche de projet est très bien engagée.`,
                `Continuez sur cette excellente dynamique !`,
              ]
            : [
                `Une excellente dynamique à entretenir sur les projets à venir.`,
                `Un parcours très prometteur pour la suite du cycle 4.`,
                `Une belle maîtrise à poursuivre tout au long de l’année de 4e.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_4e_hi_' + voice);
      }
      if (hasIssue) {
        const list = isTu
          ? [
              `Une attitude plus posée et plus appliquée est attendue dès la reprise.`,
              `Il faut vite te ressaisir pour réussir les projets à venir.`,
            ]
          : isVous
            ? [
                `Une attitude plus appliquée en séance est attendue dès le prochain trimestre.`,
                `Il faudra vite retrouver calme et régularité pour réussir les projets à venir.`,
              ]
            : [
                `Une posture plus appliquée en séance est attendue dès la prochaine période.`,
                `Il sera indispensable de retrouver sérieux et régularité pour aborder sereinement la suite de la 4e.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_4e_iss_' + voice);
      }
      if (isLow) {
        const list = isTu
          ? [
              `N’hésite pas à poser des questions en classe et à bien relire les consignes étape par étape.`,
              `En t’appuyant davantage sur les documents de cours, tu vas retrouver confiance.`,
            ]
          : isVous
            ? [
                `N’hésitez pas à solliciter de l’aide en séance et à reprendre les consignes étape par étape.`,
                `Appuyez-vous sur les fiches méthode pour consolider progressivement les bases.`,
              ]
            : [
                `Un travail régulier sur les consignes et les fiches méthode permettra de reprendre confiance.`,
                `Il faudra s’appuyer sur l’accompagnement en séance pour consolider les notions clés.`,
              ];
        return pickUnique(list, seed, usedTracker, 't_adv_4e_lo_' + voice);
      }
      const list = isTu
        ? [
            `Continue tes efforts en cherchant à gagner encore en autonomie et en précision.`,
            `Appuie-toi sur la méthode de projet pour franchir un nouveau palier.`,
          ]
        : isVous
          ? [
              `Poursuivez vos efforts en veillant à gagner encore en autonomie et en précision.`,
              `Continuez à vous appuyer sur la démarche de projet pour progresser.`,
            ]
          : [
              `Une bonne base pour gagner encore en autonomie et en précision sur les prochains projets.`,
              `Il convient de poursuivre dans cette voie en soignant la rigueur des démarches.`,
            ];
      return pickUnique(list, seed, usedTracker, 't_adv_4e_mid_' + voice);
    }

    // 5ème (début de cycle 4)
    if (isHigh) {
      const list = isTu
        ? [
            `Continue sur cette très belle lancée pour la suite de la 5e !`,
            `Bravo, c’est un début de cycle 4 très prometteur !`,
          ]
        : isVous
          ? [
              `Continuez sur cette très belle lancée pour la suite de la 5e !`,
              `Poursuivez ainsi, c’est un début de cycle 4 très prometteur.`,
            ]
          : [
              `Un début de cycle 4 très prometteur, à poursuivre ainsi.`,
              `Une très belle lancée à conserver pour la suite de l’année de 5e.`,
              `Une belle maturité technique déjà visible, de très bon augure pour la suite.`,
            ];
      return pickUnique(list, seed, usedTracker, 't_adv_5e_hi_' + voice);
    }
    if (hasIssue) {
      const list = isTu
        ? [
            `Un changement d’attitude en classe est attendu pour réussir la suite de ton année de 5e.`,
            `Il faut vite adopter une posture d’élève plus posée et plus attentive.`,
          ]
        : isVous
          ? [
              `Un changement d’attitude en séance est attendu pour réussir la suite de l’année de 5e.`,
              `Il faut rapidement adopter une posture plus sérieuse et attentive.`,
            ]
          : [
              `Une posture d’élève plus sérieuse est attendue pour réussir la suite de la 5e.`,
              `Un ressaisissement rapide sur l’attitude en séance permettra de relancer l’année.`,
            ];
      return pickUnique(list, seed, usedTracker, 't_adv_5e_iss_' + voice);
    }
    if (isLow) {
      const list = isTu
        ? [
            `N’hésite pas à poser des questions en cours et à suivre les consignes étape par étape : les progrès viendront.`,
            `Reprends calmement les notions de base vues en séance pour gagner en assurance.`,
          ]
        : isVous
          ? [
              `N’hésitez pas à poser des questions en séance et à reprendre calmement les notions de base.`,
              `En suivant les consignes étape par étape, les progrès se concrétiseront.`,
            ]
          : [
              `Il faudra reprendre régulièrement les notions de base et ne pas hésiter à demander de l’aide en séance.`,
              `Suivre les consignes pas à pas aidera à prendre confiance et à progresser.`,
            ];
      return pickUnique(list, seed, usedTracker, 't_adv_5e_lo_' + voice);
    }
    const list = isTu
      ? [
          `Continue tes efforts avec régularité pour bien consolider les bases du cycle 4.`,
          `Poursuis ainsi en soignant toujours bien tes démarches et comptes rendus.`,
        ]
      : isVous
        ? [
            `Poursuivez vos efforts avec régularité pour consolider les bases du cycle 4.`,
            `Continuez ainsi en veillant à soigner vos démarches et comptes rendus.`,
          ]
        : [
            `Une bonne dynamique à poursuivre avec régularité pour consolider les bases de 5e.`,
            `En soignant toujours la précision des comptes rendus, les progrès se confirmeront.`,
          ];
    return pickUnique(list, seed, usedTracker, 't_adv_5e_mid_' + voice);
  }

  /**
   * Détecte si un texte d'appréciation mentionne explicitement un niveau scolaire (6e/5e/4e/3e/brevet/stage)
   * afin d'empêcher tout mélange de niveau lors de la réutilisation d'exemples personnels.
   */
  function detectMentionedLevel(text) {
    const s = String(text || '');
    if (/\b(3[eè](?:me)?|troisi[eè]me|brevet|dnb|rapport\s+de\s+stage|oral\s+(?:du\s+)?brevet|orientation\s+post-3)\b/i.test(s)) {
      return '3e';
    }
    if (/\b(4[eè](?:me)?|quatri[eè]me)\b/i.test(s)) return '4e';
    if (/\b(5[eè](?:me)?|cinqui[eè]me)\b/i.test(s)) return '5e';
    if (/\b(6[eè](?:me)?|sixi[eè]me)\b/i.test(s)) return '6e';
    return '';
  }

  /**
   * Adapte un exemple personnel importé depuis base_apprentissage_technologie.json
   * à l'élève courant (moyenne proche, niveau strict, prénom/impersonnel, période T1/T2/T3 ou Semestre).
   */
  function pickPersonalStyleExample(student, classMeta, settings, styleExamples, band, fn, voice, seed, usedTracker) {
    if (!styleExamples || !styleExamples.enabled || !Array.isArray(styleExamples.items) || !styleExamples.items.length) {
      return null;
    }
    const avg = typeof student.average === 'number' && !Number.isNaN(student.average) ? student.average : null;
    if (avg === null) return null;

    const targetLevel = (classMeta && classMeta.level) || '5e';

    const withAvg = styleExamples.items.filter((ex) => {
      if (!ex || typeof ex.moyenne_eleve !== 'number' || Number.isNaN(ex.moyenne_eleve) || !ex.appreciation) {
        return false;
      }
      // Garde-fou strict de niveau : n'utilise jamais un exemple qui mentionne un autre niveau
      const exLevel = ex.niveau || detectMentionedLevel(ex.appreciation);
      if (exLevel && exLevel !== targetLevel) return false;
      return true;
    });
    if (!withAvg.length) return null;

    // 1. Exemples très proches en moyenne (±1.25 pt), 2. Même tranche académique, 3. Proches (±2.5 pts)
    let pool = withAvg.filter((ex) => Math.abs(ex.moyenne_eleve - avg) <= 1.25);
    if (!pool.length) {
      pool = withAvg.filter((ex) => getAcademicBand(ex.moyenne_eleve) === band);
    }
    if (!pool.length) {
      pool = withAvg.filter((ex) => Math.abs(ex.moyenne_eleve - avg) <= 2.5);
    }
    if (!pool.length) return null;

    // Trie par proximité de moyenne pour privilégier les formulations les plus fidèles
    pool = pool.slice().sort((a, b) => Math.abs(a.moyenne_eleve - avg) - Math.abs(b.moyenne_eleve - avg));

    // Si l'utilisateur clique sur "Variante" au-delà du nombre d'exemples personnels, laisse la place au générateur intégré
    const vIdx = student.variantIndex || 0;
    if (vIdx >= pool.length && vIdx % (pool.length + 2) >= pool.length) {
      return null;
    }

    const chosen = pickUnique(pool, seed, usedTracker, 't_user_style_' + band);
    if (!chosen) return null;

    let text = String(chosen.appreciation_modele || chosen.appreciation || '').trim();
    if (!text) return null;

    // Adaptation prénom / impersonnel selon le style choisi (avec élision française "de {prenom}" -> "d’Arthur")
    if (text.includes('{prenom}')) {
      if (voice === 'prenom' && fn) {
        text = text.replace(/\b([dD])e\s+\{prenom\}/g, (_, d) => (d === 'D' ? 'D' : 'd') + deName(fn).slice(1));
        text = text.replace(/\{prenom\}/g, fn);
      } else {
        text = text.replace(/\{prenom\}/g, (_, offset) => {
          const before = text.slice(0, offset);
          const atStart = offset === 0 || /[.!?]\s*$/.test(before);
          return atStart ? 'L’élève' : 'l’élève';
        });
      }
    } else if (voice === 'prenom' && fn && !text.includes(fn)) {
      // Si l'exemple contient "l'élève" ou "L'élève" et que le style "Avec prénom" est actif, personnalise naturellement
      text = text.replace(/\b[lL]['’]élève\b/, fn);
    }

    // Adaptation douce de la période (évite "Ce premier bilan" au T2/T3 et "trimestre" en semestre)
    const rawPeriod = String((classMeta && classMeta.period) || (settings && settings.period) || 'Trimestre 1');
    const lowerPeriod = rawPeriod.toLowerCase();
    if (lowerPeriod.includes('trimestre 2') || lowerPeriod.includes('trimestre 3')) {
      text = text.replace(/\bCe premier bilan\b/g, 'Ce bilan').replace(/\bce premier bilan\b/g, 'ce bilan');
    }
    if (lowerPeriod.includes('semestre')) {
      text = text
        .replace(/\bCe premier bilan\b/g, 'Ce bilan')
        .replace(/\bCe trimestre\b/g, 'Ce semestre')
        .replace(/\bce trimestre\b/g, 'ce semestre');
    }

    if (!/[.!?]$/.test(text)) text += '.';

    const low = text.toLowerCase();
    const mentionsBav = /bavard|agit[eé]|dissip|concentr/.test(low);
    const mentionsWork = /insuffisant|pas suffisant|plus de travail|davantage de travail|manque de travail|effort|r[eé]gulier/.test(low);

    return {
      text,
      mentionsBav,
      mentionsWork,
      isComplete: text.length >= 65 || (text.match(/[.!?]/g) || []).length >= 2,
    };
  }

  // --- MODULE 1 : APPRÉCIATION INDIVIDUELLE TECHNOLOGIE ---
  function generateTechnoStudent(student, classMeta, settings, studentIndex, usedTracker, styleExamples) {
    const tone = (settings && settings.tone) || 'equilibre';
    const maxChars = (settings && settings.limits && settings.limits.technoEleve) || 400;
    const level = (classMeta && classMeta.level) || '5e';
    const per = getPeriodLabel(classMeta && classMeta.period);
    const seed = (studentIndex || 0) * 13 + (student.variantIndex || 0) * 5;
    const band = getAcademicBand(student.average);
    const fn = cleanFirstName(student.firstName);
    const voice = resolveVoice(settings, Boolean(fn), seed);

    // Flags significatifs uniquement (règle métier stricte)
    const sigBavardages = Number(student.bavardages) === 2; // Trop de bavardages
    const sigLowImplication = Number(student.implication) === 0; // Trop peu d'implication
    const hasSignificantIssue = sigBavardages || sigLowImplication;

    const parts = [];

    // Cas particulier : aucune note (absent, dispensé, N.Not, nouvel arrivant...)
    // Ne jamais inventer de bilan ni de conseil : mention "Non évalué(e)" + uniquement alertes significatives / remarque libre éventuelles.
    if (band === 'unknown') {
      parts.push({
        order: 1,
        priority: 1,
        text: `Non évalué${g(student.gender, '', 'e', '(e)')} ce ${per}.`,
      });
      const alertText = buildSignificantAlertSentence(
        sigBavardages,
        sigLowImplication,
        student.gender,
        tone,
        per,
        level,
        fn,
        false,
        seed,
        usedTracker
      );
      if (alertText) {
        parts.push({ order: 2, priority: 1, text: alertText });
      }
      if (student.extraNote && student.extraNote.trim()) {
        let note = student.extraNote.trim();
        if (!/[.!?]$/.test(note)) note += '.';
        parts.push({ order: 5, priority: 2, text: note });
      }
      return assembleWithinLimit(parts, maxChars);
    }

    // 1. Bilan disciplinaire principal : priorité au style personnel importé (base_apprentissage_technologie.json) s'il est activé
    const personalExample = pickPersonalStyleExample(
      student,
      classMeta,
      settings,
      styleExamples,
      band,
      fn,
      voice,
      seed,
      usedTracker
    );

    let usedPersonalStyle = false;
    if (personalExample) {
      usedPersonalStyle = true;
      parts.push({ order: 1, priority: 1, text: personalExample.text });

      // Respect strict des curseurs significatifs (⚠️ Trop de bavardages / ⚠️ Trop peu impliqué)
      const needBavAlert = sigBavardages && !personalExample.mentionsBav;
      const needImpAlert = sigLowImplication && !personalExample.mentionsWork;
      if (needBavAlert || needImpAlert) {
        const alertText = buildSignificantAlertSentence(
          needBavAlert,
          needImpAlert,
          student.gender,
          tone,
          per,
          level,
          fn,
          false,
          seed,
          usedTracker
        );
        if (alertText) {
          parts.push({ order: 2, priority: 1, text: alertText });
        }
      }
    } else {
      const opening = buildTechnoOpening(
        band,
        tone,
        per,
        level,
        student.gender,
        fn,
        voice,
        sigBavardages,
        sigLowImplication,
        seed,
        usedTracker
      );
      parts.push({ order: 1, priority: 1, text: opening.text });

      // 2. Alerte significative (uniquement si non déjà fusionnée dans l'ouverture)
      if (hasSignificantIssue && !opening.alertMerged) {
        const alertText = buildSignificantAlertSentence(
          sigBavardages,
          sigLowImplication,
          student.gender,
          tone,
          per,
          level,
          fn,
          voice === 'prenom' && Boolean(fn) && !opening.text.includes(fn),
          seed,
          usedTracker
        );
        if (alertText) {
          parts.push({ order: 2, priority: 1, text: alertText });
        }
      }
    }

    // 2 bis. Participation orale issue de Suivi classe (uniquement si significative : Active = 3 ou Insuffisante = 1)
    const partVal = Number(student.participation) || 0;
    const alreadyMentionsOral = parts.some((p) => /\b(particip|oral)/i.test(p.text || ''));
    if (!alreadyMentionsOral && partVal === 3) {
      const activePools = {
        bienveillant: [
          `Sa participation orale active et pertinente enrichit les échanges en classe.`,
          `Une participation orale dynamique et très appréciée tout au long du ${per}.`,
          `Fait preuve d’une belle participation orale lors des activités collectives.`,
        ],
        equilibre: [
          `La participation orale est active et constructive en classe.`,
          `Participation orale régulière et pertinente, qui dynamise les séances.`,
          `Un investissement oral actif et appréciable au fil du ${per}.`,
        ],
        encourageant: [
          `La participation orale active est un vrai point fort à conserver.`,
          `Bravo pour cette participation orale dynamique et constructive en séance.`,
          `Une prise de parole active et pertinente qui tire le groupe vers le haut.`,
        ],
        exigeant: [
          `La participation orale est active et pertinente lors des séances.`,
          `Un investissement oral soutenu et constructif tout au long du ${per}.`,
          `Bonne dynamique à l’oral, avec des interventions régulières et utiles.`,
        ],
      };
      parts.push({
        order: 2.5,
        priority: 2,
        text: pickUnique(activePools[tone] || activePools.equilibre, seed + 5, usedTracker, 't_part_active_' + tone),
      });
    } else if (!alreadyMentionsOral && partVal === 1) {
      const lowPartPools = {
        bienveillant: [
          `Il ne faut pas hésiter à participer davantage à l’oral en classe.`,
          `Une prise de parole un peu plus fréquente en séance permettra de gagner en assurance.`,
          `N’hésitez pas à intervenir davantage à l’oral lors des temps collectifs.`,
        ],
        equilibre: [
          `La participation orale reste insuffisante ; il faut oser intervenir davantage en classe.`,
          `Une participation plus active à l’oral serait bénéfique pour consolider les notions.`,
          `Il convient de s’investir davantage à l’oral lors des échanges en séance.`,
        ],
        encourageant: [
          `Oser participer davantage à l’oral aidera à prendre confiance et à progresser encore.`,
          `N’hésite pas à prendre plus souvent la parole en classe pour valoriser tes idées.`,
          `Une participation orale plus régulière serait un vrai levier de progrès.`,
        ],
        exigeant: [
          `La participation orale est trop insuffisante et doit devenir plus active en séance.`,
          `Un engagement oral nettement plus régulier est attendu lors des temps de classe.`,
          `La posture reste trop discrète à l’oral : une participation plus active est nécessaire.`,
        ],
      };
      parts.push({
        order: 2.5,
        priority: 2,
        text: pickUnique(lowPartPools[tone] || lowPartPools.equilibre, seed + 6, usedTracker, 't_part_low_' + tone),
      });
    }

    // 3. Compétence Technologie marquante (optionnelle)
    const compMap = {
      projet: [
        `La démarche de projet est menée avec méthode et cohérence.`,
        `Belle aisance dans la conduite des activités de projet et l’analyse du cahier des charges.`,
        `Les différentes étapes du projet sont bien comprises et structurées.`,
      ],
      ilot: [
        `Le travail collaboratif en îlot est constructif et moteur pour le groupe.`,
        `Belle capacité à coopérer efficacement et à partager les tâches au sein de l’îlot.`,
        `L’esprit d’équipe lors des activités en îlot est particulièrement apprécié.`,
      ],
      cao: [
        `Les outils de modélisation numérique et de représentation technique sont bien maîtrisés.`,
        `Belle aisance sur les activités de CAO et de représentation en 3D.`,
        `Les outils numériques de conception sont pris en main avec efficacité.`,
      ],
      prog: [
        `Les notions d’algorithmique et de programmation sont comprises avec aisance.`,
        `De réelles facilités en programmation et dans la logique algorithmique.`,
        `La démarche de programmation et de mise au point est bien maîtrisée.`,
      ],
      autonomie: [
        `Fait preuve d’une belle autonomie dans la réalisation des tâches techniques.`,
        `Autonomie appréciable face aux situations problèmes proposées en séance.`,
        `Sait organiser son travail de manière autonome et efficace.`,
      ],
      rigueur: [
        `Le soin et la rigueur apportés aux documents techniques et comptes rendus sont à souligner.`,
        `Travail soigné, précis et respectueux des consignes comme du matériel.`,
        `La précision des tracés et des comptes rendus témoigne d’une belle rigueur.`,
      ],
    };
    if (student.competence && compMap[student.competence]) {
      parts.push({
        order: 3,
        priority: 2,
        text: pickUnique(compMap[student.competence], seed + 2, usedTracker, 't_comp_' + student.competence),
      });
    }

    // 4. Évolution (inter-trimestres T1/T2/T3 si historique disponible, sinon sélecteur manuel)
    const evoSentence = buildTechnoEvolutionSentence(student, per, seed, usedTracker);
    if (evoSentence) {
      parts.push({
        order: 4,
        priority: 2,
        text: evoSentence,
      });
    }

    // 5. Remarque libre éventuelle
    if (student.extraNote && student.extraNote.trim()) {
      let note = student.extraNote.trim();
      if (!/[.!?]$/.test(note)) note += '.';
      parts.push({ order: 5, priority: 2, text: note });
    }

    // 6. Conseil / conclusion adaptée au niveau (omis si l'exemple personnel importé contient déjà une appréciation complète)
    if (!usedPersonalStyle || !personalExample.isComplete) {
      const advice = buildTechnoAdvice(level, band, hasSignificantIssue, sigBavardages, sigLowImplication, tone, voice, seed + 4, usedTracker);
      if (advice) {
        parts.push({ order: 6, priority: 3, text: advice });
      }
    }

    return assembleWithinLimit(parts, maxChars);
  }

  function buildTechnoEvolutionSentence(student, per, seed, usedTracker) {
    const h = student.termHistory;
    const manualEvo = student.evolution || 'stable';
    const hasHistoryTrend = h && h.trend && h.currentTerm >= 2 && h.prevAvg !== null;

    // Si l'enseignant n'a pas contredit la tendance historique, on utilise des phrases riches inter-trimestres
    if (hasHistoryTrend) {
      const prevLabel = h.prevTerm === 1 ? 'au 1er trimestre' : 'au 2e trimestre';
      const sincePrev = h.prevTerm === 1 ? 'depuis le 1er trimestre' : 'depuis le 2e trimestre';

      if (manualEvo === 'progres') {
        if (h.trend === 'hausse_constante') {
          return pickUnique(
            [
              `Une progression constante tout au long de l’année, du 1er au 3e trimestre : bravo pour cette persévérance !`,
              `Les résultats n’ont cessé de progresser depuis le 1er trimestre, belle preuve de régularité sur l’année.`,
              `Trajectoire remarquablement ascendante sur les trois trimestres, c’est très encourageant.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_const_up'
          );
        }
        if (h.trend === 'rebond') {
          return pickUnique(
            [
              `Un très beau rebond au 3e trimestre après le passage plus délicat du 2e trimestre.`,
              `Bravo pour ce sursaut en fin d’année qui permet de repartir nettement de l’avant.`,
              `La remobilisation après le 2e trimestre a porté ses fruits : belle remontée sur cette fin d’année.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_rebond'
          );
        }
        if (h.trend === 'hausse_forte') {
          return pickUnique(
            [
              `Une très nette progression par rapport ${prevLabel}, qui récompense les efforts fournis !`,
              `Les progrès réalisés ${sincePrev} sont remarquables et particulièrement encourageants.`,
              `Forte remontée des résultats par rapport ${prevLabel}, bravo pour cette belle réaction.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_strong_up'
          );
        }
        return pickUnique(
          [
            `En net progrès par rapport ${prevLabel}, c’est très encourageant.`,
            `Une belle évolution ${sincePrev} : les notions sont mieux maîtrisées.`,
            `Les résultats progressent positivement par rapport ${prevLabel}.`,
            `Une progression bien visible ${sincePrev}, qui confirme une meilleure appropriation des méthodes.`,
          ],
          seed + 3,
          usedTracker,
          't_evo_hist_up'
        );
      }

      if (manualEvo === 'baisse') {
        if (h.trend === 'baisse_constante') {
          return pickUnique(
            [
              `Les résultats s’effritent depuis le 1er trimestre : il faudra repartir sur de meilleures bases.`,
              `Un recul continu au fil des trimestres, dommageable pour la consolidation des acquis de l’année.`,
              `La baisse amorcée au 2e trimestre se poursuit : une vraie remobilisation est nécessaire.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_const_down'
          );
        }
        if (h.trend === 'baisse_forte') {
          return pickUnique(
            [
              `Une baisse sensible par rapport ${prevLabel}, qu’il faudra rapidement enrayer.`,
              `Les résultats sont en net recul ${sincePrev} ; un ressaisissement rapide s’impose.`,
              `Net fléchissement par rapport ${prevLabel} : il faut vite retrouver le niveau précédent.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_strong_down'
          );
        }
        return pickUnique(
          [
            `Un léger fléchissement par rapport ${prevLabel} ; il faut vite reprendre le bon rythme.`,
            `Les résultats marquent un léger recul par rapport ${prevLabel}.`,
            `Attention à la petite baisse de régime observée ${sincePrev}.`,
          ],
          seed + 3,
          usedTracker,
          't_evo_hist_down'
        );
      }

      // Stable avec historique de haut niveau : valoriser la régularité sur plusieurs trimestres !
      if (manualEvo === 'stable' && h.trend === 'maintien_haut') {
        if (h.currentTerm === 3 && h.t1 !== null && h.t2 !== null) {
          return pickUnique(
            [
              `Une régularité remarquable sur l’ensemble des trois trimestres !`,
              `Le haut niveau affiché depuis le 1er trimestre s’est maintenu avec constance toute l’année.`,
              `Un parcours d’une grande constance du 1er au 3e trimestre.`,
            ],
            seed + 3,
            usedTracker,
            't_evo_steady_year'
          );
        }
        return pickUnique(
          [
            `Le très bon niveau ${h.prevTerm === 1 ? 'du 1er trimestre' : 'du trimestre précédent'} est pleinement confirmé.`,
            `Une belle régularité qui confirme les excellents acquis ${h.prevTerm === 1 ? 'du 1er trimestre' : 'précédents'}.`,
            `Les résultats se maintiennent à un très bon niveau ${sincePrev}.`,
          ],
          seed + 3,
          usedTracker,
          't_evo_steady_hi'
        );
      }
    }

    // Repli standard (Trimestre 1 ou pas d'historique chargé)
    if (manualEvo === 'progres') {
      return pickUnique(
        [
          `Les progrès constatés au fil du ${per} sont très encourageants.`,
          `Une belle progression est à souligner sur cette période.`,
          `L’évolution est nettement positive et montre une meilleure maîtrise des démarches.`,
          `Les efforts portent leurs fruits avec une progression bien visible en fin de ${per}.`,
        ],
        seed + 3,
        usedTracker,
        't_evo_up'
      );
    }
    if (manualEvo === 'baisse') {
      return pickUnique(
        [
          `Un fléchissement est toutefois constaté par rapport à la période précédente.`,
          `Attention à la baisse de rythme observée en fin de ${per}.`,
          `Les résultats sont en recul ; il faudra rapidement reprendre de bonnes habitudes.`,
          `On note un léger relâchement sur la fin de période, à corriger rapidement.`,
        ],
        seed + 3,
        usedTracker,
        't_evo_down'
      );
    }
    return '';
  }

  // --- MODULE 2 : APPRÉCIATION DE CLASSE EN TECHNOLOGIE ---
  function computeTechnoClassStats(students) {
    const count = students.length;
    const avgs = students.map((s) => s.average).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const avg = avgs.length ? Math.round((avgs.reduce((a, b) => a + b, 0) / avgs.length) * 100) / 100 : null;
    const min = avgs.length ? Math.min(...avgs) : null;
    const max = avgs.length ? Math.max(...avgs) : null;
    const highCount = avgs.filter((v) => v >= 14).length;
    const midCount = avgs.filter((v) => v >= 10 && v < 14).length;
    const lowCount = avgs.filter((v) => v < 10).length;
    const sigBavCount = students.filter((s) => Number(s.bavardages) === 2).length;
    const sigLowImpCount = students.filter((s) => Number(s.implication) === 0).length;
    const progresCount = students.filter((s) => s.evolution === 'progres').length;
    const baisseCount = students.filter((s) => s.evolution === 'baisse').length;

    // Comparaison inter-trimestres si l'historique est présent
    const prevAvgs = students
      .map((s) => (s.termHistory && typeof s.termHistory.prevAvg === 'number' ? s.termHistory.prevAvg : null))
      .filter((v) => v !== null);
    const prevAvg = prevAvgs.length >= 2 ? Math.round((prevAvgs.reduce((a, b) => a + b, 0) / prevAvgs.length) * 100) / 100 : null;
    const firstWithPrev = students.find((s) => s.termHistory && s.termHistory.prevTerm);
    const prevTerm = firstWithPrev ? firstWithPrev.termHistory.prevTerm : null;
    const deltaPrev = avg !== null && prevAvg !== null ? Math.round((avg - prevAvg) * 100) / 100 : null;

    return {
      count,
      gradedCount: avgs.length,
      avg,
      prevAvg,
      prevTerm,
      deltaPrev,
      min,
      max,
      highCount,
      midCount,
      lowCount,
      sigBavCount,
      sigLowImpCount,
      progresCount,
      baisseCount,
      sigBavRatio: count ? sigBavCount / count : 0,
      sigLowImpRatio: count ? sigLowImpCount / count : 0,
      spread: min !== null && max !== null ? max - min : 0,
    };
  }

  function generateTechnoClass(classObj, settings, styleExamples) {
    const stats = computeTechnoClassStats(classObj.students || []);
    const tone = (settings && settings.tone) || 'equilibre';
    const maxChars = (settings && settings.limits && settings.limits.technoClasse) || 500;
    const per = getPeriodLabel(classObj.period);
    const level = classObj.level || '5e';
    const seed = (classObj.classVariantIndex || 0) * 5;
    const opts = classObj.classOptions || {};

    if (stats.count === 0) {
      return `Importez ou ajoutez les élèves de la classe pour générer l’appréciation de classe en technologie.`;
    }

    // Priorité aux appréciations de classe mémorisées par l'enseignant (si moyenne proche ±1.8 pt)
    const savedClassExamples =
      styleExamples && styleExamples.enabled !== false && Array.isArray(styleExamples.classExamples)
        ? styleExamples.classExamples
        : [];
    if (savedClassExamples.length && stats.avg !== null) {
      const matching = savedClassExamples.filter(
        (ex) => ex && ex.text && (ex.avg === null || Math.abs(ex.avg - stats.avg) <= 1.8)
      );
      const vIdx = classObj.classVariantIndex || 0;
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
        return assembleWithinLimit(customParts, maxChars);
      }
    }

    const parts = [];

    // 1. Bilan global des résultats de la classe
    const band = getAcademicBand(stats.avg);
    const openings = {
      excellent: [
        `Un excellent ${per} pour cette classe de ${level} en technologie, qui affiche un très haut niveau de maîtrise.`,
        `Très beau bilan sur cette période : le groupe s’approprie avec aisance les démarches et notions technologiques.`,
        `La classe réalise un ${per} remarquable en technologie, porté par une vraie curiosité et des résultats très solides.`,
      ],
      tres_bon: [
        `Un très bon ${per} en technologie pour l’ensemble de la classe, avec des acquis solides et réguliers.`,
        `La classe signe un très beau ${per} et répond positivement aux activités et projets proposés.`,
        `Très bon bilan d’ensemble pour cette classe de ${level}, qui maîtrise bien les attendus de la période.`,
      ],
      bon: [
        `Un bon ${per} dans l’ensemble en technologie, avec une majorité d’élèves qui s’approprie bien les démarches.`,
        `Bilan positif sur ce ${per} : la classe progresse de manière satisfaisante dans les activités proposées.`,
        `La classe présente un niveau globalement satisfaisant en technologie, avec des bases bien installées.`,
      ],
      satisfaisant: [
        `Un ${per} globalement convenable en technologie, même si les résultats demeurent encore inégaux.`,
        `Ensemble correct pour cette classe de ${level}, avec des acquis encore perfectibles selon les élèves.`,
        `Bilan moyen dans l’ensemble : les notions de base sont abordées, mais la rigueur reste à consolider collectivement.`,
      ],
      fragile: [
        `Un ${per} fragile en technologie : les résultats d’ensemble restent en deçà des attendus du niveau ${level}.`,
        `Bilan en demi-teinte sur cette période, de nombreux acquis demandant encore à être consolidés.`,
        `La classe rencontre des difficultés dans l’appropriation des méthodes, avec un niveau global trop juste.`,
      ],
      insuffisant: [
        `Un ${per} difficile en technologie, avec des résultats d’ensemble insuffisants.`,
        `Le bilan de la classe reste trop fragile ce ${per} et appelle une mobilisation collective rapide.`,
      ],
      tres_insuffisant: [
        `Un ${per} très délicat en technologie : le niveau global de la classe nécessite un travail de reprise important.`,
      ],
      unknown: [
        `Bilan du ${per} en technologie pour la classe de ${level}.`,
      ],
    };
    parts.push({ order: 1, priority: 1, text: pick(openings[band] || openings.satisfaisant, seed) });

    // 2. Hétérogénéité / répartition
    if (stats.gradedCount >= 4) {
      if (stats.highCount >= stats.gradedCount * 0.6 && stats.lowCount <= Math.ceil(stats.gradedCount * 0.15)) {
        parts.push({
          order: 2,
          priority: 2,
          text: pick(
            [
              `Une large majorité d’élèves obtient des résultats très satisfaisants et entraîne l’ensemble du groupe vers le haut.`,
              `La classe s’appuie sur un solide noyau d’élèves moteurs qui dynamisent les séances.`,
              `Les résultats sont homogènes et tirés vers le haut par de nombreux élèves impliqués.`,
            ],
            seed + 1
          ),
        });
      } else if (stats.spread >= 9 || (stats.highCount >= 2 && stats.lowCount >= 2)) {
        parts.push({
          order: 2,
          priority: 2,
          text: pick(
            [
              `Le groupe reste toutefois hétérogène, entre des élèves très moteurs et d’autres encore fragiles qui nécessitent un suivi rapproché.`,
              `Des écarts marqués apparaissent au sein de la classe, entre une bonne tête de classe et un groupe plus en difficulté.`,
              `Les profils sont variés : plusieurs élèves tirent le groupe vers le haut tandis que d’autres peinent encore à suivre le rythme.`,
            ],
            seed + 1
          ),
        });
      }
    }

    // 2bis. Évolution collective par rapport au trimestre précédent (si historique chargé)
    if (stats.deltaPrev !== null && stats.prevTerm) {
      const prevLabel = stats.prevTerm === 1 ? 'au 1er trimestre' : 'au 2e trimestre';
      if (stats.deltaPrev >= 0.7 || (stats.gradedCount >= 4 && stats.progresCount >= Math.ceil(stats.gradedCount * 0.45))) {
        parts.push({
          order: 2.5,
          priority: 2,
          text: pick(
            [
              `La classe confirme une belle progression d’ensemble par rapport ${prevLabel}.`,
              `Les progrès collectifs enregistrés depuis ${stats.prevTerm === 1 ? 'le 1er trimestre' : 'le 2e trimestre'} sont très encourageants.`,
            ],
            seed + 1
          ),
        });
      } else if (stats.deltaPrev <= -0.7 || (stats.gradedCount >= 4 && stats.baisseCount >= Math.ceil(stats.gradedCount * 0.45))) {
        parts.push({
          order: 2.5,
          priority: 2,
          text: pick(
            [
              `On constate toutefois un fléchissement des résultats par rapport ${prevLabel}, qu’il faudra vite corriger.`,
              `Les résultats sont en léger recul par rapport ${prevLabel} ; une reprise de rythme s’impose.`,
            ],
            seed + 1
          ),
        });
      } else if (stats.avg !== null && stats.avg >= 14 && Math.abs(stats.deltaPrev) < 0.7) {
        parts.push({
          order: 2.5,
          priority: 3,
          text: `Le groupe maintient avec constance son très bon niveau ${stats.prevTerm === 1 ? 'du 1er trimestre' : 'du trimestre précédent'}.`,
        });
      }
    }

    // 3. Climat de classe / bavardages & implication significatifs
    const ambiance = opts.ambiance || 'auto';
    const manyBav = ambiance === 'agitee' || (ambiance === 'auto' && stats.sigBavRatio >= 0.22);
    const someBav = ambiance === 'auto' && stats.sigBavCount >= 2 && stats.sigBavRatio < 0.22;
    const manyLowImp = stats.sigLowImpRatio >= 0.22;
    const someLowImp = stats.sigLowImpCount >= 2 && stats.sigLowImpRatio < 0.22;

    if (manyBav && manyLowImp) {
      parts.push({
        order: 3,
        priority: 1,
        text: pick(
          [
            `Des bavardages trop présents et un manque d’implication d’une partie de la classe ralentissent nettement le rythme des séances.`,
            `L’agitation en salle et le manque d’engagement de plusieurs élèves freinent l’avancement des projets.`,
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
            `L’ambiance de classe reste trop bavarde, ce qui nuit à l’écoute collective et à l’efficacité du travail en îlots.`,
            `Des bavardages trop fréquents perturbent régulièrement le déroulement des séances et la mise au travail.`,
            `Le principal frein reste l’agitation sonore : trop de bavardages empêchent le groupe de travailler sereinement.`,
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
            `Un manque d’implication d’une partie significative du groupe freine l’avancement des projets.`,
            `L’engagement dans le travail reste insuffisant pour trop d’élèves, qui doivent fournir davantage d’efforts en séance.`,
          ],
          seed + 2
        ),
      });
    } else if (someBav || someLowImp) {
      const detail =
        someBav && someLowImp
          ? `Quelques élèves devront néanmoins gagner en calme et en implication pour ne pas décrocher.`
          : someBav
            ? `Quelques bavardages localisés restent encore à canaliser pour maintenir un climat pleinement serein.`
            : `Quelques élèves demeurent encore trop en retrait et gagneraient à s’investir davantage dans les activités.`;
      parts.push({ order: 3, priority: 2, text: detail });
    } else if (ambiance === 'excellente' || ambiance === 'bonne' || (ambiance === 'auto' && stats.sigBavCount === 0 && stats.sigLowImpCount === 0)) {
      parts.push({
        order: 3,
        priority: 2,
        text: pick(
          [
            `L’ambiance de travail en salle de technologie est agréable, posée et très propice aux apprentissages.`,
            `La classe fait preuve d’un état d’esprit positif et coopératif lors des activités en îlots.`,
            `Le climat de classe est constructif et respectueux, ce qui permet d’avancer efficacement dans les projets.`,
          ],
          seed + 2
        ),
      });
    }

    // 4. Remarque libre éventuelle
    if (opts.extraNote && opts.extraNote.trim()) {
      let note = opts.extraNote.trim();
      if (!/[.!?]$/.test(note)) note += '.';
      parts.push({ order: 4, priority: 2, text: note });
    }

    // 5. Conclusion / objectif pour la suite
    const closing =
      manyBav || manyLowImp
        ? tone === 'exigeant'
          ? pick(
              [
                `Une remobilisation collective et davantage de discipline en séance sont attendues dès le prochain ${per}.`,
                `Le calme et le sérieux de chacun doivent rapidement s’imposer pour réussir la suite de l’année.`,
              ],
              seed + 3
            )
          : pick(
              [
                `Un climat plus calme et une implication plus régulière de chacun permettront à la classe d’exprimer tout son potentiel.`,
                `En gagnant en écoute et en régularité, le groupe a toutes les qualités pour nettement progresser.`,
              ],
              seed + 3
            )
        : level === '3e'
          ? pick(
              [
                `Il faut maintenir cette dynamique positive pour préparer sereinement le DNB et la poursuite d’études.`,
                `Une très bonne trajectoire à entretenir jusqu’au brevet.`,
              ],
              seed + 3
            )
          : pick(
              [
                `Il convient de poursuivre dans cette dynamique constructive pour consolider les compétences du cycle 4.`,
                `Un état d’esprit encourageant à conserver pour réussir les prochains projets.`,
              ],
              seed + 3
            );

    parts.push({ order: 5, priority: 3, text: closing });

    return assembleWithinLimit(parts, maxChars);
  }

  global.AppGenTechno = {
    generateTechnoStudent,
    generateTechnoClass,
    computeTechnoClassStats,
    assembleWithinLimit,
    pickUnique,
    cleanFirstName,
    deName,
    resolveVoice,
    detectMentionedLevel,
  };
})(window);
