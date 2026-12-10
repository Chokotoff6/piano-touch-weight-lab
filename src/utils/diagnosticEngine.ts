// ============================================================================
// src/utils/diagnosticEngine.ts
//
// NOTE D'INTÉGRATION POUR LA PAGE BILAN (À RECONNECTER LORS DU REDESIGN UI) :
// 1. Importer `computeStaticTouchIndex` -> alimenter le bandeau "Indice de Toucher Statique"
//    (affiche `label` et positionne les jauges avec `cursorPosition`, sans chiffre en grammes).
// 2. Importer `runStaticDiagnostic` -> alimenter le bloc "Points d'attention" en bas de page
//    (inclut la règle d'or friction, la matrice des 9 combinaisons, les anomalies locales,
//    et se termine systématiquement par le verdict "Design / Usine vs Défaut de régulation").
// ============================================================================

export type PianoType = 'droit' | 'queue';

export interface KeyMeasurement {
  keyIndex: number; // 1 à 88
  noteName: string; // ex: "La0", "Do3"
  isBlack: boolean;
  pd: number | null; // Poids d'enfoncement (g)
  pr: number | null; // Poids de remontée (g)
}

export interface TargetCurves {
  pdStart: number;
  pdEnd: number;
  prStart: number;
  prEnd: number;
  frStart: number;
  frEnd: number;
  peStart: number;
  peEnd: number;
  tolerance: number; // ± T en grammes
}

export type AlertSeverity = 'A_REPRENDRE' | 'A_SURVEILLER' | 'INFO';

export interface PointAttention {
  id: string;
  severity: AlertSeverity;
  category: string;
  title: string;
  description: string;
  affectedZone?: string;
}

export type ItsLabel =
  | 'Très léger'
  | 'Léger'
  | 'Équilibré'
  | 'Un peu lourd'
  | 'Lourd / Paresseux';

export interface ItsMetric {
  label: ItsLabel;
  scoreDelta: number;      // Écart pondéré interne
  cursorPosition: number;  // Position de 0 (Très léger) à 100 (Lourd), 50 = Cible
}

export interface ItsAnalysis {
  global: ItsMetric;
  graves: ItsMetric;   // Touches 1 à 28 (La0 à Do3)
  mediums: ItsMetric;  // Touches 29 à 64 (Do#3 à Do6)
  aigus: ItsMetric;    // Touches 65 à 88 (Do#6 à Do8)
}

function getTargetAt(start: number, end: number, keyIndex: number): number {
  return start + ((end - start) * (keyIndex - 1)) / 87;
}

// ============================================================================
// 1. CALCUL DE L'INDICE DE TOUCHER STATIQUE (ITS)
// ============================================================================

