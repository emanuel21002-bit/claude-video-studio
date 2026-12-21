const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const api = window.studio;

const estado = {
  catalogo: null,
  config: null,
  ambiente: null,
  materiais: [], // caminhos
  pastas: {}, // caminho -> pasta de onde o material veio
  narracoes: [], // { nome, arquivos, duracao }; cada uma vira um vídeo
  semNarracao: false,
  narradoNoVideo: false,
  narrados: [], // vídeos já narrados: cada um vira uma timeline
  estiloId: 'reels-estetica',
  engine: 'remotion',
  formato: '9:16',
  projetoId: null,
  trabalhando: new Set(),
  naFila: new Set(),
  referencias: [],
  roteiros: [],
  audiosInstrucao: [],
};

const urlArquivo = (p) => 'file:///' + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23');
const nomeArquivo = (p) => p.split(/[\\/]/).pop();

function mostrarVista(nome) {
  // Saindo da criação de projeto: guarda o que já foi preenchido.
  if (estado.vista === 'wizard' && nome !== 'wizard') salvarRascunhoAgora();
  estado.vista = nome;
  $$('.vista').forEach((v) => v.classList.toggle('ativa', v.id === 'v-' + nome));
  atualizarTopo();
}

// ---------- segmentados ----------

function segmentado(el, valor, aoMudar) {
  el.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('ativo', b.dataset.v === valor);
    b.onclick = (e) => {
      e.preventDefault();
      el.querySelectorAll('button').forEach((x) => x.classList.toggle('ativo', x === b));
      aoMudar(b.dataset.v);
    };
  });
}

// ---------- ambiente / setup ----------

async function verificarAmbiente() {
  estado.ambiente = await api.ambiente();
  rotularBotoesGpu();
  const a = estado.ambiente;
  const pill = $('#pill-claude');
  pill.textContent = a.claude.conectado ? `Claude: ${a.claude.metodo}` : 'Claude: entrar';
  pill.className = 'pill ' + (a.claude.conectado ? 'ok' : 'erro');
  return a.workspacePronto && a.claude.conectado && a.node && a.ffmpeg;
}

const nomeEncoderGpu = () => ({ nvenc: 'NVENC', amf: 'AMF' })[estado.ambiente?.encoderGpu];

function rotularBotoesGpu() {
  $('#seg-motor [data-v="filmcraft"]').hidden = !estado.ambiente?.filmcraft;
  const nome = nomeEncoderGpu();
  document.querySelectorAll('#seg-modo [data-v="gpu"], #seg-tc-modo [data-v="gpu"]').forEach((b) => {
    b.textContent = nome ? `GPU (${nome})` : 'GPU';
  });
}

function renderChecklist() {
  const a = estado.ambiente;
  const itens = [
    { ok: a.claude.conectado, t: 'Conta do Claude', d: a.claude.conectado ? a.claude.metodo : 'Entre com sua conta Claude (Pro/Max) ou coloque uma chave de API nas configurações.', acao: a.claude.conectado ? null : ['Entrar no Claude', entrarClaude] },
    { ok: a.node, t: 'Node.js', d: 'Usado para rodar o Remotion e o HyperFrames.' },
    { ok: a.ffmpeg, t: 'FFmpeg', d: a.encoderGpu ? `Com ${nomeEncoderGpu()}: render por GPU disponível.` : 'Sem encoder de GPU (NVENC ou AMF): só render por CPU.' },
    { ok: a.whisper, t: 'Whisper (transcrição)', d: a.whisper ? 'Pronto para transcrever narrações.' : 'Opcional. Sem ele o Claude monta sem legendas sincronizadas.', opcional: true },
    { ok: a.workspacePronto, t: 'Remotion + HyperFrames', d: a.workspacePronto ? a.workspace : `Instala as engines em ${a.workspace}`, acao: a.workspacePronto ? null : ['Instalar', instalarWorkspace] },
  ];
  const ul = $('#checklist');
  ul.innerHTML = '';
  for (const i of itens) {
    const li = document.createElement('li');
    li.className = i.ok ? 'ok' : 'falta';
    li.innerHTML = `<span class="marca-check">${i.ok ? '✓' : i.opcional ? '–' : '✕'}</span><div class="item-txt">${i.t}<small></small></div>`;
    li.querySelector('small').textContent = i.d;
    if (i.acao) {
      const b = document.createElement('button');
      b.className = 'primario';
      b.textContent = i.acao[0];
      b.onclick = () => i.acao[1](b);
      li.append(b);
    }
    ul.append(li);
  }
}

async function entrarClaude() {
  await api.loginClaude();
  logSetup(
    'Abri o navegador e uma janela preta de login.\n' +
      '1. Entre na sua conta Claude no navegador e autorize.\n' +
      '2. Copie o código que a página mostrar.\n' +
      '3. Cole o código na janela preta e aperte Enter.\n' +
      'Esperando o login…',
  );
  const t = setInterval(async () => {
    const s = await api.statusClaude();
    if (s.conectado) {
      clearInterval(t);
      logSetup('Conectado ao Claude.');
      iniciar();
    }
  }, 3000);
}

async function instalarWorkspace(botao) {
  botao.disabled = true;
  botao.textContent = 'Instalando…';
  try {
    await api.prepararWorkspace();
  } catch (e) {
    logSetup('Falhou: ' + e.message);
  }
  iniciar();
}

function logSetup(l) {
  const el = $('#setup-log');
  el.textContent += l + '\n';
  el.scrollTop = el.scrollHeight;
}

// ---------- projetos ----------

// Cada projeto tem um conjunto de materiais e uma ou mais timelines.
function pastasDe(lista) {
  const pastas = new Map();
  for (const p of lista) {
    const id = p.grupo?.id ?? p.id;
    if (!pastas.has(id)) pastas.set(id, { id, nome: p.grupo?.nome ?? p.nome, timelines: [] });
    pastas.get(id).timelines.push(p);
  }
  for (const f of pastas.values()) f.timelines.sort((a, b) => a.ordem - b.ordem);
  return [...pastas.values()]; // a lista já vem da mais nova para a mais antiga
}

const rotuloTimeline = (_f, p) => p.rotulo;

const situacaoDe = (p) => (estado.naFila.has(p.id) ? 'na fila' : estado.trabalhando.has(p.id) ? 'montando' : '');

async function carregarProjetos() {
  const lista = await api.projetos();
  estado.listaProjetos = lista;
  estado.pastasAbertas ??= new Set();
  const ul = $('#lista-projetos');
  ul.innerHTML = '';
  if (!lista.length) ul.innerHTML = '<li class="p-meta">Nenhum projeto ainda. Clique em Novo projeto para começar.</li>';
  const busca = sem($('#busca-projetos')?.value ?? '');
  const pastas = pastasDe(lista).filter((f) => !busca || sem(f.nome).includes(busca) || f.timelines.some((p) => sem(p.nome).includes(busca)));
  if (lista.length && !pastas.length) ul.innerHTML = '<li class="p-meta">Nenhum projeto com esse nome.</li>';
  for (const f of pastas) {
    const ativa = f.timelines.some((p) => p.id === estado.projetoId);
    const aberta = estado.pastasAbertas.has(f.id);
    const primeiro = f.timelines[0];
    const situacoes = f.timelines.map(situacaoDe).filter(Boolean);
    const n = f.timelines.length;
    const li = document.createElement('li');
    li.className = 'pasta';
    li.innerHTML = `<div class="pasta-cab"><span class="seta"></span><div class="pasta-txt"><div class="p-nome"></div><div class="p-meta"></div></div></div>`;
    const cab = li.querySelector('.pasta-cab');
    cab.classList.toggle('ativo', ativa && !aberta);
    li.querySelector('.seta').textContent = n > 1 ? (aberta ? '▾' : '▸') : '▪';
    li.querySelector('.p-nome').textContent = f.nome;
    li.querySelector('.p-meta').textContent =
      [`${n} timeline${n > 1 ? 's' : ''}`, primeiro.engine === 'remotion' ? 'Remotion' : 'HyperFrames', primeiro.formato, new Date(primeiro.criadoEm).toLocaleDateString('pt-BR'), situacoes.length ? `${situacoes.length > 1 ? situacoes.length + ' ' : ''}${situacoes[0]}` : '']
        .filter(Boolean)
        .join(' · ');
    li.querySelector('.seta').title = n > 1 ? 'Mostrar as timelines' : '';
    li.querySelector('.seta').onclick = (ev) => {
      if (n < 2) return;
      ev.stopPropagation();
      if (aberta) estado.pastasAbertas.delete(f.id);
      else estado.pastasAbertas.add(f.id);
      carregarProjetos();
    };
    cab.onclick = () => abrirProjeto(primeiro.id);
    // Seleção para excluir: a lixeira liga o modo; com ele ligado, cada projeto ganha uma caixinha, e arrastar com o
    // botão apertado por cima dos projetos marca (ou desmarca) vários de uma vez.
    const sel = estado.selecaoExcluir;
    if (sel) {
      const caixa = document.createElement('input');
      caixa.type = 'checkbox';
      caixa.className = 'pasta-check';
      caixa.checked = sel.has(f.id);
      const marcar = (v) => {
        caixa.checked = v;
        if (v) sel.add(f.id);
        else sel.delete(f.id);
        atualizarBarraExcluir();
      };
      caixa.onclick = (ev) => ev.stopPropagation();
      cab.onmousedown = (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        estado.arrasteMarca = !caixa.checked;
        marcar(estado.arrasteMarca);
      };
      cab.onmouseenter = () => estado.arrasteMarca != null && marcar(estado.arrasteMarca);
      cab.onclick = null;
      cab.prepend(caixa);
    } else {
      const lixo = document.createElement('button');
      lixo.className = 'pasta-excluir';
      lixo.textContent = '🗑';
      lixo.title = 'Excluir projetos (marque um ou vários)';
      lixo.onclick = (ev) => {
        ev.stopPropagation();
        estado.selecaoExcluir = new Set([f.id]);
        carregarProjetos();
      };
      cab.append(lixo);
      // Arrastar com o botão apertado de um projeto para outro já entra na seleção, marcando os dois.
      cab.onmousedown = (ev) => {
        if (ev.button !== 0 || ev.target.closest('button')) return;
        ev.preventDefault();
        estado.arrasteInicio = f.id;
      };
      cab.onmouseenter = () => {
        if (!estado.arrasteInicio || estado.arrasteInicio === f.id) return;
        estado.selecaoExcluir = new Set([estado.arrasteInicio, f.id]);
        estado.arrasteMarca = true;
        estado.arrasteInicio = null;
        carregarProjetos();
      };
    }
    if (n > 1 && aberta) {
      const itens = document.createElement('div');
      itens.className = 'pasta-itens';
      for (const p of f.timelines) {
        const it = document.createElement('div');
        it.className = 'timeline-item' + (p.id === estado.projetoId ? ' ativo' : '');
        const sit = situacaoDe(p);
        it.textContent = rotuloTimeline(f, p) + (sit ? ` · ${sit}` : '');
        it.title = p.nome;
        it.onclick = () => abrirProjeto(p.id);
        itens.append(it);
      }
      li.append(itens);
    }
    ul.append(li);
  }
  atualizarBarraExcluir();
  renderAbasTimeline(lista);
}

addEventListener('mouseup', () => {
  estado.arrasteMarca = null;
  estado.arrasteInicio = null;
});
addEventListener('keydown', (ev) => ev.key === 'Escape' && estado.selecaoExcluir && sairDaSelecao());

function sairDaSelecao() {
  estado.selecaoExcluir = null;
  carregarProjetos();
}

