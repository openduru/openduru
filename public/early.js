// 화면보다 먼저 도는 짧은 글. 고른 밝기를 첫 그림부터 맞춘다(늦으면 밝은 화면이 번쩍인 뒤 어두워진다)
(function () {
  var phone = /mobile/.test(location.pathname), pick = '';
  try { pick = phone ? localStorage.getItem('openduru.mobile.look') : JSON.parse(localStorage.getItem('openduru.settings') || '{}').theme; } catch (e) { /* 처음 */ }
  document.documentElement.dataset.theme = pick === 'dark' || pick === 'light' ? pick : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
})();
