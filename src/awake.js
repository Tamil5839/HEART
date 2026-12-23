// Keep the screen on while someone watches or reads. Many phones go dark after
// 30 seconds without a touch. Gives false if this page cannot do it: an old
// browser, a page that is not allowed to, or a battery that is low.
let lock = null, want = false, able = 'wakeLock' in navigator;
export async function awake(on) {
  want = on;
  if (!on) { lock?.release().catch(() => {}); lock = null; return false; }
  if (able && (!lock || lock.released)) {
    try { const got = await navigator.wakeLock.request('screen'); if (want) lock = got; else got.release(); } catch { able = document.visibilityState !== 'visible'; }
  }
  return Boolean(lock);
}
