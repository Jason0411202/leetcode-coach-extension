/*
 * Content-script entry point (a classic script: manifest content scripts
 * cannot be ES modules). It imports the real implementation as a module,
 * which still runs in this isolated world with access to chrome.* APIs.
 * The imported files are listed in web_accessible_resources.
 */
(() => {
  if (window.__lccLoaded) return;
  window.__lccLoaded = true;
  import(chrome.runtime.getURL('src/content/main.js'))
    .then(mod => mod.start())
    .catch(err => console.warn('[LeetCode Coach] failed to start', err));
})();