// Barra em cima da lista enquanto escolhe o que excluir.
function atualizarBarraExcluir() {
  const ul = $('#lista-projetos');
  let barra = $('#barra-excluir');
  const sel = estado.selecaoExcluir;
  if (!sel) return barra?.remove();
  if (!barra) {
    barra = document.createElement('div');
    barra.id = 'barra-excluir';
    barra.innerHTML = '<label><input type="checkbox" class="todos"> Todos</label><span class="conta"></span><button class="cancelar">Cancelar</button><button class="excluir">Excluir</button>';
    ul.before(barra);
    barra.querySelector('.cancelar').onclick = sairDaSelecao;
    barra.querySelector('.todos').onchange = (ev) => {
      estado.selecaoExcluir.clear();
      if (ev.target.checked) for (const p of estado.listaProjetos ?? []) estado.selecaoExcluir.add(p.grupo?.id ?? p.id);
      carregarProjetos();
    };
    barra.querySelector('.excluir').onclick = async () => {
      const ids = [...estado.selecaoExcluir];
      if (!ids.length) return;
      try {
        const r = await api.excluirProjeto(ids);
        if (!r?.excluidos && !r?.falhas?.length) return;
        const abertoSaiu = (estado.listaProjetos ?? []).some((p) => p.id === estado.projetoId && ids.includes(p.grupo?.id ?? p.id));
        if (abertoSaiu) irParaInicio();
        if (r.falhas?.length) alert(`Não consegui excluir:\n${r.falhas.join('\n')}`);
        sairDaSelecao();
      } catch (e) {
        alert(String(e.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      }
    };
  }
  const n = sel.size;
  barra.querySelector('.conta').textContent = n ? `${n} selecionado${n > 1 ? 's' : ''} · arraste para marcar vários` : 'Marque os projetos';
  barra.querySelector('.excluir').disabled = !n;
  barra.querySelector('.excluir').textContent = n ? `Excluir ${n}` : 'Excluir';
  barra.querySelector('.todos').checked = n > 0 && n === new Set((estado.listaProjetos ?? []).map((p) => p.grupo?.id ?? p.id)).size;
  for (const li of ul.querySelectorAll('li.pasta')) li.classList.toggle('marcada', !!li.querySelector('.pasta-check')?.checked);
}

// Abas com as timelines do projeto aberto, no topo do editor.
function renderAbasTimeline(lista) {
  const abas = $('#ed-abas');
  const atual = lista.find((p) => p.id === estado.projetoId);
  const irmas = atual ? lista.filter((p) => p.projetoId === atual.projetoId) : [];
  estado.irmasIds = irmas.map((p) => p.id);
  $('#btn-render-todos').hidden = irmas.length < 2;
  abas.hidden = !atual;
  abas.innerHTML = '';
  if (abas.hidden) return;
  const pasta = pastasDe(irmas)[0];
  for (const p of pasta.timelines) {
    const b = document.createElement('button');
    b.className = 'aba-timeline' + (p.id === atual.id ? ' ativo' : '');
    b.textContent = rotuloTimeline(pasta, p);
    b.title = `${p.rotulo} (clique duplo para renomear)`;
    b.onclick = () => p.id !== atual.id && abrirProjeto(p.id);
    b.ondblclick = () => renomearAba(b, p);
    abas.append(b);
  }
  const acao = (rotulo, titulo, fn) => {
    const b = document.createElement('button');
    b.className = 'aba-acao';
    b.textContent = rotulo;
    b.title = titulo;
    b.onclick = fn;
    abas.append(b);
  };
  acao('+ Nova', 'Nova timeline em branco, com os mesmos materiais do projeto', () => criarTimelineNoProjeto(api.novaTimeline));
  acao('Duplicar', 'Nova timeline com uma cópia desta montagem. Os materiais não são copiados.', () => criarTimelineNoProjeto(api.duplicarTimeline));
  acao('Versões', 'Volta a timeline a como estava antes de um pedido ao Claude ou de um render (guarda as últimas 20)', abrirVersoes);
  if (irmas.length > 1) acao('Excluir', 'Exclui esta timeline e os renders dela. Os materiais continuam no projeto.', excluirTimelineAtual);
}

// Versões gravadas em disco antes de cada pedido ao Claude e de cada render (versoes-nucleo.mjs).
async function abrirVersoes(ev) {
  const id = estado.projetoId;
  const r = ev.currentTarget.getBoundingClientRect();
  await TL.salvarAgora();
  let lista;
  try {
    lista = await api.versoesTimeline(id);
  } catch (e) {
    return addMsg('erro', 'Não consegui ler as versões: ' + e.message.split('\n')[0]);
  }
  const quando = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  TL.abrirMenu(r.left, r.bottom + 4, lista.length
    ? lista.map((v) => ({ rotulo: `${quando(v.quando)} · ${v.motivo || 'versão'}`, acao: () => restaurarVersao(id, v) }))
    : [{ rotulo: 'Nenhuma versão ainda: elas são guardadas antes de cada pedido ao Claude e de cada render.', desativado: true }]);
}

async function restaurarVersao(id, v) {
  if (estado.trabalhando.has(id)) return addMsg('erro', 'Espere o Claude terminar antes de restaurar uma versão.');
  try {
    await api.restaurarVersao({ id, nome: v.nome });
    await TL.recarregar();
    addMsg('info', `Timeline restaurada para ${new Date(v.quando).toLocaleString('pt-BR')}. O estado de antes também virou versão, e Ctrl+Z desfaz.`);
  } catch (e) {
    addMsg('erro', 'Não consegui restaurar: ' + e.message.split('\n')[0]);
  }
}

async function criarTimelineNoProjeto(acao) {
  const id = estado.projetoId;
  if (estado.trabalhando.has(id)) return addMsg('erro', 'Espere o Claude terminar antes de criar outra timeline a partir desta.');
  await TL.salvarAgora();
  try {
    const nova = await acao(id);
    await abrirProjeto(nova.id);
  } catch (e) {
    addMsg('erro', 'Não consegui criar a timeline: ' + e.message.split('\n')[0]);
  }
}

function renomearAba(botao, p) {
  const campo = document.createElement('input');
  campo.className = 'aba-renomear';
  campo.value = p.rotulo;
  let feito = false;
  const concluir = async (salvar) => {
    if (feito) return;
    feito = true;
    const novo = campo.value.trim();
    if (salvar && novo && novo !== p.rotulo) {
      try {
        await api.renomearTimeline({ id: p.id, rotulo: novo });
      } catch (e) {
        addMsg('erro', 'Não consegui renomear: ' + e.message.split('\n')[0]);
      }
    }
    if (p.id === estado.projetoId) $('#ed-nome').textContent = (await api.projeto(p.id)).nome;
    carregarProjetos();
  };
  campo.onkeydown = (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') concluir(true);
    if (ev.key === 'Escape') concluir(false);
  };
  campo.onblur = () => concluir(true);
  botao.replaceWith(campo);
  campo.select();
}

// Renomeia o projeto inteiro (todas as timelines dele) direto no título.
function renomearProjetoAtual() {
  const id = estado.projetoId;
  const titulo = $('#ed-nome');
  if (!id || titulo.querySelector('input')) return;
  const nomeAtual = estado.listaProjetos?.find((x) => x.id === id)?.grupo?.nome ?? titulo.textContent;
  const campo = document.createElement('input');
  campo.className = 'ed-nome-campo';
  campo.value = nomeAtual;
  campo.maxLength = 80;
  let feito = false;
  const concluir = async (salvar) => {
    if (feito) return;
    feito = true;
    const novo = campo.value.trim();
    if (salvar && novo && novo !== nomeAtual) {
      try {
        await api.renomearProjeto({ id, nome: novo });
      } catch (e) {
        addMsg('erro', 'Não consegui renomear: ' + e.message.split('\n')[0]);
      }
    }
    if (estado.projetoId === id) titulo.textContent = (await api.projeto(id)).nome;
    carregarProjetos();
  };
  campo.onkeydown = (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') concluir(true);
    if (ev.key === 'Escape') concluir(false);
  };
  campo.onblur = () => concluir(true);
  titulo.replaceChildren(campo);
  campo.select();
}

async function excluirTimelineAtual() {
  const id = estado.projetoId;
  const irmas = estado.irmasIds ?? [];
  const p = await api.projeto(id);
  if (!confirm(`Excluir a timeline "${p.rotulo}" e os renders dela?\n\nOs materiais continuam no projeto.`)) return;
  // Fecha antes: o salvamento automático não pode recriar a timeline excluída.
  await TL.fechar();
  try {
    await api.excluirTimeline(id);
    await abrirProjeto(irmas[irmas.indexOf(id) - 1] ?? irmas.find((x) => x !== id));
  } catch (e) {
    addMsg('erro', 'Não consegui excluir: ' + e.message.split('\n')[0]);
    await abrirProjeto(id);
  }
}

// ---------- wizard ----------

function irPasso(n) {
  // A narração fica na mesma página dos materiais (não há mais passo 2).
  if (n === 2) n = 1;
  // Só motion pula a narração: voltar do estilo leva aos materiais e desfaz a escolha.
  if (estado.soMotion && n < 3) {
    definirSoMotion(false);
    n = 1;
  }
  // Narração no próprio vídeo também pula a etapa de narração: voltar do estilo leva aos materiais e desfaz a escolha.
  if (estado.narradoNoVideo && n < 3) {
    estado.narradoNoVideo = false;
    estado.semNarracao = false;
    $('#sem-narracao').checked = false;
    renderNarracao();
    n = 1;
  }
  $$('.passo').forEach((p) => p.classList.toggle('ativo', p.dataset.passo == n));
  $$('.passos li').forEach((li) => {
    li.classList.toggle('ativo', li.dataset.passo == n);
    li.classList.toggle('feito', Number(li.dataset.passo) < n);
  });
}

function definirSoMotion(sim) {
  estado.soMotion = sim;
  atualizarBotaoCriar();
  $('#campo-duracao').hidden = !sim;
  $('#rotulo-detalhes').textContent = sim ? 'O que o vídeo mostra' : 'Detalhes do estilo (opcional)';
  if (estado.catalogo) escolherEstilo(sim ? 'minimalista' : estado.estiloId);
}

// ---------- cabeçalho e início (como no Filmcraft) ----------

// Busca sem acento nem maiúscula.
const sem = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Dentro de um projeto o cabeçalho mostra só a casinha e o nome dele; fora, as abas do app.
function atualizarTopo() {
  const v = estado.vista;
  const noProjeto = v === 'editor';
  document.body.classList.toggle('no-projeto', noProjeto);
  $('#abas-app').hidden = noProjeto;
  const aba = ['transcode', 'decupar', 'packs'].includes(v) ? v : 'inicio';
  $$('#abas-app button').forEach((b) => b.classList.toggle('ativo', b.dataset.abaApp === aba));
  if (!noProjeto) $('#topo-titulo').textContent = v === 'wizard' ? 'Novo projeto' : 'MovAi';
}

function irParaInicio() {
  TL.fechar();
  estado.projetoId = null;
  if (!estado.pronto) {
    renderChecklist();
    mostrarVista('setup');
    return;
  }
  mostrarVista('inicio');
  carregarProjetos();
  renderRascunhos();
}

function ligarInicio() {
  $('#btn-home').onclick = irParaInicio;
  $$('#abas-app button').forEach((b) => {
    b.onclick = () => (b.dataset.abaApp === 'transcode' ? abrirTranscode() : b.dataset.abaApp === 'decupar' ? abrirDecupar() : b.dataset.abaApp === 'packs' ? abrirPacks() : irParaInicio());
  });
  $('#btn-novo-motion').onclick = () => {
    novoVideo();
    if (estado.vista !== 'wizard') return;
    definirSoMotion(true);
    irPasso(3);
  };
  $('#busca-projetos').oninput = () => carregarProjetos();
  // Soltar arquivos no início começa um projeto novo com eles.
  areaDeSoltar($('#v-inicio'), (caminhos) => {
    if (!caminhos.length) return;
    novoVideo();
    if (estado.vista === 'wizard') adicionarMateriais(caminhos);
  });
}

// ---------- pré-projetos (rascunhos da criação) ----------

const CHAVE_RASCUNHOS = 'preProjetos';

function lerRascunhos() {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_RASCUNHOS) ?? '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

function gravarRascunhos(lista) {
  try {
    localStorage.setItem(CHAVE_RASCUNHOS, JSON.stringify(lista));
  } catch {}
}

// Tudo o que o assistente guarda: o estado da tela mais os campos digitados.
function coletarRascunho() {
  return {
    nome: $('#nome-video').value,
    textoEstilo: $('#texto-estilo').value,
    salvarEstilo: $('#salvar-estilo').checked,
    duracao: $('#duracao-motion').value,
    materiais: estado.materiais,
    pastas: estado.pastas,
    narracoes: estado.narracoes,
    referencias: estado.referencias,
    audiosInstrucao: estado.audiosInstrucao,
    roteiros: estado.roteiros,
    packs: estado.packs ?? null,
    semNarracao: estado.semNarracao,
    soMotion: estado.soMotion,
    estiloId: estado.estiloId,
    engine: estado.engine,
    formato: estado.formato,
    passo: Number($('.passo.ativo')?.dataset.passo) || 1,
  };
}

const temConteudo = (d) =>
  !!(d.nome.trim() || d.textoEstilo.trim() || d.materiais.length || d.narracoes.length || d.referencias.length || d.audiosInstrucao.length || d.roteiros.length || d.soMotion);

let ultimoRascunho = '';

function salvarRascunhoAgora() {
  if (!estado.pronto || estado.vista !== 'wizard') return;
  const dados = coletarRascunho();
  const json = JSON.stringify(dados);
  if (json === ultimoRascunho) return;
  ultimoRascunho = json;
  const lista = lerRascunhos();
  const i = lista.findIndex((r) => r.id === estado.rascunhoId);
  if (!temConteudo(dados)) {
    if (i >= 0) {
      lista.splice(i, 1);
      estado.rascunhoId = null;
    }
  } else {
    estado.rascunhoId ??= 'r' + Date.now().toString(36);
    const r = { id: estado.rascunhoId, atualizadoEm: Date.now(), dados };
    if (i >= 0) lista[i] = r;
    else lista.unshift(r);
  }
  gravarRascunhos(lista);
  renderRascunhos();
}

function descartarRascunho(id) {
  if (!id) return;
  gravarRascunhos(lerRascunhos().filter((r) => r.id !== id));
  if (estado.rascunhoId === id) estado.rascunhoId = null;
  ultimoRascunho = '';
  renderRascunhos();
}

function quandoFoi(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return new Date(ms).toLocaleDateString('pt-BR');
}

function renderRascunhos() {
  const lista = lerRascunhos();
  $('#bloco-rascunhos').hidden = !lista.length;
  const ul = $('#lista-rascunhos');
  ul.replaceChildren(
    ...lista.map((r) => {
      const d = r.dados;
      const li = document.createElement('li');
      li.className = 'rascunho' + (r.id === estado.rascunhoId && estado.vista === 'wizard' ? ' ativo' : '');
      li.innerHTML = '<div class="rascunho-txt"><div class="p-nome"></div><div class="p-meta"></div></div><button type="button" class="rascunho-x" title="Descartar este pré-projeto">×</button>';
      li.querySelector('.p-nome').textContent = d.nome.trim() || 'Projeto sem nome';
      const partes = [
        d.soMotion ? 'só motion' : `${d.materiais.length} material${d.materiais.length === 1 ? '' : 'is'}`,
        d.narracoes.length && `${d.narracoes.length} narração${d.narracoes.length === 1 ? '' : 'ões'}`,
        `passo ${d.passo}/3`,
        quandoFoi(r.atualizadoEm),
      ];
      li.querySelector('.p-meta').textContent = partes.filter(Boolean).join(' · ');
      li.onclick = () => abrirRascunho(r.id);
      li.querySelector('.rascunho-x').onclick = (ev) => {
        ev.stopPropagation();
        if (!confirm('Descartar este pré-projeto? Os arquivos originais não são apagados.')) return;
        const eraAtual = r.id === estado.rascunhoId;
        descartarRascunho(r.id);
        if (eraAtual && estado.vista === 'wizard') novoVideo();
      };
      return li;
    }),
  );
}

function abrirRascunho(id) {
  const r = lerRascunhos().find((x) => x.id === id);
  if (!r || !estado.pronto) return;
  salvarRascunhoAgora();
  TL.fechar();
  estado.projetoId = null;
  const d = r.dados;
  estado.rascunhoId = r.id;
  estado.materiais = d.materiais ?? [];
  estado.pastas = d.pastas ?? {};
  estado.narracoes = d.narracoes ?? [];
  estado.referencias = d.referencias ?? [];
  estado.audiosInstrucao = d.audiosInstrucao ?? [];
  estado.roteiros = d.roteiros ?? [];
  estado.packs = d.packs ?? null;
  renderPacksWizard();
  estado.semNarracao = !!d.semNarracao;
  $('#sem-narracao').checked = estado.semNarracao;
  $('#nome-video').value = d.nome ?? '';
  $('#texto-estilo').value = d.textoEstilo ?? '';
  $('#salvar-estilo').checked = !!d.salvarEstilo;
  $('#duracao-motion').value = d.duracao || 15;
  definirSoMotion(!!d.soMotion);
  escolherEstilo(d.estiloId);
  estado.engine = d.engine ?? estado.engine;
  estado.formato = d.formato ?? estado.formato;
  segmentado($('#seg-engine'), estado.engine, (v) => (estado.engine = v));
  segmentado($('#seg-formato'), estado.formato, (v) => (estado.formato = v));
  renderRoteirosNovos();
  renderReferencias();
  renderAudioInstrucao();
  renderMateriais();
  renderNarracao();
  irPasso(d.passo || 1);
  ultimoRascunho = JSON.stringify(coletarRascunho());
  mostrarVista('wizard');
  carregarProjetos();
  renderRascunhos();
}

// A cada segundo, enquanto o assistente está aberto, o que foi preenchido é guardado: trocar de aba ou abrir
// outro projeto não perde nada, e o pré-projeto continua na lista da lateral mesmo depois de fechar o app.
setInterval(salvarRascunhoAgora, 1000);
window.addEventListener('beforeunload', salvarRascunhoAgora);

function novoVideo() {
  if (!estado.pronto) {
    renderChecklist();
    mostrarVista('setup');
    return;
  }
  // O que estava sendo preenchido fica guardado como pré-projeto; esta tela começa em branco.
  salvarRascunhoAgora();
  estado.rascunhoId = null;
  ultimoRascunho = '';
  TL.fechar();
  estado.projetoId = null;
  estado.materiais = [];
  estado.pastas = {};
  estado.narracoes = [];
  estado.referencias = [];
  estado.audiosInstrucao = [];
  estado.roteiros = [];
  estado.packs = null;
  renderPacksWizard();
  renderRoteirosNovos();
  renderReferencias();
  renderAudioInstrucao();
  estado.semNarracao = false;
  estado.narradoNoVideo = false;
  estado.narrados = [];
  renderNarrados();
  estado.soMotion = false;
  $('#campo-duracao').hidden = true;
  $('#rotulo-detalhes').textContent = 'Detalhes do estilo (opcional)';
  $('#sem-narracao').checked = false;
  $('#nome-video').value = '';
  $('#texto-estilo').value = '';
  $('#salvar-estilo').checked = false;
  renderMateriais();
  renderNarracao();
  escolherEstilo('reels-estetica');
  irPasso(1);
  mostrarVista('wizard');
  carregarProjetos();
  renderRascunhos();
}

const EXT_ROTEIRO = /\.(pdf|docx|odt|txt|md|rtf)$/i;

function adicionarRoteirosNovos(caminhos) {
  for (const c of caminhos) if (!estado.roteiros.includes(c)) estado.roteiros.push(c);
  renderRoteirosNovos();
}

function renderRoteirosNovos() {
  const el = $('#lista-roteiro-material');
  el.innerHTML = '';
  estado.roteiros.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'chip-referencia';
    d.innerHTML = '<span></span><button type="button" title="Remover">×</button>';
    d.querySelector('span').textContent = nomeArquivo(c);
    d.title = c;
    d.querySelector('button').onclick = () => {
      estado.roteiros.splice(i, 1);
      renderRoteirosNovos();
    };
    el.append(d);
  });
}