export function computeStaticTouchIndex(
  measurements: KeyMeasurement[],
  targets: TargetCurves
): ItsAnalysis {
  const validKeys = measurements.filter(
    (m): m is KeyMeasurement & { pd: number; pr: number } =>
      m.pd !== null && m.pr !== null
  );

  const evalSubset = (subset: (KeyMeasurement & { pd: number; pr: number })[]): ItsMetric => {
    if (subset.length === 0) {
      return { label: 'Équilibré', scoreDelta: 0, cursorPosition: 50 };
    }

    const keyScores = subset.map((k) => {
      const targetPd = getTargetAt(targets.pdStart, targets.pdEnd, k.keyIndex);
      const targetPr = getTargetAt(targets.prStart, targets.prEnd, k.keyIndex);
      const diffPd = k.pd - targetPd;
      const penaltyPr = Math.max(0, targetPr - k.pr);
      return diffPd + penaltyPr;
    });

    const meanScore = keyScores.reduce((a, b) => a + b, 0) / keyScores.length;

    const pdDiffs = subset.map(
      (k) => k.pd - getTargetAt(targets.pdStart, targets.pdEnd, k.keyIndex)
    );
    const meanPdDiff = pdDiffs.reduce((a, b) => a + b, 0) / pdDiffs.length;
    const variance =
      pdDiffs.reduce((acc, val) => acc + Math.pow(val - meanPdDiff, 2), 0) / pdDiffs.length;
    const stdDev = Math.sqrt(variance);

    const tol = Math.max(targets.tolerance, 1.5);
    const irregularityPenalty = 0.5 * Math.max(0, stdDev - tol);
    const totalDelta = meanScore + irregularityPenalty;

    let label: ItsLabel = 'Équilibré';
    if (totalDelta < -tol * 2) label = 'Très léger';
    else if (totalDelta < -tol) label = 'Léger';
    else if (totalDelta > tol * 2) label = 'Lourd / Paresseux';
    else if (totalDelta > tol) label = 'Un peu lourd';

    const normalized = 50 + (totalDelta / tol) * 15;
    const cursorPosition = Math.max(5, Math.min(95, Math.round(normalized)));

    return {
      label,
      scoreDelta: Number(totalDelta.toFixed(2)),
      cursorPosition,
    };
  };

  return {
    global: evalSubset(validKeys),
    graves: evalSubset(validKeys.filter((k) => k.keyIndex <= 28)),
    mediums: evalSubset(validKeys.filter((k) => k.keyIndex >= 29 && k.keyIndex <= 64)),
    aigus: evalSubset(validKeys.filter((k) => k.keyIndex >= 65)),
  };
}

// ============================================================================
// 2. MOTEUR DE DIAGNOSTIC & POINTS D'ATTENTION
// ============================================================================

