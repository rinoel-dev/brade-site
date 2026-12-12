// Configuração compartilhada pela página de vendas e pelo painel.
// Nada aqui é segredo: quem protege os dados são as regras do Firebase.
window.TSV = {
  checkout: 'https://pay.kiwify.com.br/uBxOStL',
  produto: '53fac8d0-eebd-11f1-83dc-a14094b2c267',
  preco: 84.56,
  campanha: 'taticas-scripts',
  // Em localhost usa o banco falso do servidor de teste, pra não sujar os dados reais.
  db: /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    ? location.origin + '/__db'
    : 'https://brade-slides-default-rtdb.firebaseio.com',
  // App web "Painel de vendas" do Firebase. Esta chave é pública por natureza.
  firebase: {
    apiKey: 'AIzaSyBi3XgLA-5Be4XmHacDUTnLhc4j62I2ZkQ',
    authDomain: 'brade-slides.firebaseapp.com',
    databaseURL: 'https://brade-slides-default-rtdb.firebaseio.com',
    projectId: 'brade-slides',
    appId: '1:177053845424:web:302f46df99d6a633e7b875'
  }
};