async function adicionarMateriais(todos) {
  if (!todos.length) return;
  // Documento solto junto com os vídeos é roteiro.
  const documentos = todos.filter((c) => EXT_ROTEIRO.test(c));
  if (documentos.length) adicionarRoteirosNovos(documentos);
  const caminhos = todos.filter((c) => !EXT_ROTEIRO.test(c));
  if (!caminhos.length) return;
  const achados = await api.listarMateriais(caminhos);
  for (const { caminho, pasta } of achados) {
    if (!estado.materiais.includes(caminho)) estado.materiais.push(caminho);
    if (pasta) estado.pastas[caminho] = pasta;
  }
  const texto = $('#drop-materiais .drop-txt');
  texto.textContent = achados.length ? 'Solte arquivos ou pastas aqui' : 'Não há vídeo, imagem nem áudio nesse local.';
  texto.classList.toggle('drop-erro', !achados.length);
  renderMateriais();
}

const EXT_VIDEO = /\.(mp4|mov|mkv|webm|avi|m4v|hevc)$/i;

function atualizarProximoMateriais() {
  // Segue para o estilo com materiais (ou vídeos narrados) e com a narração resolvida: áudios, "sem narração" ou vídeos narrados.
  $('#btn-ir-2').disabled = (estado.materiais.length === 0 && estado.narrados.length === 0) || (!estado.narracoes.length && !estado.semNarracao && !estado.narrados.length);
  $('#btn-narrado-video').disabled = !estado.materiais.some((c) => EXT_VIDEO.test(c));
}

async function adicionarNarrados(caminhos) {
  if (!caminhos.length) return;
  const achados = await api.listarMateriais(caminhos.filter((c) => !EXT_ROTEIRO.test(c)));
  for (const { caminho } of achados) if (EXT_VIDEO.test(caminho) && !estado.narrados.includes(caminho)) estado.narrados.push(caminho);
  renderNarrados();
}

function renderNarrados() {
  const el = $('#lista-narrados');
  el.innerHTML = '';
  estado.narrados.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'chip-referencia';
    d.innerHTML = '<span></span><button type="button" title="Remover">×</button>';
    d.querySelector('span').textContent = nomeArquivo(c);
    d.title = c;
    d.querySelector('button').onclick = () => {
      estado.narrados.splice(i, 1);
      renderNarrados();
    };
    el.append(d);
  });
  atualizarProximoMateriais();
}

function renderMateriais() {
  const g = $('#grade-materiais');
  g.innerHTML = '';
  // As seções nascem antes dos cartões, que chegam fora de ordem por causa do await.
  const secoes = new Map();
  for (const c of estado.materiais) {
    const pasta = estado.pastas[c] ?? '';
    if (secoes.has(pasta)) continue;
    if (pasta) {
      const titulo = document.createElement('div');
      titulo.className = 'mat-pasta';
      titulo.innerHTML = '<span></span><button class="remover" title="Remover esta pasta">×</button>';
      titulo.querySelector('span').textContent = `📁 ${pasta}`;
      titulo.querySelector('button').onclick = () => {
        estado.materiais = estado.materiais.filter((x) => {
          const de = estado.pastas[x] ?? '';
          return de !== pasta && !de.startsWith(pasta + '/');
        });
        renderMateriais();
      };
      g.append(titulo);
    }
    const grade = document.createElement('div');
    grade.className = 'mat-grade-pasta';
    g.append(grade);
    secoes.set(pasta, grade);
  }
  // Só os nomes, sem miniatura: carregar o preview de vários vídeos pesados (HDR, HEVC) travava a tela.
  estado.materiais.forEach((c) => {
    const d = document.createElement('div');
    d.className = 'mat';
    d.innerHTML = `<span class="mat-icone"></span><div class="mat-nome"></div><button class="remover" title="Remover">×</button>`;
    d.querySelector('.mat-nome').textContent = nomeArquivo(c);
    d.querySelector('.mat-nome').title = c;
    d.querySelector('.mat-icone').textContent = /.(png|jpe?g|webp|gif|svg)$/i.test(c) ? '🖼' : /.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(c) ? '♪' : '🎬';
    d.querySelector('.remover').onclick = () => {
      estado.materiais.splice(estado.materiais.indexOf(c), 1);
      renderMateriais();
    };
    secoes.get(estado.pastas[c] ?? '').append(d);
  });
  atualizarProximoMateriais();
}

const fmtDuracao = (seg) => `${Math.floor(seg / 60)}:${String(Math.round(seg % 60)).padStart(2, '0')}`;

function renderNarracao() {
  const el = $('#narracao-escolhida');
  el.innerHTML = '';
  estado.narracoes.forEach((n, i) => {
    const d = document.createElement('div');
    d.className = 'card narracao-item';
    d.innerHTML = `<div class="narracao-txt"><strong></strong><small></small></div><audio controls preload="none"></audio><button title="Remover">×</button>`;
    d.querySelector('strong').textContent = `Vídeo ${i + 1}: ${n.nome}`;
    const partes = n.arquivos.length > 1 ? `${n.arquivos.length} áudios · ` : '';
    d.querySelector('small').textContent = partes + fmtDuracao(n.duracao);
    d.querySelector('small').title = n.arquivos.map(nomeArquivo).join('\n');
    // O player toca os áudios da pasta em sequência, como vão ficar no vídeo.
    const audio = d.querySelector('audio');
    let parte = 0;
    audio.src = urlArquivo(n.arquivos[0]);
    audio.onended = () => {
      parte = (parte + 1) % n.arquivos.length;
      audio.src = urlArquivo(n.arquivos[parte]);
      if (parte) audio.play();
    };
    d.querySelector('button').onclick = () => {
      estado.narracoes.splice(i, 1);
      renderNarracao();
    };
    el.append(d);
  });
  $('#drop-narracao').hidden = estado.semNarracao;
  $('#narracao-escolhida').hidden = estado.semNarracao;
  atualizarProximoMateriais();
  atualizarBotaoCriar();
}

async function adicionarNarracoes(caminhos) {
  if (!caminhos.length) return;
  for (const n of await api.resolverNarracoes(caminhos)) {
    const repetida = estado.narracoes.some((x) => x.arquivos.join() === n.arquivos.join());
    if (!repetida) estado.narracoes.push(n);
  }
  renderNarracao();
}

const EXT_REFERENCIA = /\.(mp4|mov|mkv|m4v|hevc|webm|avi|png|jpe?g|webp)$/i;

function adicionarReferencias(caminhos) {
  for (const c of caminhos.filter((x) => EXT_REFERENCIA.test(x))) if (!estado.referencias.includes(c)) estado.referencias.push(c);
  renderReferencias();
}

function renderReferencias() {
  const el = $('#lista-referencia');
  el.innerHTML = '';
  estado.referencias.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'chip-referencia';
    d.innerHTML = '<span></span><button type="button" title="Remover">×</button>';
    d.querySelector('span').textContent = nomeArquivo(c);
    d.title = c;
    d.querySelector('button').onclick = () => {
      estado.referencias.splice(i, 1);
      renderReferencias();
    };
    el.append(d);
  });
}

const EXT_AUDIO = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;

function adicionarAudiosInstrucao(caminhos) {
  for (const c of caminhos.filter((x) => EXT_AUDIO.test(x))) if (!estado.audiosInstrucao.includes(c)) estado.audiosInstrucao.push(c);
  renderAudioInstrucao();
}