export function runStaticDiagnostic(
  measurements: KeyMeasurement[],
  targets: TargetCurves,
  pianoType: PianoType
): PointAttention[] {
  const points: PointAttention[] = [];
  const validKeys = measurements.filter(
    (m): m is KeyMeasurement & { pd: number; pr: number } =>
      m.pd !== null && m.pr !== null
  );

  if (validKeys.length === 0) return points;

  const enriched = validKeys.map((k) => {
    const pe = (k.pd + k.pr) / 2;
    const fr = (k.pd - k.pr) / 2;
    const targetPd = getTargetAt(targets.pdStart, targets.pdEnd, k.keyIndex);
    const targetPr = getTargetAt(targets.prStart, targets.prEnd, k.keyIndex);
    const targetFr = getTargetAt(targets.frStart, targets.frEnd, k.keyIndex);
    return {
      ...k,
      pe,
      fr,
      diffPd: k.pd - targetPd,
      diffPr: k.pr - targetPr,
      diffFr: fr - targetFr,
    };
  });

  const mediumKeys = enriched.filter((k) => k.keyIndex >= 36 && k.keyIndex <= 64);
  const refSet = mediumKeys.length >= 5 ? mediumKeys : enriched;

  const avgDiffPd = refSet.reduce((acc, k) => acc + k.diffPd, 0) / refSet.length;
  const avgDiffPr = refSet.reduce((acc, k) => acc + k.diffPr, 0) / refSet.length;
  const avgFr = refSet.reduce((acc, k) => acc + k.fr, 0) / refSet.length;

  const tol = Math.max(targets.tolerance, 1.5);
  const pdState: 'BAS' | 'STD' | 'ELEVE' =
    avgDiffPd > tol ? 'ELEVE' : avgDiffPd < -tol ? 'BAS' : 'STD';
  const prState: 'BAS' | 'STD' | 'ELEVE' =
    avgDiffPr > tol ? 'ELEVE' : avgDiffPr < -tol ? 'BAS' : 'STD';

  // 1. RÈGLE D'OR D'ATELIER (Prioritaire si FR moyenne > 14.5g)
  if (avgFr > 14.5) {
    points.push({
      id: 'regle-or-friction',
      severity: 'A_REPRENDRE',
      category: 'RÈGLE D’OR ATELIER · FRICTION',
      title: `Friction moyenne élevée (${avgFr.toFixed(1)} g)`,
      description:
        'Traiter impérativement la friction en premier (alésage mortaises, pivots, lubrification) avant toute modification de plombage ou de PE.',
    });
  }

  // 2. MATRICE DES 9 COMBINAISONS (Profil mécanique global)
  const matrixDiagnostic = evaluateNineCombinations(pdState, prState);
  if (matrixDiagnostic) points.push(matrixDiagnostic);

  // 3. ANOMALIES LOCALES (Signatures qui excluent le design)
  const highFrictionKeys = enriched.filter((k) => k.fr > 15.5);
  if (highFrictionKeys.length > 0 && avgFr <= 14.5) {
    const maxKey = highFrictionKeys.reduce((a, b) => (a.fr > b.fr ? a : b));
    points.push({
      id: 'friction-critique-locale',
      severity: 'A_REPRENDRE',
      category: 'FRICTION CRITIQUE',
      title: `${highFrictionKeys.length} touche(s) avec friction excessive`,
      description: `Pic à ${maxKey.fr.toFixed(1)} g sur ${maxKey.noteName}. Signe de pivots serrés/oxydés ou de draps de mortaises gonflés.`,
      affectedZone: maxKey.noteName,
    });
  }

  const lowPrKeys = enriched.filter((k) => k.keyIndex > 15 && k.pr < 17);
  if (lowPrKeys.length > 0) {
    const minKey = lowPrKeys.reduce((a, b) => (a.pr < b.pr ? a : b));
    points.push({
      id: 'retour-paresseux',
      severity: 'A_REPRENDRE',
      category: 'REMONTÉE PARESSEUSE',
      title: `Remontée insuffisante (< 17 g) sur ${lowPrKeys.length} touche(s)`,
      description: `Minimum de ${minKey.pr.toFixed(1)} g sur ${minKey.noteName}. Trahit un blocage frictionnel majeur ou des ressorts de répétition détendus.`,
      affectedZone: minKey.noteName,
    });
  }

  const jumps: string[] = [];
  for (let i = 0; i < enriched.length - 1; i++) {
    const curr = enriched[i];
    const next = enriched[i + 1];
    if (!curr || !next) continue;
    if (curr.isBlack === next.isBlack && Math.abs(next.keyIndex - curr.keyIndex) <= 2) {
      const jump = Math.abs(next.pd - curr.pd);
      if (jump > 3.5) {
        jumps.push(`${curr.noteName}–${next.noteName} (${jump.toFixed(1)} g)`);
      }
    }
  }
  if (jumps.length > 0) {
    points.push({
      id: 'sauts-brusques',
      severity: 'A_SURVEILLER',
      category: 'HOMOGÉNÉITÉ · SAUT BRUSQUE',
      title: `${jumps.length} rupture(s) de continuité (> 3,5 g)`,
      description: `Écart soudain sur ${jumps.slice(0, 3).join(', ')}${jumps.length > 3 ? '...' : ''}. Défaut local probable (pivot grippé, départ d'étouffoir ou pilote).`,
    });
  }

  let damperDropOk = true;
  if (pianoType === 'queue') {
    const beforeDampers = enriched.filter((k) => k.keyIndex >= 60 && k.keyIndex <= 64);
    const afterDampers = enriched.filter((k) => k.keyIndex >= 67 && k.keyIndex <= 71);
    if (beforeDampers.length >= 2 && afterDampers.length >= 2) {
      const avgBefore = beforeDampers.reduce((a, b) => a + b.pd, 0) / beforeDampers.length;
      const avgAfter = afterDampers.reduce((a, b) => a + b.pd, 0) / afterDampers.length;
      const drop = avgBefore - avgAfter;
      if (drop < 1.5) {
        damperDropOk = false;
        points.push({
          id: 'coupure-etouffoirs',
          severity: 'INFO',
          category: 'RÉGLAGE ÉTOUFFOIRS',
          title: 'Absence de décrochage à la coupure des étouffoirs',
          description: `Chute mesurée de seulement ${drop.toFixed(1)} g après le Fa6 (attendu : 2 à 4 g). Vérifier le départ d'étouffoir des dernières notes graves/médiums.`,
        });
      }
    }
  }

  // 4. SYNTHÈSE FINALE : DISCRIMINATION DESIGN / USINE VS DÉFAUT DE RÉGULATION
  const hasDefectSignature =
    avgFr > 15 ||
    highFrictionKeys.length > 0 ||
    lowPrKeys.length > 0 ||
    jumps.length > 0 ||
    !damperDropOk;

  points.push(
    evaluateDesignVsRegulation(pdState, prState, avgFr, hasDefectSignature, jumps.length)
  );

  return points;
}

