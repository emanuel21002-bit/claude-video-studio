// Prévia ao vivo dos projetos HyperFrames. O processo principal sobe o `hyperframes play` da timeline aberta; aqui fica
// só o <hyperframes-player> apontando para a composição. Quando um arquivo da timeline muda, a prévia recarrega
// e volta para o mesmo ponto. Os botões "Prévia ao vivo / Último render" são os mesmos da timeline do Remotion.
const HFP = (() => {
  let s = null; // { id, info, pendente, tempo }
  let scriptPlayer = null;
  const host = () => $('#previa-host');

  function carregarPlayer(arquivo) {
    if (customElements.get('hyperframes-player')) return Promise.resolve();
    scriptPlayer ??= new Promise((ok, falha) => {
      const el = document.createElement('script');
      el.src = urlArquivo(arquivo);
      el.onload = ok;
      el.onerror = () => {
        scriptPlayer = null;
        falha(new Error('não encontrei o player do HyperFrames'));
      };
      document.head.append(el);
    });
    return scriptPlayer;
  }

  function aviso(texto) {
    host().innerHTML = '';
    const d = document.createElement('div');
    d.className = 'hfp-aviso';
    d.textContent = texto;
    host().append(d);
  }

  function playerAtual() {
    return host().querySelector('hyperframes-player');
  }

  async function montar() {
    const { info } = s;
    const idAberto = s.id;
    await carregarPlayer(info.player);
    if (s?.id !== idAberto) return;
    const anterior = playerAtual();
    const tempo = anterior?.currentTime ?? s.tempo ?? 0;
    const caixa = document.createElement('div');
    caixa.className = 'hfp-caixa';
    const el = document.createElement('hyperframes-player');
    el.setAttribute('width', String(info.largura));
    el.setAttribute('height', String(info.altura));
    el.setAttribute('controls', '');
    el.addEventListener('ready', () => {
      if (tempo > 0 && tempo < (el.duration || Infinity)) el.seek(tempo);
    }, { once: true });
    el.addEventListener('timeupdate', () => s && (s.tempo = el.currentTime));
    el.setAttribute('src', `${info.url}?v=${Date.now()}`);
    caixa.append(el);
    host().innerHTML = '';
    host().append(caixa);
  }

  async function iniciar() {
    const idAberto = s.id;
    // Só o pedido mais recente mexe na tela: uma resposta atrasada de um pedido anterior não cobre o player.
    const pedido = (s.pedido = (s.pedido ?? 0) + 1);
    const vale = () => s?.id === idAberto && s.pedido === pedido;
    aviso('Abrindo a prévia…');
    let info;
    try {
      info = await api.abrirPreviaHf(idAberto);
    } catch (e) {
      if (vale()) aviso('A prévia não abriu: ' + e.message.split('\n')[0]);
      return;
    }
    if (!vale() || info.cancelado) return;
    s.pendente = !!info.pendente;
    if (s.pendente) return aviso('A prévia aparece aqui quando o Claude criar a composição.');
    s.info = info;
    try {
      await montar();
    } catch (e) {
      if (vale()) aviso('A prévia não abriu: ' + e.message);
    }
  }

  function ver(modo) {
    if (!s) return;
    const previa = modo === 'previa';
    host().hidden = !previa;
    $('#player').hidden = previa;
    if (previa) {
      $('#player').pause();
      $('#player-vazio').hidden = true;
    } else {
      playerAtual()?.pause();
      $('#player-vazio').hidden = !!$('#player').getAttribute('src');
    }
    $('#seg-player').querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.v === modo));
  }

  async function abrir(p) {
    if (p.engine === 'remotion') return;
    s = { id: p.id, tempo: 0 };
    $('#seg-player').hidden = false;
    ver('previa');
    await iniciar();
  }

  // Fim de um pedido ao Claude: se a composição ainda não existia, tenta de novo. O resto a pasta observada já avisa.
  async function recarregar() {
    if (s?.pendente) await iniciar();
  }

  function fechar() {
    if (!s) return;
    s = null;
    api.fecharPreviaHf();
    host().innerHTML = '';
  }

  api.aoMudarPreviaHf(({ id }) => {
    if (s?.id === id && s.info) montar().catch(() => {});
  });

  return { abrir, fechar, recarregar, ver, ativa: () => !!s };
})();

window.HFP = HFP;
