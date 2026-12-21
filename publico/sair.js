// "Sair rápido": funciona sozinho, mesmo que o resto do portal não carregue.
(function () {
  var DESTINO = 'https://www.google.com/';
  var saindo = false, escs = [];

  window.sairRapido = function () {
    if (saindo) return;
    saindo = true;
    // Some com tudo na hora, antes de o outro site abrir.
    document.documentElement.replaceChildren();
    var ir = function () { location.replace(DESTINO); };
    if (history.state && history.state.trava) {
      // Volta para a primeira entrada do portal no histórico e troca essa também.
      window.addEventListener('popstate', ir);
      setTimeout(ir, 250);
      history.back();
    } else ir();
  };

  document.getElementById('sair').addEventListener('click', window.sairRapido);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var agora = Date.now();
    escs = escs.filter(function (t) { return agora - t < 1500; }).concat(agora);
    if (escs.length >= 3) window.sairRapido();
  });
  // Se o navegador guardar a página ao sair, não mostra o que estava nela.
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
})();