function evaluateDesignVsRegulation(
  pd: 'BAS' | 'STD' | 'ELEVE',
  pr: 'BAS' | 'STD' | 'ELEVE',
  avgFr: number,
  hasDefectSignature: boolean,
  jumpCount: number
): PointAttention {
  if (hasDefectSignature) {
    const reasons: string[] = [];
    if (avgFr > 15) reasons.push(`friction moyenne élevée (${avgFr.toFixed(1)} g > 15 g)`);
    if (jumpCount > 0) reasons.push(`${jumpCount} saut(s) brusque(s) entre touches voisines`);
    const detailText =
      reasons.length > 0
        ? `Présence de ${reasons.join(' et ')}, incompatibles avec une géométrie d'usine saine.`
        : 'Anomalies locales de remontée ou de départ d’étouffoirs détectées.';

    return {
      id: 'verdict-design-vs-regulation',
      severity: 'A_REPRENDRE',
      category: 'ORIGINE · DESIGN VS RÉGULATION',
      title: 'Défaut de régulation / usure (exclut un choix d’usine)',
      description: `Aucun facteur ne conçoit un piano avec ces signatures. ${detailText} Une reprise mécanique est justifiée avant toute appréciation du design.`,
    };
  }

  if (pd === 'ELEVE' && pr === 'ELEVE' && avgFr <= 14) {
    return {
      id: 'verdict-design-vs-regulation',
      severity: 'INFO',
      category: 'ORIGINE · DESIGN VS RÉGULATION',
      title: 'Signature de conception (Choix d’usine normal)',
      description:
        'PD et PR élevés avec friction saine (10–14 g) et courbe progressive : profil typique des pianos de concert européens (fort ratio de levier ou philosophie peu plombée pour réduire l’inertie dynamique).',
    };
  }

  if (pd === 'BAS' && pr === 'BAS' && avgFr <= 13) {
    return {
      id: 'verdict-design-vs-regulation',
      severity: 'INFO',
      category: 'ORIGINE · DESIGN VS RÉGULATION',
      title: 'Signature de conception légère (Choix d’usine normal)',
      description:
        'PD et PR bas avec friction saine : profil typique d’usine privilégiant la légèreté et l’endurance (pianos d’étude, droits ou facture viennoise/historique) via marteaux légers et plombage généreux.',
    };
  }

  if (pd === 'STD' && pr === 'BAS' && avgFr >= 13.5 && avgFr <= 15) {
    return {
      id: 'verdict-design-vs-regulation',
      severity: 'INFO',
      category: 'ORIGINE · DESIGN VS RÉGULATION',
      title: 'Possible design hybride (ou sur-plombage)',
      description:
        'Sur un piano neuf puissant, ce profil traduit souvent des marteaux très lourds compensés en usine par un plombage généreux (forte inertie). Sur un piano ancien, vérifier un éventuel sur-plombage.',
    };
  }

  return {
    id: 'verdict-design-vs-regulation',
    severity: 'INFO',
    category: 'ORIGINE · DESIGN VS RÉGULATION',
    title: 'Comportement conforme aux standards de facture',
    description:
      'Friction plate (10–14 g) et évolution progressive sur l’étendue du clavier : l’instrument exprime sa géométrie d’origine sans blocage mécanique majeur.',
  };
}

