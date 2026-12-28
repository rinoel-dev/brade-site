/* Regras de negócio do painel: lê os avisos da Kiwify, guarda só o necessário e calcula os números. */
(function (raiz) {
  var ORDEM = ['reels', 'bio', 'seguidores', 'stories', 'direct', 'tiktok', 'anuncios', 'whatsapp', 'youtube', 'google', 'instagram', 'outros'];
  var NOMES = { reels: 'Comentário no reels', bio: 'Link da bio', seguidores: 'Novos seguidores', stories: 'Stories', direct: 'Direct', anuncios: 'Anúncios', whatsapp: 'WhatsApp', youtube: 'YouTube', tiktok: 'TikTok', google: 'Google', instagram: 'Instagram (sem link marcado)', outros: 'Sem origem' };
  var PUSH = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

  // O id do Firebase traz a hora em que o aviso chegou.
  function horaDoId(id) {
    var t = 0;
    for (var i = 0; i < 8; i++) { var n = PUSH.indexOf(id[i]); if (n < 0) return 0; t = t * 64 + n; }
    return t > 1.5e12 && t < 4e12 ? t : 0;
  }
  function diaSP(ms) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  }
  function horaSP(ms) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  }
  // "2026-12-12 14:30" já vem no horário de São Paulo; com Z ou fuso, converte.
  function quando(s) {
    if (!s) return 0;
    s = String(s).trim();
    if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) return Date.parse(s) || 0;
    var m = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/.exec(s);
    return m ? Date.parse(m[1] + 'T' + (m[2] || '12:00') + ':00-03:00') || 0 : 0;
  }
  // A documentação da Kiwify diz horário de Brasília, mas os testes chegam em UTC.
  // Se a data cair no futuro em relação à chegada do aviso, era UTC; se ainda assim passar, vale a chegada.
  function ajustar(s, chegou) {
    var t = quando(s), folga = 10 * 60e3;
    if (t > chegou + folga) t -= 3 * 36e5;
    return t > chegou + folga ? chegou : t;
  }
  function origemDe(t, link) {
    t = t || {};
    var v = t.src || t.utm_medium, c = t.utm_content;
    if (!v && link) { try { var q = new URL(link).searchParams; v = q.get('src') || q.get('utm_medium'); c = c || q.get('utm_content'); } catch (e) {} }
    v = String(v || '').toLowerCase();
    return { o: ORDEM.indexOf(v) >= 0 ? v : 'outros', c: String(c || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) };
  }
  // Código irreversível da pessoa: serve só pra não contar a mesma duas vezes.
  async function codigo(email) {
    email = String(email || '').trim().toLowerCase();
    if (!email) return '';
    var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tsv|' + email));
    return Array.from(new Uint8Array(b)).slice(0, 8).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }
  var cent = function (v) { v = Number(v); return isFinite(v) ? Math.round(v) : 0; };

  // Aviso da Kiwify -> registro limpo, sem nome, e-mail, telefone nem CPF.
  // tipo: 'venda' | 'carrinho' | 'outro' (produto diferente) | 'estranho' (formato desconhecido)
  async function traduzir(bruto, id, produto) {
    var b = bruto && bruto.order && typeof bruto.order === 'object' ? bruto.order : bruto || {};
    var chegou = horaDoId(id) || Date.now();
    var prod = (b.Product && b.Product.product_id) || b.product_id;
    if (b.order_id && b.order_status) {
      if (prod && prod !== produto) return { tipo: 'outro' };
      var og = origemDe(b.TrackingParameters, b.checkout_link), cm = b.Commissions || {};
      var criada = ajustar(b.created_at, chegou) || chegou;
      return { tipo: 'venda', chave: String(b.order_id).replace(/[.#$/[\]]/g, '_'), reg: {
        s: String(b.order_status), v: cent(cm.product_base_price || cm.charge_amount), l: cent(cm.my_commission),
        m: String(b.payment_method || ''), o: og.o, c: og.c, t: criada, a: ajustar(b.approved_date, chegou) || (b.order_status === 'paid' ? chegou : 0),
        p: await codigo(b.Customer && b.Customer.email), u: chegou } };
    }
    if (b.status === 'abandoned' || (b.checkout_link && b.email)) {
      if (prod && prod !== produto) return { tipo: 'outro' };
      var oc = origemDe(b.TrackingParameters || b, b.checkout_link);
      return { tipo: 'carrinho', chave: String(b.id || id).replace(/[.#$/[\]]/g, '_'), reg: { o: oc.o, c: oc.c, t: ajustar(b.created_at, chegou) || chegou, p: await codigo(b.email), u: chegou } };
    }
    return { tipo: 'estranho' };
  }

  // Esvazia a caixa de entrada: devolve as gravações a fazer (null apaga o original com dados pessoais).
  async function processar(tsv, produto) {
    var g = {}, vendas = Object.assign({}, tsv.vendas), estranhos = 0, ent = tsv.entrada || {};
    for (var tk in ent) for (var id of Object.keys(ent[tk]).sort()) {
      var r = await traduzir(ent[tk][id], id, produto);
      if (r.tipo === 'estranho') { estranhos++; continue; }
      if (r.tipo === 'venda') {
        var ant = vendas[r.chave];
        if (!ant || ant.u <= r.reg.u) {
          if (ant && ant.a && !r.reg.a) r.reg.a = ant.a;
          vendas[r.chave] = g['vendas/' + r.chave] = r.reg;
        }
      }
      if (r.tipo === 'carrinho') g['carrinhos/' + r.chave] = r.reg;
      g['entrada/' + tk + '/' + id] = null;
    }
    return { gravar: g, estranhos: estranhos };
  }

  function somaDias(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function faixa(ini, fim) { var l = []; for (var d = ini; d <= fim && l.length < 1000; d = somaDias(d, 1)) l.push(d); return l; }
  // Semana começa na segunda.
  function semanaDe(d) { var w = (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7; return somaDias(d, -w); }

  function vazio() { return { views: 0, visitantes: 0, oferta: 0, checkout: 0, preencheu: 0, pessoas: new Set(), vendas: 0, valor: 0, liquido: 0, aguardando: 0, reembolsos: 0, recusadas: 0 }; }

  // O ManyChat mandou o link com o código do campo no lugar da palavra (25 a 28/12/2026), só no caminho de duas mensagens do S60.
  var APELIDO = { cuf_14959859: 's60' };

  function calcular(tsv, ini, fim) {
    var por = {}, dias = {}, videos = {};
    ORDEM.forEach(function (o) { por[o] = vazio(); });
    var dia = function (d) { return dias[d] || (dias[d] = ORDEM.reduce(function (a, o) { a[o] = { visitantes: 0, vendas: 0, valor: 0 }; return a; }, {})); };
    faixa(ini, fim).forEach(function (d) {
      var x = dia(d), c = (tsv.contagem || {})[d] || {};
      ORDEM.forEach(function (o) {
        ['views', 'visitantes', 'oferta', 'checkout'].forEach(function (m) { por[o][m] += (c[o] && +c[o][m]) || 0; });
        x[o].visitantes += (c[o] && +c[o].visitantes) || 0;
      });
    });
    // Conteúdo (?v=): chave "canal~nome"
    var video = function (o, c) { c = APELIDO[c] || c; var k = o + '~' + c; return videos[k] || (videos[k] = { nome: c, origem: o, visitantes: 0, checkout: 0, pessoas: new Set(), preencheu: 0, vendas: 0, valor: 0, aguardando: 0 }); };
    faixa(ini, fim).forEach(function (d) {
      var dd = (tsv.conteudo || {})[d] || {};
      Object.keys(dd).forEach(function (k) {
        var i = k.indexOf('~'), o = k.slice(0, i); if (!por[o]) return;
        var v = video(o, k.slice(i + 1)); v.visitantes += +dd[k].visitantes || 0; v.checkout += +dd[k].checkout || 0;
      });
    });
    var dentro = function (ms) { var d = diaSP(ms); return d >= ini && d <= fim ? d : ''; };
    var dono = {}; // pessoa -> primeira origem conhecida, pra não contar em dois links
    var lista = Object.keys(tsv.vendas || {}).map(function (k) { return Object.assign({ id: k }, tsv.vendas[k]); }).sort(function (a, b) { return a.t - b.t; });
    var compraram = new Set(lista.filter(function (v) { return v.s === 'paid'; }).map(function (v) { return v.p; }));
    var pessoa = function (p, o, id) {
      p = p || id;
      if (dono[p] === undefined || dono[p] === 'outros' && o !== 'outros') { if (dono[p]) por[dono[p]].pessoas.delete(p); dono[p] = o; por[o].pessoas.add(p); }
    };
    lista.forEach(function (v) {
      var o = por[v.o] ? v.o : 'outros';
      if (dentro(v.t) || v.s === 'paid' && dentro(v.a || v.t)) { pessoa(v.p, o, v.id); if (v.c) video(o, v.c).pessoas.add(v.p || v.id); }
      if (v.s === 'paid') {
        var d = dentro(v.a || v.t); if (!d) return;
        por[o].vendas++; por[o].valor += v.v; por[o].liquido += v.l;
        dia(d)[o].vendas++; dia(d)[o].valor += v.v;
        if (v.c) { var q = video(o, v.c); q.vendas++; q.valor += v.v; }
      } else if (dentro(v.t)) {
        if (v.s === 'waiting_payment' && !compraram.has(v.p)) { por[o].aguardando++; if (v.c) video(o, v.c).aguardando++; }
        if (v.s === 'refused') por[o].recusadas++;
        if (v.s === 'refunded' || v.s === 'chargedback') por[o].reembolsos++;
      }
    });
    Object.keys(tsv.carrinhos || {}).forEach(function (k) { var c = tsv.carrinhos[k]; if (dentro(c.t)) { var oc = por[c.o] ? c.o : 'outros'; pessoa(c.p, oc, k); if (c.c) video(oc, c.c).pessoas.add(c.p || k); } });
    Object.keys(videos).forEach(function (k) { videos[k].preencheu = videos[k].pessoas.size; delete videos[k].pessoas; });
    var total = vazio();
    ORDEM.forEach(function (o) {
      por[o].preencheu = por[o].pessoas.size;
      Object.keys(total).forEach(function (m) { if (m !== 'pessoas') total[m] += por[o][m]; });
    });
    return { por: por, total: total, dias: dias, videos: Object.values(videos).sort(function (a, b) { return b.vendas - a.vendas || b.visitantes - a.visitantes; }),
      pedidos: lista.filter(function (v) { return dentro(v.a || v.t); }).reverse() };
  }

  // Dados inventados, só pra visualizar o painel (?demo).
  function exemplo(preco) {
    var s = 7, rnd = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
    var hoje = diaSP(Date.now()), tsv = { contagem: {}, conteudo: {}, vendas: {}, carrinhos: {} }, n = 0, c = Math.round(preco * 100);
    faixa(somaDias(hoje, -59), hoje).forEach(function (d, i) {
      var pico = i % 13 === 5 ? 3.2 : 1;
      tsv.contagem[d] = {}; tsv.conteudo[d] = {};
      [['reels', 95, .019], ['bio', 42, .034], ['seguidores', 24, .02], ['stories', 18, .03], ['direct', 9, .05], ['anuncios', 30, .012], ['whatsapp', 6, .04], ['youtube', 5, .02], ['tiktok', 20, .022], ['instagram', 8, .015], ['outros', 5, .01]].forEach(function (x) {
        var vis = Math.round(x[1] * (.6 + rnd() * .8) * (x[0] === 'reels' ? pico : 1) * (.7 + i / 100));
        var of = Math.round(vis * (.34 + rnd() * .1)), ck = Math.round(of * (.26 + rnd() * .12));
        tsv.contagem[d][x[0]] = { views: Math.round(vis * 1.3), visitantes: vis, oferta: of, checkout: ck };
        if (x[0] === 'reels') ['copa', 'ferrari', 'burro', 'frases'].forEach(function (n, j) { tsv.conteudo[d]['reels~' + n] = { visitantes: Math.round(vis * [.4, .3, .2, .1][j]), checkout: Math.round(ck * [.4, .3, .2, .1][j]) }; });
        for (var k = 0; k < ck; k++) {
          var r = rnd(), t = Date.parse(d + 'T09:00:00-03:00') + Math.floor(rnd() * 13 * 36e5), id = 'ex' + (++n), conv = x[2] * vis / Math.max(ck, 1);
          if (t > Date.now()) continue;
          var v = { s: 'paid', v: c, l: Math.round(c * .88), m: ['pix', 'credit_card', 'credit_card', 'boleto'][Math.floor(rnd() * 4)], o: x[0], c: x[0] === 'reels' ? ['copa', 'ferrari', 'burro', 'frases'][Math.floor(rnd() * rnd() * 4)] : '', t: t, a: t, p: id, u: t };
          if (r < conv) tsv.vendas[id] = v;
          else if (r < conv + .06) tsv.vendas[id] = Object.assign(v, { s: 'waiting_payment', a: 0, m: 'pix' });
          else if (r < conv + .09) tsv.vendas[id] = Object.assign(v, { s: 'refused', a: 0, m: 'credit_card' });
          else if (r < conv + .1) tsv.vendas[id] = Object.assign(v, { s: 'refunded' });
          else if (r < conv + .24) tsv.carrinhos[id] = { o: x[0], c: v.c, t: t, p: id, u: t };
        }
      });
    });
    return tsv;
  }

  raiz.Painel = { ORDEM: ORDEM, NOMES: NOMES, diaSP: diaSP, horaSP: horaSP, somaDias: somaDias, faixa: faixa, semanaDe: semanaDe, horaDoId: horaDoId, traduzir: traduzir, processar: processar, calcular: calcular, exemplo: exemplo };
})(typeof window !== 'undefined' ? window : globalThis);
