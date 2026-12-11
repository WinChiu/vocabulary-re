// Registers the service worker so the app is installable. Failures are ignored.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    try {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    } catch (_) {
      /* ignore */
    }
  });
}
