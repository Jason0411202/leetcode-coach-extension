/*
 * Runs before first paint (classic <script> in <head>) so pages open in the
 * right theme without a light flash. common.js keeps the cached preference
 * in sync with the stored setting.
 */
(() => {
  let pref = 'auto';
  try {
    pref = localStorage.getItem('lcc-theme') || 'auto';
  } catch {
    /* storage unavailable */
  }
  const dark = pref === 'dark' || (pref !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
