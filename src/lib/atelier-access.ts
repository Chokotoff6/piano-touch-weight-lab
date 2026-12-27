/** Demo navigation follows Bilan readiness, without recording piano consent. */
export function canOpenAtelier(demoActive: boolean, bilanReady: boolean, pianoConsent: boolean): boolean {
  return demoActive ? bilanReady : pianoConsent;
}