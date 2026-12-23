/** Cloud filter counts complete measured pairs, never the length of padded arrays. */
export function matchesWeighedKeys(pd: readonly number[], pr: readonly number[], minimum: 0 | 44 | 88): boolean {
  if (minimum === 0) return true;
  const count = pd.slice(0, 88).reduce((total, value, index) => total + (Number.isFinite(value) && Number.isFinite(pr[index]) ? 1 : 0), 0);
  return minimum === 88 ? count === 88 : count >= 44;
}

/** Discovery is recorded only for a successful activation, independently for each piano. */
export function shouldRevealCloud(storage: Pick<Storage, "getItem" | "setItem">, serial: string, profileCount: number): boolean {
  if (!serial.trim() || profileCount === 0) return false;
  const key = `ptw_cloud_discovered:${serial.trim()}`;
  if (storage.getItem(key) === "1") return false;
  storage.setItem(key, "1");
  return true;
}