function renderAudioInstrucao() {
  const el = $('#lista-audio-instrucao');
  el.innerHTML = '';
  estado.audiosInstrucao.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'chip-referencia';
    d.innerHTML = '<span></span><button type="button" title="Remover">×</button>';
    d.querySelector('span').textContent = nomeArquivo(c);
    d.title = c;
    d.querySelector('button').onclick = () => {
      estado.audiosInstrucao.splice(i, 1);
      renderAudioInstrucao();
    };
    el.append(d);
  });
}

function atualizarBotaoCriar() {
  const n = estado.soMotion || estado.semNarracao ? 1 : estado.narracoes.length;
  $('#btn-criar').textContent = n > 1 ? `Criar ${n} vídeos com o Claude` : 'Criar vídeo com o Claude';
}

function escolherEstilo(id) {
  estado.estiloId = id;
  const e = estado.catalogo.estilos.find((x) => x.id === id);
  estado.engine = e.engine;
  estado.formato = e.formato;
  $$('.estilo').forEach((b) => b.classList.toggle('ativo', b.dataset.id === id));
  segmentado($('#seg-engine'), estado.engine, (v) => (estado.engine = v));
  segmentado($('#seg-formato'), estado.formato, (v) => (estado.formato = v));
  $('#texto-estilo').placeholder = estado.soMotion
    ? 'Ex.: abertura do canal com o logo em texto, fundo escuro, partículas e o título "Oficina do Carlos" surgindo letra por letra'
    : id === 'personalizado'
      ? 'Descreva o estilo: ritmo, legendas, cores, transições, referências…'
      : 'Ex.: legendas amarelas, cortes rápidos, terminar com o logo e o WhatsApp do cliente';
}

function renderEstilos() {
  const g = $('#grade-estilos');
  g.innerHTML = '';
  for (const e of estado.catalogo.estilos) {
    const b = document.createElement('button');
    b.className = 'estilo';
    b.dataset.id = e.id;
    b.innerHTML = `<strong></strong><span></span><br><em></em>`;
    b.prepend(PreviasEstilo.criar(e, b));
    b.querySelector('strong').textContent = e.nome;
    b.querySelector('span').textContent = e.descricao;
    b.querySelector('em').textContent = `${e.engine === 'remotion' ? 'Remotion' : 'HyperFrames'} · ${e.formato}${e.doUsuario ? ' · criado pelo Claude' : ''}`;
    b.onclick = () => escolherEstilo(e.id);
    if (e.doUsuario) {
      const x = document.createElement('span');
      x.className = 'excluir-estilo';
      x.title = 'Excluir estilo';
      x.textContent = '×';
      x.onclick = async (ev) => {
        ev.stopPropagation();
        if (!confirm(`Excluir o estilo "${e.nome}"?`)) return;
        await api.excluirEstilo(e.id);
        await recarregarEstilos();
      };
      b.append(x);
    }
    g.append(b);
  }
  $('#seg-formato').innerHTML = estado.catalogo.formatos.map((f) => `<button data-v="${f}">${f}</button>`).join('');
}

async function recarregarEstilos() {
  estado.catalogo = await api.catalogo();
  const atual = estado.estiloId;
  renderEstilos();
  escolherEstilo(estado.catalogo.estilos.some((e) => e.id === atual) ? atual : 'reels-estetica');
}

async function criar() {
  if ((estado.soMotion || estado.estiloId === 'personalizado') && !$('#texto-estilo').value.trim()) {
    $('#texto-estilo').focus();
    $('#texto-estilo').placeholder = estado.soMotion
      ? 'Sem materiais, o Claude precisa saber o que criar. Descreva o vídeo aqui.'
      : 'Descreva o estilo que você quer antes de criar.';
    return;
  }
  const botao = $('#btn-criar');
  botao.disabled = true;
  botao.textContent = 'Preparando…';
  mostrarVista('editor');
  await TL.fechar();
  $('#mensagens').innerHTML = '';
  $('#ed-nome').textContent = $('#nome-video').value || 'Novo vídeo';
  $('#ed-info').textContent = 'Importando materiais…';
  $('#player').removeAttribute('src');
  $('#player-vazio').hidden = false;
  definirTrabalhando(true);
  addMsg('info', estado.soMotion ? 'Preparando o projeto…' : 'Importando materiais e transcrevendo a narração…');
  const tirarLog = api.aoLog((l) => addMsg('info', l));
  try {
    const criados = await api.criarProjeto({
      nome: $('#nome-video').value.trim(),
      materiais: estado.soMotion ? [] : [...estado.materiais, ...estado.narrados.filter((n) => !estado.materiais.includes(n))],
      narrados: estado.narrados,
      pastas: estado.pastas,
      referencias: estado.referencias,
      audiosInstrucao: estado.audiosInstrucao,
      roteiros: estado.roteiros,
      packs: packsDoWizard(),
      narradoNoVideo: estado.narradoNoVideo,
      narracoes: estado.soMotion || estado.semNarracao ? [] : estado.narracoes.map((n) => ({ nome: n.nome, arquivos: n.arquivos })),
      duracaoMotion: estado.soMotion ? Math.max(1, Math.min(600, Number($('#duracao-motion').value) || 15)) : null,
      estiloId: estado.estiloId,
      estiloTexto: $('#texto-estilo').value.trim(),
      salvarEstilo: $('#salvar-estilo').checked,
      engine: estado.engine,
      formato: estado.formato,
    });
    criados.forEach((p) => estado.trabalhando.add(p.id));
    descartarRascunho(estado.rascunhoId);
    await abrirProjeto(criados[0].id);
  } catch (e) {
    addMsg('erro', 'Não consegui criar o projeto: ' + e.message);
  } finally {
    tirarLog();
    botao.disabled = false;
    atualizarBotaoCriar();
  }
}

// ---------- editor ----------

// Um chat só por projeto: a mensagem de outra timeline (tl) ganha o nome dela na frente.
function addMsg(de, texto, tl) {
  const box = $('#mensagens');
  const d = document.createElement('div');
  d.className = 'msg ' + de;
  d.textContent = tl && estado.rotulo && tl !== estado.rotulo && ['usuario', 'claude', 'acao'].includes(de) ? `[${tl}] ${texto}` : texto;
  box.append(d);
  box.scrollTop = box.scrollHeight;
}

function mostrarVideo(arquivo) {
  const v = $('#player');
  v.src = urlArquivo(arquivo) + '?t=' + Date.now();
  $('#player-vazio').hidden = true;
  if (TL.ativa()) TL.verRender();
  else if (HFP.ativa()) HFP.ver('render');
}

function definirTrabalhando(sim) {
  TL.bloquear(sim);
  HTL.bloquear(sim);
  $('#chat-status').classList.toggle('trabalhando', sim);
  $('#btn-cancelar').hidden = !sim;
  $('#btn-render').disabled = sim;
}

function progresso(frac, texto) {
  $('#prog-barra').style.width = `${Math.round((frac ?? 0) * 100)}%`;
  $('#prog-txt').textContent = texto;
}

async function abrirProjeto(id) {
  estado.projetoId = id;
  const p = await api.projeto(id);
  (estado.pastasAbertas ??= new Set()).add(p.grupo?.id ?? p.id);
  mostrarVista('editor');
  $('#topo-titulo').textContent = p.grupo?.nome ?? p.nome;
  // Com timeline, a tela fica como está até a nova abrir (TL.abrir troca sem esconder nada).
  if (!p.timeline) await TL.fechar();
  $('#ed-nome').textContent = p.nome;
  $('#ed-info').textContent = `${p.estiloNome} · ${p.engine === 'remotion' ? 'Remotion' : 'HyperFrames'} · ${p.largura}x${p.altura}`;
  // No editor compacto a linha de informações fica escondida: aparece ao passar o mouse no nome.
  $('#ed-nome').title = `${p.nome}\n${$('#ed-info').textContent}\nClique duplo para renomear`;
  $('#mensagens').innerHTML = '';
  estado.rotulo = p.rotulo;
  for (const m of p.chat) addMsg(m.de, m.texto, m.tl);
  if (p.timeline) {
    // Só carrega o render no player escondido; a prévia ao vivo continua na frente.
    if (p.renders[0]) $('#player').src = urlArquivo(p.renders[0].preview ?? p.renders[0].arquivo) + '?t=' + Date.now();
    else $('#player').removeAttribute('src');
  } else if (p.renders[0]) mostrarVideo(p.renders[0].preview ?? p.renders[0].arquivo);
  else {
    $('#player').removeAttribute('src');
    $('#player-vazio').hidden = false;
  }
  preencherResolucoes(p);
  renderListaRenders(p);
  if (p.timeline) await TL.abrir(p);
  else {
    HFP.abrir(p);
    HTL.abrir(p);
  }
  definirTrabalhando(estado.trabalhando.has(id));
  progresso(0, estado.naFila.has(id) ? 'Na fila: aguardando os vídeos anteriores' : estado.trabalhando.has(id) ? 'Claude trabalhando…' : 'Pronto');
  carregarProjetos();
}

// Resolução pelo lado menor; os rótulos mostram o tamanho real conforme o formato do projeto.
function preencherResolucoes(p) {
  const sel = $('#render-resolucao');
  const w = p?.largura || 1080;
  const h = p?.altura || 1920;
  const lado = Math.min(w, h);
  const tam = (l) => `${Math.round((w * l) / lado)}×${Math.round((h * l) / lado)}`;
  const opcoes = [[0, `Original (${w}×${h})`], ...[720, 1080, 1440, 2160].filter((l) => l !== lado).map((l) => [l, `${l}p (${tam(l)})${l === 2160 ? ' · 4K' : ''}`])];
  const atual = Number(estado.config?.renderResolucao) || 0;
  sel.replaceChildren(...opcoes.map(([v, t]) => new Option(t, String(v))));
  sel.value = opcoes.some(([v]) => v === atual) ? String(atual) : '0';
}

// Renders que estão rodando (ou esperando na fila) agora, de qualquer projeto.
estado.rendersAtivos = new Map(); // id -> { nome, etapa, progresso }

function renderRendersAtivos() {
  const ul = $('#renders-ativos');
  const itens = [...estado.rendersAtivos.entries()];
  $('#renders-resumo').textContent = itens.length ? `Renders (${itens.length} em andamento)` : 'Renders anteriores';
  ul.replaceChildren(
    ...itens.map(([id, r]) => {
      const li = document.createElement('li');
      li.className = 'render-ativo' + (id === estado.projetoId ? ' atual' : '');
      li.innerHTML = '<span class="ra-nome"></span><span class="ra-etapa"></span><div class="ra-barra"><div></div></div>';
      li.querySelector('.ra-nome').textContent = r.nome;
      li.querySelector('.ra-etapa').textContent = r.etapa + (r.fila ? '' : ` — ${Math.round((r.progresso ?? 0) * 100)}%`);
      li.querySelector('.ra-barra div').style.width = `${Math.round((r.progresso ?? 0) * 100)}%`;
      li.title = 'Abrir este vídeo';
      li.onclick = () => id !== estado.projetoId && abrirProjeto(id);
      return li;
    }),
  );
}

const nomeDoProjeto = (id) => estado.listaProjetos?.find((p) => p.id === id)?.nome ?? id;

function marcarRender(id, dados) {
  if (dados == null) estado.rendersAtivos.delete(id);
  else {
    const abrir = !estado.rendersAtivos.size;
    estado.rendersAtivos.set(id, { ...estado.rendersAtivos.get(id), nome: nomeDoProjeto(id), ...dados });
    if (abrir) document.querySelector('details.renders').open = true;
  }
  renderRendersAtivos();
}

function renderListaRenders(p) {
  const ul = $('#lista-renders');
  ul.innerHTML = '';
  for (const r of p.renders) {
    const li = document.createElement('li');
    li.innerHTML = `<span></span><span></span>`;
    li.children[0].textContent = nomeArquivo(r.arquivo);
    li.children[1].textContent = `${r.modo.toUpperCase()} · ${r.segundos}s`;
    li.onclick = () => mostrarVideo(r.preview ?? r.arquivo);
    li.oncontextmenu = () => api.mostrarNaPasta(r.arquivo);
    ul.append(li);
  }
  if (!p.renders.length) ul.innerHTML = '<li>Nenhum ainda.</li>';
}

