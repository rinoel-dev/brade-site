/* Rastreamento da página Táticas e Scripts.
   Guarda só contagens por dia e por origem, sem nenhum dado pessoal.
   Métricas: views (cada abertura) e, 1x por pessoa por dia, visitantes, oferta e checkout. */
(function () {
  var C = window.TSV, q = new URLSearchParams(location.search);
  var ORIGENS = { bio: 'bio', reels: 'reels', comentario: 'reels', seguidores: 'seguidores', novos: 'seguidores' };

  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ?eu=1 faz este aparelho parar de contar (use no seu celular). ?eu=0 desfaz.
  if (q.has('eu')) gravar('tsv_eu', q.get('eu') === '1' ? '1' : '0');
  var ignorar = ler('tsv_eu') === '1' || navigator.webdriver && !window.TSV_TESTE;

  // Origem: vale o último link com marcação. Quem volta sem marcação mantém a origem anterior.
  var limpa = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60); };
  var origem = ORIGENS[limpa(q.get('utm_medium'))], conteudo = limpa(q.get('utm_content'));
  if (origem) gravar('tsv_origem', JSON.stringify({ o: origem, c: conteudo }));
  else {
    try { var s = JSON.parse(ler('tsv_origem') || '{}'); origem = s.o; conteudo = s.c || ''; } catch (e) {}
  }
  if (!/^(bio|reels|seguidores)$/.test(origem || '')) { origem = 'outros'; conteudo = ''; }

  function hoje() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  function somar(metrica) {
    if (ignorar) return;
    var corpo = {};
    corpo[metrica] = { '.sv': { increment: 1 } };
    // POST com override evita a checagem CORS extra e sobrevive à troca de página.
    var url = C.db + '/tsv/contagem/' + hoje() + '/' + origem + '.json?x-http-method-override=PATCH&print=silent';
    try {
      fetch(url, { method: 'POST', body: JSON.stringify(corpo), keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    } catch (e) {}
  }

  var feitos = {};
  function umaVez(metrica) {
    var d = hoje();
    if (feitos[metrica] === d || ler('tsv_' + metrica) === d) return;
    feitos[metrica] = d;
    gravar('tsv_' + metrica, d);
    somar(metrica);
  }

  somar('views');
  umaVez('visitantes');

  // Link de pagamento leva a origem junto; a Kiwify grava em cada venda.
  var pay = new URL(C.checkout);
  pay.searchParams.set('src', origem);
  pay.searchParams.set('utm_source', origem === 'outros' ? 'direto' : 'instagram');
  pay.searchParams.set('utm_medium', origem);
  pay.searchParams.set('utm_campaign', C.campanha);
  if (conteudo) pay.searchParams.set('utm_content', conteudo);

  document.querySelectorAll('a[data-checkout]').forEach(function (a) {
    a.href = pay.toString();
    a.addEventListener('click', function () { umaVez('oferta'); umaVez('checkout'); });
  });

  var oferta = document.querySelector('[data-oferta]');
  if (oferta && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { umaVez('oferta'); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(oferta);
  }
})();
