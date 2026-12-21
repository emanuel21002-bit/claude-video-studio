// Timeline editável dos projetos HyperFrames, com o jeito de um editor comum: faixas de vídeo em cima (a de cima
// cobre a de baixo) e de áudio embaixo, régua, cursor ligado à prévia, arrastar para mover (inclusive para outra
// faixa), aparar pelas pontas, dividir, duplicar, excluir, desfazer e refazer, ímã nas pontas e no cursor.
// O que está dentro de uma composição (as legendas, por exemplo) aparece numa faixa logo abaixo dela.
// Os dados vêm do próprio HyperFrames (hftimeline.mjs no processo principal); cada edição grava os atributos no HTML
// e a prévia recarrega sozinha. Dois clipes nunca ficam um em cima do outro na mesma faixa: se o lugar está ocupado,
// o clipe vai para a primeira faixa livre acima.
const HTL = (() => {
  const FPS = 30;
  const QUADRO = 1 / FPS;
  const EPS = 1e-6;
  const PPS_MAX = 600;
  const ALTURA = { visual: 40, aninhada: 30, audio: 34 };
  const CORES = {
    video: '#2c5aa0',
    cena: '#6a4bb0',
    legendas: '#2d7458',
    elemento: '#357f86',
    imagem: '#9a6a2e',
    audio: '#2e7a4c',
  };
  const NOMES_TIPO = { video: 'Vídeo', cena: 'Cena', legendas: 'Legendas', elemento: 'Elemento', imagem: 'Imagem', audio: 'Áudio' };

  const qs = (sel) => document.querySelector(sel);
  let s = null;

  // ---------- tempo e números ----------

  const noQuadro = (t) => Math.round(t * FPS) / FPS;
  const arred = (t) => Math.round(t * 1000) / 1000;
  function formatar(t) {
    t = Math.max(0, t || 0);
    const m = Math.floor(t / 60);
    const seg = t - m * 60;
    return `${String(m).padStart(2, '0')}:${seg.toFixed(2).padStart(5, '0')}`;
  }

  // ---------- modelo ----------

  const chaveDe = (l) => `${l.arquivo}#${l.alvo?.id ?? l.alvo?.hfId ?? l.ref}`;
  const ehAudio = (l) => l.tipo === 'audio';
  const tipoFaixa = (l) => (ehAudio(l) ? 'audio' : 'visual');
  const linhas = () => s?.dados?.linhas ?? [];
  const porChave = (k) => linhas().find((l) => chaveDe(l) === k);
  const temMidia = (l) => l.tipo === 'video' || l.tipo === 'audio';
  const ehComposicao = (l) => typeof l.src === 'string' && /\.html?$/i.test(l.src);
  // Deslocamento do relógio do arquivo do clipe para o relógio do vídeo (só não é zero dentro de uma composição).
  const deslocamento = (l) => l.absInicio - l.inicio;

  function hospedeiroDe(l) {
    if (!l.aninhado || !l.hospedeiro) return null;
    return linhas().find((h) => !h.aninhado && (h.id === l.hospedeiro || h.alvo?.id === l.hospedeiro)) ?? null;
  }

  // Onde o clipe pode ficar: o vídeo inteiro, ou a composição que o contém.
  function limites(l) {
    const h = hospedeiroDe(l);
    if (h) return [h.absInicio, h.absFim];
    return [0, s.dados.duracao];
  }

  // Faixas na tela. Visuais em cima (número maior em cima), cada composição com filhos ganha logo abaixo as faixas de
  // dentro dela, e as de áudio vão embaixo (A1 primeiro).
  function montarFaixas() {
    const grupos = new Map();
    for (const l of linhas()) {
      const k = `${l.arquivo}|${l.faixa}|${tipoFaixa(l)}`;
      if (!grupos.has(k)) grupos.set(k, { chave: k, arquivo: l.arquivo, faixa: l.faixa, tipo: tipoFaixa(l), aninhada: l.aninhado, hospedeiro: l.aninhado ? l.hospedeiro : null, itens: [] });
      grupos.get(k).itens.push(l);
    }
    const todas = [...grupos.values()];
    const raiz = todas.filter((f) => !f.aninhada);
    const visuais = raiz.filter((f) => f.tipo === 'visual').sort((a, b) => b.faixa - a.faixa);
    const audios = raiz.filter((f) => f.tipo === 'audio').sort((a, b) => a.faixa - b.faixa);
    const filhas = (f) => {
      const ids = new Set(f.itens.map((l) => l.id ?? l.alvo?.id).filter(Boolean));
      return todas.filter((g) => g.aninhada && ids.has(g.hospedeiro)).sort((a, b) => b.faixa - a.faixa);
    };
    const lista = [];
    visuais.forEach((f, n) => {
      f.codigo = `V${visuais.length - n}`;
      f.nome = nomeDaFaixa(f);
      lista.push(f);
      const dentro = filhas(f);
      dentro.forEach((g, i) => {
        g.codigo = '↳';
        g.nome = (g.hospedeiro ?? 'composição') + (dentro.length > 1 ? ` ${dentro.length - i}` : '');
        lista.push(g);
      });
    });
    audios.forEach((f, n) => {
      f.codigo = `A${n + 1}`;
      f.nome = nomeDaFaixa(f);
      lista.push(f);
      for (const g of filhas(f)) {
        g.codigo = '↳';
        g.nome = g.hospedeiro ?? 'composição';
        lista.push(g);
      }
    });
    // Faixa aninhada cujo hospedeiro não apareceu (não deveria acontecer): vai para o fim, para não sumir.
    for (const g of todas) if (!lista.includes(g)) lista.push(Object.assign(g, { codigo: '↳', nome: g.hospedeiro ?? '?' }));
    for (const f of lista) f.itens.sort((a, b) => a.absInicio - b.absInicio);
    return lista;
  }

  function nomeDaFaixa(f) {
    const tipos = new Set(f.itens.map((l) => l.tipo));
    if (tipos.size === 1) {
      const [t] = tipos;
      if (t === 'legendas') return 'Legendas';
      if (t === 'cena') return 'Cenas';
      if (t === 'video') return 'Vídeo';
      if (t === 'audio') return f.itens.length === 1 ? f.itens[0].id ?? 'Áudio' : 'Áudio';
    }
    return f.itens.length === 1 ? f.itens[0].id ?? 'Faixa' : f.tipo === 'audio' ? 'Áudio' : 'Faixa';
  }

  // Algum clipe da mesma faixa (mesmo arquivo e número) ocupa [ini, fim)? `ignorar`: chaves que estão saindo dali.
  function ocupado(arquivo, faixa, tipo, ini, fim, ignorar, extras = []) {
    const bate = (l) => l.arquivo === arquivo && l.faixa === faixa && !ignorar.has(chaveDe(l)) && l.absInicio < fim - EPS && l.absFim > ini + EPS;
    if (linhas().some((l) => tipoFaixa(l) === tipo && bate(l))) return true;
    return extras.some((e) => e.arquivo === arquivo && e.faixa === faixa && e.absInicio < fim - EPS && e.absFim > ini + EPS);
  }

  // Primeira faixa livre a partir de `faixa`, subindo. Pula números que o arquivo já usa para o outro tipo
  // (vídeo e áudio não dividem faixa).
  function faixaLivre(arquivo, faixa, tipo, ini, fim, ignorar, extras = []) {
    const doOutroTipo = new Set(linhas().filter((l) => l.arquivo === arquivo && tipoFaixa(l) !== tipo).map((l) => l.faixa));
    for (let f = Math.max(0, faixa); f < faixa + 500; f++) {
      if (doOutroTipo.has(f)) continue;
      if (!ocupado(arquivo, f, tipo, ini, fim, ignorar, extras)) return f;
    }
    return faixa;
  }

  // ---------- edições ----------

  function opMudar(l, attrs, animar = 0) {
    return { tipo: 'mudar', arquivo: l.arquivo, alvo: l.alvo, attrs, animar };
  }

  // Atributos de posição de um clipe: começo no relógio do arquivo dele, duração e faixa.
  function attrsPosicao(l, absInicio, duracao, faixa, { forcarDuracao = false } = {}) {
    const a = { 'data-start': arred(absInicio - deslocamento(l)) };
    if (l.duracaoEscrita || forcarDuracao || Math.abs(duracao - l.duracao) > EPS) {
      a['data-duration'] = arred(duracao);
      a['data-end'] = null;
    }
    if (faixa !== l.faixa) a['data-track-index'] = faixa;
    return a;
  }

  // Ordem das camadas, como num editor comum: faixa mais alta pinta por cima. No HTML quem manda é o z-index, então
  // um clipe que troca de faixa ganha um z-index entre o das faixas de baixo e o das de cima (as de cima sobem um
  // pouco se não houver espaço). Só mexe em quem já usa z-index no style; o resto do arquivo fica como está.
  function opsDeCamada(movidos, ops) {
    const chavesMovidas = new Set(movidos.map((m) => chaveDe(m.l)));
    const zNovo = new Map(linhas().map((l) => [chaveDe(l), l.z]));
    const extra = new Map();
    for (const { l, faixa } of movidos) {
      if (tipoFaixa(l) !== 'visual') continue;
      const vizinhos = linhas().filter((x) => x.arquivo === l.arquivo && tipoFaixa(x) === 'visual' && !chavesMovidas.has(chaveDe(x)));
      const zDe = (x) => zNovo.get(chaveDe(x));
      const abaixo = vizinhos.filter((x) => x.faixa < faixa && zDe(x) != null).map(zDe);
      const acima = vizinhos.filter((x) => x.faixa > faixa && zDe(x) != null);
      if (l.z == null && !abaixo.length && !acima.length) continue;
      const zAbaixo = abaixo.length ? Math.max(...abaixo) : 0;
      const zAcima = acima.length ? Math.min(...acima.map(zDe)) : Infinity;
      let z = l.z;
      if (z == null || z <= zAbaixo || z >= zAcima) z = zAbaixo + 1;
      if (z >= zAcima) {
        const sobe = z - zAcima + 1;
        for (const x of acima) {
          const k = chaveDe(x);
          zNovo.set(k, zDe(x) + sobe);
          extra.set(k, x);
        }
      }
      zNovo.set(chaveDe(l), z);
      if (z !== l.z) {
        const op = ops.find((o) => o.arquivo === l.arquivo && (o.alvo.id ?? o.alvo.hfId) === (l.alvo.id ?? l.alvo.hfId) && o.tipo === 'mudar');
        if (op) op.attrs.__z = z;
      }
    }
    for (const [k, x] of extra) ops.push(opMudar(x, { __z: zNovo.get(k) }));
    return ops;
  }

  // Modelo local depois de uma edição, para a tela mudar na hora; a leitura do HyperFrames confere logo depois.
  function aplicarLocal(ops, criados) {
    const lista = s.dados.linhas;
    ops.forEach((op, n) => {
      const alvoK = `${op.arquivo}#${op.alvo.id ?? op.alvo.hfId}`;
      const i = lista.findIndex((l) => chaveDe(l) === alvoK);
      if (i < 0) return;
      const l = lista[i];
      if (op.tipo === 'remover') {
        const id = l.id ?? l.alvo?.id;
        s.dados.linhas = lista.filter((x) => x !== l && !(x.aninhado && id && x.hospedeiro === id));
        return;
      }
      let alvo = l;
      if (op.tipo === 'duplicar') {
        const novoId = criados?.[n] ?? `${l.id}-copia`;
        alvo = { ...l, id: novoId, ref: '#' + novoId, alvo: { id: novoId }, hfId: null };
        lista.push(alvo);
      }
      const off = deslocamento(l);
      const a = op.attrs ?? {};
      if ('data-start' in a) alvo.inicio = Number(a['data-start']);
      if ('data-duration' in a) {
        alvo.duracao = Number(a['data-duration']);
        alvo.duracaoEscrita = true;
      }
      if ('data-track-index' in a) alvo.faixa = Number(a['data-track-index']);
      if ('data-volume' in a) alvo.volume = a['data-volume'] == null ? null : Number(a['data-volume']);
      if ('data-media-start' in a) alvo.midiaInicio = Number(a['data-media-start']);
      if ('data-playback-start' in a) alvo.playbackInicio = Number(a['data-playback-start']);
      if ('__z' in a) alvo.z = a.__z;
      const antes = alvo.absInicio;
      alvo.absInicio = off + alvo.inicio;
      alvo.absFim = alvo.absInicio + alvo.duracao;
      // Mover uma composição leva junto o que está dentro dela.
      const id = alvo.id ?? alvo.alvo?.id;
      if (op.tipo === 'mudar' && id && Math.abs(alvo.absInicio - antes) > EPS) {
        const d = alvo.absInicio - antes;
        for (const x of s.dados.linhas) {
          if (x.aninhado && x.hospedeiro === id) {
            x.absInicio += d;
            x.absFim += d;
          }
        }
      }
    });
  }

  async function editar(ops, { selecionar } = {}) {
    if (!s || !ops.length) return false;
    if (s.bloqueada) {
      avisar('O Claude está editando. A timeline volta quando ele terminar.');
      desenhar();
      return false;
    }
    const id = s.id;
    const antes = structuredClone(s.dados.linhas);
    s.versao++;
    let r;
    try {
      r = await api.editarTimelineHf({ id, ops });
    } catch (e) {
      if (s?.id !== id) return false;
      avisar('Não deu para editar: ' + limparErro(e));
      desenhar();
      recarregarDados();
      return false;
    }
    if (s?.id !== id) return false;
    aplicarLocal(ops, r?.criados);
    s.desfazer.push({ antes, depois: structuredClone(s.dados.linhas) });
    if (s.desfazer.length > 100) s.desfazer.shift();
    s.refazer = [];
    if (selecionar) s.sel = new Set(selecionar(r?.criados ?? []));
    else s.sel = new Set([...s.sel].filter((k) => porChave(k)));
    avisar('');
    desenhar();
    agendarLeitura();
    return true;
  }

  const limparErro = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').split('\n')[0];

  async function desfazer() {
    if (!s || s.bloqueada) return;
    const passo = s.desfazer.pop();
    if (!passo) return avisar('Nada para desfazer.');
    const r = await api.desfazerTimelineHf(s.id).catch((e) => ({ ok: false, motivo: limparErro(e) }));
    if (!r.ok) {
      s.desfazer = [];
      s.refazer = [];
      avisar(r.motivo);
      recarregarDados();
      return desenhar();
    }
    s.versao++;
    s.refazer.push(passo);
    s.dados.linhas = structuredClone(passo.antes);
    s.sel = new Set([...s.sel].filter((k) => porChave(k)));
    avisar('Desfeito.');
    desenhar();
    agendarLeitura();
  }

  async function refazer() {
    if (!s || s.bloqueada) return;
    const passo = s.refazer.pop();
    if (!passo) return avisar('Nada para refazer.');
    const r = await api.refazerTimelineHf(s.id).catch((e) => ({ ok: false, motivo: limparErro(e) }));
    if (!r.ok) {
      s.desfazer = [];
      s.refazer = [];
      avisar(r.motivo);
      recarregarDados();
      return desenhar();
    }
    s.versao++;
    s.desfazer.push(passo);
    s.dados.linhas = structuredClone(passo.depois);
    s.sel = new Set([...s.sel].filter((k) => porChave(k)));
    avisar('Refeito.');
    desenhar();
    agendarLeitura();
  }

  function selecionados() {
    return [...s.sel].map(porChave).filter(Boolean);
  }

  // Dividir no cursor: o clipe fica com a primeira parte e uma cópia dele começa no cursor, com a mídia (ou a cena)
  // continuando de onde parou.
  function dividir() {
    if (!s) return;
    const t = noQuadro(HFP.tempo());
    let alvos = selecionados().filter((l) => l.absInicio < t - QUADRO / 2 && l.absFim > t + QUADRO / 2);
    if (!s.sel.size) return avisar('Selecione o clipe que quer dividir e ponha o cursor no ponto do corte.');
    if (!alvos.length) return avisar('O cursor não está dentro dos clipes selecionados.');
    const ops = [];
    for (const l of alvos) {
      const corte = t - l.absInicio;
      const attrs = { 'data-start': arred(t - deslocamento(l)), 'data-duration': arred(l.absFim - t), 'data-end': null };
      if (temMidia(l)) attrs['data-media-start'] = arred((l.midiaInicio ?? 0) + corte * (l.taxa || 1));
      else if (ehComposicao(l)) attrs['data-playback-start'] = arred((l.playbackInicio ?? 0) + corte);
      ops.push({ tipo: 'duplicar', arquivo: l.arquivo, alvo: l.alvo, novoId: `${l.id ?? 'clipe'}-2`, attrs });
      ops.push(opMudar(l, { 'data-duration': arred(corte), 'data-end': null }));
    }
    editar(ops, {
      selecionar: (criados) => criados.filter(Boolean).map((id, n) => `${alvos[n].arquivo}#${id}`),
    });
  }

  function duplicar() {
    if (!s) return;
    const alvos = selecionados();
    if (!alvos.length) return avisar('Selecione o que quer duplicar.');
    const ops = [];
    const extras = [];
    const ignorar = new Set();
    for (const l of alvos) {
      const dur = l.absFim - l.absInicio;
      const [, max] = limites(l);
      let ini = l.absFim;
      if (ini + dur > max + EPS) ini = Math.max(limites(l)[0], max - dur);
      const faixa = faixaLivre(l.arquivo, l.faixa, tipoFaixa(l), ini, ini + dur, ignorar, extras);
      extras.push({ arquivo: l.arquivo, faixa, absInicio: ini, absFim: ini + dur });
      const attrs = { 'data-start': arred(ini - deslocamento(l)) };
      if (faixa !== l.faixa) attrs['data-track-index'] = faixa;
      ops.push({ tipo: 'duplicar', arquivo: l.arquivo, alvo: l.alvo, novoId: `${l.id ?? 'clipe'}-copia`, attrs });
    }
    editar(ops, { selecionar: (criados) => criados.filter(Boolean).map((id, n) => `${alvos[n].arquivo}#${id}`) });
  }

  function excluir() {
    if (!s) return;
    const alvos = selecionados();
    if (!alvos.length) return avisar('Selecione o que quer excluir.');
    // Tirar uma composição já leva o que está dentro dela: não pede de novo para os filhos.
    const ids = new Set(alvos.map((l) => l.id ?? l.alvo?.id));
    const ops = alvos.filter((l) => !(l.aninhado && ids.has(l.hospedeiro))).map((l) => ({ tipo: 'remover', arquivo: l.arquivo, alvo: l.alvo }));
    editar(ops, { selecionar: () => [] });
  }

  // ---------- desenho ----------

  const larguraCab = () => qs('#hftl-regua-linha .tl-canto')?.offsetWidth || 150;
  const larguraVisivel = () => Math.max(200, (qs('#hftl-corpo')?.clientWidth || 800) - larguraCab() - 24);
  const ppsMin = () => larguraVisivel() / Math.max(1, s?.dados?.duracao || 1);
  const xDe = (t) => t * s.pps;
  const tDe = (x) => x / s.pps;

  function avisar(texto) {
    const el = qs('#hftl-aviso');
    if (!el) return;
    el.textContent = texto || '';
    el.title = texto || '';
    clearTimeout(s?.tAviso);
    if (texto && s) s.tAviso = setTimeout(() => s && el.textContent === texto && (el.textContent = ''), 6000);
  }

  function mostrarVazio(texto) {
    const v = qs('#hftl-vazio');
    v.hidden = !texto;
    v.textContent = texto || '';
  }

  function desenhar() {
    if (!s) return;
    qs('#hftl').classList.toggle('bloqueada', !!s.bloqueada);
    qs('#hftl-desfazer').disabled = !s.desfazer.length || s.bloqueada;
    qs('#hftl-refazer').disabled = !s.refazer.length || s.bloqueada;
    const temSel = s.sel.size > 0 && !s.bloqueada;
    qs('#hftl-excluir').disabled = !temSel;
    qs('#hftl-duplicar').disabled = !temSel;
    qs('#hftl-dividir').disabled = !temSel;
    qs('#hftl-ima').classList.toggle('ativo', s.ima);
    if (!s.dados) {
      qs('#hftl-trilhas').innerHTML = '';
      qs('#hftl-regua').innerHTML = '';
      desenharProps();
      return;
    }
    s.pps = Math.max(ppsMin(), Math.min(PPS_MAX, s.pps || ppsMin()));
    const largura = larguraCab() + xDe(s.dados.duracao) + 200;
    qs('#hftl-conteudo').style.width = largura + 'px';
    qs('#hftl-total').textContent = formatar(s.dados.duracao);
    desenharRegua();
    s.faixas = montarFaixas();
    const box = qs('#hftl-trilhas');
    box.replaceChildren(...s.faixas.map(desenharFaixa));
    desenharCursor(true);
    desenharProps();
    sincronizarZoom();
  }

  function desenharRegua() {
    const regua = qs('#hftl-regua');
    const dur = s.dados.duracao;
    const passos = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const passo = passos.find((p) => p * s.pps >= 70) ?? 600;
    const marcas = [];
    for (let t = 0; t <= dur + EPS; t += passo) {
      const m = document.createElement('div');
      m.className = 'tl-marca';
      m.style.left = xDe(t) + 'px';
      const mm = Math.floor(t / 60);
      const ss = t - mm * 60;
      m.textContent = passo < 1 ? `${mm}:${ss.toFixed(1).padStart(4, '0')}` : `${mm}:${String(Math.round(ss)).padStart(2, '0')}`;
      marcas.push(m);
    }
    const fim = document.createElement('div');
    fim.className = 'hftl-fim';
    fim.style.left = xDe(dur) + 'px';
    fim.title = `Fim do vídeo (${formatar(dur)})`;
    marcas.push(fim);
    regua.replaceChildren(...marcas);
  }

  function desenharFaixa(f) {
    const linha = document.createElement('div');
    linha.className = `tl-linha hftl-linha tipo-${f.tipo === 'audio' ? 'audio' : 'video'}${f.aninhada ? ' aninhada' : ''}`;
    linha.style.height = (f.aninhada ? ALTURA.aninhada : ALTURA[f.tipo]) + 'px';
    linha.dataset.faixa = f.chave;
    const cab = document.createElement('div');
    cab.className = 'tl-cab';
    const cod = document.createElement('span');
    cod.className = 'tl-codigo' + (f.tipo === 'audio' ? ' audio' : '') + (f.aninhada ? ' aninhada' : '');
    cod.textContent = f.codigo;
    const nome = document.createElement('span');
    nome.className = 'tl-nome';
    nome.textContent = f.nome;
    nome.title = f.aninhada ? `Dentro da composição "${f.hospedeiro}" (${f.arquivo})` : f.arquivo;
    cab.append(cod, nome);
    const pista = document.createElement('div');
    pista.className = 'tl-pista';
    for (const l of f.itens) pista.append(desenharItem(l, f));
    linha.append(cab, pista);
    return linha;
  }

  function desenharItem(l, f) {
    const el = document.createElement('div');
    const k = chaveDe(l);
    el.className = 'tl-item hftl-item' + (s.sel.has(k) ? ' selecionado' : '') + (l.avisos?.length ? ' com-aviso' : '');
    el.dataset.chave = k;
    el.style.left = xDe(l.absInicio) + 'px';
    el.style.width = Math.max(2, xDe(l.absFim - l.absInicio)) + 'px';
    el.style.top = '3px';
    el.style.bottom = '3px';
    el.style.background = CORES[l.tipo] ?? CORES.elemento;
    const rot = document.createElement('span');
    rot.className = 'tl-rotulo';
    rot.textContent = rotuloDe(l);
    el.append(rot);
    el.title = dicaDe(l);
    if (!s.bloqueada) {
      const e = document.createElement('div');
      e.className = 'tl-alca esq';
      const d = document.createElement('div');
      d.className = 'tl-alca dir';
      el.append(e, d);
    }
    void f;
    return el;
  }

  function rotuloDe(l) {
    if (l.texto && (l.tipo === 'elemento' || l.tipo === 'imagem')) return l.texto;
    if (l.rotulo) return l.rotulo;
    return l.id ?? l.ref ?? '?';
  }

  function dicaDe(l) {
    const partes = [
      `${rotuloDe(l)} — ${NOMES_TIPO[l.tipo] ?? l.tipo}`,
      `${formatar(l.absInicio)} → ${formatar(l.absFim)} (${(l.absFim - l.absInicio).toFixed(2)} s)`,
      l.src ? `Arquivo: ${l.src}` : null,
      l.aninhado ? `Dentro de "${l.hospedeiro}"` : null,
      l.volume != null ? `Volume: ${l.volume}` : null,
      ...(l.avisos ?? []).map((a) => '⚠ ' + a),
    ];
    return partes.filter(Boolean).join('\n');
  }

  function desenharCursor(forcar) {
    if (!s?.dados) return;
    const t = HFP.tempo();
    if (!forcar && Math.abs(t - (s.ultimoT ?? -1)) < 1e-4) return;
    s.ultimoT = t;
    const x = larguraCab() + xDe(Math.min(t, s.dados.duracao));
    qs('#hftl-cursor').style.transform = `translateX(${x}px)`;
    qs('#hftl-tempo').textContent = formatar(t);
  }

  // Mantém o cursor à vista enquanto toca.
  function seguirCursor() {
    const corpo = qs('#hftl-corpo');
    const x = larguraCab() + xDe(HFP.tempo());
    const ini = corpo.scrollLeft + larguraCab();
    const fim = corpo.scrollLeft + corpo.clientWidth - 30;
    if (x > fim || x < ini) corpo.scrollLeft = Math.max(0, x - larguraCab() - 40);
  }

  function laco() {
    if (!s) return;
    s.raf = requestAnimationFrame(laco);
    if (qs('#hftl').hidden) return;
    desenharCursor(false);
    const tocando = HFP.tocando();
    if (tocando !== s.tocando) {
      s.tocando = tocando;
      qs('#hftl-tocar').textContent = tocando ? '⏸' : '▶';
    }
    if (tocando && !s.arrasto) seguirCursor();
  }

  // ---------- propriedades do selecionado ----------

  function desenharProps() {
    const box = qs('#hftl-props');
    if (!s?.dados) return box.replaceChildren();
    const sel = selecionados();
    if (sel.length !== 1) {
      box.replaceChildren();
      if (sel.length > 1) {
        const span = document.createElement('span');
        span.className = 'hftl-props-info';
        span.textContent = `${sel.length} clipes selecionados`;
        box.append(span);
      }
      return;
    }
    const l = sel[0];
    const nome = document.createElement('span');
    nome.className = 'hftl-props-nome';
    nome.textContent = rotuloDe(l);
    nome.title = dicaDe(l);
    const campo = (rotulo, valor, passo, min, aoMudar, dica) => {
      const lab = document.createElement('label');
      lab.title = dica;
      lab.append(rotulo + ' ');
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = String(passo);
      if (min != null) inp.min = String(min);
      inp.value = String(arred(valor));
      inp.disabled = !!s.bloqueada;
      inp.addEventListener('change', () => {
        const v = Number(inp.value.replace(',', '.'));
        if (!Number.isFinite(v)) return desenharProps();
        aoMudar(v);
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') inp.blur();
        e.stopPropagation();
      });
      lab.append(inp);
      return lab;
    };
    const itens = [
      nome,
      campo('Início', l.absInicio, 0.01, 0, (v) => moverPara(l, v), 'Onde o clipe começa no vídeo (segundos)'),
      campo('Duração', l.absFim - l.absInicio, 0.01, QUADRO, (v) => mudarDuracao(l, v), 'Quanto tempo o clipe fica (segundos)'),
    ];
    if (temMidia(l)) itens.push(campo('Volume', l.volume ?? 1, 0.05, 0, (v) => editar([opMudar(l, { 'data-volume': Math.max(0, Math.min(3.98, arred(v))) })]), '1 = normal, 0 = mudo'));
    box.replaceChildren(...itens);
  }

  function moverPara(l, absInicio) {
    const [min, max] = limites(l);
    const dur = l.absFim - l.absInicio;
    const ini = noQuadro(Math.max(min, Math.min(max - dur, absInicio)));
    if (Math.abs(ini - l.absInicio) < EPS) return desenharProps();
    const k = chaveDe(l);
    const faixa = faixaLivre(l.arquivo, l.faixa, tipoFaixa(l), ini, ini + dur, new Set([k]));
    const ops = [opMudar(l, attrsPosicao(l, ini, l.duracao, faixa), ini - l.absInicio)];
    editar(faixa !== l.faixa ? opsDeCamada([{ l, faixa }], ops) : ops);
  }

  function mudarDuracao(l, dur) {
    const [, max] = limites(l);
    const k = chaveDe(l);
    // Não passa do fim do vídeo (ou da composição) nem entra no próximo clipe da faixa.
    const proximo = linhas()
      .filter((x) => x.arquivo === l.arquivo && x.faixa === l.faixa && tipoFaixa(x) === tipoFaixa(l) && chaveDe(x) !== k && x.absInicio >= l.absFim - EPS)
      .reduce((m, x) => Math.min(m, x.absInicio), Infinity);
    const fim = noQuadro(Math.max(l.absInicio + QUADRO, Math.min(l.absInicio + dur, max, proximo)));
    const nova = fim - l.absInicio;
    if (Math.abs(nova - (l.absFim - l.absInicio)) < EPS) return desenharProps();
    editar([opMudar(l, { 'data-duration': arred(nova), 'data-end': null })]);
  }

  // ---------- zoom e rolagem ----------

  function sincronizarZoom() {
    const z = qs('#hftl-zoom');
    const min = ppsMin();
    z.value = String(Math.log(s.pps / min) / Math.log(PPS_MAX / min));
  }

  function zoomEm(pps, ancoraX) {
    if (!s?.dados) return;
    const corpo = qs('#hftl-corpo');
    const cab = larguraCab();
    const x = ancoraX ?? corpo.clientWidth / 2;
    const tAncora = tDe(corpo.scrollLeft + x - cab);
    s.pps = Math.max(ppsMin(), Math.min(PPS_MAX, pps));
    s.ajustado = s.pps <= ppsMin() + EPS;
    desenhar();
    corpo.scrollLeft = Math.max(0, xDe(tAncora) + cab - x);
  }

  // ---------- arrastar ----------

  // Pontos onde o ímã gruda: começo e fim de cada clipe (menos os que estão sendo arrastados), cursor, começo e fim.
  function pontosIma(ignorar) {
    const p = [0, s.dados.duracao, HFP.tempo()];
    for (const l of linhas()) {
      if (ignorar.has(chaveDe(l))) continue;
      p.push(l.absInicio, l.absFim);
    }
    return p;
  }

  function grudar(tempos, ignorar) {
    if (!s.ima) return { d: 0, onde: null };
    const raio = tDe(8);
    let melhor = { d: 0, onde: null, dist: raio };
    for (const ponto of pontosIma(ignorar)) {
      for (const t of tempos) {
        const dist = Math.abs(ponto - t);
        if (dist < melhor.dist) melhor = { d: ponto - t, onde: ponto, dist };
      }
    }
    return melhor;
  }

  function mostrarGuia(t) {
    const g = qs('#hftl-guia');
    g.hidden = t == null;
    if (t != null) g.style.left = larguraCab() + xDe(t) + 'px';
  }

  function faixaNaTela(chaveFaixa) {
    return s.faixas?.find((f) => f.chave === chaveFaixa) ?? null;
  }

  function faixaSobOPonteiro(y) {
    const linhasEl = [...document.querySelectorAll('#hftl-trilhas .hftl-linha')];
    for (const el of linhasEl) {
      const r = el.getBoundingClientRect();
      if (y >= r.top && y < r.bottom) return faixaNaTela(el.dataset.faixa);
    }
    return null;
  }

  function iniciarArraste(e, el) {
    const k = el.dataset.chave;
    const l = porChave(k);
    if (!l) return;
    const alca = e.target.closest('.tl-alca');
    // Seleção: clique simples troca, Ctrl/Shift soma ou tira. Clique num que já está num grupo selecionado mantém o
    // grupo (para arrastar todos); se soltar sem arrastar, fica só ele.
    let soEle = false;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (s.sel.has(k)) s.sel.delete(k);
      else s.sel.add(k);
    } else if (!s.sel.has(k)) s.sel = new Set([k]);
    else soEle = s.sel.size > 1;
    marcarSelecao();
    desenharProps();
    if (s.bloqueada || e.button !== 0 || !s.sel.has(k)) return;
    const modo = alca ? (alca.classList.contains('esq') ? 'esq' : 'dir') : 'mover';
    const grupo = modo === 'mover' ? selecionados() : [l];
    s.arrasto = {
      modo,
      principal: l,
      grupo,
      x0: e.clientX,
      y0: e.clientY,
      ativo: false,
      ignorar: new Set(grupo.map(chaveDe)),
      dt: 0,
      faixaAlvo: null,
      soEle,
      rolagem0: qs('#hftl-corpo').scrollLeft,
      els: new Map(grupo.map((g) => [chaveDe(g), document.querySelector(`#hftl-trilhas .hftl-item[data-chave="${CSS.escape(chaveDe(g))}"]`)])),
    };
    qs('#hftl-trilhas').setPointerCapture(e.pointerId);
  }

  function moverArraste(e) {
    const a = s?.arrasto;
    if (!a) return;
    if (!a.ativo) {
      if (Math.abs(e.clientX - a.x0) < 3 && Math.abs(e.clientY - a.y0) < 3) return;
      a.ativo = true;
      document.body.classList.add('hftl-arrastando');
    }
    autoRolar(e.clientX);
    const dtBruto = tDe(e.clientX - a.x0 + qs('#hftl-corpo').scrollLeft - a.rolagem0);
    if (a.modo === 'mover') arrastarMover(a, dtBruto, e);
    else arrastarAparar(a, dtBruto);
  }

  function arrastarMover(a, dtBruto, e) {
    // O grupo inteiro anda junto e não sai dos limites de nenhum clipe dele.
    let dMin = -Infinity;
    let dMax = Infinity;
    for (const g of a.grupo) {
      const [min, max] = limites(g);
      dMin = Math.max(dMin, min - g.absInicio);
      dMax = Math.min(dMax, max - g.absFim);
    }
    let dt = Math.max(dMin, Math.min(dMax, dtBruto));
    const tempos = a.grupo.flatMap((g) => [g.absInicio + dt, g.absFim + dt]);
    const ima = grudar(tempos, a.ignorar);
    if (ima.onde != null && dt + ima.d >= dMin - EPS && dt + ima.d <= dMax + EPS) {
      dt += ima.d;
      mostrarGuia(ima.onde);
    } else {
      dt = noQuadro(a.principal.absInicio + dt) - a.principal.absInicio;
      mostrarGuia(null);
    }
    a.dt = dt;
    // Trocar de faixa: só com um clipe, para uma faixa do mesmo arquivo e do mesmo tipo.
    a.faixaAlvo = null;
    if (a.grupo.length === 1) {
      const f = faixaSobOPonteiro(e.clientY);
      const p = a.principal;
      if (f && f.arquivo === p.arquivo && f.tipo === tipoFaixa(p)) a.faixaAlvo = f;
    }
    for (const g of a.grupo) {
      const el = a.els.get(chaveDe(g));
      if (!el) continue;
      el.style.left = xDe(g.absInicio + dt) + 'px';
      el.classList.add('arrastando');
      let faixaNum = g.faixa;
      if (a.faixaAlvo && g === a.principal) {
        faixaNum = a.faixaAlvo.faixa;
        const pista = document.querySelector(`#hftl-trilhas .hftl-linha[data-faixa="${CSS.escape(a.faixaAlvo.chave)}"] .tl-pista`);
        if (pista && el.parentElement !== pista) pista.append(el);
      }
      const choca = ocupado(g.arquivo, faixaNum, tipoFaixa(g), g.absInicio + dt, g.absFim + dt, a.ignorar);
      el.classList.toggle('conflito', choca);
      el.title = choca ? 'O lugar está ocupado: ao soltar, o clipe vai para a primeira faixa livre acima.' : dicaDe(g);
    }
    qs('#hftl-tempo').textContent = formatar(a.principal.absInicio + dt);
  }

  function arrastarAparar(a, dtBruto) {
    const l = a.principal;
    const [min, max] = limites(l);
    const k = chaveDe(l);
    const vizinhos = linhas().filter((x) => x.arquivo === l.arquivo && x.faixa === l.faixa && tipoFaixa(x) === tipoFaixa(l) && chaveDe(x) !== k);
    let t;
    if (a.modo === 'esq') {
      const anterior = vizinhos.filter((x) => x.absFim <= l.absInicio + EPS).reduce((m, x) => Math.max(m, x.absFim), min);
      // A mídia não começa antes do próprio começo do arquivo.
      let piso = anterior;
      if (temMidia(l)) piso = Math.max(piso, l.absInicio - (l.midiaInicio ?? 0) / (l.taxa || 1));
      else if (ehComposicao(l)) piso = Math.max(piso, l.absInicio - (l.playbackInicio ?? 0));
      t = l.absInicio + dtBruto;
      const ima = grudar([t], a.ignorar);
      if (ima.onde != null) t += ima.d;
      else t = noQuadro(t);
      t = Math.max(piso, Math.min(l.absFim - QUADRO, t));
      mostrarGuia(ima.onde != null && Math.abs(t - ima.onde) < EPS ? t : null);
    } else {
      const proximo = vizinhos.filter((x) => x.absInicio >= l.absFim - EPS).reduce((m, x) => Math.min(m, x.absInicio), max);
      t = l.absFim + dtBruto;
      const ima = grudar([t], a.ignorar);
      if (ima.onde != null) t += ima.d;
      else t = noQuadro(t);
      t = Math.min(proximo, Math.max(l.absInicio + QUADRO, t));
      mostrarGuia(ima.onde != null && Math.abs(t - ima.onde) < EPS ? t : null);
    }
    a.t = t;
    const el = a.els.get(k);
    if (el) {
      const ini = a.modo === 'esq' ? t : l.absInicio;
      const fim = a.modo === 'esq' ? l.absFim : t;
      el.style.left = xDe(ini) + 'px';
      el.style.width = Math.max(2, xDe(fim - ini)) + 'px';
      el.classList.add('arrastando');
    }
    qs('#hftl-tempo').textContent = formatar(t);
  }

  function soltarArraste() {
    const a = s?.arrasto;
    if (!a) return;
    s.arrasto = null;
    document.body.classList.remove('hftl-arrastando');
    mostrarGuia(null);
    pararAutoRolar();
    if (!a.ativo) {
      if (a.soEle) {
        s.sel = new Set([chaveDe(a.principal)]);
        marcarSelecao();
        desenharProps();
      }
      return;
    }
    if (a.modo === 'mover') {
      const ops = [];
      const extras = [];
      const trocaram = [];
      if (Math.abs(a.dt) < EPS && !(a.faixaAlvo && a.faixaAlvo.faixa !== a.principal.faixa)) return desenhar();
      // Os de cima primeiro, para cada um achar faixa considerando os que já foram colocados.
      for (const g of a.grupo) {
        const ini = g.absInicio + a.dt;
        const fim = g.absFim + a.dt;
        const desejada = a.faixaAlvo && g === a.principal ? a.faixaAlvo.faixa : g.faixa;
        const faixa = faixaLivre(g.arquivo, desejada, tipoFaixa(g), ini, fim, a.ignorar, extras);
        extras.push({ arquivo: g.arquivo, faixa, absInicio: ini, absFim: fim });
        ops.push(opMudar(g, attrsPosicao(g, ini, g.duracao, faixa), a.dt));
        if (faixa !== g.faixa) trocaram.push({ l: g, faixa });
      }
      editar(trocaram.length ? opsDeCamada(trocaram, ops) : ops);
      return;
    }
    const l = a.principal;
    if (a.t == null) return desenhar();
    if (a.modo === 'esq') {
      const delta = a.t - l.absInicio;
      if (Math.abs(delta) < EPS) return desenhar();
      const attrs = { 'data-start': arred(a.t - deslocamento(l)), 'data-duration': arred(l.absFim - a.t), 'data-end': null };
      if (temMidia(l)) attrs['data-media-start'] = arred(Math.max(0, (l.midiaInicio ?? 0) + delta * (l.taxa || 1)));
      else if (ehComposicao(l)) attrs['data-playback-start'] = arred(Math.max(0, (l.playbackInicio ?? 0) + delta));
      editar([opMudar(l, attrs)]);
    } else {
      const dur = a.t - l.absInicio;
      if (Math.abs(dur - (l.absFim - l.absInicio)) < EPS) return desenhar();
      editar([opMudar(l, { 'data-duration': arred(dur), 'data-end': null })]);
    }
  }

  // Arrastando perto das bordas, a timeline rola sozinha.
  function autoRolar(x) {
    const corpo = qs('#hftl-corpo');
    const r = corpo.getBoundingClientRect();
    const margem = 40;
    let v = 0;
    if (x > r.right - margem) v = Math.min(30, (x - (r.right - margem)) / 2);
    else if (x < r.left + larguraCab() + margem) v = -Math.min(30, (r.left + larguraCab() + margem - x) / 2);
    s.rolarV = v;
    if (v && !s.rolarRaf) {
      const passo = () => {
        if (!s?.rolarV) return (s && (s.rolarRaf = null));
        corpo.scrollLeft += s.rolarV;
        s.rolarRaf = requestAnimationFrame(passo);
      };
      s.rolarRaf = requestAnimationFrame(passo);
    }
  }

  function pararAutoRolar() {
    if (!s) return;
    s.rolarV = 0;
    if (s.rolarRaf) cancelAnimationFrame(s.rolarRaf);
    s.rolarRaf = null;
  }

  function marcarSelecao() {
    document.querySelectorAll('#hftl-trilhas .hftl-item').forEach((el) => el.classList.toggle('selecionado', s.sel.has(el.dataset.chave)));
    const temSel = s.sel.size > 0 && !s.bloqueada;
    qs('#hftl-excluir').disabled = !temSel;
    qs('#hftl-duplicar').disabled = !temSel;
    qs('#hftl-dividir').disabled = !temSel;
  }

  // ---------- régua: arrastar o cursor ----------

  function tempoNoX(clientX) {
    const corpo = qs('#hftl-corpo');
    const r = corpo.getBoundingClientRect();
    const x = clientX - r.left + corpo.scrollLeft - larguraCab();
    return Math.max(0, Math.min(s.dados.duracao, tDe(x)));
  }

  function buscar(t) {
    HFP.irPara(noQuadro(t));
    desenharCursor(true);
  }

  // ---------- menu de contexto ----------

  function menu(e, itens) {
    fecharMenu();
    const m = document.createElement('div');
    m.className = 'tl-menu hftl-menu';
    const lista = document.createElement('div');
    lista.className = 'tl-menu-lista';
    for (const [rotulo, atalho, acao, desligado] of itens) {
      const it = document.createElement('div');
      it.className = 'tl-menu-item' + (desligado ? ' desativado' : '');
      it.innerHTML = '<span></span><span class="tl-menu-atalho"></span>';
      it.children[0].textContent = rotulo;
      it.children[1].textContent = atalho ?? '';
      if (!desligado)
        it.addEventListener('click', () => {
          fecharMenu();
          acao();
        });
      lista.append(it);
    }
    m.append(lista);
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(e.clientX, innerWidth - r.width - 4) + 'px';
    m.style.top = Math.min(e.clientY, innerHeight - r.height - 4) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', fecharMenuFora, true), 0);
  }

  function fecharMenuFora(e) {
    if (!e.target.closest('.hftl-menu')) fecharMenu();
  }

  function fecharMenu() {
    document.querySelectorAll('.hftl-menu').forEach((m) => m.remove());
    document.removeEventListener('pointerdown', fecharMenuFora, true);
  }

  // ---------- leitura ----------

  async function recarregarDados() {
    if (!s) return;
    const id = s.id;
    const versao = s.versao;
    s.lendo = true;
    let dados;
    try {
      dados = await api.lerTimelineHf(id);
    } catch (e) {
      if (s?.id !== id) return;
      s.lendo = false;
      if (!s.dados) mostrarVazio('A timeline não abriu: ' + limparErro(e));
      else avisar('Não deu para ler a timeline: ' + limparErro(e));
      return;
    }
    if (s?.id !== id) return;
    s.lendo = false;
    if (dados.pendente) {
      s.dados = null;
      mostrarVazio('A timeline aparece aqui quando o Claude criar a composição.');
      return desenhar();
    }
    // Uma edição feita enquanto lia deixa esta leitura velha: lê de novo.
    if (s.versao !== versao) return agendarLeitura();
    // No meio de um arraste a tela não muda: aplica quando soltar.
    if (s.arrasto) return agendarLeitura();
    const primeira = !s.dados;
    s.dados = { duracao: dados.duracao, linhas: dados.linhas };
    s.sel = new Set([...s.sel].filter((k) => porChave(k)));
    mostrarVazio(null);
    if (primeira) {
      s.pps = ppsMin();
      s.ajustado = true;
    }
    desenhar();
  }

  function agendarLeitura(espera = 350) {
    if (!s) return;
    clearTimeout(s.tLeitura);
    s.tLeitura = setTimeout(() => recarregarDados(), espera);
  }

  // A pasta da timeline mudou (edição nossa, do Claude ou de outro editor).
  function arquivosMudaram(id) {
    if (s?.id === id) agendarLeitura(200);
  }

  // ---------- abrir e fechar ----------

  async function abrir(p) {
    fechar();
    if (p.engine === 'remotion') return;
    s = { id: p.id, dados: null, sel: new Set(), desfazer: [], refazer: [], versao: 0, pps: 0, ima: true, bloqueada: false };
    qs('#hftl').hidden = false;
    qs('#hftl-trilhas').innerHTML = '';
    qs('#hftl-regua').innerHTML = '';
    mostrarVazio('Lendo a timeline…');
    avisar('');
    desenhar();
    s.raf = requestAnimationFrame(laco);
    await recarregarDados();
  }

  function fechar() {
    if (!s) return;
    cancelAnimationFrame(s.raf);
    clearTimeout(s.tLeitura);
    pararAutoRolar();
    fecharMenu();
    s = null;
    qs('#hftl').hidden = true;
    qs('#hftl-trilhas').innerHTML = '';
    qs('#hftl-props').innerHTML = '';
  }

  function bloquear(sim) {
    if (!s) return;
    s.bloqueada = !!sim;
    if (sim && s.arrasto) {
      s.arrasto = null;
      mostrarGuia(null);
    }
    avisar(sim ? 'O Claude está editando. A timeline volta quando ele terminar.' : '');
    desenhar();
  }

  // ---------- eventos ----------

  const trilhas = qs('#hftl-trilhas');
  trilhas.addEventListener('pointerdown', (e) => {
    if (!s?.dados) return;
    fecharMenu();
    const item = e.target.closest('.hftl-item');
    if (item) return iniciarArraste(e, item);
    if (e.button !== 0) return;
    // Clique no vazio: tira a seleção e leva o cursor para lá.
    if (e.target.closest('.tl-cab')) return;
    s.sel = new Set();
    marcarSelecao();
    desenharProps();
    buscar(tempoNoX(e.clientX));
  });
  trilhas.addEventListener('pointermove', moverArraste);
  trilhas.addEventListener('pointerup', soltarArraste);
  trilhas.addEventListener('pointercancel', soltarArraste);
  trilhas.addEventListener('lostpointercapture', soltarArraste);
  trilhas.addEventListener('dblclick', (e) => {
    const item = e.target.closest('.hftl-item');
    const l = item && porChave(item.dataset.chave);
    if (l) buscar(l.absInicio);
  });
  trilhas.addEventListener('contextmenu', (e) => {
    if (!s?.dados) return;
    e.preventDefault();
    const item = e.target.closest('.hftl-item');
    if (item && !s.sel.has(item.dataset.chave)) {
      s.sel = new Set([item.dataset.chave]);
      marcarSelecao();
      desenharProps();
    }
    const temSel = s.sel.size > 0 && !s.bloqueada;
    menu(e, [
      ['Dividir no cursor', 'S', dividir, !temSel],
      ['Duplicar', 'Ctrl+Shift+D', duplicar, !temSel],
      ['Excluir', 'Del', excluir, !temSel],
      ['Ir para o começo do clipe', '', () => item && buscar(porChave(item.dataset.chave).absInicio), !item],
      ['Desfazer', 'Ctrl+Z', desfazer, !s.desfazer.length || s.bloqueada],
      ['Refazer', 'Ctrl+Y', refazer, !s.refazer.length || s.bloqueada],
    ]);
  });

  const reguaLinha = qs('#hftl-regua-linha');
  reguaLinha.addEventListener('pointerdown', (e) => {
    if (!s?.dados || e.button !== 0 || e.target.closest('.tl-canto')) return;
    reguaLinha.setPointerCapture(e.pointerId);
    s.raspando = true;
    buscar(tempoNoX(e.clientX));
  });
  reguaLinha.addEventListener('pointermove', (e) => s?.raspando && buscar(tempoNoX(e.clientX)));
  const pararRaspar = () => s && (s.raspando = false);
  reguaLinha.addEventListener('pointerup', pararRaspar);
  reguaLinha.addEventListener('pointercancel', pararRaspar);

  qs('#hftl-corpo').addEventListener(
    'wheel',
    (e) => {
      if (!s?.dados) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const r = qs('#hftl-corpo').getBoundingClientRect();
        zoomEm(s.pps * Math.exp(-e.deltaY * 0.0018), e.clientX - r.left);
      } else if (e.shiftKey) {
        e.preventDefault();
        qs('#hftl-corpo').scrollLeft += e.deltaY;
      }
    },
    { passive: false },
  );

  qs('#hftl-zoom').addEventListener('input', (e) => {
    if (!s?.dados) return;
    const min = ppsMin();
    zoomEm(min * Math.pow(PPS_MAX / min, Number(e.target.value)));
  });
  qs('#hftl-ajustar').addEventListener('click', () => {
    if (!s?.dados) return;
    s.pps = ppsMin();
    s.ajustado = true;
    desenhar();
    qs('#hftl-corpo').scrollLeft = 0;
  });
  qs('#hftl-ima').addEventListener('click', () => {
    if (!s) return;
    s.ima = !s.ima;
    qs('#hftl-ima').classList.toggle('ativo', s.ima);
  });
  qs('#hftl-inicio').addEventListener('click', () => s && buscar(0));
  qs('#hftl-tocar').addEventListener('click', () => s && HFP.alternar());
  qs('#hftl-dividir').addEventListener('click', dividir);
  qs('#hftl-duplicar').addEventListener('click', duplicar);
  qs('#hftl-excluir').addEventListener('click', excluir);
  qs('#hftl-desfazer').addEventListener('click', desfazer);
  qs('#hftl-refazer').addEventListener('click', refazer);
  qs('#hftl-studio').addEventListener('click', async () => {
    if (!s) return;
    const b = qs('#hftl-studio');
    b.disabled = true;
    try {
      await api.abrirStudioHf(s.id);
    } catch (e) {
      avisar('O Studio não abriu: ' + limparErro(e));
    } finally {
      b.disabled = false;
    }
  });

  // Teclado: só com a timeline HyperFrames aberta e o foco fora de campos de texto (o chat, por exemplo).
  document.addEventListener('keydown', (e) => {
    if (!s?.dados || qs('#hftl').hidden) return;
    const alvo = e.target;
    if (alvo.closest?.('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
    if (document.querySelector('dialog[open]')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const tecla = e.key.toLowerCase();
    let feito = true;
    if (tecla === ' ' && !ctrl) HFP.alternar();
    else if (e.key === 'Home') buscar(0);
    else if (e.key === 'End') buscar(s.dados.duracao);
    else if (e.key === 'ArrowLeft' && !ctrl) buscar(HFP.tempo() - (e.shiftKey ? 1 : QUADRO));
    else if (e.key === 'ArrowRight' && !ctrl) buscar(HFP.tempo() + (e.shiftKey ? 1 : QUADRO));
    else if ((tecla === 's' && !ctrl) || (tecla === 'k' && ctrl)) dividir();
    // Ctrl+D é a transição padrão na outra timeline: duplicar fica em Ctrl+Shift+D nas duas não brigarem.
    else if (tecla === 'd' && ctrl && e.shiftKey) duplicar();
    else if (e.key === 'Delete' || e.key === 'Backspace') excluir();
    else if (tecla === 'z' && ctrl && !e.shiftKey) desfazer();
    else if ((tecla === 'y' && ctrl) || (tecla === 'z' && ctrl && e.shiftKey)) refazer();
    else if (tecla === 'a' && ctrl) {
      s.sel = new Set(linhas().map(chaveDe));
      marcarSelecao();
      desenharProps();
    } else if (e.key === 'Escape') {
      s.sel = new Set();
      marcarSelecao();
      desenharProps();
    } else if ((e.key === '+' || e.key === '=') && !ctrl) zoomEm(s.pps * 1.4);
    else if (e.key === '-' && !ctrl) zoomEm(s.pps / 1.4);
    else feito = false;
    if (feito) {
      e.preventDefault();
      e.stopPropagation();
    }
  });

  // O painel muda de tamanho (dock, janela): o zoom mínimo muda junto.
  new ResizeObserver(() => {
    if (!s?.dados || qs('#hftl').hidden) return;
    // Quem estava vendo o vídeo inteiro continua vendo o vídeo inteiro.
    if (s.ajustado) s.pps = ppsMin();
    desenhar();
  }).observe(qs('#hftl-corpo'));

  return {
    abrir,
    fechar,
    bloquear,
    arquivosMudaram,
    recarregar: () => agendarLeitura(0),
    ativa: () => !!s,
  };
})();

window.HTL = HTL;
