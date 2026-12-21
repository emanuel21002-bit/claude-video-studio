// Timeline editável e prévia ao vivo dos projetos Remotion. O dado é o timeline.json do projeto,
// o mesmo que o Claude edita e que o render lê.

const TL = (() => {
  const LARGURA_CAB = 150; // igual a .tl-cab e .tl-canto no CSS
  // Como no Filmcraft e no CapCut: faixas de vídeo (V1 embaixo, as de cima cobrem as de baixo) e de áudio (A1, A2…).
  // Qualquer item visual cabe em qualquer faixa de vídeo. sobreposicao e legenda são tipos antigos, tratados como vídeo.
  // ajuste: camada de ajuste, sem arquivo; os efeitos dela valem para tudo o que está nas faixas de vídeo abaixo.
  // aninhada: sequência aninhada, com as próprias faixas dentro (Aninhar, como no Premiere).
  const VISUAIS = ['video', 'imagem', 'texto', 'bloco', 'legenda', 'ajuste', 'aninhada'];
  const ACEITA = { video: VISUAIS, sobreposicao: VISUAIS, legenda: VISUAIS, audio: ['audio'] };
  const ehAudio = (tr) => tr.tipo === 'audio';
  // Faixa com vídeo ou imagem mostra miniaturas: fica mais alta que as de texto e legenda.
  // Faixas mais baixas que antes (44/54/36/40): cabe mais faixa na tela sem rolar. Quem arrastou a altura mantém a sua.
  const alturaPadrao = (tr) => (ehAudio(tr) ? 36 : tr.itens.some((i) => i.tipo === 'video' || i.tipo === 'imagem') ? 44 : tr.itens.length ? 28 : 30);
  // "altura" na faixa é só da tela: o usuário muda arrastando a borda de baixo do cabeçalho.
  const ALTURA_MIN = 22;
  const ALTURA_MAX = 200;
  const alturaDe = (tr) => Math.max(ALTURA_MIN, Math.min(ALTURA_MAX, tr.altura ?? alturaPadrao(tr)));
  const FONTES = ['Montserrat', 'Inter', 'Poppins', 'Roboto', 'Anton', 'Bebas Neue', 'Cal Sans', 'Oswald', 'Playfair Display', 'Red Hat Display', 'Red Hat Text'];
  const ANIMACOES = ['', 'fade', 'slide-cima', 'slide-baixo', 'slide-esq', 'slide-dir', 'zoom', 'pop'];
  const MESCLAGENS = ['', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
  const CURVAS = [['linear', 'Linear'], ['bezier', 'Suave'], ['easeOut', 'Sair suave'], ['easeIn', 'Chegar suave'], ['hold', 'Segurar']];
  // [id, nome, categoria, tem direção]. Os "app_" só existem aqui (no Filmcraft vão como a mais parecida dele).
  const CATALOGO_TRANSICOES = [
    ['cross_dissolve', 'Dissolver', 'Básicas'], ['dip_to_black', 'Fade pelo preto', 'Básicas'], ['dip_to_white', 'Fade pelo branco', 'Básicas'], ['app_desfoque', 'Desfoque', 'Básicas'],
    ['push', 'Empurrar', 'Movimento', true], ['slide', 'Deslizar', 'Movimento', true], ['whip', 'Chicote', 'Movimento', true], ['app_girar', 'Girar', 'Movimento'],
    ['cross_zoom', 'Zoom', 'Zoom'], ['app_zoom_in', 'Aproximar', 'Zoom'], ['app_zoom_out', 'Afastar', 'Zoom'],
    ['flash', 'Flash', 'Luz e efeitos'], ['app_luz', 'Clarão', 'Luz e efeitos'], ['app_glitch', 'Glitch', 'Luz e efeitos'], ['app_tremer', 'Tremer', 'Luz e efeitos'],
    ['linear_wipe', 'Cortina', 'Formas', true], ['iris_round', 'Íris', 'Formas'], ['app_abrir', 'Abrir ao meio', 'Formas'], ['app_losango', 'Losango', 'Formas'], ['app_persiana', 'Persiana', 'Formas'],
  ];
  const TRANSICOES = [['', 'Nenhuma'], ...CATALOGO_TRANSICOES.map(([id, n]) => [id, n])];
  const temDirecao = (tipo) => !!CATALOGO_TRANSICOES.find((x) => x[0] === tipo)?.[3];
  const MARGEM_ENCOSTO = 0.05;
  const EXT_ROTEIRO = /\.(pdf|docx|odt|txt|md|rtf)$/i;
  const FORMATOS = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350] };
  const ICONES = { video: '🎬', imagem: '🖼', audio: '🎵' };
  const ANIMAVEIS = new Set(['x', 'y', 'escala', 'rotacao', 'opacidade', 'efeitos.cor.exposicao', 'efeitos.cor.contraste', 'efeitos.cor.saturacao', 'efeitos.cor.temperatura', 'efeitos.cor.matiz', 'efeitos.cor.destaques', 'efeitos.cor.sombras', 'efeitos.cor.brancos', 'efeitos.cor.pretos', 'efeitos.cor.vibracao', 'efeitos.desfoque.raio', 'efeitos.corte.esquerda', 'efeitos.corte.cima', 'efeitos.corte.direita', 'efeitos.corte.baixo', 'efeitos.vinheta.quantidade', 'volume']);

  const s = {
    id: null,
    t: null,
    previa: null,
    midia: {},
    sel: null,
    selecao: new Set(),
    projetoId: null,
    pps: 40,
    ima: true,
    ferramenta: 'selecao',
    camposKf: [],
    materiais: [],
    roteiros: [],
    midiaPedida: new Set(),
    pastasAbertas: new Set(), // pastas dos materiais começam fechadas
    area: 'timeline', // painel que recebe os atalhos (o último clicado), como no Filmcraft
    aba: 'materiais',
    desfazer: [],
    refazer: [],
    tempo: 0,
    tocando: false,
    bloqueada: false,
    timerSalvar: null,
    alterandoCampo: false,
  };

  const clonar = (x) => JSON.parse(JSON.stringify(x));
  const qs = (sel) => document.querySelector(sel);
  const ativa = () => !!s.t && !qs('#tl').hidden;
  const fps = () => s.t.fps;
  const arredondar = (x) => Math.round(x * 1000) / 1000;
  const noQuadro = (x) => Math.round(x * fps()) / fps();

  function formatarTempo(seg) {
    const m = Math.floor(seg / 60);
    const r = Math.floor(seg % 60);
    const f = Math.round((seg - Math.floor(seg)) * fps()) % fps();
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}.${String(f).padStart(2, '0')}`;
  }

  const todosItens = () => s.t.trilhas.flatMap((tr) => tr.itens);
  const duracaoTotal = () => Math.max(1, ...todosItens().map((i) => i.inicio + i.duracao));
  const itemSel = () => todosItens().find((i) => i.id === s.sel) ?? null;
  const trilhaDe = (id) => s.t.trilhas.find((tr) => tr.itens.some((i) => i.id === id));
  // De cima para baixo na tela: a camada mais alta primeiro, áudio embaixo.
  const ordemNaTela = () => [
    ...s.t.trilhas.filter((tr) => tr.tipo !== 'audio').reverse(),
    ...s.t.trilhas.filter((tr) => tr.tipo === 'audio'),
  ];

  let contadorId = 0;
  const novoId = () => `u${Date.now().toString(36)}${(contadorId++).toString(36)}`;

  // V1, V2… na ordem das faixas de vídeo em trilhas (V1 é a camada de baixo); A1, A2… nas de áudio.
  function codigoDe(tr) {
    const mesmas = s.t.trilhas.filter((x) => ehAudio(x) === ehAudio(tr));
    return (ehAudio(tr) ? 'A' : 'V') + (mesmas.indexOf(tr) + 1);
  }

  // Faixa nova: a de vídeo entra logo acima da mais alta que tem vídeo ou imagem (abaixo de textos e legendas);
  // a de áudio, no fim.
  function novaFaixa(tipo, { acimaDeTudo = false } = {}) {
    const nova = { id: novoId(), tipo, itens: [] };
    if (tipo === 'audio') s.t.trilhas.push(nova);
    else {
      const tipos = s.t.trilhas.map((tr) => (ehAudio(tr) ? 'audio' : 'video'));
      const comMidia = s.t.trilhas.map((tr, n) => (!ehAudio(tr) && tr.itens.some((i) => i.tipo === 'video' || i.tipo === 'imagem') ? n : -1));
      const pos = acimaDeTudo ? tipos.lastIndexOf('video') : Math.max(...comMidia, tipos.indexOf('video'));
      s.t.trilhas.splice(pos + 1, 0, nova);
    }
    return nova;
  }

  // Como no Premiere: faixa nova do mesmo tipo logo acima ou logo abaixo de uma que já existe, na tela.
  // No vídeo, acima na tela é a camada de cima (vem depois na lista); no áudio, acima na tela vem antes na lista.
  function novaFaixaJunto(trilha, lado, tipo = ehAudio(trilha) ? 'audio' : 'video') {
    const nova = { id: novoId(), tipo, itens: [] };
    const k = s.t.trilhas.indexOf(trilha);
    const depois = tipo === 'audio' ? lado === 'abaixo' : lado === 'acima';
    s.t.trilhas.splice(depois ? k + 1 : k, 0, nova);
    return nova;
  }

  function excluirFaixa(trilha) {
    const audio = ehAudio(trilha);
    if (s.t.trilhas.filter((x) => ehAudio(x) === audio).length < 2) return avisar('A timeline precisa de pelo menos uma faixa de ' + (audio ? 'áudio.' : 'vídeo.'));
    if (trilha.itens.length && !confirm(`Excluir a faixa ${codigoDe(trilha)} e os ${trilha.itens.length} clipe(s) dela?`)) return;
    alterar(() => s.t.trilhas.splice(s.t.trilhas.indexOf(trilha), 1));
  }

  // Cada faixa é uma linha só, como no Filmcraft e no CapCut: um item que começa em cima de outro sai para a próxima
  // faixa do mesmo tipo que estiver livre nesse trecho (para cima no vídeo, para baixo no áudio); sem nenhuma, uma nova
  // logo depois desta. Devolve true se mudou algo.
  function separarSobrepostos(t) {
    let mudou = false;
    const cruza = (a, b) => a.inicio < b.inicio + b.duracao - 0.001 && a.inicio + a.duracao > b.inicio + 0.001;
    for (let n = 0; n < t.trilhas.length; n++) {
      const tr = t.trilhas[n];
      const audio = tr.tipo === 'audio';
      let fim = -Infinity;
      const sair = [];
      for (const i of [...tr.itens].sort((a, b) => a.inicio - b.inicio)) {
        if (i.inicio < fim - 0.001) sair.push(i);
        else fim = Math.max(fim, i.inicio + i.duracao);
      }
      for (const i of sair) {
        mudou = true;
        tr.itens.splice(tr.itens.indexOf(i), 1);
        if (tr.transicoes) {
          tr.transicoes = tr.transicoes.filter((x) => x.de !== i.id && x.para !== i.id);
          if (!tr.transicoes.length) delete tr.transicoes;
        }
        let destino = t.trilhas.slice(n + 1).find((x) => (x.tipo === 'audio') === audio && !x.itens.some((o) => cruza(o, i)));
        if (!destino) {
          destino = { id: novoId(), tipo: audio ? 'audio' : 'video', itens: [] };
          t.trilhas.splice(n + 1, 0, destino);
        }
        destino.itens.push(i);
      }
    }
    return mudou;
  }

  // Itens com o mesmo vínculo são o vídeo e o áudio do mesmo trecho: andam, são aparados e apagados juntos.
  const parceiros = (id) => {
    const i = todosItens().find((x) => x.id === id);
    return i?.vinculo ? todosItens().filter((x) => x.vinculo === i.vinculo && x.id !== id) : [];
  };

  // ---------- guardar e desfazer ----------

  function salvarDepois() {
    clearTimeout(s.timerSalvar);
    s.timerSalvar = setTimeout(salvarAgora, 600);
  }

  async function salvarAgora() {
    if (s.timerSalvar == null || !s.t) return;
    clearTimeout(s.timerSalvar);
    s.timerSalvar = null;
    try {
      await api.salvarTimeline({ id: s.id, timeline: raiz() });
      avisar('');
    } catch (e) {
      avisar('Não salvou: ' + e.message.split('\n').at(-1));
    }
  }

  function avisar(texto) {
    qs('#tl-aviso').textContent = texto;
  }

  // Cada passo guarda a timeline inteira, com as palavras das legendas: sem limite, a memória só cresce.
  function empilharDesfazer(estadoAnterior) {
    s.desfazer.push(estadoAnterior);
    if (s.desfazer.length > 60) s.desfazer.shift();
    s.refazer = [];
  }

  function guardarEstado() {
    empilharDesfazer(foto());
  }

  // ---------- sequência aninhada aberta (como a aba de sequência do Premiere) ----------
  // s.raiz é a timeline inteira e s.pilha os ids das aninhadas abertas, de fora para dentro. Dentro de uma, s.t é uma
  // vista: as faixas e os marcadores são os da aninhada (mexer nelas mexe dentro dela) e o resto (formato, fontes,
  // fundo) é o da timeline inteira. Gravar e desfazer usam sempre a timeline inteira.
  const raiz = () => s.raiz ?? s.t;

  function vistaDe(r, pilha) {
    let trilhas = r.trilhas;
    let n = null;
    for (const id of pilha) {
      n = trilhas.flatMap((tr) => tr.itens).find((i) => i.id === id && i.tipo === 'aninhada');
      if (!n) return null;
      trilhas = n.trilhas ??= [];
    }
    if (!n) return r;
    const v = {};
    for (const k of new Set([...Object.keys(r), 'fontes', 'fundo'])) {
      if (k === 'trilhas' || k === 'marcadores') continue;
      Object.defineProperty(v, k, { get: () => r[k], set: (x) => (r[k] = x), enumerable: true, configurable: true });
    }
    Object.defineProperty(v, 'trilhas', { get: () => n.trilhas, set: (x) => (n.trilhas = x), enumerable: true });
    Object.defineProperty(v, 'marcadores', { get: () => n.marcadores, set: (x) => (n.marcadores = x), enumerable: true });
    return v;
  }

  // O estado para desfazer: a timeline inteira e o que estava aberto.
  const foto = () => (s.pilha?.length ? JSON.stringify({ __raiz: s.raiz, __pilha: s.pilha, __tempos: s.temposPilha }) : JSON.stringify(s.t));

  // Põe a timeline inteira de volta, tentando manter aberta a mesma aninhada (se ela ainda existir).
  function usarRaiz(r, pilha = s.pilha ?? [], tempos = s.temposPilha ?? []) {
    const v = pilha.length ? vistaDe(r, pilha) : null;
    if (v) {
      s.raiz = r;
      s.pilha = [...pilha];
      s.temposPilha = [...tempos];
      s.t = v;
    } else {
      s.raiz = null;
      s.pilha = [];
      s.temposPilha = [];
      s.t = r;
    }
  }

  function restaurarFoto(texto) {
    const o = JSON.parse(texto);
    if (o.__raiz) usarRaiz(o.__raiz, o.__pilha, o.__tempos);
    else usarRaiz(o, []);
  }

  // Clique duplo numa aninhada abre ela no lugar da timeline; o cursor vai para o mesmo ponto lá dentro.
  function abrirAninhada(n) {
    if (n?.tipo !== 'aninhada') return;
    const tempoFora = s.tempo;
    const dentro = Math.max(0, Math.min(n.duracao, s.tempo - n.inicio)) + (n.corteInicio ?? 0);
    const r = raiz();
    const pilha = [...(s.pilha ?? []), n.id];
    if (!vistaDe(r, pilha)) return;
    usarRaiz(r, pilha, [...(s.temposPilha ?? []), tempoFora]);
    s.sel = null;
    s.selecao = new Set();
    atualizarPrevia();
    desenhar();
    irPara(dentro);
    ajustarNaTela();
  }

  // Volta para o nível pedido (0 = a timeline inteira), com o cursor onde estava ao entrar.
  function sairDaAninhada(nivel = (s.pilha?.length ?? 1) - 1) {
    if (!s.pilha?.length || nivel >= s.pilha.length) return;
    const tempo = s.temposPilha[nivel];
    usarRaiz(raiz(), s.pilha.slice(0, nivel), s.temposPilha.slice(0, nivel));
    s.sel = null;
    s.selecao = new Set();
    atualizarPrevia();
    desenhar();
    irPara(tempo ?? 0);
  }

  // Abas de sequência no topo da barra da timeline: a timeline inteira e cada aninhada aberta (× fecha a última).
  function desenharAbasAninhadas() {
    let barra = qs('#tl-aninhadas');
    if (!barra) {
      barra = document.createElement('div');
      barra.id = 'tl-aninhadas';
      barra.className = 'tl-aninhadas';
      qs('.tl-barra').before(barra);
    }
    const pilha = s.pilha ?? [];
    barra.hidden = !pilha.length;
    barra.innerHTML = '';
    if (!pilha.length) return;
    const nomes = [s.nome ?? 'Timeline'];
    let trilhas = s.raiz.trilhas;
    for (const id of pilha) {
      const n = trilhas.flatMap((tr) => tr.itens).find((i) => i.id === id);
      nomes.push(`⧉ ${n?.nome ?? 'Sequência aninhada'}`);
      trilhas = n?.trilhas ?? [];
    }
    nomes.forEach((nome, k) => {
      const b = document.createElement('button');
      b.className = 'tl-aninhada-aba' + (k === nomes.length - 1 ? ' ativo' : '');
      b.textContent = nome;
      b.title = k === nomes.length - 1 ? 'Editando esta sequência aninhada' : 'Voltar para esta sequência';
      if (k < nomes.length - 1) b.onclick = () => sairDaAninhada(k);
      barra.append(b);
      if (k < nomes.length - 1) {
        const seta = document.createElement('span');
        seta.className = 'tl-aninhada-seta';
        seta.textContent = '›';
        barra.append(seta);
      }
    });
    const fechar = document.createElement('button');
    fechar.className = 'tl-aninhada-fechar';
    fechar.textContent = '×';
    fechar.title = 'Fechar a sequência aninhada (volta um nível)';
    fechar.onclick = () => sairDaAninhada();
    barra.append(fechar);
  }

  // Toda edição passa por aqui: guarda o estado anterior, aplica, atualiza a tela e a prévia, grava.
  // Ação que não mudou nada (alinhar o que já está alinhado, colar fora de lugar) não entra no desfazer, não grava e não
  // refaz a prévia: só redesenha, pela seleção que pode ter mudado.
  function alterar(fn) {
    if (s.bloqueada) return;
    const antes = foto();
    fn();
    if (foto() === antes) return desenhar();
    empilharDesfazer(antes);
    aposAlterar();
  }

  // Clipes que deixaram de se encostar perdem o vínculo: a transição vira só a entrada de quem restou.
  function soltarTransicoes() {
    for (const tr of s.t.trilhas) {
      if (!tr.transicoes) continue;
      tr.transicoes = tr.transicoes.filter((x) => {
        const a = tr.itens.find((i) => i.id === x.de);
        const b = tr.itens.find((i) => i.id === x.para);
        if (a && b && Math.abs(a.inicio + a.duracao - b.inicio) > MARGEM_ENCOSTO) delete x.de;
        return x.de || x.para;
      });
      if (!tr.transicoes.length) delete tr.transicoes;
    }
  }

  function aposAlterar() {
    separarSobrepostos(s.t);
    soltarTransicoes();
    atualizarPrevia();
    salvarDepois();
    desenhar();
    gerarProxies(s.id);
  }

  function trocarEstado(de, para) {
    if (s.bloqueada || !de.length) return;
    para.push(foto());
    restaurarFoto(de.pop());
    if (!itemSel()) s.sel = null;
    aposAlterar();
  }

  // ---------- prévia ----------

  // Várias edições no mesmo quadro (um campo sendo arrastado, por exemplo) viram uma atualização só.
  let previaAgendada = false;
  function atualizarPrevia() {
    if (previaAgendada) return;
    previaAgendada = true;
    requestAnimationFrame(() => {
      previaAgendada = false;
      if (s.t) s.previa?.ref.current?.atualizar(clonar(s.t));
      agendarCaixa();
    });
  }

  // Cada execução do pacote da prévia (React e Remotion inteiros) deixa cerca de 1 MB preso na memória.
  // Por isso cada versão roda uma vez só, e trocar de timeline reaproveita.
  const pacotes = new Map();
  const MAX_PACOTES = 8;
  async function carregarPacote(info) {
    if (pacotes.has(info.versao)) return pacotes.get(info.versao);
    await new Promise((ok, falha) => {
      const script = document.createElement('script');
      script.src = urlArquivo(info.arquivo) + '?v=' + info.versao;
      script.onload = ok;
      script.onerror = () => falha(new Error('script da prévia'));
      document.head.append(script);
      script.addEventListener('load', () => script.remove());
    });
    pacotes.set(info.versao, window.PreviaTimeline);
    if (pacotes.size > MAX_PACOTES) pacotes.delete(pacotes.keys().next().value);
    return window.PreviaTimeline;
  }

  // Só remonta o player se o código da composição mudou; dados novos entram sem interromper.
  async function montarPrevia() {
    const idAberto = s.id;
    let info;
    let pacote;
    try {
      info = await api.previaTimeline(idAberto);
      if (s.id !== idAberto) return;
      if (s.previa && s.versaoPrevia === info.versao) {
        atualizarPrevia();
        return;
      }
      pacote = await carregarPacote(info);
    } catch (e) {
      if (s.id !== idAberto) return;
      // A prévia que ficou na tela é de outra timeline: não pode passar por esta.
      if (!s.previa) {
        desmontarPrevia();
        qs('#previa-host').innerHTML = '';
      }
      avisar('A prévia não compilou: ' + e.message.split('\n')[0]);
      return;
    }
    if (s.id !== idAberto) return;
    guardarPreviaNaTela();
    s.versaoPrevia = info.versao;
    s.proxies = Object.fromEntries(Object.entries(info.proxies).map(([a, c]) => [a, c && urlArquivo(c)]));
    for (const [a, m] of Object.entries(s.midia)) if (m.proxy && !s.proxies[a]) s.proxies[a] = urlArquivo(m.proxy);
    s.pastaAssets = info.assets;
    desenharMateriais();
    const host = qs('#previa-host');
    const raiz = document.createElement('div');
    raiz.className = 'previa-raiz';
    // Com outra prévia na tela, a nova carrega invisível por baixo e só aparece quando já tem imagem.
    // Vai antes no HTML para a caixa de transformar medir a nova.
    if (s.previaAntiga) {
      raiz.style.cssText = 'position:absolute;inset:0;opacity:0';
      host.prepend(raiz);
    } else host.replaceChildren(raiz);
    const nova = pacote.montar(raiz, {
      timeline: clonar(s.t),
      baseAssets: urlArquivo(info.assets) + '/',
      proxies: s.proxies,
      frameInicial: Math.round(s.tempo * fps()),
      aoQuadro: (f) => {
        if (s.previa !== nova) return;
        s.tempo = f / fps();
        desenharCursor();
        atualizarSeloProxy();
        marcarPalavraAtual();
      },
      aoTocar: (t) => {
        if (s.previa !== nova) return;
        if (s.tocando !== t) api.previaTocando?.(t);
        s.tocando = t;
        agendarCaixa();
        qs('#tl-tocar').textContent = t ? '❚❚' : '▶';
      },
    });
    nova.el = raiz;
    s.previa = nova;
    if (s.previaAntiga) revelarQuandoTiverImagem(nova);
    let tentativas = 0;
    const quandoTiverQuadro = () => {
      if (s.previa !== nova || tentativas++ > 600) return;
      if (raiz.querySelector('[data-comp-raiz]')) posicionarSobre();
      else requestAnimationFrame(quandoTiverQuadro);
    };
    requestAnimationFrame(quandoTiverQuadro);
  }

  // A prévia que está na tela passa a ser a "antiga", parada, até a próxima ter imagem. Enquanto há uma antiga,
  // s.previa é a que ainda está invisível: numa segunda troca antes disso, ela é descartada.
  function guardarPreviaNaTela() {
    if (!s.previa) return;
    if (s.previaAntiga) {
      s.previa.desmontar();
      s.previa.el.remove();
    } else {
      s.previa.ref.current?.pausar();
      s.previaAntiga = s.previa;
    }
    s.previa = null;
    s.versaoPrevia = null;
  }

  const ESPERA_IMAGEM_MS = 1500; // um arquivo que não carrega não pode segurar a prévia antiga para sempre

  function revelarQuandoTiverImagem(nova) {
    const limite = performance.now() + ESPERA_IMAGEM_MS;
    let prontos = 0;
    const conferir = () => {
      if (s.previa !== nova) return;
      const pronta = nova.el.querySelector('[data-comp-raiz]')
        && [...nova.el.querySelectorAll('video')].every((v) => v.error || (v.readyState >= 2 && !v.seeking))
        && [...nova.el.querySelectorAll('img')].every((i) => i.complete);
      prontos = pronta ? prontos + 1 : 0;
      // Dois quadros seguidos prontos: o primeiro ainda pode não ter sido pintado.
      if (prontos < 2 && performance.now() < limite) {
        requestAnimationFrame(conferir);
        return;
      }
      s.previaAntiga?.desmontar();
      s.previaAntiga?.el.remove();
      s.previaAntiga = null;
      nova.el.style.cssText = '';
      agendarCaixa();
    };
    requestAnimationFrame(conferir);
  }

  // ---------- caixa de transformar na prévia (como o Monitor de programa do Premiere) ----------
  // Clique na imagem seleciona o clipe de cima naquele ponto; arrastar move; os cantos mudam a escala; a alça de cima
  // gira. Com Shift, a rotação vai de 15 em 15 graus. Perto do centro, a posição gruda nele (guias).

  const TRANSFORMAVEIS = new Set(['video', 'imagem', 'texto', 'legenda', 'bloco']);
  let caixaAgendada = false;
  let arrasteCaixa = null;

  function agendarCaixa() {
    if (caixaAgendada) return;
    caixaAgendada = true;
    // Dois quadros: o React da prévia redesenha depois da mudança.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      caixaAgendada = false;
      desenharCaixa();
    }));
  }

  function valorAtual(item, caminho, padrao) {
    const kfs = item.keyframes?.[caminho];
    if (kfs?.length) return valorEm(kfs, tempoNoItem(item));
    return lerCampo(item, caminho) ?? padrao;
  }

  function zoomAtual(item) {
    if (!item.zoom) return 1;
    const p = Math.max(0, Math.min(1, (s.tempo - item.inicio) / item.duracao));
    return (item.zoom.de ?? 1) + ((item.zoom.para ?? 1) - (item.zoom.de ?? 1)) * p;
  }

  // Tamanho do conteúdo, em pixels do quadro, sem a transformação do clipe (medido no que a prévia desenhou).
  function tamanhoDoConteudo(item) {
    const W = s.t.largura;
    const H = s.t.altura;
    const raiz = qs(`#previa-host [data-item="${CSS.escape(item.id)}"]`);
    if (!raiz) return null;
    const midia = raiz.querySelector('video, img, canvas');
    if ((item.tipo === 'video' || item.tipo === 'imagem') && midia) {
      const w = midia.offsetWidth || W;
      const h = midia.offsetHeight || H;
      const nw = midia.videoWidth || midia.naturalWidth || 0;
      const nh = midia.videoHeight || midia.naturalHeight || 0;
      const ajuste = item.ajuste ?? (item.tipo === 'video' ? 'cover' : 'contain');
      if (nw && nh && ajuste === 'contain' && !item.largura) {
        const r = Math.min(w / nw, h / nh);
        return [nw * r, nh * r];
      }
      return [w, h];
    }
    // Texto, legenda e efeitos: desce pelas camadas que ocupam o quadro todo até o conteúdo de verdade.
    let el = raiz;
    while (el.firstElementChild && el.offsetWidth >= W - 1 && el.offsetHeight >= H - 1) el = el.firstElementChild;
    return [el.offsetWidth || W, el.offsetHeight || H];
  }

  // Caixa do clipe na tela: centro, tamanho e ângulo.
  function caixaNaTela(item) {
    const raiz = qs('#previa-host [data-comp-raiz]');
    const tam = tamanhoDoConteudo(item);
    if (!raiz || !tam) return null;
    const r = raiz.getBoundingClientRect();
    if (!r.width) return null;
    const k = r.width / s.t.largura;
    const esc = valorAtual(item, 'escala', 1) * zoomAtual(item);
    return {
      k,
      quadro: r,
      cx: r.left + r.width / 2 + valorAtual(item, 'x', 0) * k,
      cy: r.top + r.height / 2 + valorAtual(item, 'y', 0) * k,
      w: tam[0] * esc * k,
      h: tam[1] * esc * k,
      ang: valorAtual(item, 'rotacao', 0),
    };
  }

  const visivelAgora = (item, tr) =>
    !tr.oculta && !ehAudio(tr) && !item.desativado && TRANSFORMAVEIS.has(item.tipo) && s.tempo >= item.inicio - 0.0001 && s.tempo < item.inicio + item.duracao;

  function dentroDaCaixa(c, x, y) {
    const a = (-c.ang * Math.PI) / 180;
    const dx = x - c.cx;
    const dy = y - c.cy;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= c.w / 2 && Math.abs(ly) <= c.h / 2;
  }

  function elCaixa() {
    let camada = qs('#tl-transformar');
    if (camada) return camada;
    camada = document.createElement('div');
    camada.id = 'tl-transformar';
    camada.innerHTML = '<div class="tt-guia tt-guia-v"></div><div class="tt-guia tt-guia-h"></div><div class="tt-caixa"><i data-a="gira" class="tt-gira" title="Girar (Shift: de 15 em 15°)"></i><i data-a="no"></i><i data-a="ne"></i><i data-a="so"></i><i data-a="se"></i></div>';
    document.body.append(camada);
    camada.querySelector('.tt-caixa').addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const item = itemSel();
      if (item) comecarArrasteCaixa(e, item, e.target.dataset.a ?? 'mover');
    });
    return camada;
  }

  // ---------- por cima da prévia: zonas seguras do Reels/TikTok e o selo PROXY ----------
  // Fica no painel, fora da composição: nunca entra no render. Medidas em fração do quadro 9:16 (1080x1920):
  // topo 250 px (barra do app), rodapé 340 px (perfil, legenda do post e música), faixa direita de 150 px
  // dos 45% para baixo (curtir, comentar, compartilhar). shortcut: valores médios de Reels e TikTok; se um app mudar a interface, ajuste aqui.
  const ZONAS = { topo: 250 / 1920, base: 340 / 1920, direita: 150 / 1080, direitaDe: 0.45 };
  let zonasLigadas = localStorage.getItem('movai.zonas') === '1';

  function elSobre() {
    let el = qs('#previa-sobre');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'previa-sobre';
    el.innerHTML = `<div class="ps-zonas">
        <div class="ps-z ps-topo"><span>Barra do app</span></div>
        <div class="ps-z ps-direita"><span>Botões</span></div>
        <div class="ps-z ps-base"><span>Perfil e legenda do post</span></div>
      </div><div class="ps-proxy" title="A prévia deste trecho usa a cópia leve do vídeo. A exportação usa sempre o original.">PROXY</div>`;
    qs('#previa-host').parentElement.append(el);
    new ResizeObserver(() => posicionarSobre()).observe(qs('#previa-host'));
    return el;
  }

  function posicionarSobre() {
    const el = elSobre();
    const host = qs('#previa-host');
    const raiz = host.querySelector('[data-comp-raiz]');
    const vertical = s.t && s.t.altura > s.t.largura;
    qs('#tl-zonas')?.classList.toggle('ativo', zonasLigadas);
    if (!raiz || host.hidden || !s.t) {
      el.hidden = true;
      return;
    }
    const r = raiz.getBoundingClientRect();
    const p = host.parentElement.getBoundingClientRect();
    el.hidden = false;
    Object.assign(el.style, { left: r.left - p.left + 'px', top: r.top - p.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const z = el.querySelector('.ps-zonas');
    z.hidden = !(zonasLigadas && vertical);
    z.style.setProperty('--topo', ZONAS.topo * 100 + '%');
    z.style.setProperty('--base', ZONAS.base * 100 + '%');
    z.style.setProperty('--direita', ZONAS.direita * 100 + '%');
    z.style.setProperty('--direita-de', ZONAS.direitaDe * 100 + '%');
    atualizarSeloProxy();
  }

  // PROXY quando algum vídeo visível no cursor está tocando pela cópia leve.
  function atualizarSeloProxy() {
    const selo = qs('#previa-sobre .ps-proxy');
    if (!selo || !s.t) return;
    const usa = s.t.trilhas.some((tr) => !ehAudio(tr) && !tr.oculta && tr.itens.some((i) =>
      i.tipo === 'video' && !i.desativado && s.proxies?.[i.arquivo] && s.tempo >= i.inicio && s.tempo < i.inicio + i.duracao));
    if (selo.hidden === !usa) return;
    selo.hidden = !usa;
  }

  function alternarZonas() {
    zonasLigadas = !zonasLigadas;
    localStorage.setItem('movai.zonas', zonasLigadas ? '1' : '0');
    if (zonasLigadas && s.t && s.t.altura <= s.t.largura) avisar('As zonas seguras são do formato 9:16; neste formato elas não aparecem.');
    posicionarSobre();
  }

  function desenharCaixa() {
    posicionarSobre();
    const camada = elCaixa();
    const host = qs('#previa-host');
    const item = s.selecao.size === 1 ? itemSel() : null;
    const tr = item && trilhaDe(item.id);
    const pode = item && tr && !host.hidden && host.offsetParent && s.previa && !s.tocando && visivelAgora(item, tr);
    const c = pode && caixaNaTela(item);
    if (!c) {
      camada.hidden = true;
      return;
    }
    camada.hidden = false;
    // A camada cobre só a área do player: a caixa some onde sai dele.
    const h = host.getBoundingClientRect();
    Object.assign(camada.style, { left: h.left + 'px', top: h.top + 'px', width: h.width + 'px', height: h.height + 'px' });
    const caixa = camada.querySelector('.tt-caixa');
    Object.assign(caixa.style, {
      left: c.cx - h.left - c.w / 2 + 'px',
      top: c.cy - h.top - c.h / 2 + 'px',
      width: c.w + 'px',
      height: c.h + 'px',
      transform: `rotate(${c.ang}deg)`,
    });
    caixa.classList.toggle('travada', !!s.bloqueada);
    const gv = camada.querySelector('.tt-guia-v');
    const gh = camada.querySelector('.tt-guia-h');
    gv.hidden = !arrasteCaixa?.grudouX;
    gh.hidden = !arrasteCaixa?.grudouY;
    gv.style.left = c.quadro.left + c.quadro.width / 2 - h.left + 'px';
    gh.style.top = c.quadro.top + c.quadro.height / 2 - h.top + 'px';
  }

  // Clique na prévia: seleciona o clipe de cima que estiver no ponto e já começa a mover.
  function aoClicarPrevia(e) {
    if (e.button !== 0 || !s.t || s.tocando || !s.previa) return;
    for (const tr of [...s.t.trilhas].reverse()) {
      if (ehAudio(tr)) continue;
      for (const item of tr.itens) {
        if (!visivelAgora(item, tr)) continue;
        const c = caixaNaTela(item);
        if (!c || !dentroDaCaixa(c, e.clientX, e.clientY)) continue;
        // Efeito que cobre o quadro inteiro (papel, light leak) não rouba o clique dos clipes de baixo.
        if (item.tipo === 'bloco' && c.w >= c.quadro.width * 0.98 && c.h >= c.quadro.height * 0.98) continue;
        e.preventDefault();
        e.stopPropagation();
        if (!s.selecao.has(item.id) || s.selecao.size > 1) selecionar(item.id);
        marcarArea('player');
        comecarArrasteCaixa(e, item, 'mover');
        return;
      }
    }
  }

  function comecarArrasteCaixa(e, item, acao) {
    if (s.bloqueada) return;
    const c = caixaNaTela(item);
    if (!c) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const ini = { x: valorAtual(item, 'x', 0), y: valorAtual(item, 'y', 0), escala: valorAtual(item, 'escala', 1), rotacao: valorAtual(item, 'rotacao', 0) };
    const dist0 = Math.hypot(x0 - c.cx, y0 - c.cy) || 1;
    const ang0 = Math.atan2(y0 - c.cy, x0 - c.cx);
    arrasteCaixa = { acao };
    s.alterandoCampo = false;
    document.body.classList.add('transformando');
    let quadro = 0;
    let ultimo = e;
    const aplicar = () => {
      quadro = 0;
      const ev = ultimo;
      if (acao === 'mover') {
        let nx = ini.x + (ev.clientX - x0) / c.k;
        let ny = ini.y + (ev.clientY - y0) / c.k;
        if (ev.shiftKey) Math.abs(ev.clientX - x0) > Math.abs(ev.clientY - y0) ? (ny = ini.y) : (nx = ini.x);
        // Gruda no centro a menos de 8 px da tela (Ctrl solta).
        const perto = 8 / c.k;
        arrasteCaixa.grudouX = !ev.ctrlKey && Math.abs(nx) < perto;
        arrasteCaixa.grudouY = !ev.ctrlKey && Math.abs(ny) < perto;
        if (arrasteCaixa.grudouX) nx = 0;
        if (arrasteCaixa.grudouY) ny = 0;
        aoEditarCampo(item, 'x', Math.round(nx));
        aoEditarCampo(item, 'y', Math.round(ny));
      } else if (acao === 'gira') {
        let ang = ini.rotacao + ((Math.atan2(ev.clientY - c.cy, ev.clientX - c.cx) - ang0) * 180) / Math.PI;
        if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
        aoEditarCampo(item, 'rotacao', Math.round(ang * 10) / 10);
      } else {
        const f = Math.hypot(ev.clientX - c.cx, ev.clientY - c.cy) / dist0;
        aoEditarCampo(item, 'escala', Math.max(0.01, Math.round(ini.escala * f * 1000) / 1000));
      }
      desenharCaixa();
    };
    const mover = (ev) => {
      ultimo = ev;
      if (!quadro) quadro = requestAnimationFrame(aplicar);
    };
    const soltar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      if (quadro) cancelAnimationFrame(quadro);
      document.body.classList.remove('transformando');
      arrasteCaixa = null;
      s.alterandoCampo = false;
      desenharInspetor();
      agendarCaixa();
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
  }

  function desmontarPrevia() {
    s.previa?.desmontar();
    s.previa = null;
    s.previaAntiga?.desmontar();
    s.previaAntiga = null;
  }

  // O cursor anda na hora; o player busca no máximo uma vez por quadro, sempre a posição mais recente.
  let buscaAgendada = false;
  function irPara(seg) {
    s.tempo = Math.max(0, Math.min(seg, duracaoTotal()));
    verPrevia();
    desenharCursor();
    if (buscaAgendada) return;
    buscaAgendada = true;
    requestAnimationFrame(() => {
      buscaAgendada = false;
      if (s.t) s.previa?.ref.current?.irPara(Math.round(s.tempo * fps()));
    });
  }

  // O player mostra a prévia ao vivo ou o arquivo renderizado.
  function verPrevia() {
    if (!qs('#previa-host').hidden && qs('#player').hidden && qs('#player-vazio').hidden) return;
    qs('#previa-host').hidden = false;
    qs('#player').hidden = true;
    qs('#player').pause();
    qs('#player-vazio').hidden = true;
    marcarModoPlayer('previa');
  }

  function verRender() {
    qs('#previa-host').hidden = true;
    qs('#player').hidden = false;
    s.previa?.ref.current?.pausar();
    marcarModoPlayer('render');
  }

  function marcarModoPlayer(modo) {
    qs('#seg-player').querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.v === modo));
  }

  // ---------- desenho ----------

  function desenhar() {
    if (!s.t) return;
    desenharAbasAninhadas();
    normalizarSelecao();
    const larguraConteudo = LARGURA_CAB + duracaoTotal() * s.pps + 400;
    const conteudo = qs('#tl-conteudo');
    conteudo.style.width = larguraConteudo + 'px';
    desenharRegua();
    const canto = qs('#tl-regua-linha .tl-canto');
    if (canto && !canto.children.length) {
      for (const [tipo, rotulo, dica] of [['video', '+V', 'Nova faixa de vídeo'], ['audio', '+A', 'Nova faixa de áudio']]) {
        const b = document.createElement('button');
        b.className = 'tl-nova-faixa';
        b.textContent = rotulo;
        b.title = dica;
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.onclick = () => alterar(() => novaFaixa(tipo, { acimaDeTudo: true }));
        canto.append(b);
      }
    }
    canto?.querySelectorAll('button').forEach((b) => (b.disabled = s.bloqueada));
    const box = qs('#tl-trilhas');
    obsMiniaturas.disconnect();
    box.innerHTML = '';
    for (const trilha of ordemNaTela()) box.append(desenharTrilha(trilha));
    pintarTirasVisiveis(box);
    desenharCursor();
    desenharInspetor();
    qs('#tl-desfazer').disabled = !s.desfazer.length || s.bloqueada;
    qs('#tl-refazer').disabled = !s.refazer.length || s.bloqueada;
    qs('#tl-excluir').disabled = !s.sel || s.bloqueada;
    qs('#tl-fc-abrir').disabled = s.bloqueada;
    qs('#tl-fc-trazer').disabled = s.bloqueada;
    qs('#tl').classList.toggle('bloqueada', s.bloqueada);
    qs('#tl-ima').classList.toggle('ativo', s.ima);
    qs('#tl-total').textContent = formatarTempo(duracaoTotal());
    desenharFormato();
  }

  function desenharRegua() {
    const regua = qs('#tl-regua');
    regua.innerHTML = '';
    const passos = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const passo = passos.find((p) => p * s.pps >= 70) ?? 600;
    const fim = duracaoTotal() + 400 / s.pps;
    for (let t = 0; t <= fim; t += passo) {
      const m = document.createElement('span');
      m.className = 'tl-marca';
      m.style.left = t * s.pps + 'px';
      const min = Math.floor(t / 60);
      m.textContent = `${min}:${String(Math.floor(t % 60)).padStart(2, '0')}${passo < 1 && t % 1 ? '.5' : ''}`;
      regua.append(m);
    }
    // Marcadores (M), como no Premiere: clique vai até ele, botão direito apaga.
    for (const mk of s.t.marcadores ?? []) {
      const el = document.createElement('span');
      el.className = 'tl-marcador';
      el.style.left = mk.tempo * s.pps + 'px';
      el.title = `Marcador em ${formatarTempo(mk.tempo)} — clique para ir, botão direito para apagar`;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        irPara(mk.tempo);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        alterar(() => {
          s.t.marcadores = s.t.marcadores.filter((x) => x.id !== mk.id);
          if (!s.t.marcadores.length) delete s.t.marcadores;
        });
      });
      regua.append(el);
    }
  }

  // Itens sobrepostos na mesma trilha vão para faixas diferentes, para um não esconder o outro.
  function distribuirFaixas(itens) {
    const fins = [];
    const faixas = new Map();
    for (const i of [...itens].sort((a, b) => a.inicio - b.inicio)) {
      let f = fins.findIndex((fim) => fim <= i.inicio + 0.001);
      if (f < 0) f = fins.length;
      fins[f] = i.inicio + i.duracao;
      faixas.set(i.id, f);
    }
    return { faixas, total: Math.max(1, fins.length) };
  }

  // Liga ou desliga uma chave da faixa (bloqueada, oculta, muda, solo, semAlvo); com Shift, em todas do mesmo tipo.
  function alternarFaixas(trilha, prop, todas) {
    const novo = !trilha[prop];
    const alvos = todas ? s.t.trilhas.filter((tr) => ehAudio(tr) === ehAudio(trilha)) : [trilha];
    alterar(() => {
      for (const tr of alvos) {
        if (novo) tr[prop] = true;
        else delete tr[prop];
      }
    });
  }

  function renomearFaixa(trilha, el) {
    if (s.bloqueada) return;
    const campo = document.createElement('input');
    campo.className = 'tl-nome-campo';
    campo.value = el.textContent;
    el.replaceWith(campo);
    campo.focus();
    campo.select();
    let feito = false;
    const sair = (gravar) => {
      if (feito) return;
      feito = true;
      const v = campo.value.trim();
      if (gravar && v !== el.textContent) alterar(() => (v ? (trilha.nome = v) : delete trilha.nome));
      else desenhar();
    };
    campo.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') sair(true);
      if (e.key === 'Escape') sair(false);
    });
    campo.addEventListener('blur', () => sair(true));
  }

  const travado = (i) => !!trilhaDe(i.id)?.bloqueada;

  function desenharTrilha(trilha) {
    const { faixas, total } = distribuirFaixas(trilha.itens);
    const alturaFaixa = alturaDe(trilha);
    const linha = document.createElement('div');
    linha.className = `tl-linha tipo-${ehAudio(trilha) ? 'audio' : 'video'}` + (trilha.bloqueada ? ' travada' : '');
    linha.style.height = alturaFaixa * total + 'px';

    // Como o cabeçalho de faixa do Premiere: destino (V1/A1), bloquear, saída (olho) no vídeo, M (mudo) e S (solo)
    // no áudio, e o nome. Shift+clique num botão vale para todas as faixas do mesmo tipo.
    const cab = document.createElement('div');
    cab.className = 'tl-cab';
    const audio = ehAudio(trilha);
    const tipoNome = audio ? 'áudio' : 'vídeo';
    const codigo = document.createElement('button');
    codigo.className = 'tl-codigo' + (audio ? ' audio' : '') + (trilha.semAlvo ? ' sem-alvo' : '');
    codigo.textContent = codigoDe(trilha);
    codigo.title = `Faixa de destino: colar e as setas ↑ ↓ (pontos de edição) usam as faixas marcadas.\nShift+clique: todas as faixas de ${tipoNome}.`;
    codigo.onclick = (e) => alternarFaixas(trilha, 'semAlvo', e.shiftKey);
    const chave = (prop, ligado, desligado, dica) => {
      const b = document.createElement('button');
      b.className = 'tl-chave' + (trilha[prop] ? ' ligada' : '') + ` chave-${prop}`;
      b.textContent = trilha[prop] ? ligado : desligado;
      b.title = `${dica}\nShift+clique: todas as faixas de ${tipoNome}.`;
      b.onclick = (e) => alternarFaixas(trilha, prop, e.shiftKey);
      return b;
    };
    const nome = document.createElement('span');
    nome.className = 'tl-nome';
    nome.textContent = trilha.nome ?? (audio ? 'Áudio ' : 'Vídeo ') + codigo.textContent.slice(1);
    nome.title = `${nome.textContent} (clique duplo para renomear)`;
    nome.addEventListener('dblclick', () => renomearFaixa(trilha, nome));
    const chaves = audio
      ? [chave('bloqueada', '🔒', '🔓', 'Bloquear a faixa: os clipes dela não são selecionados nem editados'), chave('muda', 'M', 'M', 'Silenciar a faixa (M)'), chave('solo', 'S', 'S', 'Solo: só as faixas em solo tocam (S)')]
      : [chave('bloqueada', '🔒', '🔓', 'Bloquear a faixa: os clipes dela não são selecionados nem editados'), chave('oculta', '⊘', '👁', 'Mostrar ou esconder a faixa na prévia e no render')];
    cab.append(codigo, ...chaves, nome);
    cab.addEventListener('contextmenu', (e) => menuDoCabecalho(e, trilha));
    // A borda de baixo do cabeçalho muda a altura da faixa; clique duplo volta ao tamanho padrão.
    const borda = document.createElement('div');
    borda.className = 'tl-redim';
    borda.title = 'Arraste para mudar a altura da faixa (clique duplo volta ao padrão)';
    borda.addEventListener('dblclick', () => {
      delete trilha.altura;
      salvarDepois();
      desenhar();
    });
    borda.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const y0 = e.clientY;
      const a0 = alturaDe(trilha);
      let nova = a0;
      document.body.classList.add('redimensionando-v');
      const mover = (ev) => {
        nova = Math.round(Math.max(ALTURA_MIN, Math.min(ALTURA_MAX, a0 + ev.clientY - y0)));
        linha.style.height = nova + 'px';
        linha.querySelectorAll('.tl-item').forEach((el) => (el.style.height = nova - 4 + 'px'));
      };
      const soltar = () => {
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
        document.body.classList.remove('redimensionando-v');
        if (nova === a0) return;
        trilha.altura = nova;
        salvarDepois();
        desenhar();
      };
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
    });
    cab.append(borda);
    // Faixa vazia pode sair, desde que fique pelo menos uma de cada tipo.
    if (!trilha.itens.length && s.t.trilhas.filter((x) => ehAudio(x) === audio).length > 1) {
      const tirar = document.createElement('button');
      tirar.className = 'tl-tirar-faixa';
      tirar.textContent = '×';
      tirar.title = 'Remover esta faixa vazia';
      tirar.onclick = () => alterar(() => s.t.trilhas.splice(s.t.trilhas.indexOf(trilha), 1));
      cab.append(tirar);
    }

    const pista = document.createElement('div');
    pista.className = 'tl-pista';
    pista.dataset.trilha = trilha.id;
    pista.addEventListener('pointerdown', (e) => {
      if (e.target !== pista || e.button !== 0) return;
      iniciarMarquee(e);
    });
    pista.addEventListener('contextmenu', (e) => {
      if (e.target === pista) menuDaFaixa(e, trilha);
    });
    for (const item of trilha.itens) {
      const el = desenharItem(item, trilha);
      el.style.top = faixas.get(item.id) * alturaFaixa + 2 + 'px';
      el.style.height = alturaFaixa - 4 + 'px';
      pista.append(el);
    }
    for (const x of trilha.transicoes ?? []) {
      const b = trilha.itens.find((i) => i.id === x.para);
      const a = trilha.itens.find((i) => i.id === x.de);
      if (!a && !b) continue;
      const antes = x.alinhamento === 'inicio' ? 0 : x.alinhamento === 'fim' ? x.duracao : x.duracao / 2;
      const marca = document.createElement('div');
      marca.className = 'tl-trans';
      marca.title = TRANSICOES.find(([id]) => id === x.tipo)?.[1] ?? `${x.tipo} (Filmcraft)`;
      marca.style.left = ((b ? b.inicio : a.inicio + a.duracao) - antes) * s.pps + 'px';
      marca.style.width = Math.max(4, x.duracao * s.pps) + 'px';
      pista.append(marca);
    }
    linha.append(cab, pista);
    // Apagada na tela: vídeo escondido, áudio mudo ou fora do solo (outra faixa de áudio está em solo).
    const algumSolo = s.t.trilhas.some((tr) => ehAudio(tr) && tr.solo);
    const desligada = audio ? trilha.muda || (algumSolo && !trilha.solo) : trilha.oculta;
    linha.classList.toggle('desligada', !!desligada);
    return linha;
  }

  function rotuloItem(item) {
    if (item.tipo === 'bloco') return `✦ ${item.componente}`;
    if (item.tipo === 'ajuste') return '◐ Camada de ajuste';
    if (item.tipo === 'aninhada') return `⧉ ${item.nome ?? 'Sequência aninhada'}`;
    if (item.texto != null) return item.texto;
    return item.arquivo ?? item.tipo;
  }

  function posicionar(el, item) {
    el.style.left = item.inicio * s.pps + 'px';
    el.style.width = Math.max(2, item.duracao * s.pps) + 'px';
  }

  function desenharItem(item, trilha) {
    const el = document.createElement('div');
    el.className = `tl-item item-${item.tipo}` + (s.selecao.has(item.id) ? ' selecionado' : '') + (item.desativado ? ' desativado' : '') + (item.arquivo && s.midia[item.arquivo]?.offline ? ' offline' : '');
    el.dataset.id = item.id;
    posicionar(el, item);
    desenharMidia(el, item, alturaDe(trilha));
    const rotulo = document.createElement('span');
    rotulo.className = 'tl-rotulo';
    rotulo.textContent = rotuloItem(item);
    const esq = document.createElement('div');
    esq.className = 'tl-alca esq';
    const dir = document.createElement('div');
    dir.className = 'tl-alca dir';
    el.append(rotulo, esq, dir);
    for (const t of temposKeyframe(item)) el.append(desenharMarcaKf(item, t));
    if (item.tipo === 'audio') el.append(linhaDeVolume(item, alturaDe(trilha)));
    el.addEventListener('pointerdown', (e) => iniciarArraste(e, item, trilha, e.target === esq ? 'esq' : e.target === dir ? 'dir' : 'mover'));
    if (item.tipo === 'aninhada') {
      el.addEventListener('dblclick', () => abrirAninhada(item));
      el.title = 'Clique duplo para abrir e editar dentro';
    }
    el.addEventListener('contextmenu', (e) => menuDoItem(e, item));
    return el;
  }

  // Miniaturas do vídeo e forma de onda do áudio, alinhadas ao trecho do arquivo que o item usa.
  function desenharMidia(el, item, altura) {
    const m = s.midia[item.arquivo];
    if (!m) return;
    const vel = item.velocidade ?? 1;
    const corte = item.corteInicio ?? 0;
    if (m.onda && item.tipo === 'audio') {
      const fundo = document.createElement('div');
      fundo.className = 'tl-onda';
      fundo.style.backgroundImage = `url("${urlArquivo(m.onda)}")`;
      fundo.style.backgroundSize = `${(m.duracao / vel) * s.pps}px 100%`;
      fundo.style.backgroundPosition = `${(-corte / vel) * s.pps}px 0`;
      // A força do traço mostra o volume do item.
      fundo.style.opacity = Math.max(0.25, Math.min(1, item.volume ?? 1));
      el.append(fundo);
    } else if (m.tira && item.tipo !== 'audio') {
      const larguraMini = (m.larguraQuadro / m.altura) * altura;
      const larguraItem = item.duracao * s.pps;
      const tira = document.createElement('div');
      tira.className = 'tl-tira';
      el.append(tira);
      // Só cria os quadros quando o clipe chega perto da área visível: com zoom alto seriam milhares de elementos.
      el.pintarTira = () => {
        const imagem = urlArquivo(m.tira);
        const quadros = document.createDocumentFragment();
        for (let x = 0; x < larguraItem && x < 6000; x += larguraMini) {
          const seg = corte + (x / s.pps) * vel;
          const quadro = Math.min(m.quadros - 1, Math.floor(seg / m.passo));
          const mini = document.createElement('div');
          mini.style.cssText = `width:${larguraMini}px;background-image:url("${imagem}");background-size:${m.quadros * larguraMini}px 100%;background-position:${-quadro * larguraMini}px 0`;
          quadros.append(mini);
        }
        tira.append(quadros);
      };
      obsMiniaturas.observe(el);
    }
  }

  const obsMiniaturas = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        obsMiniaturas.unobserve(e.target);
        e.target.pintarTira?.();
      }
    },
    { root: qs('#tl-corpo'), rootMargin: '0px 600px' },
  );

  // A miniatura de um arquivo ficou pronta: entra nos clipes dele e no cartão, sem redesenhar a timeline.
  // Redesenhar a cada arquivo também soltaria um clipe que o usuário estivesse arrastando.
  // As miniaturas que já estão à vista são pintadas na hora: o observador só avisa depois de a tela ser pintada, e a
  // cada redesenho (troca de timeline, por exemplo) a trilha piscava vazia.
  function pintarTirasVisiveis(box) {
    const area = qs('#tl-corpo').getBoundingClientRect();
    const visiveis = [...box.querySelectorAll('.tl-item')].filter((el) => {
      if (!el.pintarTira) return false;
      const r = el.getBoundingClientRect();
      return r.width && r.right > area.left - 600 && r.left < area.right + 600 && r.bottom > area.top && r.top < area.bottom;
    });
    for (const el of visiveis) {
      obsMiniaturas.unobserve(el);
      el.pintarTira();
    }
  }

  function pintarMidia(arquivo) {
    for (const tr of s.t.trilhas) {
      for (const item of tr.itens) {
        if (item.arquivo !== arquivo) continue;
        const el = qs(`.tl-item[data-id="${CSS.escape(item.id)}"]`);
        if (!el || el.querySelector('.tl-tira, .tl-onda')) continue;
        desenharMidia(el, item, alturaDe(tr));
        const nova = el.querySelector('.tl-tira, .tl-onda');
        if (nova) el.prepend(nova);
      }
    }
    const mini = qs(`#materiais .material[data-arquivo="${CSS.escape(arquivo)}"] .material-mini`);
    const m = materialDe(arquivo);
    if (mini && m) pintarMini(mini, m);
  }

  // ---------- keyframes ----------
  // { t (segundos desde o início do item), v, curva }. Mesma conta da composição em TimelineVideo.tsx.

  // Os keyframes já ficam em ordem: só copia e ordena quando não estão (antes ordenava a cada leitura).
  const emOrdem = (k) => (k.every((x, n) => !n || k[n - 1].t <= x.t) ? k : [...k].sort((a, b) => a.t - b.t));

  function bezierY(x1, y1, x2, y2, x) {
    let lo = 0;
    let hi = 1;
    let p = x;
    for (let n = 0; n < 40; n++) {
      p = (lo + hi) / 2;
      const bx = 3 * (1 - p) * (1 - p) * p * x1 + 3 * (1 - p) * p * p * x2 + p * p * p;
      if (bx < x) lo = p;
      else hi = p;
    }
    return 3 * (1 - p) * (1 - p) * p * y1 + 3 * (1 - p) * p * p * y2 + p * p * p;
  }

  function valorEm(kfs, t) {
    const k = emOrdem(kfs);
    if (t <= k[0].t) return k[0].v;
    if (t >= k.at(-1).t) return k.at(-1).v;
    const i = k.findIndex((x) => x.t > t);
    const [a, b] = [k[i - 1], k[i]];
    if (a.curva === 'hold') return a.v;
    const sai = a.curva === 'bezier' || a.curva === 'easeOut';
    const chega = b.curva === 'bezier' || b.curva === 'easeIn' || a.curva === 'bezier';
    const u = (t - a.t) / (b.t - a.t);
    return a.v + (b.v - a.v) * (sai || chega ? bezierY(1 / 3, sai ? 0 : 1 / 3, 2 / 3, chega ? 1 : 2 / 3, u) : u);
  }

  const tempoNoItem = (item) => noQuadro(Math.max(0, Math.min(item.duracao, s.tempo - item.inicio)));
  const naMesmaHora = (a, b) => Math.abs(a - b) < 1 / (2 * fps());
  const temposKeyframe = (item) => [...new Set(Object.values(item.keyframes ?? {}).flat().map((k) => k.t))];

  function limparKeyframes(item) {
    for (const [p, kfs] of Object.entries(item.keyframes ?? {})) if (!kfs.length) delete item.keyframes[p];
    if (item.keyframes && !Object.keys(item.keyframes).length) delete item.keyframes;
  }

  // Aparar o começo tira tempo de antes dos keyframes: eles ficam presos ao mesmo ponto do arquivo.
  function deslocarKeyframes(item, delta) {
    for (const kfs of Object.values(item.keyframes ?? {})) for (const k of kfs) k.t = arredondar(Math.max(0, k.t + delta));
  }

  function dividirKeyframes(item, novo, offset) {
    if (!item.keyframes) return;
    const original = clonar(item.keyframes);
    item.keyframes = {};
    novo.keyframes = {};
    for (const [p, kfs] of Object.entries(original)) {
      const corte = { t: arredondar(offset), v: valorEm(kfs, offset), curva: 'linear' };
      item.keyframes[p] = [...kfs.filter((k) => k.t < offset), corte];
      novo.keyframes[p] = [{ ...corte, t: 0 }, ...kfs.filter((k) => k.t > offset).map((k) => ({ ...k, t: arredondar(k.t - offset) }))];
    }
  }

  // ---------- linha de volume no clipe de áudio, como a do Premiere ----------
  // Arrastar a linha muda o volume (sem keyframes) ou move o trecho entre dois keyframes; Ctrl+clique cria keyframe;
  // arrastar a bolinha move o keyframe; Alt+clique nela apaga. Um arraste é um Ctrl+Z.
  const VOL_MARGEM = 4;
  function linhaDeVolume(item, altura) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.classList.add('tl-volume');
    const w = Math.max(2, item.duracao * s.pps);
    const h = altura;
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    const yDe = (v) => VOL_MARGEM + (1 - Math.max(0, Math.min(1, v))) * (h - 2 * VOL_MARGEM);
    const vDe = (y) => Math.max(0, Math.min(1, 1 - (y - VOL_MARGEM) / (h - 2 * VOL_MARGEM)));
    const kfs = () => item.keyframes?.volume ?? [];
    const pontos = () => {
      const k = [...kfs()].sort((a, b) => a.t - b.t);
      if (!k.length) return [[0, item.volume ?? 1], [item.duracao, item.volume ?? 1]];
      return [[0, k[0].v], ...k.map((x) => [x.t, x.v]), [item.duracao, k.at(-1).v]];
    };
    const desenharSvg = () => {
      svg.replaceChildren();
      const pts = pontos().map(([t, v]) => `${t * s.pps},${yDe(v)}`).join(' ');
      for (const cls of ['tl-volume-pega', 'tl-volume-linha']) {
        const l = document.createElementNS(NS, 'polyline');
        l.setAttribute('points', pts);
        l.setAttribute('class', cls);
        svg.append(l);
      }
      kfs().forEach((k, n) => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', k.t * s.pps);
        c.setAttribute('cy', yDe(k.v));
        c.setAttribute('r', 3.5);
        c.setAttribute('class', 'tl-volume-kf');
        c.dataset.n = n;
        svg.append(c);
      });
      svg.querySelector('.tl-volume-pega')?.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: `Volume ${Math.round((item.volume ?? 1) * 100)} %. Arraste para mudar; Ctrl+clique cria keyframe.` }));
    };
    desenharSvg();
    svg.addEventListener('pointerdown', (e) => {
      const alvo = e.target;
      if (e.button !== 0 || !(alvo.classList.contains('tl-volume-pega') || alvo.classList.contains('tl-volume-kf'))) return;
      e.stopPropagation();
      e.preventDefault();
      selecionar(item.id);
      if (s.bloqueada) return;
      const r = svg.getBoundingClientRect();
      const tEm = (x) => Math.max(0, Math.min(item.duracao, (x - r.left) / s.pps));
      const antes = foto();
      let lista = kfs();
      let mover;
      if (alvo.classList.contains('tl-volume-kf')) {
        const k = lista[Number(alvo.dataset.n)];
        if (e.altKey) {
          item.keyframes.volume = lista.filter((x) => x !== k);
          if (!item.keyframes.volume.length) {
            item.volume = k.v;
            delete item.keyframes.volume;
          }
          empilharDesfazer(antes);
          return aposAlterar();
        }
        mover = (ev) => {
          k.t = arredondar(tEm(ev.clientX));
          k.v = Math.round(vDe(ev.clientY - r.top) * 1000) / 1000;
        };
      } else if (e.ctrlKey) {
        const t = arredondar(tEm(e.clientX));
        const v = Math.round(vDe(e.clientY - r.top) * 1000) / 1000;
        item.keyframes ??= {};
        // O primeiro keyframe nasce com o volume que o clipe já tinha: a linha não pula.
        if (!lista.length) item.volume ??= 1;
        item.keyframes.volume = [...lista, { t, v, curva: 'linear' }].sort((a, b) => a.t - b.t);
        empilharDesfazer(antes);
        return aposAlterar();
      } else if (!lista.length) {
        const v0 = item.volume ?? 1;
        const y0 = e.clientY;
        mover = (ev) => {
          item.volume = Math.round(Math.max(0, Math.min(1, v0 + (y0 - ev.clientY) / (h - 2 * VOL_MARGEM))) * 1000) / 1000;
        };
      } else {
        // Entre dois keyframes: o trecho sobe e desce inteiro.
        const t = tEm(e.clientX);
        const ord = [...lista].sort((a, b) => a.t - b.t);
        const par = [ord.filter((k) => k.t <= t).at(-1), ord.find((k) => k.t > t)].filter(Boolean);
        const v0 = par.map((k) => k.v);
        const y0 = e.clientY;
        mover = (ev) => {
          const d = (y0 - ev.clientY) / (h - 2 * VOL_MARGEM);
          par.forEach((k, n) => (k.v = Math.round(Math.max(0, Math.min(1, v0[n] + d)) * 1000) / 1000));
        };
      }
      svg.setPointerCapture(e.pointerId);
      const dica = qs('#tl-aviso');
      const aoMover = (ev) => {
        mover(ev);
        desenharSvg();
        const v = item.keyframes?.volume?.length ? null : item.volume;
        dica.textContent = v != null ? `Volume ${Math.round(v * 100)} %` : 'Volume animado';
      };
      const soltar = () => {
        svg.removeEventListener('pointermove', aoMover);
        svg.removeEventListener('pointerup', soltar);
        if (foto() === antes) return;
        empilharDesfazer(antes);
        aposAlterar();
      };
      svg.addEventListener('pointermove', aoMover);
      svg.addEventListener('pointerup', soltar);
    });
    return svg;
  }

  function desenharMarcaKf(item, t) {
    const m = document.createElement('div');
    m.className = 'tl-kf';
    m.style.left = t * s.pps + 'px';
    m.title = 'Keyframe. Arraste para mover.';
    m.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      selecionar(item.id);
      irPara(item.inicio + t);
      if (s.bloqueada) return;
      m.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const antes = foto();
      const donos = Object.values(item.keyframes).flat().filter((k) => k.t === t);
      let atual = t;
      const mover = (ev) => {
        atual = noQuadro(Math.max(0, Math.min(item.duracao, t + (ev.clientX - x0) / s.pps)));
        for (const k of donos) k.t = atual;
        m.style.left = atual * s.pps + 'px';
      };
      const soltar = () => {
        m.removeEventListener('pointermove', mover);
        m.removeEventListener('pointerup', soltar);
        if (atual === t) return;
        empilharDesfazer(antes);
        aposAlterar();
      };
      m.addEventListener('pointermove', mover);
      m.addEventListener('pointerup', soltar);
    });
    return m;
  }

  // O inspetor mostra o valor no cursor enquanto o parâmetro é animado.
  function atualizarCamposKf() {
    for (const c of s.camposKf) {
      const kfs = c.item.keyframes?.[c.caminho];
      const t = tempoNoItem(c.item);
      if (kfs?.length && document.activeElement !== c.entrada) {
        if (c.entrada._definir) c.entrada._definir(valorEm(kfs, t));
        else c.entrada.value = arredondar(valorEm(kfs, t));
      }
      const aqui = kfs?.find((k) => naMesmaHora(k.t, t));
      if (c.crono) {
        const animado = c.caminhos.some((p) => c.item.keyframes?.[p]?.length);
        c.crono.classList.toggle('ativo', animado);
        c.box.hidden = !animado;
      }
      c.diamante.classList.toggle('ativo', !!kfs?.length);
      c.diamante.classList.toggle('no-ponto', !!aqui);
      c.curva.hidden = !aqui;
      if (aqui) c.curva.value = aqui.curva ?? 'linear';
    }
  }

  function controlesKf(item, caminho, entrada, valorFixo) {
    const box = document.createElement('span');
    box.className = 'kf-controles';
    const botao = (rotulo, titulo, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = rotulo;
      b.title = titulo;
      b.onclick = (e) => {
        e.preventDefault();
        fn();
      };
      return b;
    };
    const ir = (dir) => {
      const kfs = item.keyframes?.[caminho];
      if (!kfs?.length) return;
      const t = s.tempo - item.inicio;
      const ordem = [...kfs].sort((a, b) => a.t - b.t);
      const alvo = dir < 0 ? ordem.filter((k) => k.t < t - 0.001).at(-1) : ordem.find((k) => k.t > t + 0.001);
      if (alvo) irPara(item.inicio + alvo.t);
    };
    const diamante = botao('◆', 'Criar ou tirar keyframe no cursor', () => {
      alterar(() => {
        const t = tempoNoItem(item);
        item.keyframes ??= {};
        const kfs = (item.keyframes[caminho] ??= []);
        const i = kfs.findIndex((k) => naMesmaHora(k.t, t));
        if (i >= 0) kfs.splice(i, 1);
        else kfs.push({ t, v: kfs.length ? valorEm(kfs, t) : valorFixo(), curva: 'linear' });
        kfs.sort((a, b) => a.t - b.t);
        limparKeyframes(item);
      });
    });
    const curva = document.createElement('select');
    curva.className = 'kf-curva';
    curva.title = 'Curva do trecho que sai deste keyframe';
    for (const [id, nome] of CURVAS) {
      const op = document.createElement('option');
      op.value = id;
      op.textContent = nome;
      curva.append(op);
    }
    curva.onchange = () => {
      alterar(() => {
        const k = item.keyframes?.[caminho]?.find((x) => naMesmaHora(x.t, tempoNoItem(item)));
        if (k) k.curva = curva.value;
      });
    };
    box.append(botao('◀', 'Keyframe anterior', () => ir(-1)), diamante, botao('▶', 'Próximo keyframe', () => ir(1)), curva);
    s.camposKf.push({ item, caminho, entrada, diamante, curva });
    return box;
  }

  // Roda a cada quadro tocando. transform move o cursor sem recalcular o layout da timeline inteira.
  const cursorEl = qs('#tl-cursor');
  const tempoEl = qs('#tl-tempo');
  function desenharCursor() {
    if (!s.t) return;
    cursorEl.style.transform = `translateX(${LARGURA_CAB + s.tempo * s.pps}px)`;
    atualizarCamposKf();
    const texto = formatarTempo(s.tempo);
    if (tempoEl.textContent !== texto) tempoEl.textContent = texto;
    agendarCaixa();
    manterCursorAVista();
  }

  // O cursor não some da timeline, como no Premiere ("Rolagem de página"): tocando, quando ele chega na borda
  // direita a timeline vira a página e ele volta para a esquerda; arrastando o cursor além da borda, ela rola junto;
  // indo para um ponto fora da tela (setas, Home/End, marcadores), ela centraliza nele.
  function manterCursorAVista() {
    const corpo = qs('#tl-corpo');
    if (!corpo || !corpo.clientWidth) return;
    const x = LARGURA_CAB + s.tempo * s.pps;
    const esq = corpo.scrollLeft + LARGURA_CAB;
    const dir = corpo.scrollLeft + corpo.clientWidth;
    const util = corpo.clientWidth - LARGURA_CAB;
    if (s.tocando) {
      if (x > dir - 16 || x < esq) corpo.scrollLeft = x - LARGURA_CAB - 16;
    } else if (s.arrastandoCursor) {
      if (x > dir - 16) corpo.scrollLeft = x - corpo.clientWidth + 40;
      else if (x < esq + 4) corpo.scrollLeft = x - LARGURA_CAB - 40;
    } else if (x > dir - 4 || x < esq) corpo.scrollLeft = x - LARGURA_CAB - util / 2;
  }

  function tempoDoEvento(e) {
    const r = qs('#tl-regua').getBoundingClientRect();
    return Math.max(0, (e.clientX - r.left) / s.pps);
  }

  // A seleção pode ter vários itens: s.sel é o principal (o do inspetor) e s.selecao guarda todos.
  function normalizarSelecao() {
    // Itens de faixa bloqueada saem da seleção.
    const existentes = new Set(todosItens().filter((i) => !travado(i)).map((i) => i.id));
    for (const id of [...s.selecao]) if (!existentes.has(id)) s.selecao.delete(id);
    if (s.sel && !existentes.has(s.sel)) s.sel = null;
    if (s.sel && !s.selecao.has(s.sel)) s.selecao = new Set([s.sel]);
    if (!s.sel) s.sel = [...s.selecao].at(-1) ?? null;
  }

  function atualizarSelecaoNaTela() {
    if (s.sel) mostrarAba('inspetor');
    document.querySelectorAll('.tl-item').forEach((el) => el.classList.toggle('selecionado', s.selecao.has(el.dataset.id)));
    qs('#tl-excluir').disabled = !s.selecao.size || s.bloqueada;
    qs('#tl-copiar').disabled = !s.selecao.size;
    desenharInspetor();
  }

  // alternar: Ctrl ou Shift + clique liga e desliga um item sem tirar os outros.
  function selecionar(id, { alternar = false } = {}) {
    if (alternar && id) {
      if (s.selecao.has(id)) {
        s.selecao.delete(id);
        if (s.sel === id) s.sel = [...s.selecao].at(-1) ?? null;
      } else {
        s.selecao.add(id);
        s.sel = id;
      }
    } else {
      const nova = id ? [id, ...parceiros(id).map((p) => p.id)] : [];
      if (s.sel === id && s.selecao.size === nova.length && nova.every((x) => s.selecao.has(x))) return;
      s.sel = id;
      s.selecao = new Set(nova);
    }
    atualizarSelecaoNaTela();
  }

  function selecionarVarios(ids) {
    ids = [...ids].filter((id) => !trilhaDe(id)?.bloqueada);
    const chave = [...ids].sort().join('|');
    if (chave === [...s.selecao].sort().join('|')) return;
    s.selecao = new Set(ids);
    s.sel = ids.at(-1) ?? null;
    atualizarSelecaoNaTela();
  }

  // Arrastar num espaço vazio das trilhas desenha um retângulo e seleciona o que ele toca.
  // Sem arrastar, é o clique de sempre: tira a seleção e leva o cursor até ali.
  function iniciarMarquee(e) {
    const x0 = e.clientX;
    const y0 = e.clientY;
    const somar = e.ctrlKey || e.metaKey || e.shiftKey;
    const base = somar ? [...s.selecao] : [];
    let caixa = null;
    let moveu = false;
    const mover = (ev) => {
      if (!moveu && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moveu = true;
      if (!caixa) {
        caixa = document.createElement('div');
        caixa.className = 'tl-marquee';
        document.body.append(caixa);
      }
      const x = Math.min(x0, ev.clientX);
      const y = Math.min(y0, ev.clientY);
      const w = Math.abs(ev.clientX - x0);
      const h = Math.abs(ev.clientY - y0);
      Object.assign(caixa.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      const ids = new Set(base);
      document.querySelectorAll('.tl-item').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right >= x && r.left <= x + w && r.bottom >= y && r.top <= y + h) ids.add(el.dataset.id);
      });
      selecionarVarios([...ids]);
    };
    const soltar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      caixa?.remove();
      if (moveu) return;
      if (!somar) selecionar(null);
      irPara(tempoDoEvento(e));
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
  }

  // Mover itens (um, o vídeo com o áudio vinculado ou uma seleção), como o Filmcraft faz: durante o arraste
  // nada muda em s.t nem no DOM das faixas; só uma camada de "fantasmas" mostra onde os itens vão cair, e o
  // mouse é lido no máximo uma vez por quadro. A faixa de destino sai da posição do mouse: o deslocamento em
  // faixas (do mesmo tipo da faixa onde o arraste começou) vale para todos, cada um dentro do seu tipo; acima da
  // faixa de vídeo mais alta, ou abaixo da de áudio mais baixa, os itens desse tipo vão para uma faixa nova.
  // Ao soltar é um passo só: cada item cai na faixa de destino sobrescrevendo o que estiver embaixo
  // (o trecho coberto sai, como no Filmcraft e no Premiere). Esc cancela.
  function arrastarMover(e, principal, ids, { cliqueSoltaGrupo = false } = {}) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const y0 = e.clientY;
    const idsSet = new Set(ids);
    const membros = todosItens()
      .filter((i) => idsSet.has(i.id))
      .map((i) => ({ i, tr: trilhaDe(i.id), inicio: i.inicio, el: qs(`.tl-item[data-id="${CSS.escape(i.id)}"]`) }));
    if (!membros.length) return;
    const ref = membros.find((m) => m.i === principal) ?? membros[0];
    const menor = Math.min(...membros.map((m) => m.inicio));
    const pontos = [0, s.tempo];
    for (const i of todosItens()) if (!idsSet.has(i.id)) pontos.push(i.inicio, i.inicio + i.duracao);
    const listaDo = (audio) => s.t.trilhas.filter((tr) => ehAudio(tr) === audio);
    const tipoInicial = ehAudio(ref.tr);

    let mudou = false;
    let ultimo = null;
    let quadro = 0;
    let plano = { delta: 0, faixas: 0, nova: false };
    let camada = null;
    let alvoMarcado = null;

    const linhas = () =>
      [...qs('#tl-trilhas').querySelectorAll('.tl-pista')].map((p) => ({ el: p, tr: s.t.trilhas.find((x) => x.id === p.dataset.trilha), r: p.getBoundingClientRect() }));

    function comecarVisual() {
      const box = qs('#tl-trilhas');
      camada = document.createElement('div');
      camada.className = 'tl-fantasmas';
      const rb = box.getBoundingClientRect();
      for (const m of membros) {
        if (!m.el) continue;
        const r = m.el.getBoundingClientRect();
        const f = m.el.cloneNode(true);
        f.classList.add('tl-fantasma');
        f.style.left = r.left - rb.left + box.scrollLeft + 'px';
        f.style.top = r.top - rb.top + box.scrollTop + 'px';
        f.style.width = r.width + 'px';
        f.style.height = r.height + 'px';
        m.fantasma = f;
        m.el.classList.add('tl-origem');
        camada.append(f);
      }
      box.append(camada);
      document.body.classList.add('movendo-itens');
    }

    function limparVisual() {
      camada?.remove();
      camada = null;
      for (const m of membros) m.el?.classList.remove('tl-origem');
      alvoMarcado?.classList.remove('alvo-soltar');
      alvoMarcado = null;
      document.body.classList.remove('movendo-itens');
      mostrarGuia(null);
    }

    // Tempo: o mesmo ímã de antes, pela ponta (começo ou fim) do item agarrado que estiver mais perto.
    function calcularDelta(ev) {
      let delta = Math.max(-menor, (ev.clientX - x0) / s.pps);
      const a = imantar(ref.inicio + delta, pontos);
      const b = imantar(ref.inicio + delta + principal.duracao, pontos);
      const peloFim = b.guia != null && (a.guia == null || Math.abs(b.valor - (ref.inicio + delta + principal.duracao)) < Math.abs(a.valor - (ref.inicio + delta)));
      delta = (peloFim ? b.valor - principal.duracao : a.valor) - ref.inicio;
      mostrarGuia(peloFim ? b.guia : a.guia);
      return Math.max(-menor, noQuadro(delta));
    }

    // Faixa: quantas faixas do mesmo tipo o mouse subiu ou desceu, ou "nova" fora das faixas.
    function calcularFaixas(ev, rows) {
      const sob = rows.find((x) => ev.clientY >= x.r.top && ev.clientY < x.r.bottom);
      const lista = listaDo(tipoInicial);
      const i0 = lista.indexOf(ref.tr);
      if (sob && sob.tr && ehAudio(sob.tr) === tipoInicial) return { faixas: lista.indexOf(sob.tr) - i0, nova: false };
      const doTipo = rows.filter((x) => x.tr && ehAudio(x.tr) === tipoInicial);
      if (!doTipo.length) return { faixas: 0, nova: false };
      // Vídeo: a V mais alta é a primeira na tela; acima dela, faixa nova. Áudio: abaixo da última.
      if (!tipoInicial && ev.clientY < doTipo[0].r.top) return { faixas: 0, nova: true };
      if (tipoInicial && ev.clientY >= doTipo.at(-1).r.bottom) return { faixas: 0, nova: true };
      return { faixas: plano.faixas, nova: false };
    }

    // Faixa de destino de cada membro: a sua, deslocada dentro do seu tipo (presa às que existem).
    function destinoDe(m) {
      if (plano.nova) return ehAudio(m.tr) === tipoInicial ? 'nova' : m.tr;
      const lista = listaDo(ehAudio(m.tr));
      const n = Math.max(0, Math.min(lista.length - 1, lista.indexOf(m.tr) + plano.faixas));
      return lista[n];
    }

    function desenharQuadro() {
      quadro = 0;
      const ev = ultimo;
      if (!ev || !camada) return;
      const rows = linhas();
      const delta = calcularDelta(ev);
      plano = { delta, ...calcularFaixas(ev, rows) };
      const linhaDe = (tr) => rows.find((x) => x.tr === tr);
      let alvo = null;
      for (const m of membros) {
        if (!m.fantasma) continue;
        const origem = linhaDe(m.tr);
        const dest = destinoDe(m);
        let dy = 0;
        if (dest === 'nova') {
          const doTipo = rows.filter((x) => x.tr && ehAudio(x.tr) === ehAudio(m.tr));
          dy = ehAudio(m.tr) ? doTipo.at(-1).r.bottom - origem.r.top : doTipo[0].r.top - origem.r.height - origem.r.top;
        } else {
          const ld = linhaDe(dest);
          if (ld && origem) dy = ld.r.top - origem.r.top;
          if (m === ref) alvo = ld?.el ?? null;
        }
        m.fantasma.style.transform = `translate(${delta * s.pps}px, ${dy}px)`;
      }
      if (alvo !== alvoMarcado) {
        alvoMarcado?.classList.remove('alvo-soltar');
        alvo?.classList.add('alvo-soltar');
        alvoMarcado = alvo;
      }
      camada.classList.toggle('inserindo', !!(ev.ctrlKey || ev.metaKey));
      const it = qs('#tl-inspetor-tempo');
      if (it && membros.length === 1) it.textContent = `${(principal.inicio + delta).toFixed(2)} s → ${(principal.inicio + delta + principal.duracao).toFixed(2)} s`;
    }

    const aoMover = (ev) => {
      if (!mudou) {
        if (Math.abs(ev.clientX - x0) <= 3 && Math.abs(ev.clientY - y0) <= 3) return;
        mudou = true;
        comecarVisual();
      }
      ultimo = ev;
      if (!quadro) quadro = requestAnimationFrame(desenharQuadro);
    };

    const fim = () => {
      el.removeEventListener('pointermove', aoMover);
      el.removeEventListener('pointerup', aoSoltar);
      el.removeEventListener('pointercancel', cancelarArraste);
      window.removeEventListener('keydown', aoTecla, true);
      if (quadro) cancelAnimationFrame(quadro);
      quadro = 0;
    };
    const cancelarArraste = () => {
      fim();
      limparVisual();
    };
    const aoTecla = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      cancelarArraste();
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {}
    };
    const aoSoltar = (ev) => {
      fim();
      if (!mudou) {
        limparVisual();
        // Clicar num item do grupo, sem arrastar, deixa só ele selecionado.
        if (cliqueSoltaGrupo) selecionar(principal.id);
        return;
      }
      ultimo = ev;
      desenharQuadro();
      limparVisual();
      const { delta } = plano;
      const destinos = membros.map((m) => [m, destinoDe(m)]);
      if (!delta && destinos.every(([m, d]) => d === m.tr)) return;
      // Ctrl (ou Cmd) ao soltar insere: empurra o que está na faixa de destino em vez de sobrescrever.
      alterar(() => aplicarMovimento(destinos, delta, { inserir: ev.ctrlKey || ev.metaKey }));
    };

    el.addEventListener('pointermove', aoMover);
    el.addEventListener('pointerup', aoSoltar);
    el.addEventListener('pointercancel', cancelarArraste);
    window.addEventListener('keydown', aoTecla, true);
  }

  // O passo único do soltar: tira os itens das faixas de origem, cria a faixa nova se for o caso, abre espaço
  // na de destino (sobrescrever) e coloca cada um no lugar. Transições só viajam quando todos os itens em que
  // elas se apoiam vão juntos para a mesma faixa; com um parceiro ficando para trás, a transição sai.
  function aplicarMovimento(destinos, delta, { inserir = false } = {}) {
    const novas = {};
    const faixaDe = (m, d) => {
      if (d !== 'nova') return d;
      const audio = ehAudio(m.tr);
      return (novas[audio] ??= novaFaixa(audio ? 'audio' : 'video', { acimaDeTudo: true }));
    };
    const plano = destinos.map(([m, d]) => ({ m, dest: faixaDe(m, d) }));
    const movendo = new Map(plano.map((p) => [p.m.i.id, p.dest]));
    // Transições: decididas antes de mexer, com as faixas de origem ainda intactas.
    const levar = [];
    for (const tr of new Set(plano.map((p) => p.m.tr))) {
      if (!tr.transicoes) continue;
      tr.transicoes = tr.transicoes.filter((x) => {
        const pontas = [x.de, x.para].filter(Boolean);
        if (!pontas.some((id) => movendo.has(id))) return true;
        const dests = new Set(pontas.map((id) => movendo.get(id)));
        if (pontas.every((id) => movendo.has(id)) && dests.size === 1) levar.push([[...dests][0], x]);
        return false;
      });
      if (!tr.transicoes.length) delete tr.transicoes;
    }
    for (const { m } of plano) m.tr.itens.splice(m.tr.itens.indexOf(m.i), 1);
    for (const { m } of plano) m.i.inicio = arredondar(Math.max(0, m.inicio + delta));
    if (inserir) {
      // Por faixa de destino: abre um vão do tamanho do bloco que chega, a partir do começo dele.
      for (const dest of new Set(plano.map((p) => p.dest))) {
        const doBloco = plano.filter((p) => p.dest === dest).map((p) => p.m.i);
        const a = Math.min(...doBloco.map((i) => i.inicio));
        const vao = Math.max(...doBloco.map((i) => i.inicio + i.duracao)) - a;
        abrirVao(dest, a, vao);
      }
    }
    for (const { m, dest } of plano) {
      if (!inserir) sobrescrever(dest, m.i.inicio, m.i.inicio + m.i.duracao);
      dest.itens.push(m.i);
    }
    for (const [dest, x] of levar) (dest.transicoes ??= []).push(x);
  }

  // Inserir: o item que cruza o ponto a é dividido ali, e tudo o que começa dali em diante anda o tamanho do vão.
  function abrirVao(tr, a, vao) {
    for (const o of [...tr.itens]) if (o.inicio < a - 0.001 && o.inicio + o.duracao > a + 0.001) dividirItem(o, tr, a);
    for (const o of tr.itens) if (o.inicio >= a - 0.001) o.inicio = arredondar(o.inicio + vao);
  }

  // Abre o trecho [a, b) numa faixa: o que estava inteiro dentro sai, o que cruzava uma ponta é aparado e o
  // que cobria o trecho todo vira dois pedaços.
  function sobrescrever(tr, a, b) {
    const tirar = (o) => {
      tr.itens.splice(tr.itens.indexOf(o), 1);
      if (tr.transicoes) {
        tr.transicoes = tr.transicoes.filter((x) => x.de !== o.id && x.para !== o.id);
        if (!tr.transicoes.length) delete tr.transicoes;
      }
    };
    for (const o of [...tr.itens]) {
      const fimO = o.inicio + o.duracao;
      if (fimO <= a + 0.001 || o.inicio >= b - 0.001) continue;
      const antesDe = o.inicio < a - 0.001;
      const depoisDe = fimO > b + 0.001;
      if (antesDe && depoisDe) {
        dividirItem(o, tr, b);
        o.duracao = arredondar(a - o.inicio);
      } else if (antesDe) {
        o.duracao = arredondar(a - o.inicio);
        delete o.saida;
      } else if (depoisDe) {
        moverComeco(o, b - o.inicio);
        delete o.entrada;
      } else tirar(o);
    }
  }

  // ---------- copiar e colar ----------

  // Fora de s para sobreviver à troca de timeline: dá para copiar numa e colar noutra.
  let areaTransferencia = null;

  function copiarSelecao() {
    const itens = todosItens().filter((i) => s.selecao.has(i.id));
    if (!itens.length) return false;
    const base = Math.min(...itens.map((i) => i.inicio));
    areaTransferencia = {
      projeto: s.projetoId,
      itens: itens.map((i) => {
        const tr = trilhaDe(i.id);
        return { item: clonar(i), trilhaId: tr.id, trilhaTipo: tr.tipo, desloc: arredondar(i.inicio - base) };
      }),
    };
    qs('#tl-colar').disabled = s.bloqueada;
    avisar(`${itens.length} ${itens.length > 1 ? 'itens copiados' : 'item copiado'}. Ctrl+V cola no cursor, também em outra timeline.`);
    return true;
  }

  // Colar atributos (Ctrl+Alt+V): do primeiro item copiado para os selecionados; escolhe os grupos numa janelinha.
  // A última escolha fica marcada da próxima vez.
  // Estilos salvos (kits de cliente): um clipe-modelo com os grupos escolhidos, guardado no app (vale para todos os
  // projetos). shortcut: a LUT do estilo é só o nome do arquivo; noutro projeto sem esse .cube a cor fica sem LUT
  // até usar a mesma LUT pela biblioteca. Guardar a LUT junto se isso incomodar.
  const estilosSalvos = () => JSON.parse(localStorage.getItem('movai.estilosSalvos') ?? '[]');
  const gravarEstilos = (l) => {
    localStorage.setItem('movai.estilosSalvos', JSON.stringify(l));
    desenharEfeitos();
  };

  // Aplica um estilo salvo (a aba Efeitos lista em "Meus estilos") com os grupos guardados nele.
  function aplicarEstilo(ids, nome) {
    const e = estilosSalvos().find((x) => x.nome === nome);
    const alvos = itensAlvo(ids);
    if (!e || !alvos.length || s.bloqueada) return;
    let n = 0;
    alterar(() => {
      n = globalThis.ColarAtributos.colarAtributos(e.item, alvos, e.ids);
    });
    avisar(n ? `Estilo "${nome}" aplicado em ${n} ${n === 1 ? 'clipe' : 'clipes'}.` : `O estilo "${nome}" não tem nada que sirva para ${alvos.length === 1 ? 'este clipe' : 'estes clipes'}.`);
  }

  function abrirColarAtributos() {
    if (s.bloqueada) return;
    const copiado = areaTransferencia?.itens[0]?.item;
    const salvos = estilosSalvos();
    if (!copiado && !salvos.length) return avisar('Copie um clipe (Ctrl+C) antes de colar os atributos dele.');
    const alvos = todosItens().filter((i) => s.selecao.has(i.id) && i.id !== copiado?.id);
    if (!alvos.length && !copiado) return avisar('Selecione os clipes que vão receber o estilo.');
    const { gruposPossiveis, colarAtributos } = globalThis.ColarAtributos;
    const dlg = qs('#dlg-atributos');
    const fonte = qs('#ca-fonte');
    fonte.replaceChildren(
      ...(copiado ? [new Option(`Clipe copiado: ${rotuloItem(copiado)}`, '')] : []),
      ...salvos.map((e, n) => new Option(`Estilo: ${e.nome}`, String(n))),
    );
    const origemAtual = () => (fonte.value === '' ? { item: copiado } : salvos[Number(fonte.value)]);
    const pintar = () => {
      const o = origemAtual();
      const grupos = alvos.length ? gruposPossiveis(o.item, alvos) : gruposPossiveis(o.item, [o.item]);
      const marcados = new Set(o.ids ?? JSON.parse(localStorage.getItem('movai.colarAtributos') ?? '["cor"]'));
      qs('#ca-origem').textContent = alvos.length ? `Para ${alvos.length} ${alvos.length > 1 ? 'clipes selecionados' : 'clipe selecionado'}` : 'Nenhum clipe selecionado: dá para salvar o estilo, não colar.';
      qs('#ca-grupos').replaceChildren(...grupos.map((g) => {
        const l = document.createElement('label');
        l.innerHTML = `<input type="checkbox" value="${g.id}"${marcados.has(g.id) ? ' checked' : ''}> `;
        l.append(g.nome);
        return l;
      }));
      if (alvos.length && !grupos.length) qs('#ca-origem').textContent = 'Os clipes selecionados não têm atributos em comum com esta origem.';
      qs('#ca-salvar').hidden = fonte.value !== '';
      qs('#ca-apagar').hidden = fonte.value === '';
      qs('#ca-colar').disabled = !alvos.length || !grupos.length;
    };
    fonte.onchange = pintar;
    pintar();
    const marcadosAgora = () => [...dlg.querySelectorAll('#ca-grupos input:checked')].map((c) => c.value);
    qs('#ca-salvar').onclick = async () => {
      const ids = marcadosAgora();
      if (!ids.length) return avisar('Marque os grupos que o estilo leva.');
      const nome = await Dock.pedirNome('Nome do estilo (ex.: Qlux - cor e legenda)', '');
      if (!nome) return;
      const lista = estilosSalvos().filter((e) => e.nome !== nome);
      lista.push({ nome, ids, item: clonar(copiado) });
      gravarEstilos(lista);
      dlg.close();
      avisar(`Estilo "${nome}" salvo. Ele aparece em "Meus estilos" na aba Efeitos e em "De" no Colar atributos (Ctrl+Alt+V), em qualquer projeto.`);
    };
    qs('#ca-apagar').onclick = () => {
      const e = origemAtual();
      if (!confirm(`Apagar o estilo "${e.nome}"?`)) return;
      gravarEstilos(estilosSalvos().filter((x) => x.nome !== e.nome));
      dlg.close();
    };
    qs('#ca-cancelar').onclick = () => dlg.close();
    qs('#ca-colar').onclick = () => {
      const ids = marcadosAgora();
      const o = origemAtual();
      dlg.close();
      if (!ids.length) return;
      if (fonte.value === '') localStorage.setItem('movai.colarAtributos', JSON.stringify(ids));
      let n = 0;
      alterar(() => {
        n = colarAtributos(o.item, alvos, ids);
      });
      avisar(`${o.nome ? `Estilo "${o.nome}" aplicado` : 'Atributos colados'} em ${n} ${n === 1 ? 'clipe' : 'clipes'}.`);
    };
    dlg.showModal();
  }

  // Cola na mesma trilha de onde veio; se ela não existe aqui, na primeira do mesmo tipo que aceite o item.
  // Como no Premiere: cola nas faixas de destino (as marcadas no cabeçalho), nunca numa bloqueada.
  function trilhaParaColar(c) {
    const pode = (tr) => ACEITA[tr.tipo].includes(c.item.tipo) && !tr.bloqueada;
    const marcada = (tr) => pode(tr) && !tr.semAlvo;
    return (
      s.t.trilhas.find((tr) => tr.id === c.trilhaId && marcada(tr)) ??
      s.t.trilhas.find((tr) => tr.tipo === c.trilhaTipo && marcada(tr)) ??
      s.t.trilhas.find(marcada) ??
      s.t.trilhas.find((tr) => tr.id === c.trilhaId && pode(tr)) ??
      s.t.trilhas.find(pode)
    );
  }

  function colarSelecao() {
    if (s.bloqueada || !areaTransferencia) return;
    const t0 = noQuadro(s.tempo);
    const plano = [];
    let semMidia = 0;
    // No mesmo projeto os arquivos são os mesmos (áudio de narração, trilha, decupado…), estejam ou não na lista de materiais.
    const mesmoProjeto = !!s.projetoId && areaTransferencia.projeto === s.projetoId;
    // O que foi colado ganha vínculos novos: senão ficaria preso ao original.
    const vinculos = {};
    for (const c of areaTransferencia.itens) {
      // Mídia de outro projeto não está nos materiais deste: o item não teria o que mostrar.
      if (c.item.arquivo && !mesmoProjeto && !materialDe(c.item.arquivo) && !s.midia[c.item.arquivo]) {
        semMidia++;
        continue;
      }
      const tr = trilhaParaColar(c);
      if (!tr) continue;
      const novo = clonar(c.item);
      novo.id = novoId();
      novo.inicio = arredondar(t0 + c.desloc);
      if (novo.vinculo) novo.vinculo = vinculos[novo.vinculo] ??= 'k' + novoId();
      plano.push([tr, novo]);
    }
    if (!plano.length) return avisar(semMidia ? 'A mídia copiada não existe neste projeto: importe os arquivos nele primeiro.' : 'Nada para colar aqui.');
    alterar(() => plano.forEach(([tr, novo]) => tr.itens.push(novo)));
    selecionarVarios(plano.map(([, novo]) => novo.id));
    // Miniaturas e forma de onda dos itens colados (áudio inclusive) podem não ter sido lidas nesta timeline.
    carregarMidia();
    avisar(`${plano.length} ${plano.length > 1 ? 'itens colados' : 'item colado'} no cursor.` + (semMidia ? ` ${semMidia} ficou de fora: a mídia não existe neste projeto.` : ''));
  }

  // ---------- arrastar: mover e aparar ----------

  function pontosDeImã(idIgnorado) {
    const pontos = [0, s.tempo];
    for (const i of todosItens()) {
      if (i.id === idIgnorado) continue;
      pontos.push(i.inicio, i.inicio + i.duracao);
    }
    return pontos;
  }

  function imantar(valor, pontos) {
    if (!s.ima) return { valor, guia: null };
    const margem = 8 / s.pps;
    let melhor = null;
    for (const p of pontos) if (Math.abs(p - valor) <= margem && (melhor == null || Math.abs(p - valor) < Math.abs(melhor - valor))) melhor = p;
    return melhor == null ? { valor, guia: null } : { valor: melhor, guia: melhor };
  }

  function mostrarGuia(t) {
    const g = qs('#tl-guia');
    g.hidden = t == null;
    if (t != null) g.style.left = LARGURA_CAB + t * s.pps + 'px';
  }

  // Quanto do arquivo ainda existe depois do corte, em segundos da timeline.
  // Duração do que está dentro de uma sequência aninhada.
  const duracaoDentro = (n) => Math.max(0, ...(n.trilhas ?? []).flatMap((tr) => tr.itens.map((i) => i.inicio + i.duracao)));
  const comCorte = (i) => i.tipo === 'video' || i.tipo === 'audio' || i.tipo === 'aninhada';

  function limiteFonte(item) {
    if (item.tipo === 'aninhada') return duracaoDentro(item) - (item.corteInicio ?? 0);
    const m = s.midia[item.arquivo];
    const dur = m?.duracao;
    if (!dur || (item.tipo !== 'video' && item.tipo !== 'audio')) return Infinity;
    return (dur - (item.corteInicio ?? 0)) / (item.velocidade ?? 1);
  }

  // ---------- ferramentas de corte ----------

  function vizinhos(item, trilha) {
    return {
      antes: trilha.itens.find((i) => i !== item && Math.abs(i.inicio + i.duracao - item.inicio) <= MARGEM_ENCOSTO),
      depois: trilha.itens.find((i) => i !== item && Math.abs(item.inicio + item.duracao - i.inicio) <= MARGEM_ENCOSTO),
    };
  }

  const prende = (x, min, max) => Math.max(min, Math.min(max, x));
  const umQuadro = () => 1 / fps();
  const sobraNoFim = (i) => (limiteFonte(i) === Infinity ? Infinity : limiteFonte(i) - i.duracao);
  const sobraNoInicio = (i) => (comCorte(i) ? (i.corteInicio ?? 0) / (i.velocidade ?? 1) : Infinity);

  // Muda o começo do item mantendo o resto no lugar: é o que aparar à esquerda faz com arquivo e keyframes.
  function moverComeco(i, d) {
    i.inicio = arredondar(i.inicio + d);
    i.duracao = arredondar(i.duracao - d);
    if (comCorte(i)) i.corteInicio = arredondar((i.corteInicio ?? 0) + d * (i.velocidade ?? 1));
    deslocarKeyframes(i, -d);
  }

  // Aplica a ferramenta a partir do estado do começo do arraste: não acumula erro nem sai dos limites.
  const OPERACOES = {
    ripple(item, trilha, modo, delta) {
      const seguintes = trilha.itens.filter((i) => i !== item && i.inicio >= item.inicio + item.duracao - 0.001);
      let mudanca;
      if (modo === 'dir') {
        const d = prende(delta, umQuadro() - item.duracao, sobraNoFim(item));
        item.duracao = arredondar(item.duracao + d);
        mudanca = d;
      } else {
        const d = prende(delta, -sobraNoInicio(item), item.duracao - umQuadro());
        const inicio = item.inicio;
        moverComeco(item, d);
        item.inicio = inicio;
        mudanca = -d;
      }
      for (const i of seguintes) i.inicio = arredondar(i.inicio + mudanca);
    },
    roll(item, trilha, modo, delta) {
      const { antes, depois } = vizinhos(item, trilha);
      const [a, b] = modo === 'dir' ? [item, depois] : [antes, item];
      if (!a || !b) return;
      const d = prende(delta, Math.max(umQuadro() - a.duracao, -sobraNoInicio(b)), Math.min(b.duracao - umQuadro(), sobraNoFim(a)));
      a.duracao = arredondar(a.duracao + d);
      moverComeco(b, d);
    },
    slip(item, trilha, modo, delta) {
      if (item.tipo !== 'video' && item.tipo !== 'audio') return;
      const vel = item.velocidade ?? 1;
      const d = prende(-delta, -sobraNoInicio(item), sobraNoFim(item));
      item.corteInicio = arredondar((item.corteInicio ?? 0) + d * vel);
    },
    slide(item, trilha, modo, delta) {
      const { antes, depois } = vizinhos(item, trilha);
      if (!antes && !depois) return;
      const min = antes ? Math.max(umQuadro() - antes.duracao, -sobraNoInicio(item)) : -item.inicio;
      const max = depois ? Math.min(depois.duracao - umQuadro(), antes ? sobraNoFim(antes) : Infinity) : antes ? sobraNoFim(antes) : Infinity;
      const d = prende(delta, min, max);
      if (antes) antes.duracao = arredondar(antes.duracao + d);
      if (depois) moverComeco(depois, d);
      item.inicio = arredondar(item.inicio + d);
    },
    taxa(item, trilha, modo, delta) {
      if (item.tipo !== 'video' && item.tipo !== 'audio') return;
      const vel = item.velocidade ?? 1;
      const trecho = item.duracao * vel;
      const dur = prende(item.duracao + (modo === 'esq' ? -delta : delta), trecho / 10, trecho / 0.1);
      const fator = dur / item.duracao;
      for (const kfs of Object.values(item.keyframes ?? {})) for (const k of kfs) k.t = arredondar(k.t * fator);
      if (modo === 'esq') item.inicio = arredondar(item.inicio + item.duracao - dur);
      item.duracao = arredondar(dur);
      item.velocidade = arredondar(trecho / dur);
      if (item.velocidade === 1) delete item.velocidade;
    },
  };

  function iniciarFerramenta(e, item, trilha, modo) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const antes = foto();
    const inicial = clonar(trilha.itens);
    const pontos = pontosDeImã(item.id);
    const fimOriginal = item.inicio + item.duracao;
    const elementos = new Map(trilha.itens.map((i) => [i.id, qs(`.tl-item[data-id="${CSS.escape(i.id)}"]`)]));
    let mudou = false;
    const aoMover = (ev) => {
      if (Math.abs(ev.clientX - x0) > 2) mudou = true;
      if (!mudou) return;
      let delta = (ev.clientX - x0) / s.pps;
      // Ímã só nas pontas: é onde se mira um corte.
      if (modo !== 'mover') {
        const borda = modo === 'dir' ? fimOriginal : inicial.find((i) => i.id === item.id).inicio;
        const alvo = imantar(borda + delta, pontos);
        mostrarGuia(alvo.guia);
        delta = alvo.valor - borda;
      }
      delta = Math.round(delta * fps()) / fps();
      inicial.forEach((copia) => {
        const atual = trilha.itens.find((i) => i.id === copia.id);
        for (const k of Object.keys(atual)) delete atual[k];
        Object.assign(atual, clonar(copia));
      });
      OPERACOES[s.ferramenta](item, trilha, modo, delta);
      for (const i of trilha.itens) {
        const alvo = elementos.get(i.id);
        if (alvo) posicionar(alvo, i);
      }
    };
    const aoSoltar = () => {
      el.removeEventListener('pointermove', aoMover);
      el.removeEventListener('pointerup', aoSoltar);
      el.removeEventListener('pointercancel', aoSoltar);
      mostrarGuia(null);
      if (!mudou) return;
      empilharDesfazer(antes);
      aposAlterar();
    };
    el.addEventListener('pointermove', aoMover);
    el.addEventListener('pointerup', aoSoltar);
    el.addEventListener('pointercancel', aoSoltar);
  }

  function iniciarArraste(e, item, trilha, modo) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (trilha.bloqueada) return;
    // Ctrl ou Shift + clique liga e desliga o item na seleção.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return selecionar(item.id, { alternar: true });
    // Alt + clique pega só este item, sem o vídeo ou o áudio vinculado.
    const sozinho = e.altKey;
    let grupo = !sozinho && s.selecao.has(item.id) && s.selecao.size > 1 && s.ferramenta === 'selecao' && modo === 'mover';
    if (sozinho) {
      s.sel = item.id;
      s.selecao = new Set([item.id]);
      atualizarSelecaoNaTela();
    } else if (!grupo) {
      selecionar(item.id);
      grupo = s.selecao.size > 1 && s.ferramenta === 'selecao' && modo === 'mover';
    }
    if (s.bloqueada) return;
    if (s.ferramenta === 'navalha') {
      const c = noQuadro(imantar(tempoDoEvento(e), pontosDeImã(item.id)).valor);
      alterar(() => {
        dividirItem(item, trilha, c);
        if (!sozinho) for (const p of parceiros(item.id)) dividirItem(p, trilhaDe(p.id), c);
      });
      return;
    }
    const f = s.ferramenta;
    const naBorda = modo !== 'mover';
    if ((f === 'ripple' || f === 'roll' || f === 'taxa') && naBorda) return iniciarFerramenta(e, item, trilha, modo);
    if ((f === 'slip' || f === 'slide') && !naBorda) return iniciarFerramenta(e, item, trilha, modo);
    // Mover: o item com o que estiver selecionado junto (o vídeo e o áudio vinculado, ou a seleção toda).
    // Alt pega só ele.
    if (modo === 'mover') {
      const ids = grupo || (!sozinho && s.ferramenta === 'selecao') ? [...s.selecao] : sozinho ? [item.id] : [item.id, ...parceiros(item.id).map((p) => p.id)];
      return arrastarMover(e, item, ids.includes(item.id) ? ids : [item.id, ...ids], { cliqueSoltaGrupo: grupo });
    }
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const original = { inicio: item.inicio, duracao: item.duracao, corteInicio: item.corteInicio };
    const antes = foto();
    const pontos = pontosDeImã(item.id);
    const vel = item.velocidade ?? 1;
    const temFonte = comCorte(item);
    let mudou = false;

    // Aqui só as pontas (aparar); mover é arrastarMover.
    const aoMover = (ev) => {
      const delta = (ev.clientX - x0) / s.pps;
      if (Math.abs(ev.clientX - x0) > 2) mudou = true;
      if (modo === 'esq') {
        // Aparar o começo: o corte no arquivo anda junto, e o fim do item fica onde está.
        const fim = original.inicio + original.duracao;
        let inicio = imantar(original.inicio + delta, pontos);
        mostrarGuia(inicio.guia);
        let novo = Math.min(inicio.valor, fim - 1 / fps());
        novo = Math.max(0, novo);
        if (temFonte) novo = Math.max(novo, original.inicio - (original.corteInicio ?? 0) / vel);
        item.inicio = noQuadro(novo);
        item.duracao = arredondar(fim - item.inicio);
        if (temFonte) item.corteInicio = arredondar((original.corteInicio ?? 0) + (item.inicio - original.inicio) * vel);
        // Enquanto arrasta só mostra; os keyframes andam quando soltar.
        original.aparado = item.inicio - original.inicio;
      } else {
        const fim = imantar(original.inicio + original.duracao + delta, pontos);
        mostrarGuia(fim.guia);
        const dur = Math.max(1 / fps(), fim.valor - original.inicio);
        item.duracao = arredondar(Math.min(dur, limiteFonte(item)));
      }
      posicionar(el, item);
      qs('#tl-inspetor-tempo') && (qs('#tl-inspetor-tempo').textContent = `${item.inicio.toFixed(2)} s → ${(item.inicio + item.duracao).toFixed(2)} s`);
    };

    const aoSoltar = () => {
      el.removeEventListener('pointermove', aoMover);
      el.removeEventListener('pointerup', aoSoltar);
      el.removeEventListener('pointercancel', aoSoltar);
      mostrarGuia(null);
      if (!mudou) return;
      if (original.aparado) deslocarKeyframes(item, -original.aparado);
      // Aparar um lado do vínculo apara o outro igual.
      if (modo !== 'mover' && !sozinho) {
        for (const p of parceiros(item.id)) {
          p.inicio = item.inicio;
          p.duracao = item.duracao;
          if (item.corteInicio != null && (p.tipo === 'video' || p.tipo === 'audio')) p.corteInicio = item.corteInicio;
        }
      }
      empilharDesfazer(antes);
      aposAlterar();
    };

    el.addEventListener('pointermove', aoMover);
    el.addEventListener('pointerup', aoSoltar);
    el.addEventListener('pointercancel', aoSoltar);
  }

  // Contador de tempo arrastável (como Escala e Volume): para os lados anda 1 quadro por pixel, com Shift 10.
  function tempoArrastavel(el, ler, ir) {
    el.classList.add('tempo-arrastavel');
    el.title = 'Arraste para os lados para mudar o tempo (Shift: mais rápido)';
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const t0 = ler();
      const mover = (ev) => {
        document.body.classList.add('arrastando-valor');
        ir(t0 + ((ev.clientX - x0) * (ev.shiftKey ? 10 : 1)) / (s.t?.fps || 30));
      };
      const soltar = () => {
        document.body.classList.remove('arrastando-valor');
        el.removeEventListener('pointermove', mover);
        el.removeEventListener('pointerup', soltar);
        el.removeEventListener('pointercancel', soltar);
      };
      el.addEventListener('pointermove', mover);
      el.addEventListener('pointerup', soltar);
      el.addEventListener('pointercancel', soltar);
    });
  }

  function arrastarCursor(e) {
    s.arrastandoCursor = true;
    irPara(tempoDoEvento(e));
    const mover = (ev) => irPara(tempoDoEvento(ev));
    const soltar = () => {
      s.arrastandoCursor = false;
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
  }

  // ---------- comandos ----------

  function dividirItem(item, trilha, c) {
    const offset = c - item.inicio;
    if (offset <= 0.001 || offset >= item.duracao - 0.001) return false;
    const novo = clonar(item);
    novo.id = novoId();
    novo.inicio = arredondar(c);
    novo.duracao = arredondar(item.duracao - offset);
    item.duracao = arredondar(offset);
    if (comCorte(item)) {
      novo.corteInicio = arredondar((item.corteInicio ?? 0) + offset * (item.velocidade ?? 1));
    }
    if (item.palavras) {
      const dentro = item.palavras.filter((p) => p.inicio < offset);
      const resto = item.palavras.filter((p) => p.inicio >= offset);
      item.palavras = dentro;
      novo.palavras = resto.map((p) => ({ ...p, inicio: p.inicio - offset, fim: p.fim - offset }));
      item.texto = dentro.map((p) => p.texto).join(' ');
      novo.texto = resto.map((p) => p.texto).join(' ');
    }
    delete item.saida;
    delete novo.entrada;
    // Os dois lados de um vínculo divididos no mesmo ponto continuam vinculados entre si.
    if (item.vinculo) novo.vinculo = `${item.vinculo}@${arredondar(c)}`;
    dividirKeyframes(item, novo, offset);
    for (const x of trilha.transicoes ?? []) if (x.de === item.id) x.de = novo.id;
    trilha.itens.splice(trilha.itens.indexOf(item) + 1, 0, novo);
    return true;
  }

  // Faixas de destino, como no Premiere: sem nenhuma marcada, todas.
  function faixasDeDestino() {
    const marcadas = s.t.trilhas.filter((tr) => !tr.semAlvo);
    return marcadas.length ? marcadas : s.t.trilhas;
  }

  // Divide o item selecionado; sem seleção, o que está sob o cursor nas faixas de destino (todas: Ctrl+Shift+K).
  function dividir() {
    const c = s.tempo;
    const noCursor = (i) => i.inicio < c && i.inicio + i.duracao > c && !travado(i);
    const selecionados = todosItens().filter((i) => s.selecao.has(i.id) && noCursor(i));
    const alvos = selecionados.length
      ? selecionados.map((i) => [i, trilhaDe(i.id)])
      : faixasDeDestino().flatMap((tr) => tr.itens.filter(noCursor).map((i) => [i, tr]));
    if (!alvos.length) return;
    alterar(() => alvos.forEach(([i, tr]) => dividirItem(i, tr, c)));
  }

  function excluir(fecharVao) {
    // Do último para o primeiro: fechar o vão de um item não desloca os que ainda faltam apagar.
    const alvos = todosItens().filter((i) => s.selecao.has(i.id)).sort((a, b) => b.inicio - a.inicio);
    if (!alvos.length) return;
    alterar(() => {
      for (const item of alvos) {
        const trilha = trilhaDe(item.id);
        trilha.itens.splice(trilha.itens.indexOf(item), 1);
        if (trilha.transicoes) {
          trilha.transicoes = trilha.transicoes.filter((x) => x.de !== item.id && x.para !== item.id);
          if (!trilha.transicoes.length) delete trilha.transicoes;
        }
        if (fecharVao) {
          for (const i of trilha.itens) if (i.inicio >= item.inicio + item.duracao - 0.001) i.inicio = arredondar(i.inicio - item.duracao);
        }
      }
      s.sel = null;
      s.selecao = new Set();
    });
  }

  // Congelar quadro, como o "Adicionar quadro congelado" do Premiere: do cursor até o fim do clipe, a imagem fica
  // parada no quadro do cursor. O trecho vira uma imagem (PNG tirado do arquivo) com o mesmo enquadramento e efeitos;
  // nada muda de lugar na timeline, então narração e música continuam no tempo.
  async function congelarQuadro(item) {
    const c = noQuadro(s.tempo);
    if (s.bloqueada || item.tipo !== 'video' || c >= item.inicio + item.duracao - 0.001) return;
    const desde = Math.max(c, item.inicio);
    const segundo = (item.corteInicio ?? 0) + (desde - item.inicio) * (item.velocidade ?? 1);
    avisar('Congelando o quadro…');
    let png;
    try {
      png = await api.congelarQuadro({ id: s.id, arquivo: item.arquivo, segundo });
    } catch (e) {
      avisar('Não congelou: ' + e.message.split('\n').at(-1));
      return;
    }
    avisar('');
    const trilha = trilhaDe(item.id);
    // A timeline mudou enquanto o quadro era tirado (o clipe sumiu ou saiu do cursor).
    if (!trilha || !(desde >= item.inicio && desde < item.inicio + item.duracao - 0.001)) return;
    alterar(() => {
      const parado = dividirItem(item, trilha, desde) ? trilha.itens[trilha.itens.indexOf(item) + 1] : item;
      parado.tipo = 'imagem';
      parado.arquivo = png;
      parado.ajuste = item.ajuste ?? 'cover';
      for (const k of ['corteInicio', 'velocidade', 'volume']) delete parado[k];
      s.sel = parado.id;
      s.selecao = new Set([parado.id]);
    });
  }

  // Reverter clipe: troca o arquivo por uma cópia invertida do trecho usado (feita no processo principal). Um clipe já
  // revertido volta ao original. O lugar e a duração na timeline não mudam.
  async function reverterClipe(item) {
    if (s.bloqueada || item.tipo !== 'video') return;
    if (item.reversoDe) {
      alterar(() => {
        item.arquivo = item.reversoDe.arquivo;
        item.corteInicio = item.reversoDe.corteInicio;
        delete item.reversoDe;
      });
      return;
    }
    const vel = item.velocidade ?? 1;
    avisar('Invertendo o clipe… (vídeos 4K levam alguns segundos por segundo de clipe)');
    let nome;
    try {
      nome = await api.reverterTrecho({ id: s.id, arquivo: item.arquivo, inicio: item.corteInicio ?? 0, duracao: item.duracao * vel });
    } catch (e) {
      avisar('Não inverteu: ' + e.message.split('\n').at(-1));
      return;
    }
    if (!trilhaDe(item.id)) return;
    alterar(() => {
      item.reversoDe = { arquivo: item.arquivo, corteInicio: item.corteInicio ?? 0 };
      item.arquivo = nome;
      item.corteInicio = 0;
    });
    await carregarMidia();
    avisar('Clipe invertido. Repita "Reverter clipe" para voltar ao original.');
  }

  // Rampa de velocidade: o clipe vira 8 pedaços com velocidades em curva (rampas.js), na mesma duração.
  function rampaDeVelocidade(item, rampa) {
    if (s.bloqueada || item.tipo !== 'video') return;
    const tr = trilhaDe(item.id);
    const pedacos = Rampas.pedacosDaRampa(item, rampa, noQuadro);
    if (pedacos.some((p) => p.duracao < umQuadro() - 0.0001)) return avisar('Clipe curto demais para a rampa.');
    alterar(() => {
      // dividirItem cuida de keyframes, transições, vínculo e animações; depois cada pedaço ganha velocidade e corte.
      const partes = [item];
      for (let k = 1; k < pedacos.length; k++) {
        const atual = partes.at(-1);
        if (!dividirItem(atual, tr, pedacos[k].inicio)) break;
        partes.push(tr.itens[tr.itens.indexOf(atual) + 1]);
      }
      partes.forEach((p, k) => {
        const alvo = pedacos[k];
        p.inicio = arredondar(alvo.inicio);
        p.duracao = arredondar(alvo.duracao);
        p.corteInicio = arredondar(alvo.corteInicio);
        p.velocidade = Math.round(alvo.velocidade * 10000) / 10000;
      });
      s.sel = null;
      s.selecao = new Set(partes.map((p) => p.id));
    });
    avisar(`Rampa "${Rampas.RAMPAS[rampa].nome}" aplicada (8 pedaços, mesma duração).`);
  }

  // Fecha os vãos entre os clipes da faixa (o "Fechar lacuna" do Premiere). O que está vinculado em outras faixas
  // (o áudio do mesmo trecho) anda junto.
  const vaosDe = (trilha) => {
    const itens = [...trilha.itens].sort((a, b) => a.inicio - b.inicio);
    return itens.slice(1).some((i, k) => i.inicio > itens[k].inicio + itens[k].duracao + 0.001);
  };
  function fecharVaos(trilha) {
    alterar(() => {
      const itens = [...trilha.itens].sort((a, b) => a.inicio - b.inicio);
      let fim = itens[0]?.inicio ?? 0;
      let recuo = 0;
      for (const i of itens) {
        if (i.inicio - recuo > fim + 0.001) recuo = i.inicio - fim;
        if (recuo > 0) {
          i.inicio = arredondar(i.inicio - recuo);
          if (i.vinculo) for (const o of todosItens()) if (o !== i && o.vinculo === i.vinculo && !trilha.itens.includes(o)) o.inicio = arredondar(Math.max(0, o.inicio - recuo));
        }
        fim = i.inicio + i.duracao;
      }
    });
  }

  // Salva o quadro do cursor em PNG, no tamanho do projeto (capa do Reels, miniatura).
  async function salvarQuadroAtual() {
    if (!s.t) return;
    await salvarAgora();
    avisar('Salvando o quadro…');
    try {
      const salvo = await api.salvarQuadro({ id: s.id, segundo: noQuadro(s.tempo), nome: s.nome });
      avisar(salvo ? `Quadro salvo: ${salvo.split(/[\\/]/).pop()}` : '');
      if (salvo) setTimeout(() => qs('#tl-aviso').textContent.startsWith('Quadro salvo') && avisar(''), 5000);
    } catch (e) {
      avisar('Não salvou o quadro: ' + e.message.split('\n').at(-1));
    }
  }

  // Aninhar (como no Premiere): os selecionados viram uma sequência aninhada no lugar deles, na faixa de vídeo mais
  // baixa entre as deles. Cada faixa que tinha algo selecionado vira uma faixa dentro dela, na mesma ordem.
  function aninhar() {
    if (s.bloqueada) return;
    const alvos = todosItens().filter((i) => s.selecao.has(i.id) && !travado(i));
    const destino = s.t.trilhas.find((tr) => !ehAudio(tr) && tr.itens.some((i) => alvos.includes(i)));
    if (!destino) return avisar('Para aninhar, selecione pelo menos um clipe de vídeo, imagem ou gráfico.');
    const ini = Math.min(...alvos.map((i) => i.inicio));
    const fim = Math.max(...alvos.map((i) => i.inicio + i.duracao));
    const existentes = new Set(itensProfundos().filter((i) => i.tipo === 'aninhada').map((i) => i.nome));
    let k = 1;
    while (existentes.has(`Sequência aninhada ${String(k).padStart(2, '0')}`)) k++;
    const nome = `Sequência aninhada ${String(k).padStart(2, '0')}`;
    alterar(() => {
      const ids = new Set(alvos.map((i) => i.id));
      const trilhas = [];
      for (const tr of s.t.trilhas) {
        const itens = tr.itens.filter((i) => ids.has(i.id));
        if (!itens.length) continue;
        const dentro = (tr.transicoes ?? []).filter((x) => (!x.de || ids.has(x.de)) && (!x.para || ids.has(x.para)));
        tr.itens = tr.itens.filter((i) => !ids.has(i.id));
        // Transição entre um que entrou e um que ficou: o lado que saiu deixa de existir aqui fora.
        if (tr.transicoes) {
          tr.transicoes = tr.transicoes.filter((x) => !dentro.includes(x));
          for (const x of tr.transicoes) {
            if (ids.has(x.de)) delete x.de;
            if (ids.has(x.para)) delete x.para;
          }
          tr.transicoes = tr.transicoes.filter((x) => x.de || x.para);
          if (!tr.transicoes.length) delete tr.transicoes;
        }
        trilhas.push({ id: novoId(), tipo: ehAudio(tr) ? 'audio' : 'video', ...(tr.nome ? { nome: tr.nome } : {}), itens: itens.map((i) => ({ ...i, inicio: arredondar(i.inicio - ini) })), ...(dentro.length ? { transicoes: dentro } : {}) });
      }
      const n = { id: novoId(), tipo: 'aninhada', nome, inicio: arredondar(ini), duracao: arredondar(fim - ini), corteInicio: 0, trilhas };
      destino.itens.push(n);
      s.sel = n.id;
      s.selecao = new Set([n.id]);
    });
    avisar(`${nome}: clique com o botão direito nela para desaninhar.`);
  }

  // Recorta um item ao trecho [a, b] de dentro da aninhada (mesma conta de aninhada-nucleo.mjs).
  function recortarItem(i, a, b) {
    const ini = Math.max(i.inicio, a);
    const fim = Math.min(i.inicio + i.duracao, b);
    if (fim - ini < 0.0005) return null;
    const d = ini - i.inicio;
    const novo = { ...clonar(i), inicio: arredondar(ini - a), duracao: arredondar(fim - ini) };
    if (d > 0.0005) {
      if (comCorte(i)) novo.corteInicio = arredondar((i.corteInicio ?? 0) + d * (i.velocidade ?? 1));
      if (novo.palavras) novo.palavras = novo.palavras.map((p) => ({ ...p, inicio: p.inicio - d, fim: p.fim - d })).filter((p) => p.fim > 0);
      if (novo.keyframes) for (const k of Object.keys(novo.keyframes)) novo.keyframes[k] = novo.keyframes[k].map((x) => ({ ...x, t: arredondar(x.t - d) }));
      delete novo.entrada;
    }
    if (fim < i.inicio + i.duracao - 0.0005) delete novo.saida;
    return novo;
  }

  // Desaninhar: o conteúdo volta para a timeline no lugar da aninhada, cada faixa de dentro na primeira faixa do mesmo
  // tipo (a partir da dela) que estiver livre nesse trecho; sem nenhuma, numa nova. O que era da aninhada (movimento,
  // efeitos) não passa para os clipes.
  function desaninhar(n) {
    const tr = trilhaDe(n.id);
    if (!tr || s.bloqueada) return;
    alterar(() => {
      tr.itens.splice(tr.itens.indexOf(n), 1);
      const a = n.corteInicio ?? 0;
      const b = a + n.duracao;
      // Livre onde os clipes de dentro caem (não no trecho inteiro da aninhada).
      const livre = (faixa, itens) => !faixa.bloqueada && !faixa.itens.some((i) => itens.some((o) => i.inicio < o.inicio + o.duracao - 0.001 && i.inicio + i.duracao > o.inicio + 0.001));
      let desde = s.t.trilhas.indexOf(tr);
      let ultimaAudio = -1;
      for (const sub of n.trilhas ?? []) {
        const itens = sub.itens.map((i) => recortarItem(i, a, b)).filter(Boolean).map((i) => ({ ...i, inicio: arredondar(i.inicio + n.inicio) }));
        if (!itens.length) continue;
        const ids = new Set(itens.map((i) => i.id));
        const transicoes = (sub.transicoes ?? []).filter((x) => (!x.de || ids.has(x.de)) && (!x.para || ids.has(x.para)));
        const audio = sub.tipo === 'audio';
        const inicioBusca = audio ? ultimaAudio + 1 : desde;
        let k = s.t.trilhas.findIndex((x, j) => j >= inicioBusca && ehAudio(x) === audio && livre(x, itens));
        if (k < 0) {
          const nova = { id: novoId(), tipo: audio ? 'audio' : 'video', itens: [] };
          k = audio ? s.t.trilhas.length : Math.max(desde, s.t.trilhas.findLastIndex((x) => !ehAudio(x))) + 1;
          s.t.trilhas.splice(k, 0, nova);
        }
        const faixa = s.t.trilhas[k];
        faixa.itens.push(...itens);
        if (transicoes.length) faixa.transicoes = [...(faixa.transicoes ?? []), ...transicoes];
        if (audio) ultimaAudio = k;
        else desde = k + 1;
      }
      s.sel = null;
      s.selecao = new Set();
    });
  }

  // V: desativa os clipes selecionados (somem da prévia e do render, mas ficam na timeline, mais escuros).
  // Se algum ainda está ativo, desativa todos; se todos já estão desativados, ativa de volta.
  function alternarDesativados() {
    const alvos = todosItens().filter((i) => s.selecao.has(i.id));
    if (!alvos.length) return;
    const desativar = alvos.some((i) => !i.desativado);
    alterar(() => {
      for (const i of alvos) {
        if (desativar) i.desativado = true;
        else delete i.desativado;
      }
    });
  }

  // ---------- como no Premiere ----------

  // Pontos de edição (começo e fim de cada clipe, em todas as faixas): ↑ e ↓ andam entre eles.
  function irParaPonto(sentido) {
    // Só as faixas de destino, como no Premiere (sem nenhuma marcada, todas).
    const marcadas = s.t.trilhas.filter((tr) => !tr.semAlvo);
    const itens = (marcadas.length ? marcadas : s.t.trilhas).flatMap((tr) => tr.itens);
    const pontos = [...new Set([0, ...itens.flatMap((i) => [i.inicio, i.inicio + i.duracao]).map(arredondar)])].sort((a, b) => a - b);
    const alvo = sentido > 0 ? pontos.find((p) => p > s.tempo + 0.001) : [...pontos].reverse().find((p) => p < s.tempo - 0.001);
    if (alvo != null) irPara(alvo);
  }

  function adicionarMarcador() {
    const t = noQuadro(s.tempo);
    if ((s.t.marcadores ?? []).some((m) => Math.abs(m.tempo - t) < 0.001)) return;
    alterar(() => {
      (s.t.marcadores ??= []).push({ id: novoId(), tempo: t });
      s.t.marcadores.sort((a, b) => a.tempo - b.tempo);
    });
  }

  function irParaMarcador(sentido) {
    const tempos = (s.t.marcadores ?? []).map((m) => m.tempo);
    const alvo = sentido > 0 ? tempos.find((p) => p > s.tempo + 0.001) : [...tempos].reverse().find((p) => p < s.tempo - 0.001);
    if (alvo != null) irPara(alvo);
  }

  // Alt+setas: move os clipes selecionados um quadro (Shift: cinco).
  function empurrarSelecao(quadros) {
    const alvos = todosItens().filter((i) => s.selecao.has(i.id));
    if (!alvos.length) return;
    const d = quadros * umQuadro();
    if (alvos.some((i) => i.inicio + d < -0.0001)) return;
    alterar(() => alvos.forEach((i) => (i.inicio = arredondar(i.inicio + d))));
  }

  // Q e W, como no Premiere: tira do ponto de edição anterior até o cursor (Q) ou do cursor até o próximo (W) e fecha o
  // vão. O trecho é um só para todas as faixas envolvidas, então narração, legenda e vídeo andam juntos e não perdem a
  // sincronia. Vale para as faixas dos selecionados sob o cursor; sem eles, para as faixas de destino.
  function apararNoCursor(lado) {
    const c = s.tempo;
    const noCursor = (i) => i.inicio < c - 0.001 && i.inicio + i.duracao > c + 0.001 && !travado(i);
    const sel = todosItens().filter((i) => s.selecao.has(i.id) && noCursor(i));
    const alvos = sel.length ? sel : faixasDeDestino().flatMap((tr) => tr.itens.filter(noCursor));
    if (!alvos.length) return;
    // No quadro: legenda e vídeo raramente terminam no mesmo milissegundo, e sem isso sobrava uma lasca de clipe menor
    // que um quadro.
    const a = noQuadro(lado === 'inicio' ? Math.max(...alvos.map((i) => i.inicio)) : c);
    const b = noQuadro(lado === 'inicio' ? c : Math.min(...alvos.map((i) => i.inicio + i.duracao)));
    if (b - a < 0.001) return;
    const faixas = [...new Set(alvos.map((i) => trilhaDe(i.id)))];
    alterar(() => {
      for (const tr of faixas) removerTrecho(tr, a, b);
      s.sel = null;
      s.selecao = new Set();
    });
    if (lado === 'inicio') irPara(a);
  }

  // Tira [a, b] de uma faixa (dividindo o que cruza as bordas) e puxa o que vem depois pelo mesmo tanto.
  function removerTrecho(tr, a, b) {
    const cruza = (x) => (i) => i.inicio < x - 0.001 && i.inicio + i.duracao > x + 0.001;
    for (const i of tr.itens.filter(cruza(a))) dividirItem(i, tr, a);
    for (const i of tr.itens.filter(cruza(b))) dividirItem(i, tr, b);
    const sai = new Set(tr.itens.filter((i) => i.inicio >= a - 0.001 && i.inicio + i.duracao <= b + 0.001).map((i) => i.id));
    tr.itens = tr.itens.filter((i) => !sai.has(i.id));
    if (tr.transicoes) {
      tr.transicoes = tr.transicoes.filter((x) => !sai.has(x.de) && !sai.has(x.para));
      if (!tr.transicoes.length) delete tr.transicoes;
    }
    for (const i of tr.itens) if (i.inicio >= b - 0.001) i.inicio = arredondar(i.inicio - (b - a));
  }

  // Ctrl+Shift+K: divide todas as faixas no cursor, com ou sem seleção.
  function dividirTudo() {
    const c = s.tempo;
    const alvos = s.t.trilhas.filter((tr) => !tr.bloqueada).flatMap((tr) => tr.itens.filter((i) => i.inicio < c && i.inicio + i.duracao > c).map((i) => [i, tr]));
    if (alvos.length) alterar(() => alvos.forEach(([i, tr]) => dividirItem(i, tr, c)));
  }

  // ---------- aba de transições (como a do CapCut) ----------

  const CATEGORIAS_TRANSICAO = ['Todas', ...new Set(CATALOGO_TRANSICOES.map((x) => x[2]))];
  const SETAS = [['esq', '←', 'Para a esquerda'], ['dir', '→', 'Para a direita'], ['cima', '↑', 'Para cima'], ['baixo', '↓', 'Para baixo']];
  const nomeTransicao = (tipo) => TRANSICOES.find(([id]) => id === tipo)?.[1] ?? tipo;

  // Os selecionados; sem seleção, os clipes que começam no corte mais perto do cursor.
  function alvosDeTransicao() {
    const visuais = todosItens().filter((i) => !ehAudio(trilhaDe(i.id)) && i.tipo !== 'ajuste');
    const sel = visuais.filter((i) => s.selecao.has(i.id));
    if (sel.length) return sel.map((i) => i.id);
    const tol = Math.max(0.25, 12 / s.pps);
    return visuais.filter((i) => i.inicio > 0.001 && Math.abs(i.inicio - s.tempo) <= tol).map((i) => i.id);
  }

  // Transições de entrada dos selecionados (para mudar a duração ou a direção delas).
  function transicoesDaSelecao() {
    return [...s.selecao].map((id) => [id, trilhaDe(id)?.transicoes?.find((x) => x.para === id)]).filter(([, x]) => x);
  }

  function aplicarTransicaoDaAba(tipo) {
    if (s.bloqueada) return;
    const ids = alvosDeTransicao();
    if (!ids.length) return avisar('Selecione os clipes, ou ponha o cursor num corte entre dois clipes.');
    aplicarTransicaoEntrada(ids, tipo);
  }

  // Shift+D, como a transição de áudio padrão do Premiere: fade de saída em quem termina no corte e de entrada em quem
  // começa nele (nas faixas de áudio de destino). Com clipes de áudio selecionados, fade nas duas pontas deles.
  // shortcut: são os fadeIn/fadeOut que o áudio já tem, sem sobrepor os clipes; o volume desce no corte em vez de cruzar.
  function fadeDeAudio(dur = 0.3) {
    if (s.bloqueada) return;
    const tol = umQuadro() / 2 + 0.001;
    const c = s.tempo;
    const sel = todosItens().filter((i) => s.selecao.has(i.id) && i.tipo === 'audio' && !travado(i));
    const mudancas = [];
    if (sel.length) for (const i of sel) mudancas.push([i, 'fadeIn'], [i, 'fadeOut']);
    else {
      for (const tr of faixasDeDestino().filter((x) => ehAudio(x) && !x.bloqueada)) {
        for (const i of tr.itens) {
          if (i.tipo !== 'audio') continue;
          if (Math.abs(i.inicio + i.duracao - c) <= tol) mudancas.push([i, 'fadeOut']);
          if (Math.abs(i.inicio - c) <= tol) mudancas.push([i, 'fadeIn']);
        }
      }
    }
    if (!mudancas.length) return avisar('Selecione clipes de áudio, ou ponha o cursor num corte de uma faixa de áudio (↑ e ↓ vão até os cortes).');
    alterar(() => {
      for (const [i, campo] of mudancas) i[campo] = arredondar(Math.min(dur, i.duracao / 2));
    });
    avisar(`Fade de ${String(dur).replace('.', ',')} s em ${mudancas.length} ${mudancas.length === 1 ? 'ponta' : 'pontas'} de áudio.`);
  }

  function aplicarTransicaoATodos(tipo) {
    if (s.bloqueada || !tipo) return;
    const ids = [];
    for (const tr of s.t.trilhas) {
      if (ehAudio(tr) || tr.oculta) continue;
      for (const i of tr.itens) {
        if (!['video', 'imagem', 'bloco'].includes(i.tipo)) continue;
        const { antes } = vizinhos(i, tr);
        if (antes && Math.abs(antes.inicio + antes.duracao - i.inicio) <= MARGEM_ENCOSTO) ids.push(i.id);
      }
    }
    if (!ids.length) return avisar('Nenhum corte entre clipes encostados.');
    aplicarTransicaoEntrada(ids, tipo);
    avisar(`${nomeTransicao(tipo)} em ${ids.length} corte${ids.length === 1 ? '' : 's'}.`);
  }

  // Mudar duração ou direção na aba ajusta as transições já postas nos selecionados.
  function reaplicarNaSelecao() {
    const lista = transicoesDaSelecao();
    if (!lista.length || s.bloqueada) return;
    const porTipo = new Map();
    for (const [id, x] of lista) porTipo.set(x.tipo, [...(porTipo.get(x.tipo) ?? []), id]);
    for (const [tipo, ids] of porTipo) aplicarTransicaoEntrada(ids, tipo);
  }

  function desenharTransicoes(forcar = false) {
    const box = qs('#transicoes');
    if (!box || !s.t) return;
    if (!box.offsetParent) {
      s.trChave = null;
      return;
    }
    const lista = transicoesDaSelecao();
    // Toda edição redesenha a timeline; a aba só refaz os cards quando a seleção ou as transições dela mudam.
    const chave = JSON.stringify([[...s.selecao], lista, s.trCategoria, s.trDirecao, s.trDuracao, s.bloqueada]);
    if (!forcar && chave === s.trChave) return;
    s.trChave = chave;
    const atual = lista.length === s.selecao.size && lista.length ? lista[0][1] : null;
    s.trCategoria ??= 'Todas';
    // A última duração escolhida na aba vira o padrão (guardado neste computador), como a duração padrão do Premiere.
    s.trDuracao ??= Number(localStorage.getItem('movai.trDuracao')) || 0.5;
    s.trDirecao ??= 'esq';
    // Ao selecionar um clipe com transição, a aba mostra a duração e a direção dela.
    if (atual && s.trVista !== atual.id) {
      s.trDuracao = atual.duracao;
      if (atual.direcao) s.trDirecao = atual.direcao;
    }
    s.trVista = atual?.id ?? null;
    const novo = (tag, classe, texto) => {
      const e = document.createElement(tag);
      if (classe) e.className = classe;
      if (texto != null) e.textContent = texto;
      return e;
    };
    box.innerHTML = '';

    const cats = novo('div', 'tr-cats');
    for (const c of CATEGORIAS_TRANSICAO) {
      const b = novo('button', 'tr-cat' + (c === s.trCategoria ? ' ativa' : ''), c);
      b.type = 'button';
      b.onclick = () => {
        s.trCategoria = c;
        desenharTransicoes(true);
      };
      cats.append(b);
    }

    const ctl = novo('div', 'tr-controles');
    const linhaDur = novo('label', 'tr-dur');
    linhaDur.append(novo('span', '', 'Duração'));
    const faixa = document.createElement('input');
    faixa.type = 'range';
    faixa.min = 0.1;
    faixa.max = 3;
    faixa.step = 0.1;
    faixa.value = s.trDuracao;
    const valor = novo('span', 'tr-dur-valor', `${Number(s.trDuracao).toFixed(1).replace('.', ',')} s`);
    faixa.oninput = () => {
      s.trDuracao = Number(faixa.value);
      valor.textContent = `${s.trDuracao.toFixed(1).replace('.', ',')} s`;
    };
    faixa.onchange = () => {
      localStorage.setItem('movai.trDuracao', String(s.trDuracao));
      reaplicarNaSelecao();
    };
    linhaDur.append(faixa, valor);
    const dirs = novo('div', 'tr-dirs');
    dirs.title = 'Direção de Empurrar, Deslizar, Chicote e Cortina';
    for (const [id, seta, dica] of SETAS) {
      const b = novo('button', 'tr-dir' + (s.trDirecao === id ? ' ativa' : ''), seta);
      b.type = 'button';
      b.title = dica;
      b.onclick = () => {
        s.trDirecao = id;
        reaplicarNaSelecao();
        desenharTransicoes(true);
      };
      dirs.append(b);
    }
    const acoes = novo('div', 'tr-acoes');
    const todos = novo('button', '', 'Aplicar a todos');
    todos.type = 'button';
    const base = atual?.tipo ?? s.trUltima ?? 'cross_dissolve';
    todos.title = `Põe "${nomeTransicao(base)}" em todos os cortes entre clipes encostados`;
    todos.onclick = () => aplicarTransicaoATodos(base);
    const tirar = novo('button', '', 'Remover');
    tirar.type = 'button';
    tirar.title = 'Tira a transição de entrada dos clipes selecionados (ou do corte sob o cursor)';
    tirar.disabled = !lista.length && !alvosDeTransicao().length;
    tirar.onclick = () => aplicarTransicaoEntrada(alvosDeTransicao(), '');
    acoes.append(todos, tirar);
    ctl.append(linhaDur, dirs, acoes);

    const dica = novo('div', 'tr-dica', s.selecao.size
      ? `Clique para pôr na entrada ${s.selecao.size === 1 ? 'do clipe selecionado' : `dos ${s.selecao.size} clipes selecionados`}.`
      : 'Clique para pôr no corte sob o cursor, ou arraste até o começo de um clipe.');

    const grade = novo('div', 'tr-grade');
    for (const [id, nome, cat] of CATALOGO_TRANSICOES) {
      if (s.trCategoria !== 'Todas' && cat !== s.trCategoria) continue;
      const card = novo('div', 'tr-card' + (lista.some(([, x]) => x.tipo === id) ? ' ativa' : ''));
      card.draggable = true;
      card.title = `${nome} — clique para aplicar, arraste até um clipe`;
      const mini = novo('div', `tr-mini tr-${id} dir-${s.trDirecao}`);
      mini.append(novo('i', 'tr-a', 'A'), novo('i', 'tr-b', 'B'));
      card.append(mini, novo('span', 'tr-nome', nome));
      card.onclick = () => aplicarTransicaoDaAba(id);
      card.addEventListener('dragstart', (e) => {
        s.arrastandoEfeito = { tipo: 'transicao', id };
        e.dataTransfer.setData('text/plain', nome);
        e.dataTransfer.effectAllowed = 'copy';
      });
      card.addEventListener('dragend', () => {
        s.arrastandoEfeito = null;
        limparAlvosDeSoltar();
      });
      grade.append(card);
    }
    box.append(cats, ctl, dica, grade);
  }

  function adicionarTexto() {
    const livres = s.t.trilhas.filter((tr) => !ehAudio(tr) && !tr.itens.some((i) => ['video', 'imagem', 'legenda'].includes(i.tipo)));
    const item = {
      id: novoId(), tipo: 'texto', inicio: arredondar(s.tempo), duracao: 3, texto: 'Texto',
      estilo: { fonte: 'Montserrat', tamanho: Math.round(s.t.largura * 0.08), peso: 800, cor: '#ffffff' },
      x: 0, y: 0, entrada: { tipo: 'fade', duracao: 0.3 },
    };
    alterar(() => {
      const trilha = livres[0] ?? novaFaixa('video', { acimaDeTudo: true });
      trilha.itens.push(item);
      s.sel = item.id;
      s.selecao = new Set([item.id]);
    });
  }

  // Importa para a aba Materiais sem mexer na timeline.
  // Documento solto junto com os materiais é roteiro. Devolve o resto.
  function separarRoteiros(caminhos) {
    const documentos = caminhos.filter((c) => EXT_ROTEIRO.test(c));
    if (documentos.length) enviarRoteiros(documentos);
    return caminhos.filter((c) => !EXT_ROTEIRO.test(c));
  }

  async function enviarRoteiros(caminhos) {
    if (!caminhos.length || s.bloqueada) return;
    const id = s.id;
    avisar('Lendo o roteiro…');
    try {
      const { roteiros, erros } = await api.adicionarRoteiros({ id, caminhos });
      if (s.id !== id) return;
      s.roteiros = roteiros;
      desenharProjeto();
      avisar(erros.length ? 'Não li: ' + erros.join('; ') : 'Roteiro enviado. Clique em "Gerar legendas" para refazê-las com ele.');
    } catch (e) {
      avisar('Não li o roteiro: ' + e.message.split('\n').at(-1));
    }
  }

  async function adicionarAoProjeto(todos) {
    const caminhos = separarRoteiros(todos);
    if (!caminhos.length || s.bloqueada) return;
    const id = s.id;
    avisar('Importando…');
    const tirarLog = api.aoLog((l) => avisar(l));
    try {
      await api.importarTimeline({ id, caminhos });
      avisar('');
    } catch (e) {
      avisar('Não importou: ' + e.message);
    } finally {
      tirarLog();
    }
    if (s.id !== id) return;
    const antes = s.materiais.length;
    await carregarMateriais();
    if (s.materiais.length === antes) avisar('Nenhum material novo: não há vídeo, imagem nem áudio nesse local.');
    carregarMidia();
  }

  // Materiais novos: vídeo e imagem entram no fim da trilha de vídeo; áudio no cursor, na última trilha de áudio.
  async function adicionarArquivos(todos) {
    const caminhos = separarRoteiros(todos);
    if (!caminhos.length || s.bloqueada) return;
    const id = s.id;
    avisar('Importando…');
    const tirarLog = api.aoLog((l) => avisar(l));
    let novos;
    try {
      novos = await api.importarTimeline({ id, caminhos });
    } catch (e) {
      avisar('Não importou: ' + e.message);
      return;
    } finally {
      tirarLog();
    }
    if (s.id !== id) return;
    avisar('');
    await carregarMateriais();
    alterar(() => {
      for (const m of novos) {
        if (m.tipo === 'audio') {
          const tr = s.t.trilhas.filter((x) => x.tipo === 'audio').at(-1);
          tr?.itens.push({ id: novoId(), tipo: 'audio', arquivo: m.arquivo, inicio: arredondar(s.tempo), duracao: m.duracao ?? 5, corteInicio: 0, volume: 0.5 });
        } else {
          const tr = s.t.trilhas.find((x) => x.tipo === 'video');
          if (!tr) continue;
          const inicio = Math.max(0, ...tr.itens.map((i) => i.inicio + i.duracao));
          tr.itens.push({
            id: novoId(), tipo: m.tipo, arquivo: m.arquivo, inicio, duracao: m.tipo === 'video' ? m.duracao ?? 5 : 3, ajuste: 'cover',
            ...(m.tipo === 'video' ? { corteInicio: 0, volume: 0 } : {}),
          });
        }
      }
    });
    carregarMidia();
  }

  // ---------- materiais: arrastar para a timeline e substituir ----------

  // Materiais e Propriedades são painéis do dock: traz o pedido para a frente do grupo dele.
  function mostrarAba(aba) {
    s.aba = aba;
    Dock.mostrar(aba === 'inspetor' ? 'propriedades' : 'materiais');
  }

  async function carregarMateriais() {
    const id = s.id;
    const p = await api.projeto(id);
    if (s.id !== id) return;
    s.projetoId = p.projetoId ?? s.projetoId;
    // As narrações das outras timelines também ficam à mão, numa pasta própria.
    const narracoes = (p.narracoes ?? []).filter((n) => n.arquivo !== p.narracao?.arquivo).map((n) => ({ ...n, tipo: 'audio', pasta: 'Narrações' }));
    s.materiais = [...p.materiais, ...(p.narracao ? [{ ...p.narracao, tipo: 'audio' }] : []), ...narracoes];
    s.roteiros = p.roteiros ?? [];
    if (!s.fontes) await carregarFontes();
    if (s.id !== id) return;
    desenharMateriais();
    desenharInspetor();
    // As LUTs (.cube) também ficam em assets/: a lista vai para o Lumetri do inspetor.
    carregarLuts().then(() => s.id === id && desenharInspetor());
  }

  const materialDe = (arquivo) => s.materiais.find((m) => m.arquivo === arquivo);
  const mesmoGrupo = (a, b) => (a === 'audio') === (b === 'audio');

  function itemDoMaterial(m, inicio) {
    const base = { id: novoId(), tipo: m.tipo, arquivo: m.arquivo, inicio: arredondar(inicio) };
    if (m.tipo === 'audio') return { ...base, duracao: m.duracao ?? 5, corteInicio: 0, volume: 0.5 };
    return { ...base, duracao: m.tipo === 'video' ? m.duracao ?? 5 : 3, ajuste: 'cover', ...(m.tipo === 'video' ? { corteInicio: 0, volume: 0 } : {}) };
  }

  // Coloca na trilha pedida; se ela não aceita esse tipo, na primeira que aceita.
  function inserirMaterial(m, trilha, inicio) {
    const destino = trilha && ACEITA[trilha.tipo].includes(m.tipo) ? trilha : s.t.trilhas.find((tr) => ACEITA[tr.tipo].includes(m.tipo));
    if (!destino) return avisar('Nenhuma trilha aceita este material.');
    const item = itemDoMaterial(m, inicio);
    alterar(() => destino.itens.push(item));
    selecionar(item.id);
  }

  // Troca o arquivo e mantém lugar, efeitos e animações. O item só encolhe se o arquivo novo for mais curto.
  function trocarArquivoDoItem(item, m) {
    const vinhaDeImagem = item.tipo === 'imagem';
    item.arquivo = m.arquivo;
    item.tipo = m.tipo;
    if (m.tipo === 'imagem') {
      delete item.corteInicio;
      delete item.velocidade;
      delete item.volume;
      return;
    }
    const vel = item.velocidade ?? 1;
    const dur = m.duracao ?? item.duracao;
    item.corteInicio = arredondar(Math.max(0, Math.min(item.corteInicio ?? 0, dur - umQuadro())));
    item.duracao = arredondar(Math.min(item.duracao, (dur - item.corteInicio) / vel));
    if (vinhaDeImagem) item.volume = 0;
    for (const kfs of Object.values(item.keyframes ?? {})) for (const k of kfs) k.t = Math.min(k.t, item.duracao);
  }

  async function substituirItem(item, m) {
    if (!mesmoGrupo(item.tipo, m.tipo)) return avisar('Áudio só troca por áudio, e vídeo ou imagem por vídeo ou imagem.');
    // Vídeo novo no lugar de um clipe: como no CapCut, uma janela mostra qual trecho dele entra e deixa escolher.
    if (m.tipo === 'video' && item.tipo !== 'audio') {
      const escolha = await escolherTrechoSubstituto(item, m);
      if (!escolha) return;
      const vel = item.tipo === 'video' ? item.velocidade ?? 1 : 1;
      alterar(() => {
        trocarArquivoDoItem(item, m);
        item.corteInicio = arredondar(escolha.corte);
        item.duracao = arredondar(Math.max(umQuadro(), Math.min(escolha.duracaoItem, (escolha.durNovo - escolha.corte) / vel)));
        for (const kfs of Object.values(item.keyframes ?? {})) for (const k of kfs) k.t = Math.min(k.t, item.duracao);
      });
      carregarMidia();
      return avisar(escolha.curto ? `Trocado por ${m.arquivo}. O clipe ficou com ${segundos(item.duracao)} (o vídeo novo é mais curto).` : `Trocado por ${m.arquivo}.`);
    }
    alterar(() => trocarArquivoDoItem(item, m));
    carregarMidia();
    avisar(`Trocado por ${m.arquivo}.`);
  }

  const segundos = (x) => `${(Math.round(x * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`;
  const relogio = (x) => {
    const t = Math.max(0, x);
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  };

  // Janela de substituição: o vídeo novo inteiro numa barra, com a seleção do tamanho do clipe que sai. Arrastar a
  // seleção escolhe o momento; a prévia toca o trecho em loop. Se o vídeo novo é mais curto que o clipe, avisa a
  // duração mínima. Resolve com { corte, durNovo, duracaoItem, curto } ou null se cancelar.
  function escolherTrechoSubstituto(item, m) {
    return new Promise((resolver) => {
      const vel = item.tipo === 'video' ? item.velocidade ?? 1 : 1;
      const precisa = item.duracao * vel;
      const dlg = document.createElement('dialog');
      dlg.className = 'dlg-substituir';
      dlg.innerHTML = `
        <h2>Substituir clipe</h2>
        <p class="sub-nomes"><b class="sub-novo"></b> entra no lugar de <span class="sub-velho"></span></p>
        <div class="sub-tela"><video class="sub-video" muted playsinline preload="auto"></video><span class="sub-carregando">Carregando…</span></div>
        <div class="sub-aviso" hidden></div>
        <div class="sub-barra" title="Arraste a seleção para escolher o momento do vídeo novo">
          <div class="sub-tira"></div>
          <div class="sub-sel"><span class="sub-sel-dur"></span></div>
          <div class="sub-cursor"></div>
        </div>
        <div class="sub-info">
          <button type="button" class="sub-tocar" title="Tocar ou pausar o trecho (Espaço)">❚❚</button>
          <span class="sub-trecho"></span>
          <span class="sub-total"></span>
        </div>
        <div class="exp-rodape">
          <span class="sub-dica">Arraste a seleção para escolher o momento. Enter confirma, Esc cancela.</span>
          <span class="exp-botoes">
            <button type="button" class="sub-cancelar">Cancelar</button>
            <button type="button" class="primario sub-ok">Substituir</button>
          </span>
        </div>`;
      document.body.append(dlg);
      const $ = (c) => dlg.querySelector(c);
      const video = $('.sub-video');
      const barra = $('.sub-barra');
      const sel = $('.sub-sel');
      const cursor = $('.sub-cursor');
      $('.sub-novo').textContent = m.arquivo;
      $('.sub-velho').textContent = item.arquivo ?? 'o clipe';
      let durNovo = m.duracao || 0;
      let inicio = 0;
      let anim = 0;
      let fechado = false;
      const largura = () => Math.min(precisa, durNovo);
      const curto = () => durNovo > 0 && durNovo < precisa - umQuadro() / 2;
      const prender = (x) => Math.max(0, Math.min(Math.max(0, durNovo - largura()), x));

      const desenhar = () => {
        if (!(durNovo > 0)) return;
        sel.style.left = (inicio / durNovo) * 100 + '%';
        sel.style.width = (largura() / durNovo) * 100 + '%';
        $('.sub-sel-dur').textContent = segundos(largura());
        $('.sub-trecho').textContent = `Trecho: ${relogio(inicio)} – ${relogio(inicio + largura())}`;
        $('.sub-total').textContent = `Vídeo novo: ${segundos(durNovo)} · clipe: ${segundos(precisa)}`;
        cursor.style.left = (Math.min(video.currentTime || 0, durNovo) / durNovo) * 100 + '%';
        const aviso = $('.sub-aviso');
        aviso.hidden = !curto();
        sel.classList.toggle('curta', curto());
        $('.sub-ok').textContent = curto() ? 'Substituir mesmo assim' : 'Substituir';
        if (curto()) {
          aviso.innerHTML = `<b>Duração baixa.</b> Este clipe precisa de no mínimo <b>${segundos(precisa)}</b> de vídeo, e o vídeo novo tem ${segundos(durNovo)}. ` +
            `Se substituir, o clipe fica com ${segundos(durNovo / vel)} e sobra um vão de ${segundos((precisa - durNovo) / vel)} na timeline.`;
        }
      };

      // A prévia toca só o trecho escolhido, em loop.
      const laco = () => {
        if (fechado) return;
        if (!video.paused && video.currentTime >= inicio + largura() - 0.02) video.currentTime = inicio;
        desenhar();
        anim = requestAnimationFrame(laco);
      };
      const ir = (t) => {
        inicio = prender(t);
        if (video.readyState >= 1) video.currentTime = inicio;
        desenhar();
      };
      const tocar = (sim = video.paused) => {
        if (sim) video.play().catch(() => {});
        else video.pause();
        $('.sub-tocar').textContent = sim ? '❚❚' : '▶';
      };

      video.addEventListener('loadedmetadata', () => {
        // Sem a duração no material (arquivo recém-importado), vale a do próprio vídeo.
        const semDuracao = !(durNovo > 0);
        if (semDuracao && Number.isFinite(video.duration)) durNovo = video.duration;
        ir(semDuracao ? (item.tipo === 'video' ? item.corteInicio ?? 0 : 0) : inicio);
        $('.sub-carregando').hidden = true;
        tocar(true);
      });
      video.addEventListener('error', () => {
        $('.sub-carregando').textContent = 'A prévia deste vídeo ainda não está pronta. Dá para escolher o trecho pela barra.';
      });
      video.src = urlDaMidia(m.arquivo);

      // Arrastar a seleção (ou clicar na barra para centralizar nela).
      barra.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !(durNovo > 0)) return;
        e.preventDefault();
        const r = barra.getBoundingClientRect();
        const t = (x) => ((x - r.left) / r.width) * durNovo;
        const dentro = e.target === sel || sel.contains(e.target);
        const deslocar = dentro ? t(e.clientX) - inicio : largura() / 2;
        const tocava = !video.paused;
        video.pause();
        ir(t(e.clientX) - deslocar);
        barra.classList.add('arrastando');
        const mover = (ev) => ir(t(ev.clientX) - deslocar);
        const soltar = () => {
          barra.classList.remove('arrastando');
          window.removeEventListener('pointermove', mover);
          window.removeEventListener('pointerup', soltar);
          if (tocava) tocar(true);
        };
        window.addEventListener('pointermove', mover);
        window.addEventListener('pointerup', soltar);
      });

      // Miniaturas do vídeo novo na barra, se já existem.
      const md = s.midia[m.arquivo];
      if (md?.tira && md.quadros) {
        const tira = $('.sub-tira');
        tira.style.backgroundImage = `url("${urlArquivo(md.tira)}")`;
        tira.style.backgroundSize = '100% 100%';
      }

      const fechar = (valor) => {
        if (fechado) return;
        fechado = true;
        cancelAnimationFrame(anim);
        video.pause();
        video.removeAttribute('src');
        video.load();
        dlg.close();
        dlg.remove();
        resolver(valor);
      };
      $('.sub-tocar').onclick = () => tocar();
      $('.sub-cancelar').onclick = () => fechar(null);
      $('.sub-ok').onclick = () => {
        if (!(durNovo > 0)) return;
        fechar({ corte: inicio, durNovo, duracaoItem: item.duracao, curto: curto() });
      };
      dlg.addEventListener('cancel', (e) => {
        e.preventDefault();
        fechar(null);
      });
      dlg.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === ' ') {
          e.preventDefault();
          tocar();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          $('.sub-ok').click();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          ir(inicio + (e.key === 'ArrowRight' ? 1 : -1) * umQuadro() * (e.shiftKey ? 10 : 1));
        }
      });
      dlg.showModal();
      // Começa onde o clipe antigo começava no arquivo dele, se couber (vale mesmo antes de o vídeo carregar).
      if (durNovo > 0) inicio = prender(item.tipo === 'video' ? item.corteInicio ?? 0 : 0);
      desenhar();
      anim = requestAnimationFrame(laco);
    });
  }

  async function importarUm() {
    const [caminho] = await api.escolher({ tipo: 'materiais', multiplos: false });
    if (!caminho) return null;
    const id = s.id;
    const tirarLog = api.aoLog((l) => avisar(l));
    try {
      const [m] = await api.importarTimeline({ id, caminhos: [caminho] });
      avisar('');
      if (s.id !== id) return null;
      await carregarMateriais();
      return m ?? null;
    } catch (e) {
      avisar('Não importou: ' + e.message);
      return null;
    } finally {
      tirarLog();
    }
  }

  // Substitui o material em todos os clipes que o usam.
  async function substituirMaterial(antigo) {
    if (s.bloqueada) return;
    const m = await importarUm();
    if (!m) return;
    if (!mesmoGrupo(antigo.tipo, m.tipo)) return avisar('Áudio só troca por áudio, e vídeo ou imagem por vídeo ou imagem.');
    const alvos = todosItens().filter((i) => i.arquivo === antigo.arquivo);
    alterar(() => alvos.forEach((i) => trocarArquivoDoItem(i, m)));
    carregarMidia();
    avisar(`${m.arquivo} entrou em ${alvos.length} clipe(s).`);
  }

  // Monta a árvore a partir do campo pasta de cada material ("Feed/15.10").
  function arvoreDePastas(materiais) {
    const raiz = { nome: '', caminho: '', filhas: new Map(), itens: [] };
    for (const m of materiais) {
      let no = raiz;
      for (const nome of (m.pasta ?? '').split('/').filter(Boolean)) {
        if (!no.filhas.has(nome)) no.filhas.set(nome, { nome, caminho: no.caminho ? `${no.caminho}/${nome}` : nome, filhas: new Map(), itens: [] });
        no = no.filhas.get(nome);
      }
      no.itens.push(m);
    }
    return raiz;
  }

  const totalNaPasta = (no) => no.itens.length + [...no.filhas.values()].reduce((n, f) => n + totalNaPasta(f), 0);

  function desenharPastas(no, cartao) {
    const box = document.createElement('div');
    for (const filha of no.filhas.values()) {
      const fechada = !s.pastasAbertas.has(filha.caminho);
      const titulo = document.createElement('button');
      titulo.className = 'material-pasta';
      titulo.dataset.pasta = filha.caminho;
      titulo.title = filha.caminho;
      titulo.textContent = `${fechada ? '▸' : '▾'} 📁 ${filha.nome} (${totalNaPasta(filha)})`;
      titulo.onclick = () => {
        if (fechada) s.pastasAbertas.add(filha.caminho);
        else s.pastasAbertas.delete(filha.caminho);
        desenharMateriais();
      };
      box.append(titulo);
      if (!fechada) {
        const dentro = desenharPastas(filha, cartao);
        dentro.className = 'material-dentro';
        box.append(dentro);
      }
    }
    if (no.itens.length) {
      const grade = document.createElement('div');
      grade.className = 'materiais-grade';
      for (const m of no.itens) grade.append(cartao(m));
      box.append(grade);
    }
    return box;
  }

  function pintarMini(mini, m) {
    const midia = s.midia[m.arquivo];
    mini.classList.toggle('com-capa', m.tipo === 'imagem' || !!midia?.capa);
    if (m.tipo === 'imagem' && s.pastaAssets) mini.style.backgroundImage = `url("${urlArquivo(s.pastaAssets + '/' + m.arquivo)}")`;
    else if (midia?.capa) {
      mini.textContent = '';
      mini.style.backgroundImage = `url("${urlArquivo(midia.capa)}")`;
      mini.style.backgroundSize = '';
      mini.style.backgroundPosition = '';
    } else if (midia?.tira) {
      mini.textContent = '';
      mini.style.backgroundImage = `url("${urlArquivo(midia.tira)}")`;
      mini.style.backgroundSize = `${midia.quadros * 100}% 100%`;
      mini.style.backgroundPosition = '0 0';
    } else if (midia?.onda) {
      mini.textContent = '';
      mini.style.backgroundImage = `url("${urlArquivo(midia.onda)}")`;
      mini.style.backgroundSize = '100% 100%';
    } else mini.textContent = ICONES[m.tipo] ?? '';
  }

  // Passar o mouse pelo cartão do vídeo folheia os quadros, como no CapCut: a posição do mouse é o momento do vídeo.
  function folhear(mini, m, e) {
    const p = s.midia[m.arquivo]?.previa;
    const r = mini.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
    let linha = mini.querySelector('.mini-linha');
    if (!linha) {
      linha = document.createElement('div');
      linha.className = 'mini-linha';
      mini.append(linha);
    }
    linha.style.left = frac * 100 + '%';
    let rotulo = mini.querySelector('.mini-tempo');
    if (!rotulo && m.duracao) {
      rotulo = document.createElement('div');
      rotulo.className = 'mini-tempo';
      mini.append(rotulo);
    }
    if (rotulo) rotulo.textContent = formatarTempo(frac * m.duracao);
    if (!p) return;
    let q = mini.querySelector('.mini-folhear');
    if (!q) {
      q = document.createElement('div');
      q.className = 'mini-folhear';
      mini.prepend(q);
    }
    // Cabe inteiro no cartão (sem esticar), centralizado.
    const a = p.largura / p.altura;
    const w = Math.min(r.width, r.height * a);
    const h = w / a;
    const n = Math.floor(frac * p.quadros);
    q.style.cssText = `width:${w}px;height:${h}px;left:${(r.width - w) / 2}px;top:${(r.height - h) / 2}px;background-image:url("${urlArquivo(p.arquivo)}");background-size:${p.quadros * w}px ${h}px;background-position:${-n * w}px 0`;
  }

  function pararFolhear(mini) {
    mini.querySelectorAll('.mini-folhear, .mini-linha, .mini-tempo').forEach((x) => x.remove());
  }

  // ---------- janela de origem (clique duplo no material), como o monitor Source do Filmcraft ----------

  const fonte = { m: null, entrada: 0, saida: 0, modo: 'ambos', el: null, sobre: false, anim: 0 };
  const urlDaMidia = (arquivo) => s.proxies?.[arquivo] ?? (s.pastaAssets ? urlArquivo(s.pastaAssets + '/' + arquivo) : '');

  function criarFonte() {
    const box = document.createElement('div');
    box.id = 'fonte';
    box.className = 'fonte';
    box.hidden = true;
    box.innerHTML = `
      <div class="fonte-cab"><span class="fonte-titulo">Origem</span><span class="fonte-nome"></span><button type="button" class="fonte-fechar" title="Fechar (Esc)">×</button></div>
      <div class="fonte-tela"><video class="fonte-video" preload="auto" playsinline></video><img class="fonte-img" alt="" /><canvas class="fonte-ondas" hidden title="Arraste para marcar o trecho; arraste as bordas para ajustar; clique para ir ao ponto. Roda: zoom; Shift+roda: andar; clique duplo: tudo."></canvas></div>
      <div class="fonte-trilho" title="Clique ou arraste para ir até o momento"><div class="fonte-faixa"></div><div class="fonte-cursor"></div></div>
      <div class="fonte-ctrl">
        <span class="fonte-tempo">00:00.00</span>
        <div class="fonte-botoes">
          <button type="button" data-a="entrada" title="Marcar entrada (I)">{</button>
          <button type="button" data-a="voltar" title="Voltar um quadro">‹</button>
          <button type="button" data-a="tocar" title="Tocar ou pausar (K)">▶</button>
          <button type="button" data-a="avancar" title="Avançar um quadro">›</button>
          <button type="button" data-a="saida" title="Marcar saída (O)">}</button>
        </div>
        <span class="fonte-dur"></span>
        <select class="fonte-zoom" title="Zoom (roda do mouse em cima do vídeo; clique duplo volta a encaixar)">
          <option value="">Encaixar</option><option value="0.25">25%</option><option value="0.5">50%</option><option value="1">100%</option><option value="2">200%</option><option value="x" hidden></option>
        </select>
      </div>
      <div class="fonte-acoes">
        <div class="segmentado fonte-modo">
          <button type="button" data-v="ambos" title="O vídeo numa faixa V e o som dele numa faixa A, vinculados">Vídeo e áudio</button>
          <button type="button" data-v="video">Só vídeo</button>
          <button type="button" data-v="audio">Só áudio</button>
        </div>
        <div class="fonte-arrastar" draggable="true" title="Arraste o trecho marcado para uma faixa da timeline">⠿ Arrastar</div>
        <button type="button" class="primario" data-a="inserir" title="Insere o trecho marcado no cursor da timeline (,)">Inserir no cursor</button>
      </div>`;
    qs('#painel-origem').append(box);
    const video = box.querySelector('.fonte-video');
    const tela = box.querySelector('.fonte-tela');
    const imagem = box.querySelector('.fonte-img');
    const zoomSel = box.querySelector('.fonte-zoom');
    const prender = (x, a, b) => Math.max(a, Math.min(b, x));
    const natural = () => (fonte.m?.tipo === 'imagem' ? [imagem.naturalWidth, imagem.naturalHeight] : [video.videoWidth, video.videoHeight]);
    // Encaixar mostra o quadro inteiro; com zoom, 100% é o tamanho real do vídeo e dá para arrastar.
    fonte.enquadrar = () => {
      const el = fonte.m?.tipo === 'imagem' ? imagem : video;
      const [vw, vh] = natural();
      const W = tela.clientWidth;
      const H = tela.clientHeight;
      if (!vw || !vh || !W || !H) return;
      const esc = fonte.zoom ?? Math.min(W / vw, H / vh);
      const w = vw * esc;
      const h = vh * esc;
      const limX = Math.max(0, (w - W) / 2);
      const limY = Math.max(0, (h - H) / 2);
      fonte.pan = { x: prender(fonte.pan?.x ?? 0, -limX, limX), y: prender(fonte.pan?.y ?? 0, -limY, limY) };
      Object.assign(el.style, { width: w + 'px', height: h + 'px', left: (W - w) / 2 + fonte.pan.x + 'px', top: (H - h) / 2 + fonte.pan.y + 'px' });
      const opcao = [...zoomSel.options].find((o) => o.value !== '' && o.value !== 'x' && Math.abs(Number(o.value) - esc) < 0.001);
      const outra = zoomSel.querySelector('option[value="x"]');
      outra.hidden = fonte.zoom == null || !!opcao;
      outra.textContent = Math.round(esc * 100) + '%';
      zoomSel.value = fonte.zoom == null ? '' : opcao ? opcao.value : 'x';
      tela.classList.toggle('com-zoom', w > W + 1 || h > H + 1);
    };
    new ResizeObserver(() => {
      fonte.enquadrar();
      desenharOndaFonte();
    }).observe(tela);
    ligarOndaFonte(box, (t) => ir(t));
    video.addEventListener('loadedmetadata', () => fonte.enquadrar());
    imagem.addEventListener('load', () => fonte.enquadrar());
    zoomSel.onchange = () => {
      fonte.zoom = zoomSel.value && zoomSel.value !== 'x' ? Number(zoomSel.value) : null;
      fonte.pan = { x: 0, y: 0 };
      fonte.enquadrar();
    };
    tela.addEventListener(
      'wheel',
      (e) => {
        if (!fonte.m || fonte.m.tipo === 'audio') return;
        const [vw, vh] = natural();
        if (!vw || !vh) return;
        e.preventDefault();
        const W = tela.clientWidth;
        const H = tela.clientHeight;
        const atual = fonte.zoom ?? Math.min(W / vw, H / vh);
        const novo = prender(atual * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 0.05, 8);
        // O ponto embaixo do mouse fica parado.
        const r = tela.getBoundingClientRect();
        const mx = e.clientX - r.left - W / 2 - (fonte.pan?.x ?? 0);
        const my = e.clientY - r.top - H / 2 - (fonte.pan?.y ?? 0);
        fonte.pan = { x: (fonte.pan?.x ?? 0) - mx * (novo / atual - 1), y: (fonte.pan?.y ?? 0) - my * (novo / atual - 1) };
        fonte.zoom = novo;
        fonte.enquadrar();
      },
      { passive: false },
    );
    tela.addEventListener('dblclick', () => {
      fonte.zoom = null;
      fonte.pan = { x: 0, y: 0 };
      fonte.enquadrar();
    });
    tela.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !tela.classList.contains('com-zoom')) return;
      e.preventDefault();
      const x0 = e.clientX;
      const y0 = e.clientY;
      const p0 = { ...fonte.pan };
      tela.classList.add('arrastando');
      const mover = (ev) => {
        fonte.pan = { x: p0.x + ev.clientX - x0, y: p0.y + ev.clientY - y0 };
        fonte.enquadrar();
      };
      const soltar = () => {
        tela.classList.remove('arrastando');
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
      };
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
    });
    const tempoAtual = () => (fonte.m?.tipo === 'imagem' ? 0 : video.currentTime || 0);
    const ir = (t) => {
      if (fonte.m?.tipo === 'imagem') return;
      video.currentTime = Math.max(0, Math.min(fonte.m.duracao ?? 0, t));
      desenharFonte();
    };
    box.addEventListener('mouseenter', () => (fonte.sobre = true));
    box.addEventListener('mouseleave', () => (fonte.sobre = false));
    box.querySelector('.fonte-fechar').onclick = fecharFonte;
    const trilho = box.querySelector('.fonte-trilho');
    trilho.addEventListener('pointerdown', (e) => {
      if (!fonte.m || fonte.m.tipo === 'imagem') return;
      const r = trilho.getBoundingClientRect();
      const mover = (ev) => ir(((ev.clientX - r.left) / r.width) * (fonte.m.duracao ?? 0));
      mover(e);
      const soltar = () => {
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
      };
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
    });
    tempoArrastavel(box.querySelector('.fonte-tempo'), tempoAtual, (t) => {
      ir(t);
      desenharFonte();
    });
    box.querySelectorAll('.fonte-botoes button, .fonte-acoes button[data-a]').forEach((b) => {
      b.onclick = () => acaoFonte(b.dataset.a);
    });
    fonte.acao = (a) => {
      const um = 1 / (s.t?.fps || 30);
      if (a === 'entrada') {
        fonte.entrada = Math.min(tempoAtual(), Math.max(0, fonte.saida - um));
      } else if (a === 'saida') {
        fonte.saida = Math.max(tempoAtual(), fonte.entrada + um);
      } else if (a === 'tocar') {
        if (fonte.m?.tipo === 'imagem') return;
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      } else if (a === 'voltar') ir(tempoAtual() - um);
      else if (a === 'avancar') ir(tempoAtual() + um);
      else if (a === 'inserir') return inserirTrecho(fonte.m, trechoDaFonte(), s.tempo);
      desenharFonte();
    };
    video.addEventListener('play', () => {
      const passo = () => {
        desenharFonte();
        if (!video.paused) fonte.anim = requestAnimationFrame(passo);
      };
      passo();
    });
    video.addEventListener('pause', desenharFonte);
    video.addEventListener('loadedmetadata', desenharFonte);
    const pegar = box.querySelector('.fonte-arrastar');
    pegar.addEventListener('dragstart', (e) => {
      if (!fonte.m) return e.preventDefault();
      s.arrastando = { ...fonte.m, trecho: trechoDaFonte() };
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', fonte.m.arquivo);
    });
    pegar.addEventListener('dragend', () => {
      s.arrastando = null;
      limparAlvosDeSoltar();
    });
    fonte.el = box;
  }

  const acaoFonte = (a) => fonte.acao?.(a);
  const trechoDaFonte = () => ({ entrada: fonte.entrada, saida: fonte.saida, modo: fonte.modo });

  function modosDe(m) {
    if (m.tipo === 'audio') return ['audio'];
    if (m.tipo === 'imagem' || m.temAudio === false) return ['video'];
    return ['ambos', 'video', 'audio'];
  }

  function abrirFonte(m) {
    if (!fonte.el) criarFonte();
    const box = fonte.el;
    const video = box.querySelector('.fonte-video');
    const img = box.querySelector('.fonte-img');
    const ondas = box.querySelector('.fonte-ondas');
    fonte.m = m;
    fonte.entrada = 0;
    fonte.saida = m.tipo === 'imagem' ? 3 : m.duracao ?? 5;
    const modos = modosDe(m);
    if (!modos.includes(fonte.modo)) fonte.modo = modos[0];
    box.querySelectorAll('.fonte-modo button').forEach((b) => (b.disabled = !modos.includes(b.dataset.v)));
    segmentado(box.querySelector('.fonte-modo'), fonte.modo, (v) => (fonte.modo = v));
    box.querySelector('.fonte-nome').textContent = m.arquivo;
    box.querySelector('.fonte-nome').title = m.arquivo;
    video.pause();
    img.hidden = m.tipo !== 'imagem';
    video.hidden = m.tipo === 'imagem';
    ondas.hidden = m.tipo !== 'audio';
    fonte.picos = null;
    fonte.vista = { de: 0, ate: m.duracao || 1 };
    if (m.tipo === 'imagem') {
      video.removeAttribute('src');
      img.src = urlDaMidia(m.arquivo);
    } else {
      video.src = urlDaMidia(m.arquivo);
      video.currentTime = 0;
      if (m.tipo === 'audio') {
        const id = s.id;
        api.picosTimeline({ id, arquivo: m.arquivo }).then((picos) => {
          if (fonte.m !== m || s.id !== id) return;
          fonte.picos = picos ?? new Uint8Array(0);
          desenharOndaFonte();
        });
      }
    }
    box.hidden = false;
    fonte.zoom = null;
    fonte.pan = { x: 0, y: 0 };
    Dock.mostrar('origem');
    desenharFonte();
    fonte.enquadrar?.();
  }

  function fecharFonte() {
    if (!fonte.el) return;
    const video = fonte.el.querySelector('.fonte-video');
    video.pause();
    video.removeAttribute('src');
    video.load();
    cancelAnimationFrame(fonte.anim);
    fonte.el.hidden = true;
    fonte.m = null;
  }

  function desenharFonte() {
    if (!fonte.m || !fonte.el) return;
    const box = fonte.el;
    const video = box.querySelector('.fonte-video');
    const dur = fonte.m.tipo === 'imagem' ? fonte.saida : fonte.m.duracao || 1;
    const t = fonte.m.tipo === 'imagem' ? 0 : video.currentTime || 0;
    box.querySelector('.fonte-cursor').style.left = (t / dur) * 100 + '%';
    const faixa = box.querySelector('.fonte-faixa');
    faixa.style.left = (fonte.entrada / dur) * 100 + '%';
    faixa.style.width = ((fonte.saida - fonte.entrada) / dur) * 100 + '%';
    box.querySelector('.fonte-tempo').textContent = formatarTempo(t);
    box.querySelector('.fonte-dur').textContent = `Trecho ${formatarTempo(fonte.saida - fonte.entrada)}`;
    box.querySelector('[data-a="tocar"]').textContent = video.paused ? '▶' : '❚❚';
    box.querySelector('[data-a="inserir"]').disabled = s.bloqueada;
    // Tocando: a vista da onda acompanha o cursor, como no Premiere.
    const v = fonte.vista;
    if (fonte.m.tipo === 'audio' && v && !video.paused && (t > v.ate || t < v.de)) {
      const span = v.ate - v.de;
      fonte.vista = { de: Math.max(0, Math.min(dur - span, t)), ate: Math.max(0, Math.min(dur - span, t)) + span };
    }
    desenharOndaFonte();
  }

  // ---------- forma de onda da Origem (áudios), como o monitor Source do Premiere ----------
  // A onda ocupa a tela toda: o trecho marcado fica em azul, o resto apagado; a régua mostra os tempos da vista.
  const PICOS_POR_SEG = 200;
  const ALTURA_REGUA = 20;
  const BORDA_PEGA = 7; // px de cada lado da entrada/saída que pegam a borda

  function desenharOndaFonte() {
    const cv = fonte.el?.querySelector('.fonte-ondas');
    if (!cv || cv.hidden || !fonte.m) return;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { de, ate } = fonte.vista;
    const span = Math.max(1e-6, ate - de);
    const x = (t) => ((t - de) / span) * W;
    c.fillStyle = '#0e0e11';
    c.fillRect(0, 0, W, H);
    const xIn = x(fonte.entrada);
    const xOut = x(fonte.saida);
    c.fillStyle = 'rgba(61, 123, 242, 0.16)';
    c.fillRect(xIn, ALTURA_REGUA, xOut - xIn, H - ALTURA_REGUA);
    // régua: um rótulo a cada ~90 px, num passo redondo
    c.fillStyle = '#19191c';
    c.fillRect(0, 0, W, ALTURA_REGUA);
    const passo = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((p) => (p / span) * W >= 90) ?? 300;
    c.fillStyle = '#8a8a93';
    c.strokeStyle = '#3a3a41';
    c.font = '10px Consolas, monospace';
    c.beginPath();
    for (let t = Math.ceil(de / passo) * passo; t <= ate; t += passo) {
      const px = Math.round(x(t)) + 0.5;
      c.moveTo(px, ALTURA_REGUA - 6);
      c.lineTo(px, ALTURA_REGUA);
      c.fillText(formatarTempo(t), px + 3, 12);
    }
    c.stroke();
    // onda espelhada, um traço por pixel com o maior pico daquele pedaço
    const meio = ALTURA_REGUA + (H - ALTURA_REGUA) / 2;
    const alto = (H - ALTURA_REGUA) / 2 - 6;
    const picos = fonte.picos;
    if (!picos) {
      c.fillStyle = '#8a8a93';
      c.font = '13px "Segoe UI", sans-serif';
      c.fillText('Lendo o áudio…', 12, meio);
    } else {
      for (let px = 0; px < W; px++) {
        const t0 = de + (px / W) * span;
        const i0 = Math.floor(t0 * PICOS_POR_SEG);
        const i1 = Math.max(i0 + 1, Math.floor((de + ((px + 1) / W) * span) * PICOS_POR_SEG));
        let p = 0;
        for (let i = i0; i < i1 && i < picos.length; i++) if (picos[i] > p) p = picos[i];
        const h = Math.max(0.5, (p / 255) * alto);
        c.fillStyle = t0 >= fonte.entrada && t0 <= fonte.saida ? '#6ea0ff' : '#3b4a63';
        c.fillRect(px, meio - h, 1, h * 2);
      }
    }
    c.fillStyle = '#2c2c31';
    c.fillRect(0, meio, W, 1);
    // entrada e saída: linha, aba e o tempo
    const borda = (px, rotulo, esquerda) => {
      c.fillStyle = '#5b93f6';
      c.fillRect(Math.round(px) - 1, ALTURA_REGUA, 2, H - ALTURA_REGUA);
      c.fillRect(esquerda ? px : px - 8, ALTURA_REGUA, 8, 12);
      c.font = '11px Consolas, monospace';
      const w = c.measureText(rotulo).width + 8;
      const lx = esquerda ? px + 10 : px - 10 - w;
      c.fillStyle = 'rgba(14, 14, 17, 0.85)';
      c.fillRect(lx, H - 20, w, 16);
      c.fillStyle = '#9cc0ff';
      c.fillText(rotulo, lx + 4, H - 8);
    };
    borda(xIn, '{ ' + formatarTempo(fonte.entrada), true);
    borda(xOut, formatarTempo(fonte.saida) + ' }', false);
    // cursor
    const video = fonte.el.querySelector('.fonte-video');
    const xt = Math.round(x(video.currentTime || 0));
    c.fillStyle = '#ff4d4d';
    c.fillRect(xt, 0, 1, H);
    c.beginPath();
    c.moveTo(xt - 5, 0);
    c.lineTo(xt + 6, 0);
    c.lineTo(xt + 0.5, 7);
    c.fill();
  }

  function ligarOndaFonte(box, ir) {
    const cv = box.querySelector('.fonte-ondas');
    const dur = () => fonte.m?.duracao || 1;
    const prender = (t) => Math.max(0, Math.min(dur(), t));
    const tempoEm = (clientX) => {
      const r = cv.getBoundingClientRect();
      return prender(fonte.vista.de + ((clientX - r.left) / r.width) * (fonte.vista.ate - fonte.vista.de));
    };
    const pxDe = (t) => ((t - fonte.vista.de) / (fonte.vista.ate - fonte.vista.de)) * cv.clientWidth;
    const bordaEm = (clientX) => {
      const px = clientX - cv.getBoundingClientRect().left;
      const dIn = Math.abs(px - pxDe(fonte.entrada));
      const dOut = Math.abs(px - pxDe(fonte.saida));
      if (Math.min(dIn, dOut) > BORDA_PEGA) return null;
      return dIn <= dOut ? 'entrada' : 'saida';
    };
    cv.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      cv.style.cursor = bordaEm(e.clientX) ? 'ew-resize' : 'crosshair';
    });
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !fonte.m) return;
      e.preventDefault();
      e.stopPropagation();
      cv.setPointerCapture(e.pointerId);
      const um = 1 / (s.t?.fps || 30);
      const modo = bordaEm(e.clientX) ?? 'novo';
      const t0 = tempoEm(e.clientX);
      const x0 = e.clientX;
      let arrastou = false;
      const mover = (ev) => {
        const t = tempoEm(ev.clientX);
        if (modo === 'entrada') fonte.entrada = Math.min(t, fonte.saida - um);
        else if (modo === 'saida') fonte.saida = Math.max(t, fonte.entrada + um);
        else {
          if (!arrastou && Math.abs(ev.clientX - x0) < 4) return;
          arrastou = true;
          fonte.entrada = Math.min(t0, t);
          fonte.saida = Math.max(t0, t, fonte.entrada + um);
        }
        // O cursor vai junto com a borda que se move: o tempo dela aparece no contador.
        ir(modo === 'entrada' ? fonte.entrada : modo === 'saida' ? fonte.saida : t);
      };
      const soltar = () => {
        cv.removeEventListener('pointermove', mover);
        cv.removeEventListener('pointerup', soltar);
        cv.removeEventListener('pointercancel', soltar);
        if (modo === 'novo' && !arrastou) ir(t0);
        else desenharFonte();
      };
      cv.addEventListener('pointermove', mover);
      cv.addEventListener('pointerup', soltar);
      cv.addEventListener('pointercancel', soltar);
    });
    // Roda: zoom com o ponto do mouse parado. Shift+roda (ou roda de lado): anda na vista.
    cv.addEventListener(
      'wheel',
      (e) => {
        if (!fonte.m) return;
        e.preventDefault();
        const { de, ate } = fonte.vista;
        const span = ate - de;
        const lado = e.shiftKey ? e.deltaY : e.deltaX;
        if (lado) {
          const d = (lado / cv.clientWidth) * span;
          const novoDe = Math.max(0, Math.min(dur() - span, de + d));
          fonte.vista = { de: novoDe, ate: novoDe + span };
        } else {
          const t = tempoEm(e.clientX);
          const novo = Math.max(0.25, Math.min(dur(), span * (e.deltaY < 0 ? 1 / 1.25 : 1.25)));
          const fr = (t - de) / span;
          const novoDe = Math.max(0, Math.min(dur() - novo, t - fr * novo));
          fonte.vista = { de: novoDe, ate: novoDe + novo };
        }
        desenharOndaFonte();
      },
      { passive: false },
    );
    cv.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      fonte.vista = { de: 0, ate: dur() };
      desenharOndaFonte();
    });
  }

  // ---------- atalhos de teclado (personalizáveis: Configurações ▸ Atalhos de teclado, ou Ctrl+Alt+K) ----------
  // Cada ação tem teclas padrão; o que o usuário muda fica em config.atalhos[id] (só o que difere do padrão).
  // Formato da tecla: modificadores na ordem Ctrl, Alt, Shift e a tecla (letra maiúscula, dígito, Space, ArrowLeft…).

  const ACOES_TECLADO = [
    ['desfazer', 'Editar', 'Desfazer', ['Ctrl+Z'], () => trocarEstado(s.desfazer, s.refazer)],
    ['refazer', 'Editar', 'Refazer', ['Ctrl+Y', 'Ctrl+Shift+Z'], () => trocarEstado(s.refazer, s.desfazer)],
    ['recortar', 'Editar', 'Recortar', ['Ctrl+X'], () => copiarSelecao() && !s.bloqueada && excluir(false)],
    ['copiar', 'Editar', 'Copiar', ['Ctrl+C'], () => copiarSelecao()],
    ['colar', 'Editar', 'Colar no cursor', ['Ctrl+V'], () => colarSelecao()],
    ['colarAtributos', 'Editar', 'Colar atributos nos selecionados', ['Ctrl+Alt+V'], () => abrirColarAtributos()],
    ['selecionarTudo', 'Editar', 'Selecionar tudo', ['Ctrl+A'], () => selecionarVarios(todosItens().map((i) => i.id))],
    ['excluir', 'Editar', 'Excluir', ['Delete', 'Backspace'], () => excluir(false)],
    ['excluirFechar', 'Editar', 'Excluir e fechar o vão', ['Shift+Delete', 'Shift+Backspace'], () => excluir(true)],
    ['dividir', 'Timeline', 'Dividir no cursor', ['S', 'Ctrl+K'], () => dividir()],
    ['dividirTudo', 'Timeline', 'Dividir todas as faixas no cursor', ['Ctrl+Shift+K'], () => dividirTudo()],
    ['apararInicio', 'Timeline', 'Cortar do ponto de edição anterior até o cursor e fechar o vão (igual em todas as faixas de destino)', ['Q'], () => apararNoCursor('inicio')],
    ['apararFim', 'Timeline', 'Cortar do cursor até o próximo ponto de edição e fechar o vão (igual em todas as faixas de destino)', ['W'], () => apararNoCursor('fim')],
    ['transicaoPadrao', 'Timeline', 'Transição padrão (Dissolver) nos selecionados ou no corte', ['Ctrl+D'], () => aplicarTransicaoDaAba('cross_dissolve')],
    ['fadeAudio', 'Timeline', 'Fade de áudio nos selecionados ou no corte do cursor', ['Shift+D'], () => fadeDeAudio()],
    ['marcador', 'Timeline', 'Adicionar marcador no cursor', ['M'], () => adicionarMarcador()],
    ['empurrarEsq', 'Timeline', 'Mover os selecionados um quadro para trás', ['Alt+ArrowLeft'], () => empurrarSelecao(-1)],
    ['empurrarDir', 'Timeline', 'Mover os selecionados um quadro para a frente', ['Alt+ArrowRight'], () => empurrarSelecao(1)],
    ['empurrarEsq5', 'Timeline', 'Mover os selecionados cinco quadros para trás', ['Alt+Shift+ArrowLeft'], () => empurrarSelecao(-5)],
    ['empurrarDir5', 'Timeline', 'Mover os selecionados cinco quadros para a frente', ['Alt+Shift+ArrowRight'], () => empurrarSelecao(5)],
    ['zoomMais', 'Timeline', 'Aproximar a timeline', ['='], () => aplicarZoom(s.pps * 1.25)],
    ['zoomMenos', 'Timeline', 'Afastar a timeline', ['-'], () => aplicarZoom(s.pps / 1.25)],
    ['camadaAjuste', 'Timeline', 'Nova camada de ajuste no cursor', [], () => novaCamadaAjuste()],
    ['texto', 'Timeline', 'Adicionar texto', [], () => adicionarTexto()],
    ['ima', 'Timeline', 'Ligar ou desligar o ímã', ['Shift+S'], () => qs('#tl-ima').click()],
    ['ajustarNaTela', 'Timeline', 'Ajustar a timeline na tela', ['\\'], () => ajustarNaTela()],
    ['tocar', 'Reprodução', 'Tocar / pausar', ['Space'], () => tocarOuPausar()],
    ['shuttleTras', 'Reprodução', 'Tocar para trás (de novo: mais rápido)', ['J'], () => shuttle(-1)],
    ['shuttlePausa', 'Reprodução', 'Pausar', ['K'], () => shuttle(0)],
    ['shuttleFrente', 'Reprodução', 'Tocar para a frente (de novo: mais rápido)', ['L'], () => shuttle(1)],
    ['quadroAntes', 'Reprodução', 'Um quadro para trás', ['ArrowLeft'], () => irPara(s.tempo - 1 / fps())],
    ['quadroDepois', 'Reprodução', 'Um quadro para a frente', ['ArrowRight'], () => irPara(s.tempo + 1 / fps())],
    ['segundoAntes', 'Reprodução', 'Um segundo para trás', ['Shift+ArrowLeft'], () => irPara(s.tempo - 1)],
    ['segundoDepois', 'Reprodução', 'Um segundo para a frente', ['Shift+ArrowRight'], () => irPara(s.tempo + 1)],
    ['inicio', 'Reprodução', 'Ir para o início', ['Home'], () => irPara(0)],
    ['fim', 'Reprodução', 'Ir para o fim', ['End'], () => irPara(duracaoTotal())],
    ['pontoAntes', 'Reprodução', 'Ponto de edição anterior', ['ArrowUp'], () => irParaPonto(-1)],
    ['pontoDepois', 'Reprodução', 'Próximo ponto de edição', ['ArrowDown'], () => irParaPonto(1)],
    ['marcadorAntes', 'Reprodução', 'Marcador anterior', ['Ctrl+Shift+M'], () => irParaMarcador(-1)],
    ['marcadorDepois', 'Reprodução', 'Próximo marcador', ['Shift+M'], () => irParaMarcador(1)],
    ['desativar', 'Timeline', 'Desativar / ativar os clipes selecionados', ['V'], () => alternarDesativados()],
    ['aninhar', 'Timeline', 'Aninhar os selecionados (sequência aninhada)', ['Alt+N'], () => aninhar()],
    ['ferramenta.selecao', 'Ferramentas', 'Selecionar', ['A'], () => escolherFerramenta('selecao')],
    ['ferramenta.ripple', 'Ferramentas', 'Ripple', ['B'], () => escolherFerramenta('ripple')],
    ['ferramenta.roll', 'Ferramentas', 'Roll', ['N'], () => escolherFerramenta('roll')],
    ['ferramenta.slip', 'Ferramentas', 'Slip', ['Y'], () => escolherFerramenta('slip')],
    ['ferramenta.slide', 'Ferramentas', 'Slide', ['U'], () => escolherFerramenta('slide')],
    ['ferramenta.taxa', 'Ferramentas', 'Velocidade pela duração', ['R'], () => escolherFerramenta('taxa')],
    ['ferramenta.navalha', 'Ferramentas', 'Navalha', ['C'], () => escolherFerramenta('navalha')],
    ['salvarQuadro', 'App', 'Salvar o quadro do cursor como imagem', ['Ctrl+Shift+E'], () => salvarQuadroAtual()],
    ['atalhos', 'App', 'Atalhos de teclado', ['Ctrl+Alt+K'], () => abrirAtalhos()],
  ];
  // Valem com o mouse sobre a janela de Origem (têm prioridade sobre os da timeline ali). Esc fecha, sempre.
  const ACOES_FONTE = [
    ['fonte.entrada', 'Origem', 'Marcar entrada', ['I'], () => acaoFonte('entrada')],
    ['fonte.saida', 'Origem', 'Marcar saída', ['O'], () => acaoFonte('saida')],
    ['fonte.tocar', 'Origem', 'Tocar / pausar a origem', ['K', 'Space'], () => acaoFonte('tocar')],
    ['fonte.voltar', 'Origem', 'Um quadro para trás na origem', ['ArrowLeft'], () => acaoFonte('voltar')],
    ['fonte.avancar', 'Origem', 'Um quadro para a frente na origem', ['ArrowRight'], () => acaoFonte('avancar')],
    ['fonte.inserir', 'Origem', 'Inserir o trecho na timeline', [','], () => acaoFonte('inserir')],
  ];
  const TODAS_ACOES = [...ACOES_TECLADO, ...ACOES_FONTE];
  const contextoDe = (id) => (id.startsWith('fonte.') ? ACOES_FONTE : ACOES_TECLADO);

  function comboDe(e) {
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return null;
    let nome;
    if (/^Key[A-Z]$/.test(e.code)) nome = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) nome = e.code.slice(5);
    else if (e.code === 'Space' || e.key === ' ') nome = 'Space';
    else if (e.key.length === 1) nome = e.key.toUpperCase();
    else nome = e.key;
    return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', nome].filter(Boolean).join('+');
  }

  const NOMES_TECLAS = { Space: 'Espaço', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del', Backspace: '⌫', Escape: 'Esc', Enter: 'Enter' };
  const exibirTecla = (c) => (c ? c.split('+').map((p) => NOMES_TECLAS[p] ?? p).join('+') : '');
  const padraoDe = (id) => TODAS_ACOES.find((a) => a[0] === id)?.[3] ?? [];
  const teclasDe = (id) => estado.config?.atalhos?.[id] ?? padraoDe(id);
  const teclaDe = (id) => exibirTecla(teclasDe(id)[0]);
  const acaoDoCombo = (combo, lista) => lista.find(([id]) => teclasDe(id).includes(combo));

  // Atalhos da janela de origem com o mouse em cima dela (I e O marcam, K toca, setas andam um quadro, Esc fecha).
  function teclaDaFonte(e) {
    if (!fonte.m || !fonte.sobre) return false;
    if (e.key === 'Escape') fecharFonte();
    else {
      const acao = acaoDoCombo(comboDe(e), ACOES_FONTE);
      if (!acao) return false;
      acao[4]();
    }
    e.preventDefault();
    return true;
  }

  // Dicas dos botões com a tecla atual.
  const DICAS = [
    ['#tl-ferramentas [data-f="selecao"]', 'ferramenta.selecao', 'Selecionar, mover e aparar'],
    ['#tl-ferramentas [data-f="ripple"]', 'ferramenta.ripple', 'Ripple: apara e empurra o resto da trilha'],
    ['#tl-ferramentas [data-f="roll"]', 'ferramenta.roll', 'Roll: move o corte entre dois clipes'],
    ['#tl-ferramentas [data-f="slip"]', 'ferramenta.slip', 'Slip: troca o trecho do arquivo sem mover o clipe'],
    ['#tl-ferramentas [data-f="slide"]', 'ferramenta.slide', 'Slide: desliza o clipe entre os vizinhos'],
    ['#tl-ferramentas [data-f="taxa"]', 'ferramenta.taxa', 'Muda a velocidade esticando a ponta do clipe'],
    ['#tl-ferramentas [data-f="navalha"]', 'ferramenta.navalha', 'Navalha: clique para cortar'],
    ['#tl-dividir', 'dividir', 'Dividir no cursor'],
    ['#tl-excluir', 'excluir', 'Excluir'],
    ['#tl-copiar', 'copiar', 'Copiar os itens selecionados'],
    ['#tl-colar', 'colar', 'Colar no cursor'],
    ['#tl-desfazer', 'desfazer', 'Desfazer'],
    ['#tl-refazer', 'refazer', 'Refazer'],
    ['#tl-tocar', 'tocar', 'Tocar / pausar'],
    ['#tl-quadro', 'salvarQuadro', 'Salvar o quadro do cursor como imagem (PNG)'],
  ];
  function atualizarDicas() {
    for (const [sel, id, base] of DICAS) {
      const el = qs(sel);
      if (!el) continue;
      const t = teclasDe(id).map(exibirTecla).join(' ou ');
      el.title = t ? `${base} (${t})` : base;
    }
  }

  function listaDeAtalhos() {
    const dl = document.createElement('dl');
    dl.className = 'tl-atalhos';
    const linha = (dt, dd) => dl.append(Object.assign(document.createElement('dt'), { textContent: dt }), Object.assign(document.createElement('dd'), { textContent: dd }));
    for (const [id, , nome] of ACOES_TECLADO) {
      const t = teclasDe(id);
      if (t.length) linha(t.map(exibirTecla).join(' / '), nome);
    }
    // Do mouse: não mudam.
    linha('Ctrl+clique', 'vários itens (ou arraste um retângulo)');
    linha('Ctrl ao soltar', 'inserir em vez de sobrescrever');
    linha('Alt+arrastar', 'só o item, sem o vinculado');
    linha('Ctrl+roda', 'zoom');
    const b = document.createElement('button');
    b.textContent = 'Personalizar atalhos…';
    b.onclick = abrirAtalhos;
    const box = document.createElement('div');
    box.append(dl, b);
    return box;
  }

  async function gravarAtalhos(novos) {
    // Guarda só o que difere do padrão.
    const limpo = {};
    for (const [id, teclas] of Object.entries(novos)) if (JSON.stringify(teclas) !== JSON.stringify(padraoDe(id))) limpo[id] = teclas;
    estado.config = await api.salvarConfig({ atalhos: limpo });
    atualizarDicas();
    desenharInspetor();
  }

  function abrirAtalhos() {
    let dlg = qs('#dlg-atalhos');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-atalhos';
      dlg.className = 'dlg-atalhos';
      document.body.append(dlg);
      dlg.addEventListener('close', () => pararGravacao());
    }
    let gravando = null; // id da ação esperando a tecla
    let busca = '';
    let aviso = '';
    const atuais = () => Object.fromEntries(TODAS_ACOES.map(([id]) => [id, [...teclasDe(id)]]));
    function pararGravacao() {
      gravando = null;
      s.gravandoAtalho = false;
      window.removeEventListener('keydown', aoGravar, true);
    }
    async function aoGravar(e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        pararGravacao();
        return desenhar();
      }
      const combo = comboDe(e);
      if (!combo) return;
      const id = gravando;
      pararGravacao();
      const novos = atuais();
      const dono = contextoDe(id).find(([outro]) => outro !== id && novos[outro].includes(combo));
      if (novos[id].includes(combo)) aviso = '';
      else {
        if (dono) {
          novos[dono[0]] = novos[dono[0]].filter((c) => c !== combo);
          aviso = `${exibirTecla(combo)} saiu de "${dono[2]}" e agora é de "${TODAS_ACOES.find((a) => a[0] === id)[2]}".`;
        } else aviso = '';
        novos[id].push(combo);
        await gravarAtalhos(novos);
      }
      desenhar();
    }
    function desenhar() {
      dlg.innerHTML = '';
      const h = document.createElement('h2');
      h.textContent = 'Atalhos de teclado';
      const dica = document.createElement('p');
      dica.className = 'dlg-atalhos-dica';
      dica.textContent = 'Clique em + e pressione a tecla (com Ctrl, Alt ou Shift, se quiser). Esc cancela. Uma tecla já usada passa para a ação nova. Os de Origem valem com o mouse sobre a janela de Origem.';
      const campo = document.createElement('input');
      campo.type = 'search';
      campo.placeholder = 'Procurar ação ou tecla';
      campo.value = busca;
      campo.oninput = () => {
        busca = campo.value;
        const pos = campo.selectionStart;
        desenhar();
        const novo = dlg.querySelector('input[type=search]');
        novo.focus();
        novo.setSelectionRange(pos, pos);
      };
      dlg.append(h, dica, campo);
      if (aviso) dlg.append(Object.assign(document.createElement('p'), { className: 'dlg-atalhos-aviso', textContent: aviso }));
      const lista = document.createElement('div');
      lista.className = 'dlg-atalhos-lista';
      const q = busca.trim().toLowerCase();
      let grupo = null;
      for (const [id, g, nome] of TODAS_ACOES) {
        const teclas = teclasDe(id);
        if (q && !nome.toLowerCase().includes(q) && !teclas.some((t) => exibirTecla(t).toLowerCase().includes(q) || t.toLowerCase().includes(q))) continue;
        if (g !== grupo) {
          grupo = g;
          lista.append(Object.assign(document.createElement('h4'), { textContent: g }));
        }
        const linha = document.createElement('div');
        linha.className = 'dlg-atalho';
        const rotulo = Object.assign(document.createElement('span'), { className: 'dlg-atalho-nome', textContent: nome });
        const teclasEl = document.createElement('span');
        teclasEl.className = 'dlg-atalho-teclas';
        for (const t of teclas) {
          const chip = document.createElement('span');
          chip.className = 'dlg-tecla';
          chip.textContent = exibirTecla(t);
          const x = document.createElement('button');
          x.type = 'button';
          x.textContent = '×';
          x.title = 'Tirar esta tecla';
          x.onclick = async () => {
            const novos = atuais();
            novos[id] = novos[id].filter((c) => c !== t);
            aviso = '';
            await gravarAtalhos(novos);
            desenhar();
          };
          chip.append(x);
          teclasEl.append(chip);
        }
        if (gravando === id) teclasEl.append(Object.assign(document.createElement('span'), { className: 'dlg-tecla gravando', textContent: 'Pressione a tecla…' }));
        const mais = document.createElement('button');
        mais.type = 'button';
        mais.textContent = '+';
        mais.title = 'Adicionar uma tecla';
        mais.onclick = () => {
          pararGravacao();
          gravando = id;
          s.gravandoAtalho = true;
          window.addEventListener('keydown', aoGravar, true);
          desenhar();
        };
        const padrao = document.createElement('button');
        padrao.type = 'button';
        padrao.textContent = '↺';
        padrao.title = `Voltar ao padrão (${padraoDe(id).map(exibirTecla).join(' / ') || 'nenhuma'})`;
        padrao.disabled = JSON.stringify(teclas) === JSON.stringify(padraoDe(id));
        padrao.onclick = async () => {
          const novos = atuais();
          novos[id] = [...padraoDe(id)];
          aviso = '';
          await gravarAtalhos(novos);
          desenhar();
        };
        linha.append(rotulo, teclasEl, mais, padrao);
        lista.append(linha);
      }
      const rodape = document.createElement('div');
      rodape.className = 'linha-botoes';
      const todos = document.createElement('button');
      todos.type = 'button';
      todos.textContent = 'Restaurar todos os padrões';
      todos.onclick = async () => {
        if (!confirm('Voltar todos os atalhos ao padrão?')) return;
        aviso = '';
        await gravarAtalhos({});
        desenhar();
      };
      const fechar = document.createElement('button');
      fechar.type = 'button';
      fechar.className = 'primario';
      fechar.textContent = 'Fechar';
      fechar.onclick = () => dlg.close();
      rodape.append(todos, fechar);
      dlg.append(lista, rodape);
    }
    desenhar();
    if (!dlg.open) dlg.showModal();
  }

  // Põe o trecho marcado na timeline. Sem faixa pedida, vai na faixa de vídeo mais baixa (e na de áudio) que está
  // livre nesse intervalo; se nenhuma está, cria uma. Vídeo e áudio juntos ficam vinculados.
  function inserirTrecho(m, trecho, inicio, alvo) {
    if (!m || s.bloqueada) return;
    const dur = noQuadro(trecho.saida - trecho.entrada);
    if (!(dur > 0)) return avisar('Marque a saída depois da entrada.');
    const ini = noQuadro(Math.max(0, inicio));
    const fim = ini + dur;
    const livre = (tr) => !tr.itens.some((i) => i.inicio < fim - 0.001 && i.inicio + i.duracao > ini + 0.001);
    const faixa = (tipo) => {
      if (alvo && ehAudio(alvo) === (tipo === 'audio')) return alvo;
      const candidatas = s.t.trilhas.filter((tr) => ehAudio(tr) === (tipo === 'audio'));
      const ok = candidatas.find((tr) => livre(tr) && (tipo === 'audio' || !tr.itens.some((i) => ['texto', 'legenda', 'bloco'].includes(i.tipo))));
      return ok ?? novaFaixa(tipo);
    };
    const modo = modosDe(m).includes(trecho.modo) ? trecho.modo : modosDe(m)[0];
    const novos = [];
    alterar(() => {
      const vinculo = modo === 'ambos' ? 'k' + novoId() : undefined;
      const corte = arredondar(trecho.entrada);
      if (modo !== 'audio') {
        const item = { id: novoId(), tipo: m.tipo, arquivo: m.arquivo, inicio: ini, duracao: dur, ajuste: 'cover' };
        if (m.tipo === 'video') Object.assign(item, { corteInicio: corte, volume: 0 });
        if (vinculo) item.vinculo = vinculo;
        faixa('video').itens.push(item);
        novos.push(item.id);
      }
      if (modo !== 'video') {
        const item = { id: novoId(), tipo: 'audio', arquivo: m.arquivo, inicio: ini, duracao: dur, corteInicio: corte, volume: 1 };
        if (vinculo) item.vinculo = vinculo;
        faixa('audio').itens.push(item);
        novos.push(item.id);
      }
    });
    selecionarVarios(novos);
    carregarMidia();
  }

  function blocoRoteiro() {
    const box = document.createElement('div');
    box.className = 'materiais-roteiro';
    box.innerHTML = '<h5>Roteiro</h5><small>Base das legendas e da ordem das cenas, para todas as timelines do projeto.</small>';
    const lista = document.createElement('div');
    lista.className = 'lista-referencia';
    for (const r of s.roteiros) {
      const chip = document.createElement('div');
      chip.className = 'chip-referencia';
      chip.title = r.original ?? r.nome;
      chip.innerHTML = '<span></span><button type="button" title="Remover">×</button>';
      chip.querySelector('span').textContent = r.nome;
      chip.querySelector('button').onclick = async () => {
        if (s.bloqueada) return;
        s.roteiros = await api.removerRoteiro({ id: s.id, arquivo: r.arquivo });
        desenharProjeto();
      };
      lista.append(chip);
    }
    const enviar = document.createElement('button');
    enviar.textContent = '+ Enviar roteiro';
    enviar.title = 'PDF, Word ou texto. Pode ter os roteiros de vários áudios: cada áudio usa o trecho dele.';
    enviar.onclick = async () => enviarRoteiros(await api.escolher({ tipo: 'roteiro', multiplos: true }));
    box.append(enviar, lista);
    return box;
  }

  // Aba "Roteiro e packs": o roteiro do projeto e os packs de edição que o Claude pode usar.
  function desenharProjeto() {
    const box = qs('#projeto');
    if (!box) return;
    box.innerHTML = '';
    const packs = document.createElement('div');
    packs.className = 'materiais-roteiro';
    packs.innerHTML = '<h5>Packs de edição</h5><small>Escolha o que o Claude pode usar e traga arquivos dos packs para o projeto, sem copiar.</small>';
    const abrir = document.createElement('button');
    abrir.textContent = 'Packs de edição…';
    abrir.onclick = () => {
      if (s.bloqueada) return avisar('Espere o Claude terminar.');
      abrirPacksDoProjeto(s.id, async () => {
        await carregarMateriais();
        carregarMidia();
      });
    };
    packs.append(abrir);
    box.append(blocoRoteiro(), packs);
  }


  function desenharMateriais() {
    const box = qs('#materiais');
    box.innerHTML = '';
    const importar = document.createElement('button');
    importar.textContent = '+ Importar arquivos';
    importar.onclick = async () => adicionarAoProjeto(await api.escolher({ tipo: 'materiais', multiplos: true }));
    const pasta = document.createElement('button');
    pasta.textContent = '+ Importar pasta';
    pasta.title = 'Importa os materiais da pasta e das subpastas';
    pasta.onclick = async () => adicionarAoProjeto(await api.escolherPasta());
    // Blocos (miniaturas) ou lista (uma linha por arquivo); a escolha fica guardada neste computador.
    let vista = 'blocos';
    try {
      vista = localStorage.getItem('materiais-vista') === 'lista' ? 'lista' : 'blocos';
    } catch {}
    box.classList.toggle('lista', vista === 'lista');
    const modo = document.createElement('button');
    modo.className = 'materiais-modo';
    modo.textContent = vista === 'lista' ? '▦' : '☰';
    modo.title = vista === 'lista' ? 'Mostrar em blocos' : 'Mostrar em lista';
    modo.onclick = () => {
      try {
        localStorage.setItem('materiais-vista', vista === 'lista' ? 'blocos' : 'lista');
      } catch {}
      const rolagem = box.scrollTop;
      desenharMateriais();
      box.scrollTop = rolagem;
    };
    const botoes = document.createElement('div');
    botoes.className = 'materiais-botoes';
    botoes.append(importar, pasta, modo);
    box.append(botoes);
    desenharProjeto();
    const cartao = (m) => {
      const card = document.createElement('div');
      card.className = 'material';
      card.draggable = true;
      card.dataset.arquivo = m.arquivo;
      card.title = m.arquivo;
      const mini = document.createElement('div');
      mini.className = 'material-mini';
      pintarMini(mini, m);
      if (m.tipo !== 'imagem') {
        mini.addEventListener('mousemove', (e) => folhear(mini, m, e));
        mini.addEventListener('mouseleave', () => pararFolhear(mini));
      }
      const nome = document.createElement('div');
      nome.className = 'material-nome';
      nome.textContent = m.arquivo;
      const info = document.createElement('div');
      info.className = 'material-info';
      info.textContent = m.tipo === 'imagem' ? 'Imagem' : `${(m.duracao ?? 0).toFixed(1)} s`;
      const trocar = document.createElement('button');
      trocar.className = 'material-trocar';
      trocar.textContent = '⇄';
      trocar.title = 'Substituir este material em todos os clipes da timeline';
      trocar.onclick = (e) => {
        e.stopPropagation();
        substituirMaterial(m);
      };
      card.append(mini, nome, info, trocar);
      if (s.midia[m.arquivo]?.offline) {
        card.classList.add('offline');
        info.textContent = 'Offline: o arquivo sumiu';
        const religar = document.createElement('button');
        religar.className = 'material-religar';
        religar.textContent = 'Religar…';
        religar.title = 'Escolher o arquivo certo no disco';
        religar.onclick = (e) => {
          e.stopPropagation();
          religarArquivo(m.arquivo);
        };
        card.append(religar);
      }
      card.addEventListener('dragstart', (e) => {
        s.arrastando = m;
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', m.arquivo);
      });
      card.addEventListener('dragend', () => {
        s.arrastando = null;
        limparAlvosDeSoltar();
      });
      // Duplo clique abre a janela de origem, para marcar o trecho e escolher vídeo, áudio ou os dois.
      card.addEventListener('dblclick', () => abrirFonte(m));
      return card;
    };
    box.append(desenharPastas(arvoreDePastas(s.materiais), cartao));
    const dica = document.createElement('div');
    dica.className = 'materiais-dica';
    dica.textContent = 'Passe o mouse num vídeo para folhear. Clique duas vezes para abrir na janela de origem e escolher o trecho. Arraste para uma faixa para adicionar, ou solte em cima de um clipe para substituir o arquivo dele.';
    box.append(dica);
  }

  function limparAlvosDeSoltar() {
    document.querySelectorAll('.alvo-troca, .alvo-soltar').forEach((el) => el.classList.remove('alvo-troca', 'alvo-soltar'));
    mostrarGuia(null);
  }

  function ligarSoltarMateriais() {
    const trilhas = qs('#tl-trilhas');
    trilhas.addEventListener('dragover', (e) => {
      const m = s.arrastando;
      if (!m || s.bloqueada) return;
      e.preventDefault();
      limparAlvosDeSoltar();
      const clipe = e.target.closest('.tl-item');
      const it = clipe && todosItens().find((i) => i.id === clipe.dataset.id);
      if (!m.trecho && it?.arquivo && mesmoGrupo(it.tipo, m.tipo)) {
        clipe.classList.add('alvo-troca');
        return;
      }
      e.target.closest('.tl-pista')?.classList.add('alvo-soltar');
      mostrarGuia(imantar(tempoDoEvento(e), pontosDeImã(null)).valor);
    });
    trilhas.addEventListener('dragleave', (e) => {
      if (!trilhas.contains(e.relatedTarget)) limparAlvosDeSoltar();
    });
    trilhas.addEventListener('drop', (e) => {
      const m = s.arrastando;
      if (!m || s.bloqueada) return;
      e.preventDefault();
      limparAlvosDeSoltar();
      s.arrastando = null;
      const clipe = e.target.closest('.tl-item');
      const it = clipe && todosItens().find((i) => i.id === clipe.dataset.id);
      const pista = e.target.closest('.tl-pista');
      const tr = pista && s.t.trilhas.find((x) => x.id === pista.dataset.trilha);
      if (m.trecho) return inserirTrecho(m, m.trecho, noQuadro(imantar(tempoDoEvento(e), pontosDeImã(null)).valor), tr);
      if (it?.arquivo && mesmoGrupo(it.tipo, m.tipo)) return substituirItem(it, m);
      inserirMaterial(m, tr, noQuadro(imantar(tempoDoEvento(e), pontosDeImã(null)).valor));
    });
  }

  function secaoArquivo(item) {
    const box = document.createElement('div');
    box.className = 'ins-secao';
    box.innerHTML = '<h5>Substituir arquivo</h5>';
    const seletor = document.createElement('select');
    for (const m of s.materiais.filter((x) => mesmoGrupo(x.tipo, item.tipo))) {
      const op = document.createElement('option');
      op.value = m.arquivo;
      op.textContent = m.arquivo;
      seletor.append(op);
    }
    seletor.value = item.arquivo;
    seletor.onchange = () => {
      const m = materialDe(seletor.value);
      if (m) substituirItem(item, m);
    };
    const outro = document.createElement('button');
    outro.textContent = 'Outro arquivo…';
    outro.onclick = async () => {
      if (s.bloqueada) return;
      const m = await importarUm();
      if (m) substituirItem(item, m);
    };
    box.append(seletor, outro);
    return box;
  }

  // ---------- formato ----------

  // Posições, textos e larguras acompanham o quadro novo; vídeo com "cover" se ajusta sozinho.
  function mudarFormato(formato) {
    const alvo = FORMATOS[formato];
    if (!alvo || s.bloqueada) return;
    const [largura, altura] = alvo;
    const rx = largura / s.t.largura;
    const ry = altura / s.t.altura;
    const rm = Math.min(largura, altura) / Math.min(s.t.largura, s.t.altura);
    alterar(() => {
      for (const i of todosItens()) {
        if (i.x) i.x = arredondar(i.x * rx);
        if (i.y) i.y = arredondar(i.y * ry);
        if (i.largura) i.largura = Math.round(i.largura * rm);
        for (const k of i.keyframes?.x ?? []) k.v = arredondar(k.v * rx);
        for (const k of i.keyframes?.y ?? []) k.v = arredondar(k.v * ry);
        if (i.estilo?.tamanho) i.estilo.tamanho = Math.round(i.estilo.tamanho * rm);
        if (i.estilo?.contornoLargura) i.estilo.contornoLargura = Math.round(i.estilo.contornoLargura * rm);
      }
      s.t.largura = largura;
      s.t.altura = altura;
    });
  }

  function desenharFormato() {
    const sel = qs('#tl-formato');
    const atual = Object.keys(FORMATOS).find((f) => FORMATOS[f][0] === s.t.largura && FORMATOS[f][1] === s.t.altura);
    if (!sel.options.length) {
      for (const f of Object.keys(FORMATOS)) {
        const op = document.createElement('option');
        op.value = f;
        op.textContent = `${f} (${FORMATOS[f].join('x')})`;
        sel.append(op);
      }
    }
    sel.value = atual ?? '';
    const info = qs('#ed-info');
    info.textContent = info.textContent.replace(/\d+x\d+/, `${s.t.largura}x${s.t.altura}`);
  }

  // Transcrição de tudo o que toca na timeline (clipes com som e áudios), com os tempos dela.
  let transcrevendoTimeline = false;

  function desenharTranscricaoTimeline(r) {
    const lista = qs('#tt-lista');
    lista.replaceChildren();
    const aviso = qs('#tt-aviso');
    aviso.textContent = r.desatualizada ? 'A timeline mudou depois desta transcrição: transcreva de novo (os arquivos já transcritos não são refeitos).' : '';
    if (!r.segmentos.length) {
      const vazio = document.createElement('div');
      vazio.className = 'tt-vazio';
      vazio.textContent = 'Nenhuma fala encontrada no áudio da timeline.';
      lista.append(vazio);
    }
    // Cada palavra é um span com o índice dela em r.palavras: dá para clicar, selecionar e cortar pelo texto.
    let k = 0;
    for (const seg of r.segmentos) {
      const linha = document.createElement('div');
      linha.className = 'tt-linha';
      linha.title = seg.arquivo ?? '';
      const tempo = document.createElement('span');
      tempo.className = 'tt-tempo';
      tempo.textContent = formatarTempo(seg.inicio);
      tempo.onclick = () => irPara(seg.inicio);
      const texto = document.createElement('span');
      while (k < r.palavras.length && r.palavras[k].inicio < seg.fim - 0.001) {
        const w = document.createElement('span');
        w.className = 'tt-palavra';
        w.dataset.i = k;
        w.textContent = r.palavras[k].texto;
        texto.append(w, ' ');
        k++;
      }
      if (!texto.childNodes.length) texto.textContent = seg.texto;
      linha.append(tempo, texto);
      lista.append(linha);
    }
    s.ttSel = null;
    s.ttSugestoes = null;
    qs('#tt-sugestoes').hidden = true;
    pintarSelecaoTexto();
    qs('#tt-legendas').disabled = !r.palavras.length;
    qs('#tt-copiar').disabled = !r.segmentos.length;
    qs('#tt-resumo').textContent = (r.so ? `Só ${r.so.length} clipe${r.so.length === 1 ? '' : 's'} · ` : '') + `${r.segmentos.length} trechos · ${r.palavras.length} palavras · ${r.arquivos.length} arquivo${r.arquivos.length === 1 ? '' : 's'} com som`;
    s.transcricaoTimeline = r;
    qs('#tt-corpo').dataset.estado = 'pronto';
  }

  // ---------- edição pelo texto (dentro da janela de transcrição) ----------

  function pintarSelecaoTexto() {
    const sel = s.ttSel;
    const marcadas = new Set((s.ttSugestoes ?? []).filter((x) => x.marcada).flatMap((x) => x.indices));
    for (const w of qs('#tt-lista').querySelectorAll('.tt-palavra')) {
      const i = Number(w.dataset.i);
      w.classList.toggle('sel', !!sel && i >= sel[0] && i <= sel[1]);
      w.classList.toggle('sug', marcadas.has(i));
    }
    qs('#tt-cortar').disabled = s.bloqueada || !sel;
  }

  // Palavra que está tocando no cursor da timeline.
  function marcarPalavraAtual() {
    const r = s.transcricaoTimeline;
    if (!r || !qs('#dlg-transcricao').open) return;
    const i = r.palavras.findIndex((p) => s.tempo >= p.inicio && s.tempo < Math.max(p.fim, p.inicio + 0.05));
    if (i === s.ttAtual) return;
    qs(`#tt-lista .tt-palavra.atual`)?.classList.remove('atual');
    s.ttAtual = i;
    const el = i >= 0 && qs(`#tt-lista .tt-palavra[data-i="${i}"]`);
    if (el) {
      el.classList.add('atual');
      if (s.tocando) el.scrollIntoView({ block: 'nearest' });
    }
  }

  // Corta os trechos em todas as faixas destravadas e fecha os vãos, como "excluir e fechar o vão" em tudo.
  // Um Ctrl+Z desfaz todos. Devolve os cortes como ficaram (no grid de quadros).
  function cortarTrechos(cortes) {
    const noGrid = EdicaoTexto.juntar(cortes.map((c) => ({ inicio: noQuadro(c.inicio), fim: noQuadro(c.fim) })).filter((c) => c.fim - c.inicio > 0.001));
    if (!noGrid.length) return [];
    alterar(() => {
      for (const c of [...noGrid].reverse()) {
        const tam = c.fim - c.inicio;
        for (const tr of s.t.trilhas) {
          if (tr.bloqueada) continue;
          for (const p of [c.fim, c.inicio]) for (const i of [...tr.itens]) if (i.inicio < p - 0.001 && i.inicio + i.duracao > p + 0.001) dividirItem(i, tr, p);
          const fora = tr.itens.filter((i) => i.inicio >= c.inicio - 0.001 && i.inicio + i.duracao <= c.fim + 0.001);
          for (const i of fora) {
            tr.itens.splice(tr.itens.indexOf(i), 1);
            if (tr.transicoes) tr.transicoes = tr.transicoes.filter((x) => x.de !== i.id && x.para !== i.id);
          }
          if (tr.transicoes && !tr.transicoes.length) delete tr.transicoes;
          for (const i of tr.itens) if (i.inicio >= c.fim - 0.001) i.inicio = arredondar(i.inicio - tam);
        }
        if (s.t.marcadores) {
          s.t.marcadores = s.t.marcadores.filter((m) => m.tempo < c.inicio || m.tempo >= c.fim);
          for (const m of s.t.marcadores) if (m.tempo >= c.fim) m.tempo = arredondar(m.tempo - tam);
        }
      }
      s.sel = null;
      s.selecao = new Set();
    });
    return noGrid;
  }

  // Depois do corte, a transcrição da janela anda junto (sem transcrever de novo).
  function aplicarCortesDoTexto(cortes) {
    if (s.bloqueada || !cortes.length) return;
    const feitos = cortarTrechos(cortes);
    if (!feitos.length) return;
    const r = s.transcricaoTimeline;
    // Cada palavra leva o trecho (segmento) a que pertence; os trechos são refeitos com as que sobraram.
    let n = 0;
    const comTrecho = r.palavras.map((p) => {
      while (n < r.segmentos.length - 1 && p.inicio >= r.segmentos[n].fim - 0.001) n++;
      return { ...p, trecho: n };
    });
    const palavras = EdicaoTexto.ajustarPalavras(comTrecho, feitos);
    const segmentos = r.segmentos
      .map((seg, k) => {
        const d = palavras.filter((p) => p.trecho === k);
        return d.length ? { ...seg, inicio: d[0].inicio, fim: d.at(-1).fim, texto: d.map((p) => p.texto).join(' ') } : null;
      })
      .filter(Boolean);
    const total = feitos.reduce((a, c) => a + c.fim - c.inicio, 0);
    desenharTranscricaoTimeline({ ...r, palavras, segmentos, desatualizada: false });
    avisar(`${feitos.length} ${feitos.length === 1 ? 'corte feito' : 'cortes feitos'} pelo texto (${total.toFixed(1)} s a menos). Ctrl+Z desfaz.`);
  }

  function desenharSugestoes() {
    const box = qs('#tt-sugestoes');
    const lista = s.ttSugestoes ?? [];
    box.hidden = false;
    box.replaceChildren();
    if (!lista.length) {
      box.textContent = 'Nenhum vício ou repetição encontrado.';
      return;
    }
    const r = s.transcricaoTimeline;
    for (const sug of lista) {
      const l = document.createElement('label');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = sug.marcada;
      c.onchange = () => {
        sug.marcada = c.checked;
        pintarSelecaoTexto();
        contar();
      };
      const t = document.createElement('a');
      t.textContent = formatarTempo(r.palavras[sug.indices[0]].inicio);
      t.onclick = (e) => {
        e.preventDefault();
        irPara(r.palavras[sug.indices[0]].inicio);
      };
      l.append(c, t, ` ${sug.tipo === 'repeticao' ? 'Repetição' : 'Vício'}: “${sug.texto}”`);
      box.append(l);
    }
    const aplicar = document.createElement('button');
    aplicar.className = 'primario';
    const contar = () => {
      const n = lista.filter((x) => x.marcada).length;
      aplicar.textContent = `Aplicar ${n} ${n === 1 ? 'corte' : 'cortes'}`;
      aplicar.disabled = !n || s.bloqueada;
    };
    contar();
    aplicar.onclick = () => {
      const indices = lista.filter((x) => x.marcada).flatMap((x) => x.indices);
      aplicarCortesDoTexto(EdicaoTexto.intervalosDosIndices(s.transcricaoTimeline.palavras, indices));
    };
    box.append(aplicar);
  }

  function ligarEdicaoPeloTexto() {
    const lista = qs('#tt-lista');
    let ancora = null;
    let arrastou = false;
    lista.addEventListener('pointerdown', (e) => {
      const w = e.target.closest('.tt-palavra');
      if (!w || e.button !== 0) return;
      e.preventDefault();
      const i = Number(w.dataset.i);
      if (e.shiftKey && s.ttSel) {
        s.ttSel = [Math.min(ancora ?? s.ttSel[0], i), Math.max(ancora ?? s.ttSel[0], i)];
        pintarSelecaoTexto();
        return;
      }
      ancora = i;
      arrastou = false;
      s.ttSel = [i, i];
      pintarSelecaoTexto();
      const mover = (ev) => {
        const x = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.tt-palavra');
        if (!x) return;
        const j = Number(x.dataset.i);
        if (j !== i) arrastou = true;
        s.ttSel = [Math.min(ancora, j), Math.max(ancora, j)];
        pintarSelecaoTexto();
      };
      const soltar = () => {
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
        if (!arrastou) irPara(s.transcricaoTimeline.palavras[i].inicio);
      };
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
    });
    qs('#tt-cortar').onclick = () => {
      if (!s.ttSel) return;
      const [i, j] = s.ttSel;
      aplicarCortesDoTexto(EdicaoTexto.intervalosDosIndices(s.transcricaoTimeline.palavras, Array.from({ length: j - i + 1 }, (_, k) => i + k)));
    };
    qs('#tt-vicios').onclick = () => {
      const r = s.transcricaoTimeline;
      if (!r) return;
      s.ttSugestoes = EdicaoTexto.detectarVicios(r.palavras).map((x) => ({ ...x, marcada: true }));
      desenharSugestoes();
      pintarSelecaoTexto();
    };
    // Delete/Backspace com palavras selecionadas e o mouse na janela corta, como apagar o texto.
    // Fora dela, Delete continua excluindo os clipes selecionados.
    window.addEventListener(
      'keydown',
      (e) => {
        const dlg = qs('#dlg-transcricao');
        if ((e.key === 'Delete' || e.key === 'Backspace') && s.ttSel && dlg.open && dlg.matches(':hover') && !e.target.closest?.('input, textarea, select')) {
          e.preventDefault();
          e.stopImmediatePropagation();
          qs('#tt-cortar').click();
        }
      },
      true,
    );
  }

  async function abrirTranscricaoTimeline(refazer) {
    const dlg = qs('#dlg-transcricao');
    // Sem modal: dá para tocar a timeline e ver a palavra falada enquanto edita pelo texto.
    if (!dlg.open) dlg.show();
    const id = s.id;
    // Um áudio, um grupo (os clipes selecionados) ou tudo o que toca.
    const so = qs('#tt-alvo').value === 'selecao' ? [...s.ttSelecao].sort() : null;
    const salva = refazer ? null : await api.lerTranscricaoTimeline(id);
    const mesmoAlvo = salva && JSON.stringify(salva.so ?? null) === JSON.stringify(so);
    if (salva && mesmoAlvo && !salva.desatualizada) return desenharTranscricaoTimeline(salva);
    if (transcrevendoTimeline) return;
    transcrevendoTimeline = true;
    qs('#tt-estado').textContent = 'Preparando…';
    qs('#tt-corpo').dataset.estado = 'rodando';
    try {
      desenharTranscricaoTimeline(await api.transcreverTimeline({ id, so }));
      qs('#tt-corpo').dataset.estado = 'pronto';
    } catch (e) {
      const msg = String(e.message ?? e).split(String.fromCharCode(10))[0].replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      if (salva && mesmoAlvo) desenharTranscricaoTimeline(salva);
      qs('#tt-corpo').dataset.estado = salva && mesmoAlvo ? 'pronto' : 'erro';
      qs('#tt-erro').textContent = msg;
    }
    transcrevendoTimeline = false;
  }

  api.aoTranscreverTimeline((e) => {
    if (e.id === s.id) qs('#tt-estado').textContent = e.texto;
  });

  function ligarTranscricaoTimeline() {
    ligarEdicaoPeloTexto();
    qs('#tl-transcrever').onclick = async () => {
      if (s.bloqueada) return;
      await salvarAgora();
      qs('#tt-lista').replaceChildren();
      qs('#tt-resumo').textContent = '';
      qs('#tt-aviso').textContent = '';
      qs('#tt-erro').textContent = '';
      // Com clipes selecionados, já abre transcrevendo só eles (um áudio ou um grupo).
      s.ttSelecao = new Set(s.selecao);
      const alvo = qs('#tt-alvo');
      alvo.options[1].disabled = !s.ttSelecao.size;
      alvo.options[1].textContent = s.ttSelecao.size ? `Só os clipes selecionados (${s.ttSelecao.size})` : 'Só os clipes selecionados (selecione antes de abrir)';
      alvo.value = s.ttSelecao.size ? 'selecao' : 'tudo';
      abrirTranscricaoTimeline(false);
    };
    qs('#tt-iniciar').onclick = () => abrirTranscricaoTimeline(false);
    qs('#tt-alvo').onchange = () => abrirTranscricaoTimeline(false);
    qs('#tt-refazer').onclick = () => abrirTranscricaoTimeline(true);
    qs('#tt-cancelar').onclick = () => api.cancelarTranscricaoVideo();
    qs('#tt-fechar').onclick = () => qs('#dlg-transcricao').close();
    qs('#tt-copiar').onclick = async () => {
      await navigator.clipboard.writeText(s.transcricaoTimeline.segmentos.map((g) => `[${formatarTempo(g.inicio)}] ${g.texto}`).join(String.fromCharCode(10)));
      avisar('Transcrição copiada.');
    };
    qs('#tt-legendas').onclick = async () => {
      qs('#dlg-transcricao').close();
      if (s.bloqueada) return;
      await salvarAgora();
      guardarEstado();
      try {
        const resumo = await api.legendasTimeline({ id: s.id, opcoes: { daTimeline: true } });
        usarRaiz(await api.lerTimeline(s.id));
        s.sel = null;
        atualizarPrevia();
        desenhar();
        avisar(resumo);
      } catch (e) {
        s.desfazer.pop();
        avisar(e.message.split(String.fromCharCode(10)).at(-1).replace(/^Error: /, ''));
      }
    };
  }

  async function gerarLegendas() {
    if (s.bloqueada) return;
    await salvarAgora();
    guardarEstado();
    try {
      const resumo = await api.legendasTimeline({ id: s.id });
      usarRaiz(await api.lerTimeline(s.id));
      s.sel = null;
      atualizarPrevia();
      desenhar();
      avisar(resumo);
    } catch (e) {
      s.desfazer.pop();
      avisar(e.message.split('\n').at(-1).replace(/^Error: /, ''));
    }
  }

  function aplicarZoom(pps, ancoraX) {
    const corpo = qs('#tl-corpo');
    const x = ancoraX ?? corpo.clientWidth / 2;
    const seg = (corpo.scrollLeft + x - LARGURA_CAB) / s.pps;
    s.pps = Math.max(4, Math.min(400, pps));
    qs('#tl-zoom').value = Math.log(s.pps);
    desenhar();
    corpo.scrollLeft = seg * s.pps + LARGURA_CAB - x;
  }

  function ajustarNaTela() {
    const largura = qs('#tl-corpo').clientWidth - LARGURA_CAB - 30;
    aplicarZoom(Math.max(4, largura / duracaoTotal()), 0);
    qs('#tl-corpo').scrollLeft = 0;
  }

  // ---------- inspetor ----------

  const COMUNS_VISUAIS = [
    ['x', 'Posição X', 'num'], ['y', 'Posição Y', 'num'], ['escala', 'Escala', 'num', 0.05, 1],
    ['rotacao', 'Rotação', 'num'], ['opacidade', 'Opacidade', 'faixa', 1], ['mesclagem', 'Mesclagem', MESCLAGENS],
    ['entrada.tipo', 'Entrada', ANIMACOES], ['entrada.duracao', 'Duração da entrada', 'num', 0.05, 0.3],
    ['saida.tipo', 'Saída', ANIMACOES], ['saida.duracao', 'Duração da saída', 'num', 0.05, 0.3],
  ];
  const ESTILO = [
    ['estilo.fonte', 'Fonte', 'fonte'], ['estilo.tamanho', 'Tamanho', 'num'], ['estilo.peso', 'Peso', ['400', '600', '800']],
    ['estilo.cor', 'Cor', 'cor'], ['estilo.contorno', 'Contorno', 'cor'], ['estilo.contornoLargura', 'Largura do contorno', 'num'],
    ['estilo.maiusculas', 'Maiúsculas', 'marca'],
    // O render já desenhava estes (estiloTexto em TimelineVideo.tsx); só o Claude conseguia mexer.
    ['estilo.alinhamento', 'Alinhamento', [['', 'Centro'], ['left', 'Esquerda'], ['right', 'Direita']]],
    ['estilo.entrelinha', 'Entrelinha', 'num', 0.05, 1.15],
    ['estilo.sombra', 'Sombra', [['', 'Sem sombra'], ['0 4px 14px rgba(0,0,0,0.6)', 'Suave'], ['0 6px 0 rgba(0,0,0,0.9)', 'Dura'], ['0 0 18px rgba(255,255,255,0.85)', 'Brilho']]],
    ['estilo.fundo', 'Caixa de fundo', [['', 'Sem caixa'], ['rgba(0,0,0,0.55)', 'Preta translúcida'], ['#000000', 'Preta'], ['#ffffff', 'Branca'], ['#ffd400', 'Amarela']]],
  ];
  const CAMPOS = {
    video: [['corteInicio', 'Corte no arquivo', 'num', 0.1], ['velocidade', 'Velocidade', 'num', 0.1, 1], ['volume', 'Volume', 'faixa', 0], ['ajuste', 'Ajuste', ['cover', 'contain']], ...COMUNS_VISUAIS],
    imagem: [['ajuste', 'Ajuste', ['contain', 'cover']], ['largura', 'Largura (px)', 'num'], ...COMUNS_VISUAIS],
    audio: [['corteInicio', 'Corte no arquivo', 'num', 0.1], ['volume', 'Volume', 'faixa', 1], ['fadeIn', 'Fade de entrada (s)', 'num', 0.1], ['fadeOut', 'Fade de saída (s)', 'num', 0.1], ['abaixar', 'Abaixar sob a voz', 'abaixar']],
    texto: [['texto', 'Texto', 'area'], ...ESTILO, ...COMUNS_VISUAIS],
    legenda: [['texto', 'Texto', 'area'], ...ESTILO, ['estilo.corDestaque', 'Cor da palavra falada', 'cor'], ['estilo.destaque', 'Destaque da palavra', ['cor', 'fundo', 'escala']], ['estilo.caracteresPorLinha', 'Caracteres por linha', 'num', 1], ['estilo.maxLinhas', 'Máximo de linhas', ['1', '2']], ['x', 'Posição X', 'num'], ['y', 'Posição Y', 'num']],
    bloco: [['props', 'Propriedades (JSON)', 'json'], ...COMUNS_VISUAIS],
    ajuste: [],
    aninhada: [['nome', 'Nome', 'area'], ['corteInicio', 'Corte dentro da aninhada', 'num', 0.1], ...COMUNS_VISUAIS],
  };

  // Liga-se o efeito pela marca; os campos só aparecem com ele ligado.
  const EFEITOS = [
    ['cor', 'Lumetri Color', [
      ['temperatura', 'Temperatura', 1, 0], ['matiz', 'Matiz', 1, 0], ['exposicao', 'Exposição', 0.1, 0], ['contraste', 'Contraste', 1, 0],
      ['destaques', 'Destaques', 1, 0], ['sombras', 'Sombras', 1, 0], ['brancos', 'Brancos', 1, 0], ['pretos', 'Pretos', 1, 0],
      ['saturacao', 'Saturação', 1, 100], ['vibracao', 'Vibração', 1, 0],
    ]],
    ['desfoque', 'Desfoque', [['raio', 'Quantidade', 1, 10]]],
    ['corte', 'Recorte (%)', [['esquerda', 'Esquerda', 1, 0], ['cima', 'Cima', 1, 0], ['direita', 'Direita', 1, 0], ['baixo', 'Baixo', 1, 0]]],
    ['vinheta', 'Vinheta', [['quantidade', 'Quantidade', 1, -50]]],
    ['pb', 'Preto e branco'],
    ['inverter', 'Inverter'],
    ['espelhoH', 'Espelhar na horizontal'],
    ['espelhoV', 'Espelhar na vertical'],
  ];

  function secaoEfeitos(item) {
    const box = document.createElement('div');
    box.className = 'ins-secao';
    box.innerHTML = '<h5>Efeitos</h5>';
    for (const [id, nome, campos] of EFEITOS) {
      if (!efeitoCabe(item, id)) continue;
      const linha = document.createElement('label');
      linha.className = 'ins-marca';
      const marca = document.createElement('input');
      marca.type = 'checkbox';
      marca.checked = !!item.efeitos?.[id];
      marca.onchange = () =>
        alterar(() => {
          item.efeitos ??= {};
          // Desligar guarda os valores e keyframes à parte (efeitosGuardados, que o render não lê); religar devolve
          // tudo, como o fx do Premiere. Antes, desligar apagava o ajuste.
          // shortcut: os keyframes guardados não acompanham aparar ou dividir o clipe com o efeito desligado; se isso
          // incomodar, guardar os tempos relativos ao arquivo em vez de ao clipe.
          const guardado = item.efeitosGuardados?.[id];
          if (marca.checked && guardado) {
            item.efeitos[id] = guardado.valor;
            if (guardado.keyframes) Object.assign((item.keyframes ??= {}), guardado.keyframes);
            delete item.efeitosGuardados[id];
            if (!Object.keys(item.efeitosGuardados).length) delete item.efeitosGuardados;
          } else if (marca.checked) item.efeitos[id] = campos ? Object.fromEntries(campos.map(([c, , , p]) => [c, p])) : true;
          else {
            const keyframes = {};
            for (const p of Object.keys(item.keyframes ?? {})) if (p.startsWith(`efeitos.${id}.`)) (keyframes[p] = item.keyframes[p]), delete item.keyframes[p];
            (item.efeitosGuardados ??= {})[id] = { valor: item.efeitos[id], ...(Object.keys(keyframes).length ? { keyframes } : {}) };
            delete item.efeitos[id];
            limparKeyframes(item);
          }
          if (!Object.keys(item.efeitos).length) delete item.efeitos;
        });
      linha.append(marca, document.createTextNode(nome));
      box.append(linha);
      if (marca.checked && campos) for (const [c, rotulo, passo] of campos) box.append(criarCampo(item, [`efeitos.${id}.${c}`, rotulo, 'num', passo]));
      if (marca.checked && id === 'cor') box.append(camposDaLut(item));
    }
    for (const e of item.filmcraft?.efeitos ?? []) {
      const aviso = document.createElement('div');
      aviso.className = 'ins-filmcraft';
      aviso.textContent = `${e.effect}: só no Filmcraft`;
      box.append(aviso);
    }
    return box;
  }

  // Quanto de arquivo sobra dos dois lados decide onde a transição cabe.
  function alinhamentoPossivel(a, b, d) {
    const folgaA = a ? sobraNoFim(a) : Infinity;
    const folgaB = b ? sobraNoInicio(b) : Infinity;
    if (folgaA >= d / 2 && folgaB >= d / 2) return 'centro';
    if (folgaB >= d) return 'fim';
    if (folgaA >= d) return 'inicio';
    return null;
  }

  function secaoTransicao(item, trilha) {
    const box = document.createElement('div');
    box.className = 'ins-secao';
    box.innerHTML = '<h5>Transição de entrada</h5>';
    const atual = (trilha.transicoes ?? []).find((x) => x.para === item.id);
    const { antes } = vizinhos(item, trilha);
    const tipo = document.createElement('select');
    const opcoes = [...TRANSICOES];
    if (atual && !opcoes.some(([id]) => id === atual.tipo)) opcoes.push([atual.tipo, `${atual.tipo} (Filmcraft)`]);
    for (const [id, nome] of opcoes) {
      const op = document.createElement('option');
      op.value = id;
      op.textContent = nome;
      tipo.append(op);
    }
    tipo.value = atual?.tipo ?? '';
    const dur = document.createElement('input');
    dur.type = 'number';
    dur.step = 0.1;
    dur.min = 0.1;
    dur.value = atual?.duracao ?? 0.5;
    const aplicar = () =>
      alterar(() => {
        trilha.transicoes = (trilha.transicoes ?? []).filter((x) => x.para !== item.id);
        if (tipo.value) {
          const d = Math.max(umQuadro(), Number(dur.value) || 0.5);
          const lugar = alinhamentoPossivel(antes, item, d);
          if (!lugar) avisar('Falta sobra de arquivo nos clipes: a transição vai ficar seca em parte. Apare as pontas para dar folga.');
          trilha.transicoes.push({
            id: atual?.id ?? novoId(), tipo: tipo.value, duracao: arredondar(d), alinhamento: lugar ?? 'centro',
            ...(antes ? { de: antes.id } : {}), para: item.id,
            ...(atual?.tipo === tipo.value && atual.filmcraft ? { filmcraft: atual.filmcraft } : {}),
            ...(atual?.direcao ? { direcao: atual.direcao } : {}),
          });
        }
        if (!trilha.transicoes.length) delete trilha.transicoes;
      });
    tipo.onchange = aplicar;
    dur.onchange = aplicar;
    const l1 = document.createElement('label');
    l1.textContent = 'Tipo';
    l1.append(tipo);
    const l2 = document.createElement('label');
    l2.textContent = 'Duração (s)';
    l2.append(dur);
    box.append(l1, l2);
    return box;
  }

  const lerCampo = (item, caminho) => caminho.split('.').reduce((o, k) => o?.[k], item);

  // Com vários itens selecionados, o painel mostra o principal e o que mudar vale para todos os que têm a mesma
  // propriedade (como o Propriedades do Premiere com vários clipes). Texto, nome e JSON de efeito ficam só no principal.
  function alvosDoCampo(item, caminho) {
    if (s.selecao.size < 2 || !s.selecao.has(item.id) || /^(texto|nome|props|palavras)$/.test(caminho)) return [item];
    return todosItens().filter((i) => s.selecao.has(i.id) && !travado(i) && (i === item || (CAMPOS[i.tipo] ?? []).some(([c]) => c === caminho)));
  }

  function gravarCampo(item, caminho, valor) {
    const partes = caminho.split('.');
    const ultimo = partes.pop();
    let o = item;
    for (const k of partes) o = o[k] ??= {};
    if (valor === '' || valor == null) delete o[ultimo];
    else o[ultimo] = valor;
    // Sem tipo de animação, o grupo inteiro sai.
    for (const a of ['entrada', 'saida']) if (item[a] && !item[a].tipo) delete item[a];
    if (caminho === 'texto' && item.palavras) sincronizarPalavras(item);
  }

  // Texto de legenda editado: com o mesmo número de palavras os tempos ficam; senão são redistribuídos.
  function sincronizarPalavras(item) {
    const novas = String(item.texto ?? '').split(/\s+/).filter(Boolean);
    if (novas.length === item.palavras.length) {
      item.palavras = item.palavras.map((p, n) => ({ ...p, texto: novas[n] }));
    } else {
      const d = item.duracao / Math.max(1, novas.length);
      item.palavras = novas.map((texto, n) => ({ texto, inicio: n * d, fim: (n + 1) * d }));
    }
  }

  function aoEditarCampo(item, caminho, valor) {
    if (s.bloqueada) return;
    if (!s.alterandoCampo) {
      guardarEstado();
      s.alterandoCampo = true;
    }
    // Parâmetro animado: o valor digitado vira keyframe no cursor.
    const kfs = item.keyframes?.[caminho];
    if (kfs?.length && typeof valor === 'number') {
      const t = tempoNoItem(item);
      const k = kfs.find((x) => naMesmaHora(x.t, t));
      if (k) k.v = valor;
      else {
        kfs.push({ t, v: valor, curva: 'linear' });
        kfs.sort((a, b) => a.t - b.t);
        desenhar();
      }
      atualizarPrevia();
      salvarDepois();
      atualizarCamposKf();
      return;
    }
    for (const alvo of alvosDoCampo(item, caminho)) gravarCampo(alvo, caminho, valor);
    atualizarPrevia();
    salvarDepois();
    const rotulo = document.querySelector(`.tl-item[data-id="${item.id}"] .tl-rotulo`);
    if (rotulo) rotulo.textContent = rotuloItem(item);
  }

  // ---------- fontes ----------
  // Do app (Google Fonts), as que o usuário adicionou e todas as instaladas no computador.
  const FONTE_ADICIONAR = '__adicionar__';
  const FONTE_ATUALIZAR = '__atualizar__';

  async function carregarFontes(atualizar = false) {
    s.fontes = await api.listarFontes(atualizar).catch(() => ({ sistema: [], minhas: [] }));
  }

  function preencherFontes(select, atual) {
    select.replaceChildren();
    const grupo = (rotulo, nomes, estilizar) => {
      if (!nomes.length) return;
      const g = document.createElement('optgroup');
      g.label = rotulo;
      for (const nome of nomes) {
        const op = new Option(nome, nome);
        if (estilizar) op.style.fontFamily = `"${nome}"`;
        g.append(op);
      }
      select.append(g);
    };
    const f = s.fontes ?? { sistema: [], minhas: [] };
    const minhas = f.minhas.map((m) => m.familia);
    const conhecidas = new Set([...FONTES, ...minhas, ...f.sistema]);
    if (atual && !conhecidas.has(atual)) select.append(new Option(`${atual} (não encontrada)`, atual));
    grupo('Do app', FONTES, false);
    grupo('Minhas fontes', minhas, false);
    grupo('Instaladas no computador', f.sistema.filter((n) => !FONTES.includes(n) && !minhas.includes(n)), true);
    const acoes = document.createElement('optgroup');
    acoes.label = 'Mais';
    acoes.append(new Option('＋ Adicionar fonte do computador…', FONTE_ADICIONAR), new Option('↻ Atualizar a lista de fontes', FONTE_ATUALIZAR));
    select.append(acoes);
    select.value = atual ?? 'Montserrat';
  }

  // Aplica a fonte escolhida. Fonte adicionada pelo usuário vai para os assets do projeto e entra em "fontes" da timeline.
  async function escolherFonte(item, caminho, select) {
    const anterior = lerCampo(item, caminho);
    let valor = select.value;
    if (valor === FONTE_ATUALIZAR) {
      await carregarFontes(true);
      preencherFontes(select, anterior);
      return;
    }
    if (valor === FONTE_ADICIONAR) {
      const r = await api.adicionarFontes();
      await carregarFontes();
      if (!r?.novas.length) {
        if (r?.ignoradas.length) avisar(`Não consegui ler: ${r.ignoradas.join(', ')}`);
        preencherFontes(select, anterior);
        return;
      }
      valor = r.novas[0];
      preencherFontes(select, valor);
      avisar(r.novas.length > 1 ? `${r.novas.length} fontes adicionadas; usando ${valor}.` : `Fonte ${valor} adicionada.`);
    }
    if (s.fontes?.minhas.some((m) => m.familia === valor)) {
      const arquivo = await api.prepararFonte({ id: s.id, familia: valor });
      if (arquivo) s.t.fontes = { ...s.t.fontes, [valor]: arquivo };
    }
    aoEditarCampo(item, caminho, valor);
  }

  function criarCampo(item, [caminho, titulo, tipo, passo, padrao]) {
    if ((tipo === 'num' || tipo === 'faixa') && caminho !== 'estilo.peso') return linhaNumerica(item, [[caminho, titulo, tipo, passo, padrao]], titulo);
    const rotulo = document.createElement('label');
    rotulo.textContent = titulo;
    const atual = lerCampo(item, caminho);
    let entrada;
    const emitir = () => {
      if (tipo === 'fonte') return escolherFonte(item, caminho, entrada);
      const bruto = entrada.type === 'checkbox' ? entrada.checked : entrada.value;
      if (tipo === 'json') {
        try {
          aoEditarCampo(item, caminho, JSON.parse(bruto || '{}'));
          entrada.classList.remove('invalido');
        } catch {
          entrada.classList.add('invalido');
        }
        return;
      }
      // Volume é digitado em % (0 a 100) e gravado de 0 a 1.
      if (tipo === 'faixa') {
        const n = Number(String(bruto).replace(',', '.'));
        if (bruto === '' || !Number.isFinite(n)) return;
        aoEditarCampo(item, caminho, Math.round(Math.max(0, Math.min(100, n))) / 100);
        return;
      }
      // Música sob a voz: "" desliga; o número é o volume (0 a 1) enquanto alguém fala.
      if (tipo === 'abaixar') return aoEditarCampo(item, caminho, bruto === '' ? '' : Number(bruto));
      const numerico = tipo === 'num' || caminho === 'estilo.peso';
      aoEditarCampo(item, caminho, numerico && bruto !== '' ? Number(bruto) : bruto === false ? '' : bruto);
    };
    if (tipo === 'fonte') {
      entrada = document.createElement('select');
      preencherFontes(entrada, atual);
    } else if (tipo === 'abaixar') {
      entrada = document.createElement('select');
      const opcoes = [['', 'Não'], ['0.5', 'Para 50 %'], ['0.3', 'Para 30 %'], ['0.2', 'Para 20 %'], ['0.1', 'Para 10 %']];
      if (atual != null && !opcoes.some(([v]) => Number(v) === atual && v !== '')) opcoes.push([String(atual), `Para ${Math.round(atual * 100)} %`]);
      for (const [v, t] of opcoes) {
        const op = document.createElement('option');
        op.value = v;
        op.textContent = t;
        entrada.append(op);
      }
      entrada.value = atual == null ? '' : opcoes.find(([v]) => v !== '' && Number(v) === atual)[0];
      rotulo.title = 'Enquanto a narração ou a fala do vídeo toca, este áudio desce para esse volume e volta depois (sons com menos de 1,5 s não contam).';
    } else if (Array.isArray(tipo)) {
      entrada = document.createElement('select');
      // Opção simples ('cover') ou par [valor, rótulo]. Um valor que o Claude pôs e não está na lista aparece como está.
      const opcoes = tipo.map((o) => (Array.isArray(o) ? o : [o, o || 'Nenhuma']));
      if (atual != null && atual !== '' && !opcoes.some(([v]) => v === String(atual))) opcoes.push([String(atual), 'Personalizado']);
      for (const [v, t] of opcoes) {
        const op = document.createElement('option');
        op.value = v;
        op.textContent = t;
        entrada.append(op);
      }
      entrada.value = atual ?? '';
    } else if (tipo === 'area' || tipo === 'json') {
      entrada = document.createElement('textarea');
      entrada.rows = tipo === 'json' ? 4 : 2;
      entrada.value = tipo === 'json' ? JSON.stringify(atual ?? {}, null, 1) : atual ?? '';
    } else {
      entrada = document.createElement('input');
      if (tipo === 'num') {
        entrada.type = 'number';
        entrada.step = passo ?? 1;
        entrada.value = atual ?? '';
        if (padrao != null) entrada.placeholder = padrao;
      } else if (tipo === 'faixa') {
        entrada.type = 'number';
        entrada.min = 0;
        entrada.max = 100;
        entrada.step = 1;
        entrada.value = Math.round((atual ?? passo ?? 1) * 100);
        rotulo.firstChild.textContent = `${titulo} (%)`;
        // Ao sair do campo, mostra o valor que ficou gravado (fora de 0 a 100 volta ao limite).
        entrada.addEventListener('blur', () => (entrada.value = Math.round((lerCampo(item, caminho) ?? passo ?? 1) * 100)));
      } else if (tipo === 'cor') {
        entrada.type = 'color';
        entrada.value = atual ?? '#ffffff';
      } else if (tipo === 'marca') {
        entrada.type = 'checkbox';
        entrada.checked = !!atual;
      }
    }
    if (tipo !== 'fonte') entrada.addEventListener('input', emitir);
    entrada.addEventListener('change', () => {
      emitir();
      s.alterandoCampo = false;
    });
    rotulo.append(entrada);
    if (ANIMAVEIS.has(caminho)) {
      const padroes = { escala: 1, opacidade: 1, volume: 1, 'efeitos.cor.saturacao': 100, 'efeitos.vinheta.quantidade': -50 };
      rotulo.append(controlesKf(item, caminho, entrada, () => lerCampo(item, caminho) ?? padroes[caminho] ?? 0));
    }
    return rotulo;
  }

  // Grupos do painel Propriedades, na ordem dos Controles de efeito do Premiere.
  const GRUPOS_PROPRIEDADES = [
    ['Texto', ['texto', 'estilo', 'props']],
    ['Movimento', ['x', 'y', 'escala', 'rotacao', 'ajuste', 'largura']],
    ['Opacidade', ['opacidade', 'mesclagem']],
    ['Animação de entrada e saída', ['entrada', 'saida']],
    ['Remapeamento de tempo', ['velocidade', 'corteInicio']],
    ['Áudio', ['volume', 'fadeIn', 'fadeOut', 'abaixar']],
  ];

  function apagarCampo(item, caminho) {
    const partes = caminho.split('.');
    const pai = partes.slice(0, -1).reduce((o, k) => o?.[k], item);
    if (pai) delete pai[partes.at(-1)];
    for (let k = partes.length - 1; k > 0; k--) {
      const o = partes.slice(0, k).reduce((x, p) => x?.[p], item);
      if (o && typeof o === 'object' && !Object.keys(o).length) delete partes.slice(0, k - 1).reduce((x, p) => x?.[p], item)[partes[k - 1]];
    }
  }

  // Cabeçalho de grupo com triângulo, selo fx e o botão de redefinir; aberto ou fechado fica lembrado.
  function cabecalhoGrupo(nome, aberto, aoRedefinir) {
    const d = document.createElement('details');
    d.className = 'pr-grupo';
    s.gruposAbertos ??= {};
    d.open = s.gruposAbertos[nome] ?? aberto;
    d.addEventListener('toggle', () => (s.gruposAbertos[nome] = d.open));
    const sum = document.createElement('summary');
    const fx = document.createElement('span');
    fx.className = 'pr-fx';
    fx.textContent = 'fx';
    const t = document.createElement('span');
    t.className = 'pr-nome';
    t.textContent = nome;
    sum.append(fx, t);
    if (aoRedefinir) {
      const r = document.createElement('button');
      r.type = 'button';
      r.className = 'pr-redefinir';
      r.textContent = '↺';
      r.title = `Redefinir ${nome} (volta ao padrão e tira os keyframes)`;
      r.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        aoRedefinir();
      };
      sum.append(r);
    }
    d.append(sum);
    return d;
  }

  function grupoPropriedades(item, nome, campos) {
    const d = cabecalhoGrupo(nome, true, () =>
      alterar(() => {
        for (const [c] of campos) {
          if (c === 'texto' || c === 'props' || c === 'nome') continue;
          for (const alvo of alvosDoCampo(item, c)) {
            apagarCampo(alvo, c);
            if (alvo.keyframes) delete alvo.keyframes[c];
            limparKeyframes(alvo);
          }
        }
      }),
    );
    const corpo = document.createElement('div');
    corpo.className = 'pr-corpo';
    const x = campos.find(([c]) => c === 'x');
    const y = campos.find(([c]) => c === 'y');
    for (const c of campos) {
      if (x && y && c === y) continue;
      if (x && y && c === x) corpo.append(linhaNumerica(item, [x, y], 'Posição'));
      else corpo.append(criarCampo(item, c));
    }
    d.append(corpo);
    return d;
  }

  // As seções que já existiam (efeitos, transição, arquivo) entram no mesmo formato de grupo.
  function grupoSecao(nome, secao, aberto = true) {
    const d = cabecalhoGrupo(nome, aberto);
    secao.querySelector(':scope > h5')?.remove();
    secao.classList.add('pr-corpo');
    d.append(secao);
    return d;
  }

  // ---------- números como os do Premiere ----------
  // Valor azul: arrastar para os lados muda (Shift 10x, Ctrl 1/10), clique para digitar, Enter grava, Esc desiste.
  // Posição e escala aparecem como no Premiere: posição em pixels a partir do canto, escala e opacidade em %.

  const PADROES_NUM = { escala: 1, opacidade: 1, velocidade: 1, 'efeitos.cor.lutIntensidade': 100 };

  function padraoDoCampo(caminho, tipo, passo, padrao) {
    if (tipo === 'faixa') return passo ?? 1;
    if (padrao != null) return padrao;
    if (caminho in PADROES_NUM) return PADROES_NUM[caminho];
    const [raiz, id, campo] = caminho.split('.');
    if (raiz === 'efeitos') {
      const p = EFEITOS.find(([x]) => x === id)?.[2]?.find(([c]) => c === campo)?.[3];
      if (p != null) return p;
    }
    return 0;
  }

  const numeroBr = (n, casas) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: false });
  const lerNumero = (txt) => Number(String(txt).trim().replace(/\s|%|°|dB$|s$/gi, '').replace(',', '.'));

  // paraTela/deTela convertem entre o valor guardado e o mostrado; arraste é quanto muda por pixel.
  function formatoDe(caminho, tipo, passo) {
    const W = s.t.largura;
    const H = s.t.altura;
    if (caminho === 'x') return { paraTela: (v) => v + W / 2, deTela: (n) => Math.round(n - W / 2), casas: 1, unidade: '', arraste: 1 };
    if (caminho === 'y') return { paraTela: (v) => v + H / 2, deTela: (n) => Math.round(n - H / 2), casas: 1, unidade: '', arraste: 1 };
    if (caminho === 'escala') return { paraTela: (v) => v * 100, deTela: (n) => Math.max(0, Math.round(n * 10) / 1000), casas: 1, unidade: '', arraste: 0.5 };
    if (caminho === 'velocidade') return { paraTela: (v) => v * 100, deTela: (n) => Math.max(0.05, Math.round(n * 10) / 1000), casas: 1, unidade: ' %', arraste: 0.5 };
    if (caminho === 'rotacao') return { paraTela: (v) => v, deTela: (n) => Math.round(n * 10) / 10, casas: 1, unidade: '°', arraste: 0.5 };
    // Volume em dB, como no Premiere: 0 dB é o som como veio (volume 1), negativo abaixa, positivo aumenta até +15 dB.
    // Guardado continua o ganho linear (10^(dB/20)); -60 dB ou menos vira mudo.
    if (caminho === 'volume') {
      return {
        paraTela: (v) => (v > 0.001 ? 20 * Math.log10(v) : -60),
        deTela: (n) => (n <= -60 ? 0 : Math.round(Math.pow(10, Math.min(15, n) / 20) * 10000) / 10000),
        casas: 1, unidade: ' dB', arraste: 0.1,
      };
    }
    if (tipo === 'faixa') return { paraTela: (v) => v * 100, deTela: (n) => Math.max(0, Math.min(1, Math.round(n * 10) / 1000)), casas: 1, unidade: ' %', arraste: 0.5 };
    if (/^(corteInicio|fadeIn|fadeOut)$/.test(caminho)) return { paraTela: (v) => v, deTela: (n) => Math.max(0, Math.round(n * 100) / 100), casas: 2, unidade: ' s', arraste: 0.01 };
    const p = passo ?? 1;
    const casas = p >= 1 ? 0 : Math.min(3, String(p).split('.')[1]?.length ?? 1);
    return { paraTela: (v) => v, deTela: (n) => Number((Math.round(n / Math.min(p, 1)) * Math.min(p, 1)).toFixed(casas)), casas, unidade: '', arraste: p };
  }

  function criarValor(item, [caminho, titulo, tipo, passo, padrao]) {
    const f = formatoDe(caminho, tipo, passo);
    const pad = padraoDoCampo(caminho, tipo, passo, padrao);
    const atual = () => {
      const kfs = item.keyframes?.[caminho];
      if (kfs?.length) return valorEm(kfs, tempoNoItem(item));
      const v = lerCampo(item, caminho);
      return typeof v === 'number' ? v : pad;
    };
    const el = document.createElement('span');
    el.className = 'pr-valor';
    el.title = `${titulo}: arraste para os lados para mudar (Shift: mais rápido, Ctrl: mais fino), ou clique para digitar`;
    const entrada = document.createElement('input');
    entrada.type = 'text';
    entrada.className = 'pr-digitar';
    entrada.hidden = true;
    const mostrar = (v) => (el.textContent = numeroBr(f.paraTela(v), f.casas) + f.unidade);
    mostrar(atual());
    entrada._definir = (v) => mostrar(v);
    const gravar = (v) => {
      aoEditarCampo(item, caminho, v);
      mostrar(v);
      agendarCaixa();
    };
    const editar = () => {
      el.hidden = true;
      entrada.hidden = false;
      entrada.value = numeroBr(f.paraTela(atual()), f.casas);
      entrada.focus();
      entrada.select();
    };
    let saindo = false;
    const sair = (gravarValor) => {
      if (saindo) return;
      saindo = true;
      const n = lerNumero(entrada.value);
      if (gravarValor && Number.isFinite(n)) gravar(f.deTela(n));
      s.alterandoCampo = false;
      entrada.hidden = true;
      el.hidden = false;
      saindo = false;
    };
    entrada.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') sair(true);
      if (e.key === 'Escape') sair(false);
    });
    entrada.addEventListener('blur', () => sair(true));
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || s.bloqueada) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const v0 = f.paraTela(atual());
      let mexeu = false;
      let quadro = 0;
      let ultimo = e;
      s.alterandoCampo = false;
      s.arrastandoValor = true;
      const aplicar = () => {
        quadro = 0;
        const mult = ultimo.shiftKey ? 10 : ultimo.ctrlKey ? 0.1 : 1;
        gravar(f.deTela(v0 + (ultimo.clientX - x0) * f.arraste * mult));
      };
      const mover = (ev) => {
        if (!mexeu && Math.abs(ev.clientX - x0) < 3) return;
        mexeu = true;
        document.body.classList.add('arrastando-valor');
        ultimo = ev;
        if (!quadro) quadro = requestAnimationFrame(aplicar);
      };
      const soltar = () => {
        el.removeEventListener('pointermove', mover);
        el.removeEventListener('pointerup', soltar);
        el.removeEventListener('pointercancel', soltar);
        document.body.classList.remove('arrastando-valor');
        if (quadro) {
          cancelAnimationFrame(quadro);
          aplicar();
        }
        s.alterandoCampo = false;
        s.arrastandoValor = false;
        if (!mexeu) editar();
        else if (s.inspetorPendente) desenharInspetor();
      };
      el.addEventListener('pointermove', mover);
      el.addEventListener('pointerup', soltar);
      el.addEventListener('pointercancel', soltar);
    });
    const box = document.createElement('span');
    box.className = 'pr-valor-box';
    box.append(el, entrada);
    return { el: box, entrada, atual };
  }

  // Cronômetro, ◀ ◆ ▶ e curva para uma ou mais propriedades juntas (Posição anima X e Y juntos, como no Premiere).
  function controlesKfMulti(item, caminhos, entradas, crono) {
    const box = document.createElement('span');
    box.className = 'kf-controles';
    const botao = (rotulo, titulo, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = rotulo;
      b.title = titulo;
      b.onclick = (e) => {
        e.preventDefault();
        fn();
      };
      return b;
    };
    const tempos = () => [...new Set(caminhos.flatMap((p) => (item.keyframes?.[p] ?? []).map((k) => k.t)))].sort((a, b) => a - b);
    const ir = (dir) => {
      const t = s.tempo - item.inicio;
      const ts = tempos();
      const alvo = dir < 0 ? ts.filter((x) => x < t - 0.001).at(-1) : ts.find((x) => x > t + 0.001);
      if (alvo != null) irPara(item.inicio + alvo);
    };
    const criarAqui = () => {
      const t = tempoNoItem(item);
      item.keyframes ??= {};
      caminhos.forEach((p, k) => {
        const kfs = (item.keyframes[p] ??= []);
        if (!kfs.some((x) => naMesmaHora(x.t, t))) kfs.push({ t, v: entradas[k].atual(), curva: 'linear' });
        kfs.sort((a, b) => a.t - b.t);
      });
    };
    const diamante = botao('◆', 'Adicionar/remover keyframe no cursor', () =>
      alterar(() => {
        const t = tempoNoItem(item);
        const tem = caminhos.some((p) => item.keyframes?.[p]?.some((k) => naMesmaHora(k.t, t)));
        if (tem) for (const p of caminhos) if (item.keyframes?.[p]) item.keyframes[p] = item.keyframes[p].filter((k) => !naMesmaHora(k.t, t));
        else criarAqui();
        limparKeyframes(item);
      }),
    );
    crono.onclick = (e) => {
      e.preventDefault();
      if (s.bloqueada) return;
      const animado = caminhos.some((p) => item.keyframes?.[p]?.length);
      if (animado) {
        if (!confirm('Desligar a animação apaga todos os keyframes desta propriedade. Continuar?')) return;
        alterar(() => {
          // Fica o valor do cursor, como no Premiere.
          caminhos.forEach((p, k) => {
            const v = entradas[k].atual();
            delete item.keyframes[p];
            gravarCampo(item, p, v);
          });
          limparKeyframes(item);
        });
      } else alterar(criarAqui);
    };
    const curva = document.createElement('select');
    curva.className = 'kf-curva';
    curva.title = 'Curva do trecho que sai deste keyframe';
    for (const [id, nome] of CURVAS) curva.append(new Option(nome, id));
    curva.onchange = () =>
      alterar(() => {
        for (const p of caminhos) {
          const k = item.keyframes?.[p]?.find((x) => naMesmaHora(x.t, tempoNoItem(item)));
          if (k) k.curva = curva.value;
        }
      });
    box.append(botao('◀', 'Ir para o keyframe anterior', () => ir(-1)), diamante, botao('▶', 'Ir para o próximo keyframe', () => ir(1)), curva);
    caminhos.forEach((p, k) => s.camposKf.push({ item, caminho: p, entrada: entradas[k].entrada, diamante, curva, crono, box, caminhos }));
    return box;
  }

  // Uma linha do Premiere: cronômetro, nome, valor(es) azuis, navegação de keyframes e redefinir.
  function linhaNumerica(item, defs, titulo) {
    const linha = document.createElement('div');
    linha.className = 'pr-linha';
    const animavel = defs.every(([c]) => ANIMAVEIS.has(c));
    const crono = document.createElement('button');
    crono.type = 'button';
    crono.className = 'pr-crono';
    crono.textContent = '⏱';
    crono.title = 'Ativar/desativar animação (keyframes)';
    if (!animavel) crono.classList.add('vazio');
    const nome = document.createElement('span');
    nome.className = 'pr-rotulo';
    nome.textContent = titulo;
    nome.title = titulo;
    const valores = document.createElement('span');
    valores.className = 'pr-valores';
    const entradas = defs.map((d) => criarValor(item, d));
    for (const v of entradas) valores.append(v.el);
    linha.append(crono, nome, valores);
    linha.append(animavel ? controlesKfMulti(item, defs.map(([c]) => c), entradas, crono) : document.createElement('span'));
    const redefinir = document.createElement('button');
    redefinir.type = 'button';
    redefinir.className = 'pr-reset';
    redefinir.textContent = '↺';
    redefinir.title = `Redefinir ${titulo}`;
    redefinir.onclick = () =>
      alterar(() => {
        for (const [c] of defs) {
          for (const alvo of alvosDoCampo(item, c)) {
            apagarCampo(alvo, c);
            if (alvo.keyframes) delete alvo.keyframes[c];
            limparKeyframes(alvo);
          }
        }
      });
    linha.append(redefinir);
    return linha;
  }

  function desenharInspetor() {
    desenharTransicoes();
    // Arrastando um valor: o painel não se refaz embaixo do mouse; refaz ao soltar.
    if (s.arrastandoValor) {
      s.inspetorPendente = true;
      return;
    }
    agendarCaixa();
    const box = qs('#inspetor');
    // Painel escondido (outra aba do grupo): redesenha quando ele aparecer.
    if (!box.offsetParent) {
      s.inspetorPendente = true;
      s.camposKf = [];
      return;
    }
    s.inspetorPendente = false;
    // Não reconstrói enquanto o usuário digita num campo do próprio inspetor.
    if (box.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON' && box.dataset.item === String(s.sel)) return;
    box.innerHTML = '';
    box.dataset.item = String(s.sel);
    s.camposKf = [];
    const item = itemSel();
    if (s.selecao.size > 1 && item) {
      // Vários selecionados: mostra o principal; o que mudar vale para todos (ver alvosDoCampo).
      const aviso = document.createElement('div');
      aviso.className = 'pr-varios';
      aviso.textContent = `${s.selecao.size} itens selecionados. Os valores são os de "${rotuloItem(item)}"; o que você mudar aqui vale para todos que têm a propriedade.`;
      box.append(aviso);
    }
    if (!item) {
      box.innerHTML = '<h4>Atalhos</h4>';
      box.append(listaDeAtalhos());
      return;
    }
    const titulo = document.createElement('h4');
    titulo.textContent = { video: 'Vídeo', imagem: 'Imagem', audio: 'Áudio', texto: 'Texto', legenda: 'Legenda', bloco: `Efeito: ${item.componente}`, ajuste: 'Camada de ajuste', aninhada: 'Sequência aninhada' }[item.tipo];
    if (item.tipo === 'ajuste') {
      const dica = document.createElement('div');
      dica.className = 'tl-inspetor-tempo';
      dica.textContent = 'Os efeitos valem para tudo o que está nas faixas de vídeo abaixo dela.';
      titulo.after(dica);
    }
    const tempo = document.createElement('div');
    tempo.id = 'tl-inspetor-tempo';
    tempo.className = 'tl-inspetor-tempo';
    tempo.textContent = `${item.inicio.toFixed(2)} s → ${(item.inicio + item.duracao).toFixed(2)} s`;
    titulo.className = 'pr-titulo';
    const cab = document.createElement('div');
    cab.className = 'pr-cabecalho';
    const origem = document.createElement('div');
    origem.className = 'pr-origem';
    origem.textContent = item.arquivo ? `Origem: ${item.arquivo}` : `Sequência: ${rotuloItem(item)}`;
    origem.title = origem.textContent;
    cab.append(titulo, origem, tempo);
    box.append(cab);
    // Como os Controles de efeito do Premiere: cada grupo (fx) abre e fecha e tem o seu "redefinir".
    const campos = CAMPOS[item.tipo] ?? [];
    for (const [nome, caminhos] of GRUPOS_PROPRIEDADES) {
      const doGrupo = campos.filter(([c]) => caminhos.some((p) => c === p || c.startsWith(p + '.')));
      if (doGrupo.length) box.append(grupoPropriedades(item, nome, doGrupo));
    }
    const soltos = campos.filter(([c]) => !GRUPOS_PROPRIEDADES.some(([, caminhos]) => caminhos.some((p) => c === p || c.startsWith(p + '.'))));
    if (soltos.length) box.append(grupoPropriedades(item, 'Outros', soltos));
    if (item.tipo !== 'audio' && item.tipo !== 'legenda') box.append(grupoSecao('Efeitos de vídeo', secaoEfeitos(item)));
    const trilhaDoItem = trilhaDe(item.id);
    if (trilhaDoItem && !ehAudio(trilhaDoItem) && item.tipo !== 'ajuste') box.append(grupoSecao('Transição de entrada', secaoTransicao(item, trilhaDoItem)));
    if (item.arquivo) box.append(grupoSecao('Substituir arquivo', secaoArquivo(item), false));
    atualizarCamposKf();
    if (item.tipo === 'legenda') {
      const b = document.createElement('button');
      b.textContent = 'Aplicar este estilo a todas';
      b.onclick = () =>
        alterar(() => {
          for (const i of trilhaDe(item.id).itens) {
            i.estilo = clonar(item.estilo ?? {});
            i.x = item.x;
            i.y = item.y;
          }
        });
      // Refaz os blocos da faixa com os limites deste: caracteres por linha × linhas por bloco.
      const redividir = document.createElement('button');
      redividir.textContent = 'Redividir a faixa com estes limites';
      redividir.title = 'Gera de novo as legendas da transcrição com o estilo, a posição e os limites desta legenda';
      redividir.disabled = s.bloqueada || !item.estilo?.caracteresPorLinha;
      redividir.onclick = async () => {
        const e = item.estilo ?? {};
        const opcoes = { maxCaracteres: e.caracteresPorLinha * (Number(e.maxLinhas) || 2), maxPalavras: 12, estilo: clonar(e), x: item.x, y: item.y };
        await salvarAgora();
        guardarEstado();
        try {
          let resumo;
          try {
            resumo = await api.legendasTimeline({ id: s.id, opcoes });
          } catch {
            resumo = await api.legendasTimeline({ id: s.id, opcoes: { ...opcoes, daTimeline: true } });
          }
          usarRaiz(await api.lerTimeline(s.id));
          s.sel = null;
          atualizarPrevia();
          desenhar();
          avisar(resumo);
        } catch (err) {
          s.desfazer.pop();
          avisar(err.message.split('\n').at(-1).replace(/^Error: /, ''));
        }
      };
      box.append(b, redividir);
    }
  }

  // ---------- efeitos: catálogo, aba Efeitos, camada de ajuste e menu do botão direito (como no Filmcraft) ----------

  // Pastas como as do painel Efeitos do Filmcraft, só com o que a prévia e o render do app desenham.
  // Os ids são os de item.efeitos (ver EFEITOS); cada um vira o efeito equivalente do Filmcraft na ida.
  const CATALOGO_EFEITOS = [
    ['Correção de cor', [['cor', 'Lumetri Color'], ['pb', 'Preto e branco'], ['inverter', 'Inverter']]],
    ['Desfoque e nitidez', [['desfoque', 'Desfoque gaussiano']]],
    ['Transformar', [['corte', 'Cortar'], ['espelhoH', 'Espelhar na horizontal'], ['espelhoV', 'Espelhar na vertical']]],
    ['Estilizar', [['vinheta', 'Vinheta']]],
  ];
  // Predefinições Lumetri: pontos de partida da correção básica e criativa.
  const PRESETS_LUMETRI = [
    ['Cinema quente', { temperatura: 22, matiz: 4, contraste: 15, destaques: -15, sombras: -8, saturacao: 108 }],
    ['Teal & orange', { temperatura: 12, matiz: -8, contraste: 20, saturacao: 112, vibracao: 22, sombras: -10 }],
    ['Frio azulado', { temperatura: -28, contraste: 10, saturacao: 95, destaques: -5 }],
    ['Hora dourada', { temperatura: 38, exposicao: 0.15, destaques: -12, vibracao: 15 }],
    ['Filme desbotado', { contraste: -25, pretos: 30, saturacao: 82, destaques: -10 }],
    ['Alto contraste', { contraste: 40, brancos: 15, pretos: -15, vibracao: 10 }],
    ['P&B dramático', { saturacao: 0, contraste: 35, brancos: 10, pretos: -10 }],
    ['Noite', { temperatura: -40, exposicao: -0.8, saturacao: 70, destaques: -20 }],
    ['Vivo (Reels)', { contraste: 12, vibracao: 35, saturacao: 110, sombras: 10 }],
  ];
  const NAO_CABE_NO_AJUSTE = new Set(['corte', 'espelhoH', 'espelhoV']);
  const efeitoCabe = (item, id) => item.tipo !== 'audio' && item.tipo !== 'legenda' && !(item.tipo === 'ajuste' && NAO_CABE_NO_AJUSTE.has(id));
  const nomeDoEfeito = (id) => EFEITOS.find(([x]) => x === id)?.[1] ?? id;
  const padroesDe = (id) => {
    const campos = EFEITOS.find(([x]) => x === id)?.[2];
    return campos ? Object.fromEntries(campos.map(([c, , , p]) => [c, p])) : true;
  };

  const itensAlvo = (ids) => todosItens().filter((i) => ids.includes(i.id));

  // Liga o efeito nos itens (mantém os valores de quem já o tinha).
  function aplicarEfeito(ids, id) {
    const alvos = itensAlvo(ids).filter((i) => efeitoCabe(i, id));
    if (!alvos.length) return avisar(`${nomeDoEfeito(id)} não cabe nesse item.`);
    alterar(() => {
      for (const i of alvos) {
        i.efeitos ??= {};
        if (!i.efeitos[id]) i.efeitos[id] = padroesDe(id);
      }
    });
    avisar(`${nomeDoEfeito(id)} aplicado a ${alvos.length > 1 ? `${alvos.length} itens` : rotuloItem(alvos[0])}.`);
  }

  function aplicarPreset(ids, nome) {
    const valores = PRESETS_LUMETRI.find(([n]) => n === nome)?.[1];
    const alvos = itensAlvo(ids).filter((i) => efeitoCabe(i, 'cor'));
    if (!valores || !alvos.length) return;
    alterar(() => {
      for (const i of alvos) {
        i.efeitos ??= {};
        const lut = i.efeitos.cor?.lut ? { lut: i.efeitos.cor.lut, lutIntensidade: i.efeitos.cor.lutIntensidade } : {};
        i.efeitos.cor = { ...padroesDe('cor'), ...valores, ...lut };
        for (const p of Object.keys(i.keyframes ?? {})) if (p.startsWith('efeitos.cor.')) delete i.keyframes[p];
        limparKeyframes(i);
      }
    });
    avisar(`Predefinição "${nome}" aplicada.`);
  }

  function removerEfeitos(ids) {
    const alvos = itensAlvo(ids).filter((i) => i.efeitos);
    if (!alvos.length) return;
    alterar(() => {
      for (const i of alvos) {
        delete i.efeitos;
        for (const p of Object.keys(i.keyframes ?? {})) if (p.startsWith('efeitos.')) delete i.keyframes[p];
        limparKeyframes(i);
      }
    });
  }

  // Transição de entrada: a mesma regra do inspetor (encosta no anterior, se houver; alinha onde houver sobra).
  function aplicarTransicaoEntrada(ids, tipo, duracao = s.trDuracao ?? (Number(localStorage.getItem('movai.trDuracao')) || 0.5), direcao = s.trDirecao ?? 'esq') {
    if (tipo) s.trUltima = tipo;
    const alvos = itensAlvo(ids).filter((i) => !ehAudio(trilhaDe(i.id)) && i.tipo !== 'ajuste');
    if (!alvos.length) return;
    let seco = false;
    alterar(() => {
      for (const item of alvos) {
        const trilha = trilhaDe(item.id);
        const atual = (trilha.transicoes ?? []).find((x) => x.para === item.id);
        trilha.transicoes = (trilha.transicoes ?? []).filter((x) => x.para !== item.id);
        if (tipo) {
          const { antes } = vizinhos(item, trilha);
          const d = Math.max(umQuadro(), duracao);
          const lugar = alinhamentoPossivel(antes, item, d);
          if (!lugar) seco = true;
          trilha.transicoes.push({ id: atual?.id ?? novoId(), tipo, duracao: arredondar(d), alinhamento: lugar ?? 'centro', ...(temDirecao(tipo) ? { direcao } : {}), ...(antes ? { de: antes.id } : {}), para: item.id });
        }
        if (!trilha.transicoes.length) delete trilha.transicoes;
      }
    });
    if (seco) avisar('Falta sobra de arquivo em algum clipe: a transição fica seca em parte. Apare as pontas para dar folga.');
  }

  // Camada de ajuste: na faixa pedida se ela estiver livre nesse trecho; senão na faixa de vídeo mais alta, se livre;
  // senão numa faixa nova acima de tudo.
  function novaCamadaAjuste(inicio = s.tempo, duracao = 5, faixa = null) {
    if (s.bloqueada) return;
    const a = noQuadro(Math.max(0, inicio));
    const d = Math.max(umQuadro(), arredondar(duracao));
    const livre = (tr) => tr && !ehAudio(tr) && !tr.itens.some((o) => o.inicio < a + d - 0.001 && o.inicio + o.duracao > a + 0.001);
    const item = { id: novoId(), tipo: 'ajuste', inicio: a, duracao: d, efeitos: { cor: padroesDe('cor') } };
    alterar(() => {
      const topo = s.t.trilhas.filter((tr) => !ehAudio(tr)).at(-1);
      const tr = livre(faixa) ? faixa : livre(topo) ? topo : novaFaixa('video', { acimaDeTudo: true });
      tr.itens.push(item);
    });
    selecionar(item.id);
    mostrarAba('inspetor');
  }

  // Velocidade pelo menu: o trecho do arquivo fica o mesmo, a duração na timeline muda (com o vinculado junto).
  function mudarVelocidade(ids, v) {
    const alvos = itensAlvo(ids).filter((i) => i.tipo === 'video' || i.tipo === 'audio');
    if (!alvos.length) return;
    alterar(() => {
      for (const i of alvos) {
        const trecho = i.duracao * (i.velocidade ?? 1);
        const dur = arredondar(trecho / v);
        const fator = dur / i.duracao;
        for (const kfs of Object.values(i.keyframes ?? {})) for (const k of kfs) k.t = arredondar(k.t * fator);
        i.duracao = dur;
        if (v === 1) delete i.velocidade;
        else i.velocidade = v;
      }
    });
  }

  function vincular(ids) {
    const alvos = itensAlvo(ids);
    if (alvos.length < 2) return;
    const v = 'k' + novoId();
    alterar(() => alvos.forEach((i) => (i.vinculo = v)));
  }

  function desvincular(ids) {
    const alvos = itensAlvo(ids).filter((i) => i.vinculo);
    if (!alvos.length) return;
    const vinculos = new Set(alvos.map((i) => i.vinculo));
    alterar(() => todosItens().forEach((i) => vinculos.has(i.vinculo) && delete i.vinculo));
  }

  // ---------- LUTs (.cube em assets/) ----------

  async function carregarLuts() {
    const id = s.id;
    try {
      const [luts, bib] = await Promise.all([api.listarLuts(id), api.bibliotecaLuts?.() ?? []]);
      if (s.id === id) {
        s.luts = luts;
        s.lutsBib = bib;
      }
    } catch {
      s.luts = [];
      s.lutsBib = [];
    }
  }

  function camposDaLut(item) {
    const caixa = document.createElement('div');
    caixa.className = 'ins-lut';
    const rotulo = document.createElement('label');
    rotulo.textContent = 'LUT';
    const sel = document.createElement('select');
    const atual = item.efeitos?.cor?.lut ?? '';
    const semExt = (n) => n.replace(/\.cube$/i, '');
    sel.append(new Option('Nenhuma', ''));
    // Do projeto primeiro; da biblioteca, por categoria (as que já estão no projeto não repetem).
    const doProjeto = document.createElement('optgroup');
    doProjeto.label = 'Neste projeto';
    for (const n of s.luts ?? []) doProjeto.append(new Option(semExt(n), n));
    if (atual && !(s.luts ?? []).includes(atual)) doProjeto.append(new Option(`${semExt(atual)} (não encontrada)`, atual));
    if (doProjeto.children.length) sel.append(doProjeto);
    const grupos = new Map();
    for (const l of s.lutsBib ?? []) {
      if ((s.luts ?? []).includes(l.nome)) continue;
      if (!grupos.has(l.categoria)) {
        const g = document.createElement('optgroup');
        g.label = `Biblioteca: ${l.categoria}`;
        grupos.set(l.categoria, g);
      }
      grupos.get(l.categoria).append(new Option(semExt(l.nome), 'bib:' + JSON.stringify([l.categoria, l.nome])));
    }
    sel.append(...grupos.values());
    sel.value = atual;
    sel.onchange = async () => {
      let valor = sel.value;
      if (valor.startsWith('bib:')) {
        const [categoria, nome] = JSON.parse(valor.slice(4));
        try {
          valor = await api.usarLut({ id: s.id, categoria, nome });
          await carregarLuts();
        } catch (e) {
          sel.value = atual;
          return avisar('LUT: ' + e.message.split('\n').at(-1).replace(/^Error: /, ''));
        }
      }
      alterar(() => {
        if (valor) item.efeitos.cor.lut = valor;
        else {
          delete item.efeitos.cor.lut;
          delete item.efeitos.cor.lutIntensidade;
        }
      });
    };
    rotulo.append(sel);
    const carregar = document.createElement('button');
    carregar.textContent = 'Carregar LUT…';
    carregar.title = 'Copia um arquivo .cube para os materiais do projeto e para a biblioteca de LUTs';
    carregar.disabled = s.bloqueada;
    carregar.onclick = async () => {
      try {
        const nomes = await api.importarLuts(s.id);
        if (!nomes.length) return;
        await carregarLuts();
        alterar(() => {
          item.efeitos.cor.lut = nomes[0];
        });
        avisar(nomes.length > 1 ? `${nomes.length} LUTs carregadas; "${nomes[0]}" aplicada.` : `LUT "${nomes[0]}" aplicada.`);
      } catch (e) {
        avisar('LUT: ' + e.message.split('\n').at(-1).replace(/^Error: /, ''));
      }
    };
    const bib = document.createElement('button');
    bib.textContent = 'Biblioteca…';
    bib.title = 'Abre a pasta da biblioteca de LUTs. Toda LUT carregada vai para lá e aparece em qualquer projeto; subpastas viram categorias (ex.: Estética Automotiva, iPhone SDR).';
    bib.onclick = () => api.abrirBibliotecaLuts?.();
    caixa.append(rotulo, carregar, bib);
    if (atual) caixa.append(criarCampo(item, ['efeitos.cor.lutIntensidade', 'Intensidade da LUT (%)', 'num', 1, 100]));
    return caixa;
  }

  // ---------- aba Efeitos ----------

  function entradaDeEfeito(nome, pedido, aoDuploClique, dica) {
    const el = document.createElement('div');
    el.className = 'fx-item';
    el.textContent = nome;
    el.title = dica ?? 'Arraste para um clipe ou clique duas vezes para aplicar aos selecionados';
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      s.arrastandoEfeito = pedido;
      e.dataTransfer.setData('text/plain', nome);
      e.dataTransfer.effectAllowed = 'copy';
    });
    el.addEventListener('dragend', () => {
      s.arrastandoEfeito = null;
      limparAlvosDeSoltar();
    });
    el.addEventListener('dblclick', aoDuploClique);
    return el;
  }

  function desenharEfeitos() {
    const box = qs('#efeitos');
    if (!box) return;
    const busca = (s.buscaEfeitos ?? '').trim().toLowerCase();
    const casa = (n) => !busca || n.toLowerCase().includes(busca);
    box.innerHTML = '';
    const topo = document.createElement('div');
    topo.className = 'fx-topo';
    const campo = document.createElement('input');
    campo.type = 'search';
    campo.placeholder = 'Procurar efeitos';
    campo.value = s.buscaEfeitos ?? '';
    campo.oninput = () => {
      s.buscaEfeitos = campo.value;
      const pos = campo.selectionStart;
      desenharEfeitos();
      const novo = qs('#efeitos input[type=search]');
      novo?.focus();
      novo?.setSelectionRange(pos, pos);
    };
    topo.append(campo);
    box.append(topo);
    const selecionados = () => [...s.selecao];
    const semSelecao = () => avisar('Selecione um ou mais clipes na timeline, ou arraste o efeito até o clipe.');
    const pasta = (titulo, filhos, aberta = true) => {
      if (!filhos.length) return null;
      const d = document.createElement('details');
      d.className = 'fx-pasta';
      d.open = aberta || !!busca;
      const sum = document.createElement('summary');
      sum.textContent = titulo;
      d.append(sum, ...filhos);
      return d;
    };
    const ajuste = entradaDeEfeito('◐ Camada de ajuste', { tipo: 'ajuste' }, () => novaCamadaAjuste(), 'Arraste para uma faixa de vídeo, ou clique duas vezes para criar no cursor');
    if (casa('camada de ajuste')) box.append(pasta('Novo item', [ajuste]));
    const presets = PRESETS_LUMETRI.filter(([n]) => casa(n)).map(([n]) =>
      entradaDeEfeito(n, { tipo: 'preset', id: n }, () => (s.selecao.size ? aplicarPreset(selecionados(), n) : semSelecao())),
    );
    const meus = estilosSalvos().filter((e) => casa(e.nome)).map((e) =>
      entradaDeEfeito(e.nome, { tipo: 'estilo', id: e.nome }, () => (s.selecao.size ? aplicarEstilo(selecionados(), e.nome) : semSelecao()), 'Estilo salvo no Colar atributos (Ctrl+Alt+V). Arraste para um clipe ou clique duas vezes para aplicar aos selecionados'),
    );
    const p0 = pasta('Meus estilos', meus);
    if (p0) box.append(p0);
    const p1 = pasta('Predefinições Lumetri', presets, false);
    if (p1) box.append(p1);
    const subpastas = CATALOGO_EFEITOS.map(([sub, lista]) =>
      pasta(sub, lista.filter(([, n]) => casa(n)).map(([id, n]) => entradaDeEfeito(n, { tipo: 'efeito', id }, () => (s.selecao.size ? aplicarEfeito(selecionados(), id) : semSelecao())))),
    ).filter(Boolean);
    const p2 = pasta('Efeitos de vídeo', subpastas);
    if (p2) box.append(p2);
    const transicoes = TRANSICOES.filter(([id, n]) => id && casa(n)).map(([id, n]) =>
      entradaDeEfeito(n, { tipo: 'transicao', id }, () => (s.selecao.size ? aplicarTransicaoEntrada(selecionados(), id) : semSelecao()), 'Arraste para o começo de um clipe, ou clique duas vezes para pôr na entrada dos selecionados'),
    );
    const p3 = pasta('Transições de vídeo', transicoes, false);
    if (p3) box.append(p3);
    if (!box.querySelector('.fx-item')) {
      const vazio = document.createElement('div');
      vazio.className = 'tl-inspetor-tempo';
      vazio.textContent = 'Nada com esse nome.';
      box.append(vazio);
    }
  }

  // Soltar um efeito num clipe (se o clipe faz parte da seleção, vale para a seleção toda), uma transição no começo
  // dele, e a camada de ajuste numa faixa de vídeo, no ponto do mouse.
  function ligarSoltarEfeitos() {
    const trilhas = qs('#tl-trilhas');
    const alvoDe = (e) => {
      const p = s.arrastandoEfeito;
      if (p.tipo === 'ajuste') {
        const pista = e.target.closest('.tl-pista');
        const tr = pista && s.t.trilhas.find((x) => x.id === pista.dataset.trilha);
        return tr && !ehAudio(tr) ? { el: pista, tr } : null;
      }
      const clipe = e.target.closest('.tl-item');
      const it = clipe && todosItens().find((i) => i.id === clipe.dataset.id);
      if (!it) return null;
      if (p.tipo === 'estilo') return { el: clipe, it };
      if (p.tipo === 'transicao' ? ehAudio(trilhaDe(it.id)) || it.tipo === 'ajuste' : !efeitoCabe(it, p.tipo === 'preset' ? 'cor' : p.id)) return null;
      return { el: clipe, it };
    };
    trilhas.addEventListener('dragover', (e) => {
      if (!s.arrastandoEfeito || s.bloqueada) return;
      limparAlvosDeSoltar();
      const alvo = alvoDe(e);
      if (!alvo) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      alvo.el.classList.add(alvo.it ? 'alvo-troca' : 'alvo-soltar');
      if (s.arrastandoEfeito.tipo === 'ajuste') mostrarGuia(imantar(tempoDoEvento(e), pontosDeImã(null)).valor);
    });
    trilhas.addEventListener('drop', (e) => {
      const p = s.arrastandoEfeito;
      if (!p || s.bloqueada) return;
      const alvo = alvoDe(e);
      e.preventDefault();
      limparAlvosDeSoltar();
      s.arrastandoEfeito = null;
      if (!alvo) return;
      if (p.tipo === 'ajuste') return novaCamadaAjuste(imantar(tempoDoEvento(e), pontosDeImã(null)).valor, 5, alvo.tr);
      const ids = s.selecao.has(alvo.it.id) ? [...s.selecao] : [alvo.it.id];
      if (p.tipo === 'efeito') aplicarEfeito(ids, p.id);
      else if (p.tipo === 'preset') aplicarPreset(ids, p.id);
      else if (p.tipo === 'transicao') aplicarTransicaoEntrada(ids, p.id);
      else if (p.tipo === 'estilo') aplicarEstilo(ids, p.id);
      if (!s.selecao.has(alvo.it.id)) selecionar(alvo.it.id);
    });
  }

  // ---------- menu do botão direito ----------

  function fecharMenu() {
    document.querySelector('.tl-menu')?.remove();
    window.removeEventListener('pointerdown', foraDoMenu, true);
    window.removeEventListener('keydown', escDoMenu, true);
    window.removeEventListener('blur', fecharMenu);
  }
  function foraDoMenu(e) {
    if (!e.target.closest?.('.tl-menu')) fecharMenu();
  }
  function escDoMenu(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    fecharMenu();
  }

  // entradas: { rotulo, acao, atalho, desativado, sub: [entradas] } | 'sep' | falsy (ignorada)
  function montarMenu(entradas) {
    const ul = document.createElement('div');
    ul.className = 'tl-menu-lista';
    let anterior = 'sep';
    for (const e of entradas.filter(Boolean)) {
      if (e === 'sep') {
        if (anterior !== 'sep') ul.append(Object.assign(document.createElement('div'), { className: 'tl-menu-sep' }));
        anterior = 'sep';
        continue;
      }
      anterior = e;
      const li = document.createElement('div');
      li.className = 'tl-menu-item' + (e.desativado ? ' desativado' : '') + (e.sub ? ' com-sub' : '');
      const r = document.createElement('span');
      r.textContent = e.rotulo;
      const a = document.createElement('span');
      a.className = 'tl-menu-atalho';
      a.textContent = e.sub ? '▸' : e.atalho ?? '';
      li.append(r, a);
      if (e.sub && !e.desativado) {
        const sub = montarMenu(e.sub);
        sub.classList.add('tl-menu-sub');
        li.append(sub);
        li.addEventListener('pointerenter', () => {
          // Abre para o lado que cabe na tela.
          sub.classList.remove('para-esquerda');
          const r2 = li.getBoundingClientRect();
          if (r2.right + 220 > window.innerWidth) sub.classList.add('para-esquerda');
          // E sobe o que for preciso para não passar do fim da janela (lista longa, como a de velocidades).
          sub.style.top = '';
          sub.style.maxHeight = '';
          sub.style.overflowY = '';
          requestAnimationFrame(() => {
            const rs = sub.getBoundingClientRect();
            if (!rs.height) return;
            const margem = 6;
            const alturaMax = window.innerHeight - margem * 2;
            if (rs.height > alturaMax) {
              sub.style.maxHeight = alturaMax + 'px';
              sub.style.overflowY = 'auto';
            }
            const altura = Math.min(rs.height, alturaMax);
            // Topo em relação ao item: o normal (-5) ou o que faz o fim caber, sem passar do topo da janela.
            const topoItem = li.getBoundingClientRect().top;
            const topo = Math.max(margem, Math.min(topoItem - 5, window.innerHeight - margem - altura));
            sub.style.top = `${topo - topoItem}px`;
          });
        });
      } else if (!e.desativado && e.acao) {
        li.addEventListener('click', () => {
          fecharMenu();
          e.acao();
        });
      }
      ul.append(li);
    }
    if (ul.lastChild?.classList?.contains('tl-menu-sep')) ul.lastChild.remove();
    return ul;
  }

  function abrirMenu(x, y, entradas) {
    fecharMenu();
    const menu = document.createElement('div');
    menu.className = 'tl-menu';
    menu.append(montarMenu(entradas));
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    setTimeout(() => {
      window.addEventListener('pointerdown', foraDoMenu, true);
      window.addEventListener('keydown', escDoMenu, true);
      window.addEventListener('blur', fecharMenu);
    });
  }

  // Mídia offline: o arquivo sumiu de assets/. Escolhido o certo, a mídia e a prévia são refeitas.
  async function religarArquivo(arquivo) {
    if (!(await api.religarMaterial({ id: s.id, arquivo }))) return;
    delete s.midia[arquivo];
    s.midiaPedida.delete(arquivo);
    await carregarMidia();
    s.versaoPrevia = null;
    await montarPrevia();
    desenhar();
    desenharMateriais();
    avisar(`"${arquivo}" religado.`);
  }

  function menuDoItem(e, item) {
    e.preventDefault();
    e.stopPropagation();
    if (!s.selecao.has(item.id)) selecionar(item.id);
    const ids = [...s.selecao];
    const alvos = itensAlvo(ids);
    const travada = s.bloqueada;
    const visuais = alvos.filter((i) => !ehAudio(trilhaDe(i.id)));
    const comFonte = alvos.filter((i) => i.tipo === 'video' || i.tipo === 'audio');
    const midias = alvos.filter((i) => i.tipo === 'video' || i.tipo === 'imagem');
    const noCursor = alvos.some((i) => i.inicio < s.tempo - 0.001 && i.inicio + i.duracao > s.tempo + 0.001);
    const vinculados = alvos.some((i) => i.vinculo);
    const cabe = (id) => visuais.some((i) => efeitoCabe(i, id));
    const menuEfeitos = CATALOGO_EFEITOS.map(([pasta, lista]) => ({
      rotulo: pasta,
      sub: lista.map(([id, n]) => ({ rotulo: n, acao: () => aplicarEfeito(ids, id), desativado: !cabe(id) })),
    }));
    const vel = comFonte.length === 1 ? comFonte[0].velocidade ?? 1 : null;
    abrirMenu(e.clientX, e.clientY, [
      { rotulo: 'Recortar', atalho: teclaDe('recortar'), acao: () => copiarSelecao() && excluir(false), desativado: travada },
      { rotulo: 'Copiar', atalho: teclaDe('copiar'), acao: copiarSelecao },
      { rotulo: 'Colar no cursor', atalho: teclaDe('colar'), acao: colarSelecao, desativado: travada || !areaTransferencia },
      { rotulo: 'Excluir', atalho: teclaDe('excluir'), acao: () => excluir(false), desativado: travada },
      { rotulo: 'Excluir e fechar o vão', atalho: teclaDe('excluirFechar'), acao: () => excluir(true), desativado: travada },
      'sep',
      { rotulo: 'Dividir no cursor', atalho: teclaDe('dividir'), acao: dividir, desativado: travada || !noCursor },
      alvos.length === 1 && alvos[0].tipo === 'video' && {
        rotulo: 'Congelar quadro a partir do cursor',
        acao: () => congelarQuadro(alvos[0]),
        desativado: travada || !(s.tempo < alvos[0].inicio + alvos[0].duracao - 0.001),
      },
      alvos.length === 1 && s.midia[alvos[0].arquivo]?.offline && { rotulo: 'Religar arquivo offline…', acao: () => religarArquivo(alvos[0].arquivo) },
      alvos.length === 1 && alvos[0].tipo === 'video' && { rotulo: alvos[0].reversoDe ? 'Desfazer reverso' : 'Reverter clipe', acao: () => reverterClipe(alvos[0]), desativado: travada },
      alvos.length === 1 && alvos[0].tipo === 'video' && {
        rotulo: 'Rampa de velocidade',
        sub: Object.entries(Rampas.RAMPAS).map(([k, r]) => ({ rotulo: r.nome, acao: () => rampaDeVelocidade(alvos[0], k) })),
        desativado: travada,
      },
      { rotulo: 'Pedir ao Claude só para este trecho…', acao: limitarAoTrecho },
      alvos.length > 1 && !vinculados && { rotulo: 'Vincular', acao: () => vincular(ids), desativado: travada },
      vinculados && { rotulo: 'Desvincular', acao: () => desvincular(ids), desativado: travada },
      { rotulo: 'Aninhar (sequência aninhada)', atalho: teclaDe('aninhar'), acao: aninhar, desativado: travada || !visuais.length },
      alvos.length === 1 && alvos[0].tipo === 'aninhada' && { rotulo: 'Abrir a sequência aninhada', acao: () => abrirAninhada(alvos[0]) },
      alvos.length === 1 && alvos[0].tipo === 'aninhada' && { rotulo: 'Desaninhar', acao: () => desaninhar(alvos[0]), desativado: travada },
      'sep',
      visuais.length && { rotulo: 'Adicionar efeito', sub: menuEfeitos, desativado: travada },
      visuais.length && { rotulo: 'Predefinição Lumetri', sub: PRESETS_LUMETRI.map(([n]) => ({ rotulo: n, acao: () => aplicarPreset(ids, n) })), desativado: travada || !cabe('cor') },
      visuais.some((i) => i.tipo !== 'ajuste') && {
        rotulo: 'Transição de entrada',
        sub: TRANSICOES.map(([id, n]) => ({ rotulo: n, acao: () => aplicarTransicaoEntrada(ids, id) })),
        desativado: travada,
      },
      alvos.some((i) => i.efeitos) && { rotulo: 'Remover efeitos', acao: () => removerEfeitos(ids), desativado: travada },
      'sep',
      midias.length && { rotulo: 'Ajustar ao quadro', acao: () => alterar(() => midias.forEach((i) => (i.ajuste = 'contain'))), desativado: travada },
      midias.length && { rotulo: 'Preencher o quadro', acao: () => alterar(() => midias.forEach((i) => (i.ajuste = 'cover'))), desativado: travada },
      comFonte.length && {
        rotulo: 'Velocidade',
        sub: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((v) => ({ rotulo: `${String(v).replace('.', ',')}x${vel === v ? '  ✓' : ''}`, acao: () => mudarVelocidade(ids, v) })),
        desativado: travada,
      },
      'sep',
      visuais.length && {
        rotulo: 'Camada de ajuste por cima',
        acao: () => {
          const ini = Math.min(...alvos.map((i) => i.inicio));
          novaCamadaAjuste(ini, Math.max(...alvos.map((i) => i.inicio + i.duracao)) - ini);
        },
        desativado: travada,
      },
    ]);
  }

  function menuDaFaixa(e, trilha) {
    e.preventDefault();
    const t = noQuadro(imantar(tempoDoEvento(e), pontosDeImã(null)).valor);
    const travada = s.bloqueada;
    const audio = ehAudio(trilha);
    abrirMenu(e.clientX, e.clientY, [
      { rotulo: 'Colar aqui', acao: () => { irPara(t); colarSelecao(); }, desativado: travada || !areaTransferencia },
      !audio && { rotulo: 'Nova camada de ajuste aqui', acao: () => novaCamadaAjuste(t, 5, trilha), desativado: travada },
      'sep',
      ...entradasDeFaixa(trilha),
    ]);
  }

  // Menu do cabeçalho da faixa (e o fim do menu da pista), como o "Adicionar faixa" do Premiere.
  function entradasDeFaixa(trilha) {
    const travada = s.bloqueada;
    const audio = ehAudio(trilha);
    const nome = audio ? 'áudio' : 'vídeo';
    const criar = (lado, tipo) => () => alterar(() => novaFaixaJunto(trilha, lado, tipo));
    return [
      { rotulo: `Nova faixa de ${nome} acima de ${codigoDe(trilha)}`, acao: criar('acima'), desativado: travada },
      { rotulo: `Nova faixa de ${nome} abaixo de ${codigoDe(trilha)}`, acao: criar('abaixo'), desativado: travada },
      { rotulo: audio ? 'Nova faixa de vídeo (no topo)' : 'Nova faixa de áudio (no fim)', acao: () => alterar(() => (audio ? novaFaixa('video', { acimaDeTudo: true }) : novaFaixa('audio'))), desativado: travada },
      'sep',
      { rotulo: `Fechar os vãos de ${codigoDe(trilha)}`, acao: () => fecharVaos(trilha), desativado: travada || !vaosDe(trilha) },
      { rotulo: `Renomear ${codigoDe(trilha)}`, acao: () => { const el = [...document.querySelectorAll('.tl-cab')].find((c) => c.querySelector('.tl-codigo')?.textContent === codigoDe(trilha))?.querySelector('.tl-nome'); if (el) renomearFaixa(trilha, el); }, desativado: travada },
      { rotulo: `Excluir a faixa ${codigoDe(trilha)}`, acao: () => excluirFaixa(trilha), desativado: travada || s.t.trilhas.filter((x) => ehAudio(x) === audio).length < 2 },
    ];
  }

  function menuDoCabecalho(e, trilha) {
    e.preventDefault();
    abrirMenu(e.clientX, e.clientY, entradasDeFaixa(trilha));
  }

  // ---------- teclado e mouse ----------

  // Como no Filmcraft: o painel clicado por último fica marcado e recebe os atalhos. A timeline recebe todos; o
  // player, só os de reprodução; nos outros painéis (materiais, propriedades, efeitos, Claude) só valem desfazer,
  // refazer e a lista de atalhos, para Delete, Ctrl+C, setas e letras não mexerem na timeline sem querer.
  const AREAS = [['#tl', 'timeline'], ['#painel-previa', 'player'], ['#painel-materiais', 'materiais'], ['#painel-propriedades', 'propriedades'], ['#painel-efeitos', 'efeitos'], ['#painel-transicoes', 'transicoes'], ['#painel-projeto', 'projeto'], ['#painel-origem', 'origem'], ['#painel-claude', 'claude']];
  const GLOBAIS = new Set(['desfazer', 'refazer', 'atalhos']);
  const valeNaArea = (acao) => GLOBAIS.has(acao[0]) || s.area === 'timeline' || (s.area === 'player' && acao[1] === 'Reprodução');

  function marcarArea(area) {
    s.area = area;
    for (const [sel, nome] of AREAS) qs(sel)?.classList.toggle('area-ativa', nome === area);
  }

  function aoClicarArea(e) {
    if (!ativa() || estado.vista !== 'editor') return;
    const achada = AREAS.find(([sel]) => e.target.closest?.(sel));
    if (achada) marcarArea(achada[1]);
  }

  function aoTeclar(e) {
    if (!ativa() || estado.vista !== 'editor') return;
    if (e.target.closest?.('input, textarea, select, dialog')) return;
    if (s.gravandoAtalho) return;
    if (teclaDaFonte(e)) return;
    const acao = acaoDoCombo(comboDe(e), ACOES_TECLADO);
    if (!acao || !valeNaArea(acao)) return;
    e.preventDefault();
    acao[4]();
  }

  function escolherFerramenta(f) {
    s.ferramenta = f;
    qs('#tl-ferramentas').querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.f === f));
    qs('#tl').dataset.ferramenta = f;
  }

  async function comFilmcraft(acao) {
    if (s.bloqueada) return;
    const botoes = [qs('#tl-fc-abrir'), qs('#tl-fc-trazer')];
    botoes.forEach((b) => (b.disabled = true));
    const tirarLog = api.aoLog((l) => avisar(l));
    try {
      await salvarAgora();
      await acao();
    } catch (e) {
      avisar('Filmcraft: ' + e.message.split('\n').at(-1).replace(/^Error: /, ''));
    } finally {
      tirarLog();
      botoes.forEach((b) => (b.disabled = false));
    }
  }

  const abrirFilmcraft = () =>
    comFilmcraft(async () => {
      let r = await api.abrirFilmcraft({ id: s.id });
      if (r.pendente) {
        if (!confirm('O projeto foi salvo no Filmcraft e ainda não voltou para cá. Abrir de novo descarta essas edições (uma cópia fica como .anterior). Continuar?')) {
          avisar('Use "Trazer" para receber as edições do Filmcraft.');
          return;
        }
        r = await api.abrirFilmcraft({ id: s.id, descartar: true });
      }
      avisar(r.avisos?.length ? r.avisos.join(' ') : 'Aberto no Filmcraft. Salve lá (Ctrl+S) e clique em Trazer.');
    });

  const trazerFilmcraft = () =>
    comFilmcraft(async () => {
      const { avisos } = await api.trazerFilmcraft(s.id);
      await recarregar();
      avisar(avisos.length ? avisos.join(' ') : 'Edições do Filmcraft recebidas. Ctrl+Z desfaz.');
    });

  // Ida e volta pelo Premiere (painel do MovAi aberto lá), para usar plugins dele como o FrameSpeed.
  async function comPremiere(acao) {
    if (s.bloqueada) return;
    const botoes = [qs('#tl-pr-enviar'), qs('#tl-pr-trazer')];
    botoes.forEach((b) => (b.disabled = true));
    const tirarLog = api.aoLog((l) => avisar(l));
    try {
      await salvarAgora();
      await acao();
    } catch (e) {
      avisar('Premiere: ' + e.message.split('\n').at(-1).replace(/^Error: /, ''));
    } finally {
      tirarLog();
      botoes.forEach((b) => (b.disabled = false));
    }
  }

  const enviarPremiere = () => comPremiere(async () => avisar('Premiere: ' + (await api.enviarPremiere(s.id))));

  const trazerPremiere = () =>
    comPremiere(async () => {
      if (!confirm('Trazer a sequência aberta agora no Premiere? Ela vira uma timeline nova "(do Premiere)"; esta não muda.')) return;
      const r = await api.trazerPremiere(s.id);
      await abrirProjeto(r.id);
      avisar(`Trazido de "${r.sequencia}".` + (r.avisos.length ? ' ' + r.avisos.join(' ') : ''));
    });

  async function mostrarBotoesPremiere() {
    const ligado = !!(await api.premiereConectado().catch(() => false));
    qs('#tl-pr-enviar').hidden = !ligado;
    qs('#tl-pr-trazer').hidden = !ligado;
  }

  // J/K/L como no Premiere: repetir J ou L dobra a velocidade (até 4x); K pausa e volta ao normal.
  let taxaShuttle = 0;
  function shuttle(dir) {
    const p = s.previa?.ref.current;
    if (!p) return;
    verPrevia();
    taxaShuttle = dir === 0 ? 0 : Math.sign(taxaShuttle) === dir ? Math.max(-4, Math.min(4, taxaShuttle * 2)) : dir;
    p.velocidade?.(taxaShuttle || 1);
    if (taxaShuttle) p.tocar();
    else p.pausar();
  }

  function tocarOuPausar() {
    verPrevia();
    taxaShuttle = 0;
    s.previa?.ref.current?.velocidade?.(1);
    s.previa?.ref.current?.alternar();
  }

  function ligarControles() {
    qs('#tl-regua-linha').addEventListener('pointerdown', arrastarCursor);
    tempoArrastavel(qs('#tl-tempo'), () => s.tempo, irPara);
    qs('#tl-tocar').onclick = tocarOuPausar;
    qs('#tl-inicio').onclick = () => irPara(0);
    qs('#tl-quadro').onclick = salvarQuadroAtual;
    qs('#tl-zonas').onclick = alternarZonas;
    qs('#tl-dividir').onclick = dividir;
    qs('#tl-excluir').onclick = () => excluir(false);
    qs('#tl-copiar').onclick = copiarSelecao;
    qs('#tl-colar').onclick = colarSelecao;
    qs('#tl-desfazer').onclick = () => trocarEstado(s.desfazer, s.refazer);
    qs('#tl-refazer').onclick = () => trocarEstado(s.refazer, s.desfazer);
    qs('#tl-add-texto').onclick = adicionarTexto;
    qs('#tl-add-midia').onclick = async () => adicionarArquivos(await api.escolher({ tipo: 'materiais', multiplos: true }));
    qs('#tl-legendas').onclick = gerarLegendas;
    ligarTranscricaoTimeline();
    ligarSoltarMateriais();
    ligarSoltarEfeitos();
    desenharEfeitos();
    atualizarDicas();
    document.querySelectorAll('.abas-lateral button').forEach((b) => {
      b.onclick = () => mostrarAba(b.dataset.aba);
    });
    qs('#tl-formato').onchange = (e) => mudarFormato(e.target.value);
    qs('#tl-fc-abrir').onclick = abrirFilmcraft;
    qs('#tl-fc-trazer').onclick = trazerFilmcraft;
    qs('#tl-pr-enviar').onclick = enviarPremiere;
    qs('#tl-pr-trazer').onclick = trazerPremiere;
    // Cópia leve refeita depois de um corte novo (o processo principal faz e avisa).
    api.aoProxyPronto?.(({ id, arquivo, caminho }) => {
      if (id !== s.id) return;
      if (s.midia[arquivo]) s.midia[arquivo].precisaProxy = false;
      s.proxies = { ...s.proxies, [arquivo]: urlArquivo(caminho) };
      s.previa?.ref.current?.atualizarProxies(s.proxies);
      atualizarSeloProxy();
    });
    mostrarBotoesPremiere();
    setInterval(mostrarBotoesPremiere, 5000);
    qs('#tl-ferramentas').querySelectorAll('button').forEach((b) => {
      b.onclick = () => escolherFerramenta(b.dataset.f);
    });
    qs('#tl-ima').onclick = () => {
      s.ima = !s.ima;
      qs('#tl-ima').classList.toggle('ativo', s.ima);
    };
    qs('#tl-ajustar').onclick = ajustarNaTela;
    // Roda e slider disparam muitas vezes por quadro: redesenha uma vez só, no valor mais recente.
    let zoomPedido = null;
    const pedirZoom = (pps, ancoraX) => {
      const agendado = !!zoomPedido;
      zoomPedido = { pps, ancoraX };
      if (agendado) return;
      requestAnimationFrame(() => {
        const { pps: p, ancoraX: a } = zoomPedido;
        zoomPedido = null;
        if (s.t) aplicarZoom(p, a);
      });
    };
    qs('#tl-zoom').oninput = (e) => pedirZoom(Math.exp(Number(e.target.value)));
    qs('#tl-corpo').addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const r = qs('#tl-corpo').getBoundingClientRect();
        pedirZoom((zoomPedido?.pps ?? s.pps) * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - r.left);
      },
      { passive: false },
    );
    window.addEventListener('keydown', aoTeclar);
    window.addEventListener('pointerdown', aoClicarArea, true);
    const aoAparecer = new ResizeObserver(() => {
      if (!s.t) return;
      if (s.inspetorPendente && qs('#inspetor')?.offsetParent) desenharInspetor();
      if (qs('#transicoes')?.offsetParent && !s.trChave) desenharTransicoes();
    });
    for (const sel of ['#painel-propriedades', '#painel-transicoes']) if (qs(sel)) aoAparecer.observe(qs(sel));
    new ResizeObserver(() => agendarCaixa()).observe(qs('#previa-host'));
    qs('#previa-host').addEventListener('pointerdown', aoClicarPrevia, true);
    window.addEventListener('resize', agendarCaixa);
    qs('#tl-corpo')?.addEventListener('scroll', agendarCaixa, { passive: true });
    marcarArea('timeline');
    areaDeSoltar(qs('#tl'), adicionarArquivos);
    areaDeSoltar(qs('#materiais'), adicionarAoProjeto);
    qs('#seg-player').querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        if (window.HFP?.ativa()) return HFP.ver(b.dataset.v);
        b.dataset.v === 'previa' ? verPrevia() : verRender();
      };
    });
  }

  // ---------- ciclo de vida ----------

  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  // Inclui o que está dentro das sequências aninhadas (a prévia precisa das cópias leves delas também).
  const itensProfundos = (trilhas = s.t.trilhas) => trilhas.flatMap((tr) => tr.itens.flatMap((i) => (i.tipo === 'aninhada' ? [i, ...itensProfundos(i.trilhas ?? [])] : [i])));
  const emOrdemNaTimeline = () => [...itensProfundos()].sort((a, b) => a.inicio - b.inicio).map((i) => i.arquivo).filter(Boolean);
  // Trabalho de fundo espera a prévia parar de tocar, para ela não engasgar.
  const esperarPrevia = async (id) => {
    while (s.tocando && s.id === id) await pausa(500);
  };

  // O que está na timeline primeiro, depois o resto dos materiais, um por vez.
  async function carregarMidia() {
    const id = s.id;
    const arquivos = [...new Set([...emOrdemNaTimeline(), ...s.materiais.map((m) => m.arquivo)])].filter((a) => !s.midiaPedida.has(a));
    for (const arquivo of arquivos) s.midiaPedida.add(arquivo);
    // Primeiro o que a timeline mostra (miniaturas e ondas), para todos os arquivos; só depois as capas e as folhas de
    // quadros dos cartões, que levam mais tempo. Assim a timeline não espera pelos extras de cada material.
    for (const arquivo of arquivos) {
      await esperarPrevia(id);
      if (s.id !== id) return;
      const m = await api.midiaTimeline({ id, arquivo, extras: false }).catch(() => null);
      if (s.id !== id) return;
      if (m) {
        s.midia[arquivo] = { ...s.midia[arquivo], ...m };
        pintarMidia(arquivo);
        if (m.proxy && !s.proxies?.[arquivo]) {
          s.proxies = { ...s.proxies, [arquivo]: urlArquivo(m.proxy) };
          s.previa?.ref.current?.atualizarProxies(s.proxies);
        }
        // A cópia leve começa já: esperar as miniaturas de todos os materiais do projeto atrasava a prévia em minutos.
        if (m.precisaProxy) gerarProxies(id);
      }
    }
    gerarProxies(id);
    for (const arquivo of arquivos) if (s.midia[arquivo] && s.midia[arquivo].tipo !== 'video') s.midia[arquivo].completo = true;
    for (const arquivo of arquivos.filter((a) => s.midia[a]?.tipo === 'video')) {
      await esperarPrevia(id);
      if (s.id !== id) return;
      const m = await api.midiaTimeline({ id, arquivo, extras: true }).catch(() => null);
      if (s.id !== id) return;
      if (!m) continue;
      s.midia[arquivo] = { ...s.midia[arquivo], ...m, completo: true };
      const mini =qs(`#materiais .material[data-arquivo="${CSS.escape(arquivo)}"] .material-mini`);
      const mat = materialDe(arquivo);
      if (mini && mat) pintarMini(mini, mat);
      // O som do vídeo numa faixa de áudio ganha a forma de onda.
      if (m.onda) for (const el of document.querySelectorAll('.tipo-audio .tl-item')) {
        const it = todosItens().find((i) => i.id === el.dataset.id);
        if (it?.arquivo === arquivo && !el.querySelector('.tl-onda')) {
          desenharMidia(el, it, 44);
          const nova = el.querySelector('.tl-onda');
          if (nova) el.prepend(nova);
        }
      }
    }
  }

  const proximoProxy = () => emOrdemNaTimeline().find((a) => s.midia[a]?.precisaProxy && !s.midia[a].proxyFeito);

  // Cópias leves (HDR, ProRes…): uma por vez, em segundo plano, e só do que está nesta timeline.
  // Fazer de todos os materiais do projeto ocupava a máquina por horas com vídeos que podem nem ser usados.
  // O material novo entra na fila quando vai para a timeline.
  let proxiesRodando = false;
  let proxiesDeNovo = false;
  async function gerarProxies(id) {
    if (proxiesRodando) {
      proxiesDeNovo = true;
      return;
    }
    if (s.id !== id || !proximoProxy()) return;
    proxiesRodando = true;
    try {
      await pausa(1500);
      while (s.id === id) {
        await esperarPrevia(id);
        if (s.id !== id) return;
        const arquivo = proximoProxy();
        if (!arquivo) return;
        s.midia[arquivo].proxyFeito = true;
        const caminho = await api.proxyTimeline({ id, arquivo }).catch(() => null);
        if (s.id !== id) return;
        if (caminho) {
          s.proxies = { ...s.proxies, [arquivo]: urlArquivo(caminho) };
          s.previa?.ref.current?.atualizarProxies(s.proxies);
        }
      }
    } finally {
      proxiesRodando = false;
      if (proxiesDeNovo) {
        proxiesDeNovo = false;
        if (s.id) gerarProxies(s.id);
      }
    }
  }

  // Trocar de timeline não esconde nada: a tela de antes fica até a nova estar pronta (esconder #tl fazia o dock
  // refazer o layout duas vezes, e a tela piscava e tremia).
  async function abrir(p) {
    await fechar({ trocando: true });
    // Timelines do mesmo projeto usam os mesmos materiais: miniaturas, ondas e pastas abertas continuam.
    if (!p.projetoId || p.projetoId !== s.projetoId) {
      s.midia = {};
      s.pastasAbertas = new Set();
    }
    for (const m of Object.values(s.midia)) delete m.proxyFeito;
    s.midiaPedida = new Set(Object.keys(s.midia).filter((a) => s.midia[a].completo));
    s.id = p.id;
    s.projetoId = p.projetoId ?? null;
    s.nome = p.nome ?? null;
    s.selecao = new Set();
    s.sel = null;
    s.desfazer = [];
    s.refazer = [];
    s.tempo = 0;
    if (s.tocando) api.previaTocando?.(false);
    s.tocando = false;
    s.raiz = null;
    s.pilha = [];
    s.temposPilha = [];
    s.t = await api.lerTimeline(p.id);
    if (s.id !== p.id) return;
    qs('#tl').hidden = false;
    mostrarAba('materiais');
    await carregarMateriais();
    if (s.id !== p.id) return;
    qs('#seg-player').hidden = false;
    avisar('');
    qs('#tl-tocar').textContent = '▶';
    const comFc = !!estado.ambiente?.filmcraft;
    qs('#tl-fc-abrir').hidden = !comFc;
    qs('#tl-fc-trazer').hidden = !comFc;
    escolherFerramenta('selecao');
    verPrevia();
    desenhar();
    ajustarNaTela();
    await montarPrevia();
    carregarMidia();
  }

  async function fechar({ trocando = false } = {}) {
    window.HFP?.fechar();
    fecharFonte();
    await salvarAgora();
    if (trocando) {
      // A prévia antiga continua na tela; montarPrevia troca pela nova sem deixar o quadro vazio.
      guardarPreviaNaTela();
      s.t = null;
      s.id = null;
      return;
    }
    desmontarPrevia();
    s.t = null;
    s.id = null;
    qs('#tl').hidden = true;
    qs('#seg-player').hidden = true;
    qs('#previa-host').hidden = true;
    qs('#previa-host').innerHTML = '';
    qs('#player').hidden = false;
  }

  // Claude trabalhando: a timeline fica só para ver, para as edições não se atropelarem.
  function bloquear(sim) {
    s.bloqueada = sim;
    if (!s.t) return;
    avisar(sim ? 'O Claude está editando. A timeline volta quando ele terminar.' : '');
    desenhar();
  }

  // Lê de novo o que o Claude gravou. O estado anterior vai para o desfazer.
  async function recarregar() {
    if (!s.t) return;
    const id = s.id;
    let nova;
    try {
      nova = await api.lerTimeline(id);
    } catch (e) {
      avisar('timeline.json ficou inválido: ' + e.message.split('\n').at(-1));
      return;
    }
    if (s.id !== id) return;
    const duracaoAntes = duracaoTotal();
    const desfeitos = aplicarTrava(raiz(), nova);
    if (JSON.stringify(nova) !== JSON.stringify(raiz())) {
      empilharDesfazer(foto());
      usarRaiz(nova);
      if (!itemSel()) s.sel = null;
      if (desfeitos) {
        salvarDepois();
        avisar(`${desfeitos} ${desfeitos === 1 ? 'mudança fora do trecho foi desfeita' : 'mudanças fora do trecho foram desfeitas'}: o pedido era só para o trecho selecionado.`);
      }
    }
    await carregarMateriais();
    await montarPrevia();
    // O vídeo mudou de tamanho (a primeira montagem, por exemplo): mostra ele inteiro de novo.
    if (duracaoTotal() !== duracaoAntes) ajustarNaTela();
    else desenhar();
    carregarMidia();
  }

  // O vídeo sob o cursor, ou o primeiro: a capa da janela de exportação. A cópia leve abre sem pesar.
  function capa() {
    if (!s.t) return null;
    const videos = s.t.trilhas.filter((tr) => tr.tipo === 'video').flatMap((tr) => tr.itens).filter((i) => i.tipo === 'video');
    const item = videos.find((i) => s.tempo >= i.inicio && s.tempo < i.inicio + i.duracao) ?? videos[0];
    if (!item) return null;
    const url = s.proxies?.[item.arquivo] ?? (s.pastaAssets && urlArquivo(s.pastaAssets + '/' + item.arquivo));
    const dentro = Math.max(0, s.tempo - item.inicio);
    return url ? { url, tempo: (item.corteInicio ?? 0) + dentro * (item.velocidade ?? 1) } : null;
  }

  // ---------- pedir ao Claude só para um trecho ----------
  // A seleção vira um limite: o pedido diz ao Claude o que ele pode mexer e, quando ele termina, o que mudou fora
  // disso volta ao que era (recarregar). Vale para o próximo pedido do chat.
  function limitarAoTrecho() {
    const itens = todosItens().filter((i) => s.selecao.has(i.id));
    if (!itens.length) return avisar('Selecione os clipes do trecho primeiro.');
    s.restricao = { ids: new Set(itens.map((i) => i.id)), ini: Math.min(...itens.map((i) => i.inicio)), fim: Math.max(...itens.map((i) => i.inicio + i.duracao)) };
    mostrarChipTrecho();
    qs('#entrada-chat')?.focus();
  }
  function mostrarChipTrecho() {
    const chip = qs('#chat-trecho');
    if (!chip) return;
    const r = s.restricao;
    chip.hidden = !r;
    if (r) chip.querySelector('span').textContent = `Só o trecho: ${r.ids.size} ${r.ids.size === 1 ? 'clipe' : 'clipes'}, ${formatarTempo(r.ini)} a ${formatarTempo(r.fim)}`;
    chip.querySelector('button').onclick = () => {
      s.restricao = null;
      mostrarChipTrecho();
    };
  }
  function textoRestricao() {
    const r = s.restricao;
    if (!r) return null;
    return `PEDIDO SÓ PARA UM TRECHO: mude apenas os itens com id ${[...r.ids].map((x) => `"${x}"`).join(', ')} (de ${r.ini.toFixed(2)} s a ${r.fim.toFixed(2)} s). Não altere, mova nem apague nenhum outro item da timeline; itens novos só dentro desse intervalo. O app desfaz qualquer mudança fora disso.`;
  }
  // Chamado pelo chat ao enviar: a trava passa a valer para a resposta deste pedido.
  function restricaoEnviada() {
    if (s.restricao) s.restricao.enviada = true;
  }
  // Depois do Claude: o que mudou fora do trecho volta ao que era.
  function aplicarTrava(antes, nova) {
    const r = s.restricao;
    if (!r?.enviada) return 0;
    let desfeitos = 0;
    const idsAntes = new Set();
    for (const trA of antes.trilhas) {
      const trN = nova.trilhas.find((x) => x.id === trA.id);
      if (!trN) continue;
      for (const item of trA.itens) {
        idsAntes.add(item.id);
        if (r.ids.has(item.id)) continue;
        const n = trN.itens.findIndex((x) => x.id === item.id);
        const igual = n >= 0 && JSON.stringify(trN.itens[n]) === JSON.stringify(item);
        if (igual) continue;
        // Mudou ou sumiu (ou foi para outra faixa): volta como era, na faixa de antes.
        for (const tr of nova.trilhas) tr.itens = tr.itens.filter((x) => x.id !== item.id);
        trN.itens.push(clonar(item));
        desfeitos++;
      }
    }
    for (const tr of nova.trilhas) {
      const fora = tr.itens.filter((i) => !idsAntes.has(i.id) && (i.inicio < r.ini - 0.001 || i.inicio + i.duracao > r.fim + 0.001));
      if (fora.length) {
        tr.itens = tr.itens.filter((i) => !fora.includes(i));
        desfeitos += fora.length;
      }
    }
    for (const tr of nova.trilhas) tr.itens.sort((a, b) => a.inicio - b.inicio);
    s.restricao = null;
    mostrarChipTrecho();
    return desfeitos;
  }

  function contexto() {
    if (!s.t) return null;
    const item = itemSel();
    const partes = [`cursor em ${s.tempo.toFixed(2)} s de ${duracaoTotal().toFixed(2)} s`];
    const limite = textoRestricao();
    if (limite) partes.push(limite);
    if (item) partes.push(`item selecionado: id "${item.id}" (${item.tipo}${item.arquivo ? `, ${item.arquivo}` : ''}${item.texto ? `, "${item.texto}"` : ''}), de ${item.inicio.toFixed(2)} s a ${(item.inicio + item.duracao).toFixed(2)} s`);
    return partes.join('; ');
  }

  ligarControles();

  function verificarAntes() {
    if (!s.t) return [];
    return Verificar.verificar(raiz(), { offline: (a) => !!s.midia[a]?.offline, umQuadro: umQuadro() });
  }

  return { abrirMenu, verificar: verificarAntes, formatarTempo, restricaoEnviada, abrirAtalhos, atualizarDicas, abrir, fechar, bloquear, recarregar, contexto, capa, salvarAgora, verRender, ativa: () => !!s.t, estado: s, irPara, dividir, excluir, adicionarTexto, gerarLegendas };
})();
