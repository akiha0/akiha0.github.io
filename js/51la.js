(function () {
  var site = document.currentScript.dataset;
  if (location.origin !== site.siteOrigin && !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return;
  if (window.LA && site.siteId && site.siteCk) {
    window.LA.init({ id: site.siteId, ck: site.siteCk, hashMode: true });
  }
})();