function evaluateNineCombinations(
  pd: 'BAS' | 'STD' | 'ELEVE',
  pr: 'BAS' | 'STD' | 'ELEVE'
): PointAttention | null {
  if (pd === 'STD' && pr === 'STD') {
    return {
      id: 'profil-nominal',
      severity: 'INFO',
      category: 'PROFIL GLOBAL · NOMINAL',
      title: 'Équilibre statique optimal',
      description:
        'Compromis sain entre contrôle à l’attaque, poids d’équilibre et vitesse de répétition.',
    };
  }
  if (pd === 'ELEVE' && pr === 'ELEVE') {
    return {
      id: 'profil-design-lourd',
      severity: 'INFO',
      category: 'PROFIL GLOBAL · DESIGN / STRUCTURE',
      title: 'Lourdeur structurelle pure (axes sains)',
      description:
        'Toucher lourd et nerveux. Masse des marteaux élevée ou fort ratio de levier (signature fréquente sur pianos de concert européens).',
    };
  }
  if (pd === 'ELEVE' && pr === 'STD') {
    return {
      id: 'profil-cumul',
      severity: 'A_REPRENDRE',
      category: 'PROFIL GLOBAL · CUMUL DESIGN + DÉFAUT',
      title: 'Toucher lourd et freiné',
      description:
        'Sous-plombage ou ratio élevé combiné à une friction trop forte (pivots serrés ou mortaises gonflées).',
    };
  }
  if (pd === 'ELEVE' && pr === 'BAS') {
    return {
      id: 'profil-freinage',
      severity: 'A_REPRENDRE',
      category: 'PROFIL GLOBAL · DÉFAUT RÉGULATION',
      title: 'Freinage mécanique pur (toucher pâteux)',
      description:
        'L’équilibre des masses est sain mais la friction est excessive (axes gommés, oxydation, mortaises serrées).',
    };
  }
  if (pd === 'STD' && pr === 'BAS') {
    return {
      id: 'profil-piege',
      severity: 'A_SURVEILLER',
      category: 'PROFIL GLOBAL · PIÈGE RÉGULATION',
      title: 'Sur-plombage masqué par la friction',
      description:
        'Le PD paraît normal uniquement parce qu’une friction élevée compense un excès de plomb ou des marteaux poncés.',
    };
  }
  if (pd === 'STD' && pr === 'ELEVE') {
    return {
      id: 'profil-usure',
      severity: 'A_SURVEILLER',
      category: 'PROFIL GLOBAL · USURE / JEU',
      title: 'Mécanique très libre ou usée',
      description:
        'Toucher fluide et très réactif : friction très basse (axes lâches ou draps tassés) avec léger manque de plomb.',
    };
  }
  if (pd === 'BAS' && pr === 'STD') {
    return {
      id: 'profil-leger',
      severity: 'INFO',
      category: 'PROFIL GLOBAL · DESIGN LÉGER / USURE',
      title: 'Toucher allégé et fluide',
      description:
        'Friction basse associée à un plombage généreux ou des marteaux légers.',
    };
  }
  if (pd === 'BAS' && pr === 'BAS') {
    return {
      id: 'profil-surplombage',
      severity: 'A_SURVEILLER',
      category: 'PROFIL GLOBAL · SUR-PLOMBAGE',
      title: 'Toucher ultra-léger, retour lent',
      description:
        'Friction normale, mais excès de plomb en tête de touche, marteaux légers ou ressorts faibles.',
    };
  }
  return {
    id: 'profil-anomalie-mesure',
    severity: 'A_SURVEILLER',
    category: 'VÉRIFICATION MESURE',
    title: 'Combinaison atypique (PD bas / PR élevé)',
    description:
      'Implique une friction quasi nulle (< 8 g). Vérifier le calibrage ou la prise de mesure.',
  };
}