api.aoAgente(async (e) => {
  // No chat único o Claude trabalha no projeto todo: todas as timelines dele ficam ocupadas (e.ids).
  const alvos = e.chat && e.ids ? e.ids : [e.id];
  for (const alvo of alvos) {
    if (e.tipo === 'fila') {
      estado.trabalhando.add(alvo);
      estado.naFila.add(alvo);
      // Criado por fora da janela (pelo painel do Premiere): a lista ainda não tem.
      if (!(estado.listaProjetos ?? []).some((p) => p.id === alvo)) carregarProjetos();
    }
    if (e.tipo === 'inicio') {
      estado.trabalhando.add(alvo);
      estado.naFila.delete(alvo);
    }
    if (e.tipo === 'parado') {
      estado.trabalhando.delete(alvo);
      estado.naFila.delete(alvo);
    }
  }
  if (['fila', 'inicio', 'parado'].includes(e.tipo)) carregarProjetos();
  if (e.tipo === 'render') {
    if (e.concluido || e.falhou) marcarRender(e.id, null);
    else if (e.etapa) marcarRender(e.id, { etapa: e.etapa, progresso: e.progresso ?? 0, fila: false });
  }
  // Exportação de todos os vídeos da pasta: o progresso geral aparece na barra, seja qual for o vídeo aberto.
  if (e.tipo === 'lote') {
    if (estado.lote && e.etapa) {
      const geral = (e.indice - 1 + (e.progresso ?? 0)) / e.total;
      progresso(geral, `Exportando ${e.indice} de ${e.total}: ${e.nome} — ${e.etapa}`);
    }
    return;
  }
  // Render de outra timeline pedido pelo chat: só a barra de renders mostra; o player e a lista seguem na timeline aberta.
  if (e.tipo === 'render' && e.id !== estado.projetoId) return;
  if (e.id !== estado.projetoId && !(e.chat && e.ids?.includes(estado.projetoId))) return;

  switch (e.tipo) {
    case 'fila':
      definirTrabalhando(true);
      progresso(0, 'Na fila: aguardando os vídeos anteriores');
      break;
    case 'inicio':
      definirTrabalhando(true);
      progresso(0, 'Claude trabalhando…');
      break;
    case 'preparo':
      progresso(0, e.texto);
      break;
    case 'texto':
      addMsg('claude', e.texto, e.tl);
      break;
    case 'acao':
      addMsg('acao', e.texto, e.tl);
      break;
    case 'erro':
      addMsg('erro', e.texto);
      break;
    case 'materiais':
      if (TL.ativa()) TL.recarregar();
      break;
    case 'timelines':
      carregarProjetos();
      break;
    case 'estilo':
      addMsg('info', `Estilo "${e.nome}" salvo — já aparece na lista de estilos.`);
      recarregarEstilos();
      break;
    case 'fim':
      if (e.custo) {
        const assinatura = estado.ambiente?.claude.metodo === 'Conta Claude';
        addMsg(
          'info',
          assinatura
            ? `Uso deste pedido: equivale a US$ ${e.custo.toFixed(2)} em API (no seu plano não há cobrança extra; conta no limite de uso).`
            : `Custo deste pedido: US$ ${e.custo.toFixed(2)}`,
        );
      }
      break;
    case 'parado':
      definirTrabalhando(false);
      if (!$('#prog-txt').textContent.startsWith('Render')) progresso(0, 'Pronto');
      await TL.recarregar();
      await HFP.recarregar();
      HTL.recarregar();
      break;
    case 'render':
      if (e.etapa && !estado.lote) progresso(e.progresso, `${e.etapa} — ${Math.round((e.progresso ?? 0) * 100)}%`);
      // Avisos do render (clipping, troca de motor) vão para o chat; o resto do log é só para depurar.
      if (e.log && /^Aviso|exportando pelo/i.test(e.log)) addMsg('acao', e.log);
      if (e.concluido) {
        if (!estado.lote) progresso(1, 'Render concluído');
        await TL.recarregar();
        mostrarVideo(e.concluido);
        renderListaRenders(await api.projeto(e.id));
      }
      if (e.falhou && !estado.lote) progresso(0, 'Render falhou: ' + e.falhou);
      break;
  }
});

// ---------- janela de exportação ----------

const DICAS_CODEC = {
  hevc: 'Arquivo cerca de 40% menor na mesma qualidade. Depois de pronto, é mais pesado para reabrir e editar.',
  h264: 'Toca em qualquer aparelho e programa. Arquivo maior que o HEVC.',
  prores: 'Para continuar editando em outro programa. Arquivo muito grande, sem escolha de taxa de bits.',
};

let aoFecharExportar = null;

function escolhasExportar() {
  return {
    codec: $('#exp-codec').value,
    formato: $('#exp-formato').value,
    qualidade: $('#render-qualidade').value,
    resolucao: Number($('#render-resolucao').value),
    fps: Number($('#exp-fps').value),
    semAudio: $('#render-sem-audio').checked,
    normalizar: $('#render-normalizar').checked,
  };
}

async function atualizarExportar() {
  const prores = $('#exp-codec').value === 'prores';
  // ProRes só existe em MOV e não tem taxa de bits para escolher.
  if (prores) $('#exp-formato').value = 'mov';
  $('#exp-formato').disabled = prores;
  $('#render-qualidade').disabled = prores;
  $('#exp-dica-codec').textContent = DICAS_CODEC[$('#exp-codec').value];
  const e = await api.estimarRender({ id: estado.projetoId, ...escolhasExportar() }).catch(() => null);
  if (!e?.duracao) return ($('#exp-resumo').textContent = '');
  const mb = e.megabytes >= 1000 ? `${(e.megabytes / 1000).toFixed(1)} GB` : `${Math.round(e.megabytes)} MB`;
  $('#exp-resumo').textContent = `Duração: ${Math.round(e.duracao)} s | Tamanho: cerca de ${mb}${$('#exp-linha-nome').hidden ? ' por vídeo' : ''}`;
}

// Resolve com as escolhas, ou null se cancelou. Na primeira vez vêm as especificações que o usuário usa no CapCut.
// Verificação antes de exportar (verificar.js): lista clicável; o clique fecha a janela e leva o cursor ao problema.
function mostrarVerificacao(avisos) {
  const caixa = $('#exp-qa');
  caixa.hidden = !avisos.length;
  if (!avisos.length) return caixa.replaceChildren();
  const titulo = document.createElement('div');
  titulo.className = 'exp-qa-titulo';
  titulo.textContent = `Antes de exportar: ${avisos.length} ${avisos.length === 1 ? 'ponto para conferir' : 'pontos para conferir'}`;
  const lista = document.createElement('ul');
  for (const a of avisos.slice(0, 12)) {
    const li = document.createElement('li');
    li.className = `qa-${a.tipo}`;
    li.textContent = `${TL.formatarTempo?.(a.tempo) ?? a.tempo.toFixed(2) + ' s'} · ${a.texto}`;
    li.title = 'Ir até aqui na timeline';
    li.onclick = () => {
      aoFecharExportar?.(null);
      TL.irPara(a.tempo);
    };
    lista.append(li);
  }
  if (avisos.length > 12) lista.append(Object.assign(document.createElement('li'), { textContent: `… e mais ${avisos.length - 12}` }));
  caixa.replaceChildren(titulo, lista);
}

// Paridade de exportação: com o motor Rápido escolhido, diz o que nesta timeline ele não cobre (e por isso vai
// para o Filmcraft, mais lento). Os motivos vêm de motivosSemFfmpeg, a mesma regra que o render usa.
let motivosRapido = [];
function mostrarAvisoMotor(motivos) {
  if (motivos) motivosRapido = motivos;
  const aviso = $('#exp-motor-aviso');
  const rapido = (estado.config.renderMotor ?? 'rapido') === 'rapido';
  aviso.hidden = !rapido || !motivosRapido.length || $('#exp-linha-motor').hidden;
  aviso.textContent = `O Rápido não cobre ${motivosRapido.join(', ')}: este vídeo vai pelo Filmcraft (mais lento). Tire isso da timeline para exportar no Rápido.`;
}

async function abrirExportar({ lote }) {
  const c = estado.config;
  const primeira = !c.renderCodec;
  const p = await api.projeto(estado.projetoId);
  preencherResolucoes(p);
  $('#exp-titulo').textContent = lote ? 'Exportar todos os vídeos da pasta' : `Exportar - ${p.nome}`;
  $('#exp-linha-nome').hidden = lote;
  $('#exp-nome').value = p.nome ?? '';
  $('#exp-pasta').value = c.renderPasta ?? '';
  $('#exp-pasta').placeholder = lote ? 'Escolha a pasta' : 'Pasta renders do projeto';
  // Primeira vez: H.264 em MP4, o que Instagram, TikTok e WhatsApp aceitam sem converter. Depois vale a última escolha.
  $('#exp-codec').value = primeira ? 'h264' : c.renderCodec;
  $('#exp-formato').value = primeira ? 'mp4' : c.renderFormato;
  $('#render-qualidade').value = primeira || c.renderQualidade === 'media' ? 'recomendado' : c.renderQualidade;
  $('#render-sem-audio').checked = !!c.renderSemAudio;
  $('#render-normalizar').checked = !!c.renderNormalizar;
  $('#exp-fps').replaceChildren(new Option(`Original (${p.fps} fps)`, '0'), ...[24, 25, 30, 50, 60].filter((f) => f !== p.fps).map((f) => new Option(`${f} fps`, String(f))));
  $('#exp-fps').value = [...$('#exp-fps').options].some((o) => Number(o.value) === c.renderFps) ? String(c.renderFps) : '0';
  $('#exp-linha-motor').hidden = !estado.ambiente?.filmcraft;

  const capa = TL.capa?.();
  const video = $('#exp-capa');
  video.parentElement.style.aspectRatio = `${p.largura} / ${p.altura}`;
  if (capa) video.src = `${capa.url}#t=${capa.tempo}`;
  atualizarExportar();
  mostrarVerificacao(lote ? [] : TL.verificar?.() ?? []);
  mostrarAvisoMotor(lote ? [] : await api.motivosRapido(estado.projetoId).catch(() => []));
  const dlg = $('#dlg-exportar');
  dlg.showModal();
  return new Promise((ok) => {
    aoFecharExportar = (r) => {
      aoFecharExportar = null;
      video.removeAttribute('src');
      video.load();
      dlg.close();
      ok(r);
    };
  });
}

async function confirmarExportar() {
  const lote = $('#exp-linha-nome').hidden;
  let pasta = $('#exp-pasta').value;
  if (lote && !pasta) {
    pasta = await api.pastaSaida();
    if (!pasta) return;
    $('#exp-pasta').value = pasta;
  }
  const e = escolhasExportar();
  // A próxima exportação começa com as mesmas escolhas.
  estado.config = await api.salvarConfig({
    renderCodec: e.codec, renderFormato: e.formato, renderQualidade: e.qualidade, renderResolucao: e.resolucao, renderFps: e.fps, renderSemAudio: e.semAudio, renderNormalizar: e.normalizar, renderPasta: pasta,
  });
  aoFecharExportar?.({ ...e, nome: $('#exp-nome').value, pastaSaida: pasta || null, modo: estado.config.renderModo, motor: estado.config.renderMotor });
}

async function renderTodos() {
  const botao = $('#btn-render-todos');
  if (estado.lote) {
    api.cancelarRenderTodos(estado.lote);
    return;
  }
  const escolhas = await abrirExportar({ lote: true });
  if (!escolhas) return;
  // Cada vídeo sai com o próprio nome.
  const { nome: _nome, ...opcoes } = escolhas;
  const { pastaSaida } = escolhas;
  // Vídeos que o Claude ainda está montando ficam de fora: o render pegaria a timeline pela metade.
  const ids = (estado.irmasIds ?? []).filter((id) => !estado.trabalhando.has(id));
  const ocupados = (estado.irmasIds ?? []).length - ids.length;
  if (!ids.length) return addMsg('erro', 'Nenhum vídeo desta pasta está pronto para exportar: o Claude ainda está montando.');
  await TL.salvarAgora();
  estado.lote = 'lote-' + Date.now();
  botao.textContent = 'Cancelar exportação';
  $('#btn-render').disabled = true;
  progresso(0, `Exportando 1 de ${ids.length}…`);
  ids.forEach((id) => marcarRender(id, { etapa: 'Na fila', progresso: 0, fila: true }));
  try {
    const r = await api.renderizarTodos({ ids, chave: estado.lote, ...opcoes });
    const falhas = r.resultados.filter((x) => !x.ok);
    const feitos = r.resultados.length - falhas.length;
    progresso(r.cancelado ? 0 : 1, r.cancelado ? `Exportação cancelada: ${feitos} de ${r.total} prontos` : `Exportação concluída: ${feitos} de ${r.total} vídeos`);
    // Onde o tempo foi em cada vídeo: mostra se a CPU (textos e legendas, ProRes) ou a GPU (Filmcraft, codificação) pesou mais.
    const dur = (s) => (s >= 60 ? `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s` : `${s}s`);
    for (const x of r.resultados) if (x.ok && x.etapas?.length) addMsg('info', `${x.nome}: ` + x.etapas.map(([n, s]) => `${n} ${dur(s)}`).join(' · '));
    for (const f of falhas) addMsg('erro', `Não exportou "${f.nome}": ${f.erro}`);
    if (ocupados) addMsg('info', `${ocupados} vídeo${ocupados > 1 ? 's' : ''} da pasta ficou de fora porque o Claude ainda está montando.`);
    if (feitos && !r.cancelado) addMsg('info', `${feitos} vídeo${feitos > 1 ? 's' : ''} exportado${feitos > 1 ? 's' : ''}, um por vez, em ${pastaSaida}.`);
  } catch (e) {
    addMsg('erro', 'A exportação em sequência falhou: ' + e.message.split('\n')[0]);
  } finally {
    estado.lote = null;
    ids.forEach((id) => marcarRender(id, null));
    botao.textContent = 'Exportar todos';
    definirTrabalhando(estado.trabalhando.has(estado.projetoId));
    carregarProjetos();
    if (estado.projetoId) renderListaRenders(await api.projeto(estado.projetoId));
  }
}

