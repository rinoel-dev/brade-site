/* Rastreamento da página Táticas e Scripts.
   Guarda só contagens por dia e por origem, sem nenhum dado pessoal.
   Métricas: views (cada abertura) e, 1x por pessoa por dia, visitantes, oferta e checkout.
   Com ?v=nome no link, conta também por conteúdo (vídeo, story, anúncio). */
(function () {
  var C = window.TSV, q = new URLSearchParams(location.search);
  // O que pode vir em utm_medium/utm_source -> canal do painel
  var ORIGENS = {
    bio: 'bio', 'link-bio': 'bio', reels: 'reels', comentario: 'reels', comentarios: 'reels',
    seguidores: 'seguidores', novos: 'seguidores', stories: 'stories', story: 'stories',
    direct: 'direct', dm: 'direct', whatsapp: 'whatsapp', youtube: 'youtube', tiktok: 'tiktok', google: 'google',
    anuncios: 'anuncios', anuncio: 'anuncios', ads: 'anuncios', cpc: 'anuncios', paid: 'anuncios', trafego: 'anuncios',
    instagram: 'instagram'
  };
  // Link sem marcação: tenta descobrir pelo site de onde a pessoa veio
  function peloSite() {
    var h = ''; try { h = new URL(document.referrer).hostname; } catch (e) {}
    if (/instagram\.com$/.test(h) || /Instagram/.test(navigator.userAgent)) return 'instagram';
    if (/(youtube\.com|youtu\.be)$/.test(h)) return 'youtube';
    if (/tiktok\.com$/.test(h) || /TikTok|musical_ly|BytedanceWebview/i.test(navigator.userAgent)) return 'tiktok';
    if (/whatsapp\.com$|^wa\.me$/.test(h)) return 'whatsapp';
    if (/(^|\.)google\./.test(h)) return 'google';
    return '';
  }

  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ?eu=1 faz este aparelho parar de contar (use no seu celular). ?eu=0 desfaz.
  if (q.has('eu')) gravar('tsv_eu', q.get('eu') === '1' ? '1' : '0');
  var ignorar = ler('tsv_eu') === '1' || navigator.webdriver && !window.TSV_TESTE;

  // Origem: vale o último link com marcação. Quem volta sem marcação mantém a origem anterior.
  // Tira acento antes de limpar: "Vitória" vira "vitoria", igual ao que o painel faz com a venda.
  var limpa = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40); };
  var origem = ORIGENS[limpa(q.get('utm_medium'))] || ORIGENS[limpa(q.get('utm_source'))], conteudo = limpa(q.get('utm_content'));
  if (origem) gravar('tsv_origem', JSON.stringify({ o: origem, c: conteudo }));
  else {
    try { var s = JSON.parse(ler('tsv_origem') || '{}'); origem = s.o; conteudo = s.c || ''; } catch (e) {}
  }
  if (!origem) { origem = peloSite(); conteudo = ''; if (origem) gravar('tsv_origem', JSON.stringify({ o: origem, c: '' })); }
  if (!/^(reels|bio|seguidores|stories|direct|anuncios|whatsapp|youtube|tiktok|google|instagram)$/.test(origem || '')) { origem = 'outros'; conteudo = ''; }

  function hoje() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  function somar(metrica) {
    if (ignorar) return;
    enviar('contagem/' + hoje() + '/' + origem, metrica);
    if (conteudo && metrica !== 'views' && metrica !== 'oferta') enviar('conteudo/' + hoje() + '/' + origem + '~' + conteudo, metrica);
  }
  function enviar(caminho, metrica) {
    var corpo = {};
    corpo[metrica] = { '.sv': { increment: 1 } };
    // POST com override evita a checagem CORS extra e sobrevive à troca de página.
    var url = C.db + '/tsv/' + caminho + '.json?x-http-method-override=PATCH&print=silent';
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
  var FONTE = { outros: 'direto', whatsapp: 'whatsapp', youtube: 'youtube', tiktok: 'tiktok', google: 'google', anuncios: 'anuncio' };
  pay.searchParams.set('utm_source', FONTE[origem] || 'instagram');
  pay.searchParams.set('utm_medium', origem);
  pay.searchParams.set('utm_campaign', C.campanha);
  if (conteudo) pay.searchParams.set('utm_content', conteudo);

  document.querySelectorAll('a[data-checkout]').forEach(function (a) {
    a.href = pay.toString();
    a.addEventListener('click', function () { umaVez('oferta'); umaVez('checkout'); if (window.fbq) fbq('track', 'InitiateCheckout', { value: C.preco, currency: 'BRL' }); });
  });

  var oferta = document.querySelector('[data-oferta]');
  if (oferta && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { umaVez('oferta'); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(oferta);
  }
})();