async function renderManual() {
  const id = estado.projetoId;
  const escolhas = await abrirExportar({ lote: false });
  if (!escolhas) return;
  await TL.salvarAgora();
  definirTrabalhando(true);
  progresso(0, 'Iniciando render…');
  marcarRender(id, { etapa: 'Iniciando', progresso: 0, fila: false });
  try {
    await api.renderizar({ id, ...escolhas });
  } catch (e) {
    addMsg('erro', 'Render falhou. Peça ao Claude para corrigir: "o render falhou, corrija".');
  }
  marcarRender(id, null);
  definirTrabalhando(estado.trabalhando.has(id));
}

async function enviarChat(ev) {
  ev?.preventDefault();
  const t = $('#entrada-chat').value.trim();
  if (!t || !estado.projetoId || estado.trabalhando.has(estado.projetoId)) return;
  $('#entrada-chat').value = '';
  addMsg('usuario', t);
  await TL.salvarAgora();
  api.enviarChat({ id: estado.projetoId, texto: t, contexto: TL.contexto() });
  TL.restricaoEnviada();
}

// ---------- transcodificador ----------

const tc = { itens: [], formato: 'mp4', codificador: null, qualidade: null, velocidade: 1, audio: 'aac', resolucao: '', ajuste: 'barras', pasta: null, rodando: false };

const codificadorAtual = () => tc.catalogo?.video.find((c) => c.id === tc.codificador);

// Formato, codificador, qualidade e áudio dependem uns dos outros (ex.: AV1 não cabe em MOV, Vorbis só em MKV).
function ajustarOpcoesTranscode() {
  const cat = tc.catalogo;
  if (!cat) return;
  if (!codificadorAtual()) {
    // Padrão como antes: H.264 na placa de vídeo quando ela dá conta; senão x264.
    tc.codificador = (cat.video.find((c) => c.codec === 'h264' && c.tipo === 'gpu') ?? cat.video.find((c) => c.id === 'libx264') ?? cat.video[0])?.id;
    tc.qualidade = null;
  }
  const enc = codificadorAtual();
  if (!enc) return;
  if (!enc.formatos.includes(tc.formato)) tc.formato = enc.formatos[0];
  tc.qualidade ??= enc.q.padrao;
  const audios = cat.audio.filter((a) => a.formatos.includes(tc.formato));
  if (!audios.some((a) => a.id === tc.audio)) tc.audio = audios[0]?.id ?? 'aac';

  const sel = $('#tc-codificador');
  sel.replaceChildren();
  for (const [tipo, rotulo] of [['cpu', 'CPU (software)'], ['gpu', 'Placa de vídeo']]) {
    const grupo = document.createElement('optgroup');
    grupo.label = rotulo;
    for (const c of cat.video.filter((x) => x.tipo === tipo)) grupo.append(new Option(c.nome, c.id));
    if (grupo.children.length) sel.append(grupo);
  }
  sel.value = tc.codificador;
  $('#tc-velocidade').replaceChildren(...cat.velocidades.map((n, i) => new Option(n, i)));
  $('#tc-velocidade').value = tc.velocidade;
  $('#tc-audio').replaceChildren(...audios.map((a) => new Option(a.nome, a.id)));
  $('#tc-audio').value = tc.audio;
  const q = $('#tc-qualidade');
  q.min = enc.q.min;
  q.max = enc.q.max;
  q.value = tc.qualidade;
  $('#tc-q-rotulo').textContent = `Qualidade (${enc.q.maiorMelhor ? 'maior' : 'menor'} = melhor)`;
  // Formatos que o codificador não aceita ficam desligados.
  segmentado($('#seg-tc-formato'), tc.formato, (v) => {
    tc.formato = v;
    ajustarOpcoesTranscode();
  });
  $('#seg-tc-formato').querySelectorAll('button').forEach((b) => (b.disabled = !enc.formatos.includes(b.dataset.v)));
}

async function abrirTranscode() {
  TL.fechar();
  estado.projetoId = null;
  carregarProjetos();
  renderTranscode();
  mostrarVista('transcode');
  if (!tc.catalogo) {
    $('#tc-codificador').replaceChildren(new Option('Procurando codificadores…', ''));
    tc.catalogo = await api.codificadores();
  }
  ajustarOpcoesTranscode();
}

async function adicionarTranscode(caminhos) {
  const novos = caminhos.filter((c) => !tc.itens.some((i) => i.arquivo === c));
  if (!novos.length) return;
  const infos = await api.infoVideos(novos);
  for (const info of infos) if (info.codec) tc.itens.push({ ...info, status: 'aguardando', progresso: 0 });
  renderTranscode();
}

function renderTranscode() {
  const ul = $('#lista-transcode');
  ul.innerHTML = '';
  tc.itens.forEach((it, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="tc-nome"></div><span class="selo"></span><span class="tc-status"></span><div class="barra"></div>`;
    li.querySelector('.tc-nome').innerHTML = `<span></span><small></small>`;
    li.querySelector('.tc-nome span').textContent = nomeArquivo(it.arquivo);
    const det = [it.largura && `${it.largura}x${it.altura}`, it.duracao && `${it.duracao.toFixed(1)}s`, it.hdr && 'HDR'].filter(Boolean).join(' · ');
    li.querySelector('small').textContent = det;
    const selo = li.querySelector('.selo');
    selo.textContent = { hevc: 'H.265', h264: 'H.264', prores: 'ProRes' }[it.codec] ?? it.codec.toUpperCase();
    selo.classList.toggle('hevc', it.codec === 'hevc');
    const st = li.querySelector('.tc-status');
    st.className = 'tc-status ' + it.status;
    st.textContent = {
      aguardando: 'Na fila',
      convertendo: `${Math.round(it.progresso * 100)}%`,
      pronto: `Pronto (${it.codificador ?? it.modo?.toUpperCase()}, ${it.segundos}s) — abrir`,
      erro: 'Erro: ' + (it.erro ?? ''),
    }[it.status];
    st.title = it.erro ?? '';
    if (it.status === 'pronto') st.onclick = () => api.mostrarNaPasta(it.saida);
    li.querySelector('.barra').style.width = `${Math.round(it.progresso * 100)}%`;
    ul.append(li);
  });
  const pendentes = tc.itens.some((i) => i.status === 'aguardando' || i.status === 'erro');
  $('#btn-tc-iniciar').disabled = tc.rodando || !pendentes;
  $('#btn-tc-cancelar').hidden = !tc.rodando;
  $('#btn-tc-limpar').disabled = tc.rodando;
  $('#tc-pasta').textContent = tc.pasta ?? 'Mesma pasta do original';
  $('#btn-tc-pasta-limpar').hidden = !tc.pasta;
}

api.aoTranscode((e) => {
  const fila = tc.itens.filter((i) => i.naFila);
  const it = fila[e.indice];
  if (!it) return;
  Object.assign(it, e);
  renderTranscode();
});

async function iniciarTranscode() {
  tc.itens.forEach((i) => (i.naFila = i.status === 'aguardando' || i.status === 'erro'));
  const fila = tc.itens.filter((i) => i.naFila);
  fila.forEach((i) => Object.assign(i, { status: 'aguardando', progresso: 0, erro: null }));
  tc.rodando = true;
  renderTranscode();
  const resultados = await api.transcodificar({
    arquivos: fila.map((i) => i.arquivo),
    formato: tc.formato,
    codificador: tc.codificador,
    qualidade: tc.qualidade,
    velocidade: tc.velocidade,
    audio: tc.audio,
    resolucao: tc.resolucao || null,
    ajuste: tc.ajuste,
    pastaSaida: tc.pasta,
  });
  fila.forEach((i, n) => Object.assign(i, resultados[n], { naFila: false }));
  tc.rodando = false;
  renderTranscode();
}

function ligarTranscode() {
  $('#btn-transcode').onclick = abrirTranscode;
  $('#btn-sel-transcode').onclick = async () => adicionarTranscode(await api.escolher({ tipo: 'videos', multiplos: true }));
  $('#tc-codificador').onchange = (e) => {
    tc.codificador = e.target.value;
    tc.qualidade = null; // cada codificador tem a sua escala
    ajustarOpcoesTranscode();
  };
  $('#tc-qualidade').onchange = (e) => {
    const q = codificadorAtual()?.q;
    const n = Math.round(Number(e.target.value));
    tc.qualidade = q ? Math.min(q.max, Math.max(q.min, Number.isFinite(n) ? n : q.padrao)) : n;
    e.target.value = tc.qualidade;
  };
  $('#tc-velocidade').onchange = (e) => (tc.velocidade = Number(e.target.value));
  $('#tc-audio').onchange = (e) => (tc.audio = e.target.value);
  $('#tc-resolucao').onchange = (e) => (tc.resolucao = e.target.value);
  $('#tc-ajuste').onchange = (e) => (tc.ajuste = e.target.value);
  $('#btn-tc-iniciar').onclick = iniciarTranscode;
  $('#btn-tc-cancelar').onclick = () => api.cancelarTranscode();
  $('#btn-tc-limpar').onclick = () => {
    tc.itens = [];
    renderTranscode();
  };
  $('#btn-tc-pasta').onclick = async () => {
    const p = await api.pastaSaida(tc.pasta);
    if (p) tc.pasta = p;
    renderTranscode();
  };
  $('#btn-tc-pasta-limpar').onclick = () => {
    tc.pasta = null;
    renderTranscode();
  };
  areaDeSoltar($('#drop-transcode'), adicionarTranscode);
}

// ---------- decupagem de narrações ----------

const dc = { itens: [], pausa: 0.05, pausaMinima: 0.15, sobreposicao: 0.2, automatico: true, limiar: -35, velocidade: 1.2, formato: 'wav', aprimorar: true, normalizar: true, ganho: 4, pasta: null, rodando: false };
const EXT_AUDIOS = /\.(mp3|wav|m4a|aac|ogg|flac|opus|wma)$/i;

const tempo = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function abrirDecupar() {
  TL.fechar();
  estado.projetoId = null;
  carregarProjetos();
  renderDecupar();
  mostrarVista('decupar');
}

async function adicionarDecupar(caminhos) {
  // Arquivos soltos entram um a um; cada pasta vira um item só, com os áudios dela como partes da mesma narração.
  if (!caminhos?.length) return;
  const { itens: infos, semAudio } = await api.infoAudios(caminhos);
  for (const info of infos) {
    if (info.duracao > 0 && !dc.itens.some((i) => i.arquivo === info.arquivo)) dc.itens.push({ ...info, status: 'aguardando', progresso: 0 });
  }
  const avisos = [];
  if (semAudio.length) avisos.push(`Sem som, ficou de fora: ${semAudio.slice(0, 3).join(', ')}${semAudio.length > 3 ? ` e mais ${semAudio.length - 3}` : ''}.`);
  else if (!infos.length) avisos.push('Não achei áudios nem vídeos com som nessa seleção.');
  $('#dc-aviso').textContent = avisos.join(' ');
  renderDecupar();
}

// Diferenças entre o áudio e o roteiro: só as palavras com problema e um pouco de contexto ao redor.
function elementoDiferencas(ops) {
  const raiz = document.createElement('div');
  raiz.className = 'dif-texto';
  const ruim = ops.map((o) => o.t !== 'ok' && o.t !== 'quase');
  const mostrar = ops.map((_, i) => ruim.slice(Math.max(0, i - 5), i + 6).some(Boolean));
  let pulou = false;
  ops.forEach((o, i) => {
    if (!mostrar[i]) {
      if (!pulou) raiz.append('… ');
      pulou = true;
      return;
    }
    pulou = false;
    const palavra = (classe, txt, titulo) => {
      const s = document.createElement(classe === 'dif-falta' || classe === 'dif-troca-r' ? 'del' : classe === 'dif-extra' || classe === 'dif-troca-o' ? 'ins' : 'span');
      s.className = classe;
      s.textContent = txt;
      if (titulo) s.title = titulo;
      raiz.append(s, ' ');
    };
    if (o.t === 'ok') palavra('dif-ok', o.o);
    else if (o.t === 'quase') palavra('dif-quase', o.o, 'Roteiro: ' + o.r);
    else if (o.t === 'troca') {
      palavra('dif-troca-r', o.r, 'Está no roteiro');
      palavra('dif-troca-o', o.o, 'Foi dito');
    } else if (o.t === 'extra') palavra('dif-extra', o.o, 'Dito, mas não está no roteiro');
    else palavra('dif-falta', o.r, 'Está no roteiro, mas não foi dito');
  });
  return raiz;
}

function blocoConferencia(it) {
  const c = it.conf;
  const div = document.createElement('div');
  div.className = 'conf';
  if (it.confProgresso != null && !c) {
    div.textContent = `Transcrevendo e conferindo… ${Math.round(it.confProgresso * 100)}%`;
    return div;
  }
  if (!c) return null;
  if (c.erro) {
    div.textContent = 'Não consegui conferir: ' + c.erro;
    div.classList.add('conf-ruim');
    return div;
  }
  if (c.vazio) {
    div.textContent = 'Não ouvi fala neste áudio.';
    div.classList.add('conf-ruim');
    return div;
  }
  const resumo = document.createElement('div');
  resumo.className = 'conf-resumo ' + (c.acerto >= 95 ? 'conf-ok' : c.acerto >= 80 ? 'conf-meio' : 'conf-ruim');
  resumo.textContent = `Igual ao roteiro: ${c.acerto}% · ${c.trocas} trocada${c.trocas === 1 ? '' : 's'} · ${c.faltas} faltando · ${c.sobras} a mais`;
  div.append(resumo);
  if (c.trocas + c.faltas + c.sobras > 0) {
    const det = document.createElement('details');
    det.innerHTML = '<summary>Ver diferenças</summary>';
    const legenda = document.createElement('small');
    legenda.className = 'sub';
    legenda.textContent = 'Riscado = está no roteiro e não foi dito. Sublinhado = foi dito e não está no roteiro.';
    det.append(legenda, elementoDiferencas(c.ops));
    div.append(det);
  }
  return div;
}

// Distância entre a voz e o fundo, em palavras.
function qualRuido(ruido, voz) {
  const d = voz - ruido;
  return d >= 40 ? 'quase nenhum' : d >= 28 ? 'baixo' : d >= 18 ? 'médio' : 'alto';
}

function renderDecupar() {
  const ul = $('#lista-decupar');
  ul.innerHTML = '';
  dc.itens.forEach((it, n) => {
    const li = document.createElement('li');
    li.className = 'dc-item ' + it.status;
    li.innerHTML = `<span class="selo"></span><div class="tc-nome"><span></span><div class="dc-chips"></div></div><span class="tc-status"></span><button class="dc-remover" title="Tirar da lista">×</button><div class="barra"></div>`;
    li.querySelector('.tc-nome span').textContent = it.pasta ? it.nome : nomeArquivo(it.arquivo);
    li.querySelector('.selo').textContent = it.pasta ? 'PASTA' : nomeArquivo(it.arquivo).split('.').pop().toUpperCase();
    if (it.pasta) li.querySelector('.tc-nome').title = it.arquivos.map(nomeArquivo).join('\n');
    const chips = li.querySelector('.dc-chips');
    const chip = (txt, classe = '') => {
      const c = document.createElement('span');
      c.className = 'dc-chip ' + classe;
      c.textContent = txt;
      chips.append(c);
    };
    if (it.pasta) chip(`${it.arquivos.length} arquivo${it.arquivos.length === 1 ? '' : 's'} juntados`);
    if (it.video) chip('som do vídeo');
    if (it.status === 'pronto') {
      chip(`${tempo(it.antes)} → ${tempo(it.depois)}`, 'forte');
      chip(`${it.cortes} corte${it.cortes === 1 ? '' : 's'}`);
      if (Number.isFinite(it.ruido)) chip(`ruído ${qualRuido(it.ruido, it.voz)} · ${Math.round(it.ruido)} dB`, 'ruido-' + qualRuido(it.ruido, it.voz).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(' ', '-'));
      if (it.ruidos) chip(`${it.ruidos} barulho${it.ruidos === 1 ? '' : 's'} removido${it.ruidos === 1 ? '' : 's'}`);
    } else chip(tempo(it.duracao));
    const st = li.querySelector('.tc-status');
    st.className = 'tc-status ' + (it.status === 'decupando' ? '' : it.status);
    st.textContent = { aguardando: 'Na fila', decupando: `Decupando ${Math.round(it.progresso * 100)}%`, pronto: 'Pronto · abrir', erro: 'Erro' }[it.status];
    st.title = it.erro ?? (it.status === 'pronto' ? `Feito em ${it.segundos}s. Clique para abrir a pasta.` : '');
    if (it.status === 'pronto') st.onclick = () => api.mostrarNaPasta(it.saida);
    const rem = li.querySelector('.dc-remover');
    rem.hidden = dc.rodando || dc.conferindo;
    rem.onclick = () => {
      dc.itens.splice(n, 1);
      renderDecupar();
    };
    li.querySelector('.barra').style.width = it.status === 'decupando' ? `${Math.round(it.progresso * 100)}%` : '0';
    if (it.status === 'erro' && it.erro) {
      const e = document.createElement('div');
      e.className = 'conf conf-ruim';
      e.textContent = it.erro.split('\n')[0];
      li.append(e);
    }
    const conf = blocoConferencia(it);
    if (conf) li.append(conf);
    ul.append(li);
  });
  const qtd = dc.itens.length;
  $('#dc-contagem').textContent = qtd ? String(qtd) : '';
  $('#dc-vazio').hidden = qtd > 0;
  $('#btn-dc-limpar').hidden = !qtd;
  $('#drop-decupar').classList.toggle('pequeno', qtd > 0);
  const conta = (st) => dc.itens.filter((i) => i.status === st).length;
  const partes = [];
  if (conta('decupando')) partes.push('decupando…');
  if (conta('aguardando')) partes.push(`${conta('aguardando')} na fila`);
  if (conta('pronto')) partes.push(`${conta('pronto')} pronta${conta('pronto') === 1 ? '' : 's'}`);
  if (conta('erro')) partes.push(`${conta('erro')} com erro`);
  const total = dc.itens.reduce((s, i) => s + (i.duracao || 0), 0);
  $('#dc-resumo-fila').textContent = qtd ? `${qtd} narraç${qtd === 1 ? 'ão' : 'ões'} · ${tempo(total)} no total${partes.length ? ' · ' + partes.join(' · ') : ''}` : 'Adicione narrações para começar.';
  if ($('#dc-roteiro').value.trim()) $('#dc-bloco-roteiro').open = true;
  const resumo = $('#dc-resumo-roteiro');
  resumo.hidden = !dc.semAudio;
  if (dc.semAudio) {
    const s = dc.semAudio;
    resumo.className = 'resumo-roteiro ' + (s.blocos.length ? 'conf-meio' : 'conf-ok');
    resumo.replaceChildren();
    const t = document.createElement('div');
    t.textContent = s.blocos.length
      ? `O roteiro tem ${s.total} palavras e os áudios cobrem ${s.cobertas}. Trechos sem áudio:`
      : `Os áudios cobrem o roteiro inteiro (${s.cobertas} de ${s.total} palavras).`;
    resumo.append(t);
    for (const b of s.blocos) {
      const p = document.createElement('blockquote');
      p.textContent = b;
      resumo.append(p);
    }
  }
  const pendentes = dc.itens.some((i) => i.status === 'aguardando' || i.status === 'erro');
  const temRoteiro = $('#dc-roteiro').value.trim().length > 0;
  $('#btn-dc-conferir').disabled = dc.rodando || dc.conferindo || !dc.itens.length || !temRoteiro;
  $('#btn-dc-conferir').textContent = dc.conferindo ? 'Conferindo…' : 'Conferir com o roteiro';
  $('#btn-dc-iniciar').disabled = dc.rodando || dc.conferindo || !pendentes;
  $('#btn-dc-cancelar').hidden = !dc.rodando;
  $('#btn-dc-limpar').disabled = dc.rodando;
  $('#dc-pasta').textContent = dc.pasta ?? 'Mesma pasta do original';
  $('#dc-pasta').title = dc.pasta ?? '';
  $('#btn-dc-pasta-limpar').hidden = !dc.pasta;
}

api.aoDecupar((e) => {
  const it = dc.itens.filter((i) => i.naFila)[e.indice];
  if (!it) return;
  Object.assign(it, e);
  renderDecupar();
});

api.aoConferir((e) => {
  const it = dc.itens[e.indice];
  if (!it) return;
  it.confProgresso = e.progresso;
  renderDecupar();
});

async function conferirDecupar() {
  const roteiro = $('#dc-roteiro').value.trim();
  if (!roteiro || !dc.itens.length) return;
  dc.conferindo = true;
  dc.semAudio = null;
  dc.itens.forEach((i) => Object.assign(i, { conf: null, confProgresso: 0 }));
  renderDecupar();
  try {
    const r = await api.conferirAudios({ arquivos: dc.itens.map((i) => i.arquivos), roteiro });
    dc.itens.forEach((i, n) => Object.assign(i, { conf: r.resultados[n], confProgresso: null }));
    if (!r.cancelado) dc.semAudio = r.semAudio;
  } catch (e) {
    dc.itens.forEach((i) => Object.assign(i, { conf: { erro: e.message.split('\n').pop() }, confProgresso: null }));
  }
  dc.conferindo = false;
  renderDecupar();
}

async function carregarRoteiro(r) {
  const info = $('#dc-roteiro-info');
  if (!r) return;
  if (r.erro) {
    info.textContent = 'Não consegui ler ' + nomeArquivo(r.arquivo) + ': ' + r.erro;
    return;
  }
  $('#dc-roteiro').value = r.texto;
  info.textContent = `${nomeArquivo(r.arquivo)} carregado (${r.texto.split(/\s+/).length} palavras). Dá para editar o texto.`;
  renderDecupar();
}

async function iniciarDecupar() {
  dc.itens.forEach((i) => (i.naFila = i.status === 'aguardando' || i.status === 'erro'));
  const fila = dc.itens.filter((i) => i.naFila);
  fila.forEach((i) => Object.assign(i, { status: 'aguardando', progresso: 0, erro: null }));
  dc.rodando = true;
  renderDecupar();
  const resultados = await api.decuparAudios({
    itens: fila.map((i) => ({ arquivo: i.arquivo, arquivos: i.arquivos, pasta: !!i.pasta })),
    opcoes: {
      pausa: dc.pausa,
      pausaMinima: dc.pausaMinima,
      sobreposicao: dc.sobreposicao,
      automatico: dc.automatico,
      limiar: dc.limiar,
      velocidade: dc.velocidade,
      formato: dc.formato,
      aprimorar: dc.aprimorar,
      normalizar: dc.normalizar,
      ganho: dc.ganho,
      pastaSaida: dc.pasta,
    },
  });
  fila.forEach((i, n) => Object.assign(i, resultados[n], { naFila: false }));
  dc.rodando = false;
  renderDecupar();
}

function ligarDecupar() {
  $('#btn-decupar').onclick = abrirDecupar;
  $('#btn-premiere').onclick = async () => {
    const b = $('#btn-premiere');
    b.disabled = true;
    try {
      const r = await api.instalarPremiere();
      alert(
        'Painel instalado. No Premiere, abra Janela → Extensões → MovAi (reabra o Premiere se ele já estava aberto). Deixe o MovAi aberto enquanto usa o painel.' +
          (r.depuracao ? '' : '\n\nAtenção: o Premiere só carrega extensões sem assinatura com o PlayerDebugMode do CSXS ligado no registro (HKCU\\Software\\Adobe\\CSXS.12). Sem isso o painel não aparece.'),
      );
    } catch (e) {
      alert(String(e.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      b.disabled = false;
    }
  };
  $('#btn-sel-decupar').onclick = async () => adicionarDecupar(await api.escolher({ tipo: 'decupar', multiplos: true }));
  $('#btn-sel-decupar-pastas').onclick = async () => adicionarDecupar(await api.escolherPastas());
  const numero = (id, chave, min, max) => {
    const el = $(id);
    el.value = dc[chave];
    el.onchange = () => {
      const v = Number(el.value);
      dc[chave] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : dc[chave];
      el.value = dc[chave];
    };
  };
  numero('#dc-pausa', 'pausa', 0, 1);
  numero('#dc-pausa-minima', 'pausaMinima', 0.08, 1);
  numero('#dc-sobreposicao', 'sobreposicao', 0.05, 0.6);
  numero('#dc-limiar', 'limiar', -60, -15);
  numero('#dc-ganho', 'ganho', 0, 12);
  segmentado($('#dc-velocidade'), String(dc.velocidade), (v) => (dc.velocidade = Number(v)));
  const campoLimiar = () => ($('#dc-campo-limiar').hidden = dc.automatico);
  $('#dc-automatico').checked = dc.automatico;
  $('#dc-automatico').onchange = (e) => {
    dc.automatico = e.target.checked;
    campoLimiar();
  };
  campoLimiar();
  $('#dc-aprimorar').checked = dc.aprimorar;
  $('#dc-aprimorar').onchange = (e) => (dc.aprimorar = e.target.checked);
  $('#dc-normalizar').checked = dc.normalizar;
  $('#dc-normalizar').onchange = (e) => (dc.normalizar = e.target.checked);
  segmentado($('#seg-dc-formato'), dc.formato, (v) => (dc.formato = v));
  $('#btn-dc-iniciar').onclick = iniciarDecupar;
  $('#btn-dc-conferir').onclick = conferirDecupar;
  $('#dc-roteiro').oninput = renderDecupar;
  $('#btn-dc-roteiro-arquivo').onclick = async () => carregarRoteiro(await api.escolherRoteiro());
  $('#btn-dc-roteiro-limpar').onclick = () => {
    $('#dc-roteiro').value = '';
    $('#dc-roteiro-info').textContent = '';
    dc.semAudio = null;
    dc.itens.forEach((i) => Object.assign(i, { conf: null, confProgresso: null }));
    renderDecupar();
  };
  areaDeSoltar($('#drop-roteiro'), async (caminhos) => caminhos[0] && carregarRoteiro(await api.lerRoteiro(caminhos[0])));
  $('#btn-dc-cancelar').onclick = () => api.cancelarDecupagem();
  $('#btn-dc-limpar').onclick = () => {
    dc.itens = [];
    renderDecupar();
  };
  $('#btn-dc-pasta').onclick = async () => {
    const p = await api.pastaSaida(dc.pasta);
    if (p) dc.pasta = p;
    renderDecupar();
  };
  $('#btn-dc-pasta-limpar').onclick = () => {
    dc.pasta = null;
    renderDecupar();
  };
  areaDeSoltar($('#drop-decupar'), adicionarDecupar);
}

// ---------- configurações ----------

const CAMPOS = {
  'cfg-modelo': 'modeloClaude',
  'cfg-esforco': 'esforcoClaude',
  'cfg-modelo-ajustes': 'modeloAjustes',
  'cfg-apikey': 'apiKey',
  'cfg-pexels': 'pexelsChave',
  'cfg-pixabay': 'pixabayChave',
  'cfg-lote': 'loteModo',
  'cfg-lote-max': 'loteMaximo',
  'cfg-workspace': 'workspaceDir',
  'cfg-whisper': 'whisperDir',
  'cfg-whisper-modelo': 'whisperModelo',
  'cfg-ffmpeg': 'ffmpegPath',
  'cfg-skills': 'skillsOrigem',
};

const MODELOS = [
  ['claude-opus-5-5', 'Opus 5.5 (melhor qualidade)'],
  ['claude-sonnet-5-5', 'Sonnet 5.5 (equilibrado)'],
  ['claude-haiku-5-5', 'Haiku 5.5 (mais rápido e barato)'],
  ['claude-fable-5-1', 'Fable 5.1'],
];

// Os seletores (chat, estilo e configurações) mostram o mesmo modelo salvo.
function preencherModelos() {
  const atual = estado.config?.modeloClaude;
  const lista = MODELOS.some(([v]) => v === atual) || !atual ? MODELOS : [...MODELOS, [atual, atual]];
  for (const sel of [$('#chat-modelo'), $('#cfg-modelo'), $('#estilo-modelo')]) {
    sel.replaceChildren(...lista.map(([v, t]) => new Option(t, v)));
    sel.value = atual ?? MODELOS[0][0];
  }
  const aj = estado.config?.modeloAjustes ?? 'claude-sonnet-5-5';
  const listaAj = [['', 'O mesmo da montagem'], ...MODELOS, ...(aj && !MODELOS.some(([v]) => v === aj) ? [[aj, aj]] : [])];
  $('#cfg-modelo-ajustes').replaceChildren(...listaAj.map(([v, t]) => new Option(t, v)));
  $('#cfg-modelo-ajustes').value = aj;
}

const ESFORCOS = [
  ['low', 'Baixo'],
  ['medium', 'Médio'],
  ['high', 'Alto'],
  ['xhigh', 'Extra'],
];

function preencherEsforcos() {
  const atual = estado.config?.esforcoClaude ?? 'high';
  for (const sel of [$('#chat-esforco'), $('#cfg-esforco'), $('#estilo-esforco')]) {
    sel.replaceChildren(...ESFORCOS.map(([v, t]) => new Option(sel.id === 'chat-esforco' ? `Esforço: ${t}` : t, v)));
    sel.value = atual;
  }
}

function abrirConfig() {
  preencherModelos();
  preencherEsforcos();
  for (const [el, k] of Object.entries(CAMPOS)) $('#' + el).value = estado.config[k] ?? '';
  $('#dlg-config').showModal();
}

$('#dlg-config').addEventListener('close', async () => {
  if ($('#dlg-config').returnValue !== 'salvar') return;
  const novo = {};
  for (const [el, k] of Object.entries(CAMPOS)) novo[k] = $('#' + el).value.trim();
  estado.config = await api.salvarConfig(novo);
  iniciar();
});

// ---------- arrastar e soltar ----------

function areaDeSoltar(el, aoSoltar) {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('sobre');
  });
  el.addEventListener('dragleave', () => el.classList.remove('sobre'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('sobre');
    aoSoltar([...e.dataTransfer.files].map((f) => api.caminhoDoArquivo(f)).filter(Boolean));
  });
}
// Impede que soltar um arquivo fora da área abra o arquivo na janela.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// ---------- início ----------

async function iniciar() {
  estado.config = await api.lerConfig();
  preencherModelos();
  preencherEsforcos();
  estado.catalogo ??= await api.catalogo();
  const pronto = await verificarAmbiente();
  estado.pronto = pronto;
  await carregarProjetos();
  // O conversor não depende do Claude: se o usuário já foi para ele, fica lá.
  if (estado.vista === 'transcode') return;
  if (!pronto) {
    renderChecklist();
    mostrarVista('setup');
    return;
  }
  if (!estado.ambiente.encoderGpu && estado.config.renderModo === 'gpu') {
    estado.config = await api.salvarConfig({ renderModo: 'cpu' });
  }
  renderRascunhos();
  if (estado.projetoId) abrirProjeto(estado.projetoId);
  else if (estado.vista !== 'decupar' && estado.vista !== 'packs') irParaInicio();
  oferecerFilaInterrompida();
}

// O app fechou com vídeos esperando na fila: montar exige o Claude, então só continua se o usuário quiser.
async function oferecerFilaInterrompida() {
  const ids = await api.filaPendentes();
  if (!ids.length) return;
  const texto = ids.length > 1 ? `${ids.length} vídeos ficaram na fila` : 'Um vídeo ficou na fila';
  if (confirm(`${texto} quando o app fechou. Continuar a montagem agora?`)) api.retomarFila(ids);
  else api.descartarFila(ids);
}

function ligar() {
  // Atalhos de teclado: a janela é da timeline (lá estão as ações); daqui só abre.
  $('#cfg-atalhos').onclick = () => {
    $('#dlg-config').close();
    TL.abrirAtalhos();
  };
  // Cache: mede ao abrir as Configurações; limpar preserva o projeto aberto.
  const gb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.round(b / 1e6) + ' MB');
  const medirCache = async () => {
    $('#cfg-cache-info').textContent = 'Cache: medindo…';
    const { total, outros } = await api.tamanhoCache(TL.estado.projetoId);
    $('#cfg-cache-info').textContent = `Cache: ${gb(total)} no total, ${gb(outros)} de outros projetos`;
    $('#cfg-cache-limpar').disabled = outros < 1e6;
  };
  new MutationObserver(() => $('#dlg-config').open && medirCache().catch(() => {})).observe($('#dlg-config'), { attributes: true, attributeFilter: ['open'] });
  $('#cfg-cache-limpar').onclick = async () => {
    $('#cfg-cache-limpar').disabled = true;
    const liberado = await api.limparCache(TL.estado.projetoId);
    await medirCache();
    $('#cfg-cache-info').textContent += ` (${gb(liberado)} liberados)`;
  };
  renderEstilosUmaVez();
  ligarTranscode();
  ligarDecupar();
  ligarInicio();
  ligarPacks();
  for (const id of ['#chat-esforco', '#estilo-esforco']) {
    $(id).onchange = async (e) => {
      estado.config = await api.salvarConfig({ esforcoClaude: e.target.value });
      preencherEsforcos();
    };
  }
  for (const id of ['#chat-modelo', '#estilo-modelo']) {
    $(id).onchange = async (e) => {
      estado.config = await api.salvarConfig({ modeloClaude: e.target.value });
      preencherModelos();
    };
  }
  $('#btn-renomear-projeto').onclick = renomearProjetoAtual;
  $('#ed-nome').ondblclick = renomearProjetoAtual;
  $('#btn-sel-referencia').onclick = async () => adicionarReferencias(await api.escolher({ tipo: 'referencia', multiplos: true }));
  areaDeSoltar($('#drop-referencia'), adicionarReferencias);
  $('#btn-sel-audio-instrucao').onclick = async () => adicionarAudiosInstrucao(await api.escolher({ tipo: 'audioInstrucao', multiplos: true }));
  areaDeSoltar($('#drop-audio-instrucao'), adicionarAudiosInstrucao);
  $('#btn-novo').onclick = novoVideo;
  $('#btn-config').onclick = abrirConfig;
  $('#pill-claude').onclick = () => (estado.ambiente?.claude.conectado ? abrirConfig() : entrarClaude());
  $('#btn-sel-materiais').onclick = async () => adicionarMateriais(await api.escolher({ tipo: 'materiais', multiplos: true }));
  $('#btn-sel-pasta').onclick = async () => adicionarMateriais(await api.escolherPasta());
  $('#btn-sel-narracao').onclick = async () => adicionarNarracoes(await api.escolher({ tipo: 'narracao', multiplos: true }));
  $('#btn-sel-pastas-narracao').onclick = async () => adicionarNarracoes(await api.escolherPastas());
  $('#sem-narracao').onchange = (e) => {
    estado.semNarracao = e.target.checked;
    renderNarracao();
  };
  $$('[data-ir]').forEach((b) => (b.onclick = () => irPasso(Number(b.dataset.ir))));
  $('#btn-criar').onclick = criar;
  $('#btn-sel-narrados').onclick = async () => adicionarNarrados(await api.escolher({ tipo: 'videos', multiplos: true }));
  $('#btn-sel-pasta-narrados').onclick = async () => adicionarNarrados(await api.escolherPasta());
  areaDeSoltar($('#drop-narrados'), adicionarNarrados);
  // Com vídeos já narrados na lista, "Próximo" segue direto para o estilo.
  $('#btn-ir-2').onclick = () => {
    if (!estado.narrados.length) return irPasso(3);
    estado.narradoNoVideo = true;
    estado.semNarracao = true;
    $('#sem-narracao').checked = true;
    renderNarracao();
    irPasso(3);
  };
  $('#btn-narrado-video').onclick = () => {
    estado.narradoNoVideo = true;
    estado.semNarracao = true;
    $('#sem-narracao').checked = true;
    renderNarracao();
    irPasso(3);
  };
  $('#btn-so-motion').onclick = () => {
    definirSoMotion(true);
    irPasso(3);
  };
  $('#btn-render').onclick = renderManual;
  $('#btn-cancelar').onclick = () => api.cancelar(estado.projetoId);
  $('#btn-abrir-pasta').onclick = () => api.abrirPasta(estado.projetoId);
  $('#form-chat').onsubmit = enviarChat;
  // Arquivos soltos no chat entram nos materiais do projeto e o nome vai na mensagem, para pedir ao Claude
  // ("transcreva", "faça uma timeline nova com este áudio").
  areaDeSoltar($('#form-chat'), async (caminhos) => {
    if (!caminhos.length || !estado.projetoId) return;
    try {
      const novos = await api.importarTimeline({ id: estado.projetoId, caminhos });
      if (!novos?.length) return;
      const caixa = $('#entrada-chat');
      const nota = `[Arquivos enviados: ${novos.map((m) => m.arquivo).join(', ')}]`;
      caixa.value = caixa.value.trim() ? `${caixa.value.trim()}\n${nota}` : `${nota}\n`;
      caixa.focus();
      if (TL.ativa()) TL.recarregar();
    } catch (e) {
      addMsg('erro', 'Não consegui trazer os arquivos: ' + e.message.split('\n').at(-1));
    }
  });
  $$('.atalhos button').forEach(
    (b) =>
      (b.onclick = () => {
        $('#entrada-chat').value = b.dataset.msg;
        enviarChat();
      }),
  );
  $('#entrada-chat').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) enviarChat(e);
  });
  areaDeSoltar($('#drop-materiais'), adicionarMateriais);
  $('#btn-sel-roteiro-material').onclick = async () => adicionarRoteirosNovos(await api.escolher({ tipo: 'roteiro', multiplos: true }));
  areaDeSoltar($('#drop-roteiro-material'), (caminhos) => adicionarRoteirosNovos(caminhos.filter((c) => EXT_ROTEIRO.test(c))));
  areaDeSoltar($('#drop-narracao'), adicionarNarracoes);
}

async function renderEstilosUmaVez() {
  estado.catalogo = await api.catalogo();
  estado.config = await api.lerConfig();
  renderEstilos();
  segmentado($('#seg-motor'), estado.config.renderMotor, async (v) => {
    estado.config = await api.salvarConfig({ renderMotor: v });
    mostrarAvisoMotor();
  });
  segmentado($('#seg-modo'), estado.config.renderModo, async (v) => (estado.config = await api.salvarConfig({ renderModo: v })));
  $('#btn-render-todos').onclick = renderTodos;
  ['#exp-codec', '#exp-formato', '#render-qualidade', '#render-resolucao', '#exp-fps'].forEach((c) => ($(c).onchange = atualizarExportar));
  $('#exp-cancelar').onclick = () => aoFecharExportar?.(null);
  $('#exp-confirmar').onclick = confirmarExportar;
  // Esc fecha a janela: vale como cancelar.
  $('#dlg-exportar').addEventListener('cancel', (e) => {
    e.preventDefault();
    aoFecharExportar?.(null);
  });
  $('#exp-btn-pasta').onclick = async () => {
    const pasta = await api.pastaSaida($('#exp-pasta').value);
    if (pasta) $('#exp-pasta').value = pasta;
  };
  iniciar();
}

// Espera timeline.js, que depende das funções deste arquivo.
window.addEventListener('DOMContentLoaded', ligar);
