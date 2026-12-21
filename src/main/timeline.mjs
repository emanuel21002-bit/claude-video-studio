import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { carregar } from './settings.mjs';
import { rodar, trabalhoPesado } from './proc.mjs';
import { dirs, caminhoTimeline, caminhoAssets, caminhoCache, lerProjeto, gravarProjeto, importarMaterial, listarMateriais, textoDosRoteiros } from './workspace.mjs';
import { corrigirPalavras } from './conferir-nucleo.mjs';
import { infoVideo, duracaoGuardada, TONEMAP, TONEMAP_GPU, ENCODERS_GPU, encoderGpu } from './transcodificar.mjs';
import { ajustarAoArquivo, ajustarAGrade } from './limites-fonte.mjs';
import { FORMATOS } from './presets.mjs';
import { garantirFontes } from './fontes.mjs';
import { achatarAninhadas, ehAninhada, aplicarSolo } from './aninhada-nucleo.mjs';
import { guardarVersao, listarVersoes, lerVersao } from './versoes-nucleo.mjs';
import { juntar, trechosDaTimeline, cobre, somaTrechos, argsParciais, calcularPicos } from './proxy-parcial-nucleo.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const MODELO = ['index.ts', 'Root.tsx', 'TimelineVideo.tsx', 'lut.tsx', 'blocos.tsx', 'previa.tsx'];

// Como no Filmcraft e no CapCut, só há faixas de vídeo (V1, V2…, a de cima cobre a de baixo) e de áudio (A1, A2…).
// Qualquer item visual cabe em qualquer faixa de vídeo.
// ajuste: camada de ajuste (sem arquivo); os efeitos dela valem para tudo o que está nas faixas de vídeo abaixo.
// aninhada: sequência aninhada (ver aninhada-nucleo.mjs), com as próprias faixas dentro.
const VISUAIS = ['video', 'imagem', 'texto', 'bloco', 'legenda', 'ajuste', 'aninhada'];
const TIPOS_POR_TRILHA = { video: VISUAIS, audio: ['audio'] };
// Tipos antigos de faixa, convertidos ao ler a timeline.
const TIPOS_ANTIGOS = { sobreposicao: 'video', legenda: 'video' };
const NOMES_ANTIGOS = new Set(['Vídeo', 'Gráficos', 'Legendas', 'Narração', 'Trilha']);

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
        destino = { id: novoId('t'), tipo: audio ? 'audio' : 'video', itens: [] };
        t.trilhas.splice(n + 1, 0, destino);
      }
      destino.itens.push(i);
    }
  }
  return mudou;
}

// Converte timelines do formato antigo (Vídeo, Gráficos, Legendas, Narração, Trilha) para faixas V/A.
// Devolve true se mudou algo.
export function migrarTimeline(t) {
  let mudou = false;
  // Faixa sem id ou com id repetido (o Claude às vezes repete, como "trilha"): a prévia e o arrastar entre faixas
  // achavam a faixa pelo id e confundiam as duas. Cada uma ganha um id próprio.
  const ids = new Set();
  for (const tr of t?.trilhas ?? []) {
    if (!tr.id || ids.has(tr.id)) {
      tr.id = novoId('t');
      mudou = true;
    }
    ids.add(tr.id);
  }
  for (const tr of t?.trilhas ?? []) {
    if (TIPOS_ANTIGOS[tr.tipo]) {
      tr.tipo = TIPOS_ANTIGOS[tr.tipo];
      mudou = true;
    }
    if (tr.nome && NOMES_ANTIGOS.has(tr.nome)) {
      delete tr.nome;
      mudou = true;
    }
  }
  if (t?.trilhas && separarSobrepostos(t)) mudou = true;
  return mudou;
}

export const CURVAS = ['linear', 'hold', 'bezier', 'easeIn', 'easeOut'];
export const MESCLAGENS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

let contador = 0;
export const novoId = (prefixo = 'i') => `${prefixo}${Date.now().toString(36)}${(contador++).toString(36)}`;

const arquivoTimeline = (id) => path.join(caminhoTimeline(id), 'timeline.json');

// Para render e exportação: tira os clipes desativados (V na timeline), que só ficam guardados no arquivo.
export const semDesativados = (t) =>
  t?.trilhas?.some((tr) => tr.itens?.some((i) => i.desativado))
    ? { ...t, trilhas: t.trilhas.map((tr) => ({ ...tr, itens: tr.itens.filter((i) => !i.desativado) })) }
    : t;
// Para o render: sem os itens desativados e com as aninhadas que só agrupam já desmontadas (as que têm movimento ou
// efeito próprio ficam; o Remotion desenha).
export const lerTimelineDoRender = (id) => aplicarSolo(achatarAninhadas(semDesativados(lerTimeline(id))));

export function lerTimeline(id) {
  const t = JSON.parse(fs.readFileSync(arquivoTimeline(id), 'utf8'));
  // Grava já no formato novo: o Claude lê o arquivo direto e precisa ver as mesmas faixas que a tela.
  const migrou = migrarTimeline(t);
  // Clipe que pede imagem além do fim do arquivo vira faixa preta no fim do take: o corte volta para dentro do arquivo.
  // O Claude grava timeline.json direto, sem passar pela tela, então a correção é feita aqui, na leitura.
  // Clipes fora da grade de quadros também davam um quadro preto no fim do take (ver ajustarAGrade).
  const naGrade = ajustarAGrade(t);
  const ajustados = ajustarAoArquivo(t, (a) => duracaoGuardada(path.join(caminhoAssets(id), a)));
  if (migrou || naGrade || ajustados.length) fs.writeFileSync(arquivoTimeline(id), JSON.stringify(t, null, 2));
  return t;
}

// Antes de exportar: lê os vídeos da timeline que ainda não foram lidos e corrige os cortes além do fim.
export async function lerTimelineConferida(id) {
  const t = JSON.parse(fs.readFileSync(arquivoTimeline(id), 'utf8'));
  const arquivos = new Set(t.trilhas.flatMap((tr) => tr.itens).filter((i) => i.tipo === 'video' && i.arquivo).map((i) => i.arquivo));
  await Promise.all([...arquivos].map((a) => infoVideo(path.join(caminhoAssets(id), a)).catch(() => null)));
  return lerTimeline(id);
}

// Confere a timeline antes de gravar ou renderizar. Devolve a lista de problemas (vazia = ok).
export function validarTimeline(id, t) {
  const erros = [];
  if (!t || !Array.isArray(t.trilhas)) return ['timeline.json precisa ter "trilhas" (lista).'];
  for (const c of ['largura', 'altura', 'fps']) if (!(t[c] > 0)) erros.push(`"${c}" inválido.`);
  const assets = caminhoAssets(id);
  const vistos = new Set();
  for (const tr of t.trilhas) {
    const aceitos = TIPOS_POR_TRILHA[TIPOS_ANTIGOS[tr.tipo] ?? tr.tipo];
    if (!aceitos) {
      erros.push(`Trilha "${tr.id}": tipo "${tr.tipo}" não existe (use ${Object.keys(TIPOS_POR_TRILHA).join(', ')}).`);
      continue;
    }
    if (!Array.isArray(tr.itens)) {
      erros.push(`Trilha "${tr.id}" precisa ter "itens" (lista).`);
      continue;
    }
    for (const i of tr.itens) {
      const nome = `Item "${i.id}" (trilha ${tr.id})`;
      if (!i.id || vistos.has(i.id)) erros.push(`${nome}: "id" ausente ou repetido.`);
      vistos.add(i.id);
      if (!aceitos.includes(i.tipo)) erros.push(`${nome}: tipo "${i.tipo}" não cabe em trilha ${tr.tipo} (aceita ${aceitos.join(', ')}).`);
      if (!(i.inicio >= 0)) erros.push(`${nome}: "inicio" precisa ser >= 0.`);
      if (!(i.duracao > 0)) erros.push(`${nome}: "duracao" precisa ser > 0.`);
      if (['video', 'imagem', 'audio'].includes(i.tipo) && !fs.existsSync(path.join(assets, i.arquivo ?? ''))) {
        erros.push(`${nome}: arquivo "${i.arquivo}" não está em assets/.`);
      }
      const lut = i.efeitos?.cor?.lut;
      if (lut && !fs.existsSync(path.join(assets, lut))) erros.push(`${nome}: LUT "${lut}" não está em assets/.`);
      if (i.mesclagem && !MESCLAGENS.includes(i.mesclagem)) erros.push(`${nome}: mesclagem "${i.mesclagem}" não existe (use ${MESCLAGENS.join(', ')}).`);
      if (ehAninhada(i)) {
        if (!Array.isArray(i.trilhas)) erros.push(`${nome}: sequência aninhada precisa de "trilhas" (lista).`);
        else for (const e of validarTimeline(id, { ...t, trilhas: i.trilhas })) erros.push(`${nome} › ${e}`);
      }
      for (const [param, kfs] of Object.entries(i.keyframes ?? {})) {
        if (!Array.isArray(kfs) || kfs.some((k) => !(k.t >= 0) || typeof k.v !== 'number')) erros.push(`${nome}: keyframes de "${param}" precisam de t >= 0 e v numérico.`);
        else if (kfs.some((k) => k.curva && !CURVAS.includes(k.curva))) erros.push(`${nome}: curva de "${param}" não existe (use ${CURVAS.join(', ')}).`);
      }
    }
    for (const x of tr.transicoes ?? []) {
      const nome = `Transição "${x.id}" (trilha ${tr.id})`;
      if (tr.tipo === 'audio') erros.push(`${nome}: faixa de áudio não tem transição (use fadeIn/fadeOut).`);
      if (!x.id || !x.tipo) erros.push(`${nome}: precisa de "id" e "tipo".`);
      if (!(x.duracao > 0)) erros.push(`${nome}: "duracao" precisa ser > 0.`);
      if (!x.de && !x.para) erros.push(`${nome}: precisa de "de" ou "para".`);
      for (const ref of [x.de, x.para]) if (ref && !tr.itens.some((i) => i.id === ref)) erros.push(`${nome}: o item "${ref}" não está nesta trilha.`);
      const a = tr.itens.find((i) => i.id === x.de);
      const b = tr.itens.find((i) => i.id === x.para);
      if (a && b && Math.abs(a.inicio + a.duracao - b.inicio) > 0.05) erros.push(`${nome}: "de" precisa terminar onde "para" começa.`);
    }
  }
  return erros;
}

// Grava só o que mudou (devolve false quando o arquivo já estava igual) e por um arquivo temporário: um app fechado no
// meio da gravação não deixa timeline.json pela metade. Sem regravar, a data do arquivo fica e o "nada mudou desde o
// último render" e o pré-render em segundo plano continuam valendo.
// Versões em disco (ver versoes-nucleo.mjs). Falhar ao guardar nunca impede o pedido ou o render.
export function guardarVersaoTimeline(id, motivo) {
  try {
    return guardarVersao(caminhoTimeline(id), motivo);
  } catch {
    return null;
  }
}
export const versoesDaTimeline = (id) => listarVersoes(caminhoTimeline(id));
// Restaurar também vira versão: o estado de agora fica guardado e dá para voltar dele.
export function restaurarVersaoTimeline(id, nome) {
  const t = lerVersao(caminhoTimeline(id), nome);
  guardarVersao(caminhoTimeline(id), 'antes de restaurar uma versão');
  gravarTimeline(id, t);
  return true;
}

export function gravarTimeline(id, t) {
  migrarTimeline(t);
  garantirFontes(id, t);
  const erros = validarTimeline(id, t);
  if (erros.length) throw new Error(erros.join('\n'));
  const destino = arquivoTimeline(id);
  const texto = JSON.stringify(t, null, 2);
  let anterior = null;
  try {
    anterior = fs.readFileSync(destino, 'utf8');
  } catch {}
  if (anterior === texto) return false;
  const tmp = `${destino}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, texto);
    fs.renameSync(tmp, destino);
  } catch {
    // Arquivo preso por outro processo (o Claude lendo, o antivírus): grava direto.
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(destino, texto);
  }
  // O formato pode mudar pela timeline: o projeto acompanha.
  const p = lerProjeto(id);
  if (p.largura !== t.largura || p.altura !== t.altura) {
    p.largura = t.largura;
    p.altura = t.altura;
    p.formato = Object.keys(FORMATOS).find((f) => FORMATOS[f].largura === t.largura && FORMATOS[f].altura === t.altura) ?? p.formato;
    gravarProjeto(p);
  }
  return true;
}

// Congelar quadro (o "Adicionar quadro congelado" do Premiere): o quadro do segundo pedido do arquivo vira um PNG em
// assets/, no espaço SDR da prévia (HDR passa pelo tonemap). O mesmo quadro já tirado é reaproveitado.
export async function congelarQuadro(id, arquivo, segundo) {
  const assets = caminhoAssets(id);
  const origem = path.join(assets, arquivo);
  if (!fs.existsSync(origem)) throw new Error(`${arquivo} não está em assets/.`);
  const info = await infoVideo(origem);
  // Perto do fim do arquivo o ffmpeg não acha quadro: recua um pouco.
  const t = Math.max(0, Math.min(segundo, (info.duracao || segundo + 1) - 0.05));
  const base = path.parse(arquivo).name.replace(/[^\w.-]+/g, '-').slice(0, 40);
  const nome = `congelado-${base}-${Math.round(t * 1000)}.png`;
  const destino = path.join(assets, nome);
  if (!fs.existsSync(destino)) {
    const vf = info.hdr ? `${TONEMAP},format=rgb24` : 'format=rgb24';
    const r = await rodar(carregar().ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', origem, '-frames:v', '1', '-vf', vf, destino]);
    if (r.codigo !== 0 || !fs.existsSync(destino)) throw new Error(`Não consegui tirar o quadro de ${arquivo}.\n${r.cauda.slice(-300)}`);
  }
  return nome;
}

// Reverter clipe: cópia invertida (imagem e som) só do trecho que o clipe usa, em assets/. O filtro reverse guarda o
// trecho inteiro na memória (5 s de 4K60 passam de 3 GB), então vai em pedaços de 1 s, cada um invertido, juntados
// do último para o primeiro. HDR sai convertido para SDR, como o resto do que o app gera; qualidade alta (CRF 14).
export async function reverterTrecho(id, arquivo, inicio, duracao) {
  const assets = caminhoAssets(id);
  const origem = path.join(assets, arquivo);
  if (!fs.existsSync(origem)) throw new Error(`${arquivo} não está em assets/.`);
  const info = await infoVideo(origem);
  const base = path.parse(arquivo).name.replace(/[^\w.-]+/g, '-').slice(0, 40);
  const nome = `reverso-${base}-${Math.round(inicio * 1000)}-${Math.round(duracao * 1000)}.mp4`;
  const destino = path.join(assets, nome);
  if (fs.existsSync(destino)) return nome;
  const ff = carregar().ffmpegPath;
  const tmp = fs.mkdtempSync(path.join(caminhoCache(id), 'reverso-'));
  try {
    const PEDACO = 1;
    const partes = [];
    for (let a = 0; a < duracao - 0.001; a += PEDACO) {
      const parte = path.join(tmp, `p${partes.length}.mp4`);
      const vf = (info.hdr ? TONEMAP + ',' : '') + 'reverse,format=yuv420p';
      const r = await rodar(ff, [
        '-y', '-hide_banner', '-loglevel', 'error', '-ss', String(inicio + a), '-t', String(Math.min(PEDACO, duracao - a)), '-i', origem,
        '-vf', vf, ...(info.temAudio ? ['-af', 'areverse', '-c:a', 'aac', '-b:a', '256k'] : ['-an']),
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', parte,
      ], { baixa: true });
      if (r.codigo !== 0 || !fs.existsSync(parte)) throw new Error(`Não consegui inverter ${arquivo}.\n${r.cauda.slice(-300)}`);
      partes.push(parte);
    }
    const lista = path.join(tmp, 'lista.txt');
    fs.writeFileSync(lista, partes.reverse().map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
    const r = await rodar(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', destino]);
    if (r.codigo !== 0 || !fs.existsSync(destino)) throw new Error(`Não consegui juntar o reverso de ${arquivo}.\n${r.cauda.slice(-300)}`);
    return nome;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Primeira versão: materiais em sequência e narração. O Claude refaz os cortes e põe as legendas.
export function timelineInicial(p) {
  const clipes = [];
  const trilhaMusical = [];
  let t = 0;
  for (const m of p.materiais) {
    // Narração no próprio vídeo: só o vídeo falado entra na linha do tempo; o resto o Claude usa como cobertura.
    if (p.narradoPor && m.tipo !== 'audio' && m.arquivo !== p.narradoPor) continue;
    // O app não põe os vídeos e fotos na V1: o Claude escolhe os trechos nos materiais e monta do zero. Pôr todos os
    // clipes inteiros fazia uma timeline de 13 min para 1 min de narração, e ele gastava crédito apagando e
    // reorganizando. Só o vídeo falado (narração no próprio vídeo) entra, porque ele é a narração.
    if (m.tipo !== 'audio' && m.arquivo !== p.narradoPor) continue;
    if (m.tipo === 'audio') {
      trilhaMusical.push({ id: novoId(), tipo: 'audio', arquivo: m.arquivo, inicio: 0, duracao: m.duracao ?? 10, corteInicio: 0, volume: 0.15 });
    } else {
      const duracao = m.tipo === 'video' ? m.duracao ?? 5 : 3;
      clipes.push({
        id: novoId(), tipo: m.tipo, arquivo: m.arquivo, inicio: t, duracao, ajuste: 'cover',
        ...(m.tipo === 'video' ? { corteInicio: 0, volume: p.narracao ? 0 : 1 } : {}),
      });
      t += duracao;
    }
  }
  const narracao = p.narracao
    ? [{ id: novoId(), tipo: 'audio', arquivo: p.narracao.arquivo, inicio: 0, duracao: p.narracao.duracao ?? 10, corteInicio: 0, volume: 1 }]
    : [];
  return {
    versao: 1,
    largura: p.largura,
    altura: p.altura,
    fps: p.fps,
    fundo: '#000000',
    // V1 vídeos, V2 gráficos, V3 legendas; A1 narração, A2 música.
    trilhas: [
      { id: 'video', tipo: 'video', itens: clipes },
      { id: 'graficos', tipo: 'video', itens: [] },
      { id: 'legendas', tipo: 'video', itens: [] },
      { id: 'narracao', tipo: 'audio', itens: narracao },
      { id: 'trilha', tipo: 'audio', itens: trilhaMusical },
    ],
  };
}

// Copia a composição padrão para o projeto. blocos.tsx é do projeto e nunca é sobrescrito.
// Roda também ao abrir e ao renderizar: projetos antigos recebem a composição nova do app.
export function escreverModelo(p) {
  const src = path.join(caminhoTimeline(p.id), 'src');
  fs.mkdirSync(src, { recursive: true });
  for (const nome of MODELO) {
    const destino = path.join(src, nome);
    if (nome === 'blocos.tsx' && fs.existsSync(destino)) continue;
    const modelo = fs.readFileSync(path.join(aqui, 'modelo-timeline', nome));
    // Sem mudança não regrava, senão a prévia seria empacotada de novo a cada abertura.
    if (!fs.existsSync(destino) || !fs.readFileSync(destino).equals(modelo)) fs.writeFileSync(destino, modelo);
  }
}

export function criarTimeline(p, { vazia } = {}) {
  escreverModelo(p);
  const t = timelineInicial(vazia ? { ...p, materiais: [], narracao: null } : p);
  fs.writeFileSync(arquivoTimeline(p.id), JSON.stringify(t, null, 2));
}

// ---------- legendas a partir da transcrição ----------

// Junta palavras em grupos curtos, quebrando em pontuação, em pausas e no limite de tamanho.
function agrupar(palavras, { maxPalavras, maxCaracteres }) {
  const grupos = [];
  let g = [];
  const fechar = () => {
    if (g.length) grupos.push(g);
    g = [];
  };
  for (const p of palavras) {
    const anterior = g.at(-1);
    const tamanho = g.reduce((s, x) => s + x.texto.length + 1, 0) + p.texto.length;
    if (anterior && (p.inicio - anterior.fim > 0.6 || g.length >= maxPalavras || tamanho > maxCaracteres)) fechar();
    g.push(p);
    if (/[.!?;:,]$/.test(p.texto) && g.length > 1) fechar();
  }
  fechar();
  return grupos;
}

// Gera a trilha de legendas seguindo os pedaços de narração que estão na timeline:
// se a narração foi cortada ou movida, as legendas acompanham.
// daTimeline: usa a transcrição de tudo o que toca na timeline (transcricao-timeline.json, já nos tempos dela) em vez da narração do projeto.
export function gerarLegendas(id, { maxPalavras = 4, maxCaracteres = 26, estilo, x, y, daTimeline = false } = {}) {
  const projeto = lerProjeto(id);
  const caminho = path.join(caminhoTimeline(id), daTimeline ? 'transcricao-timeline.json' : 'transcricao.json');
  if (!fs.existsSync(caminho)) throw new Error(daTimeline ? 'Transcreva a timeline antes de gerar as legendas.' : 'Este projeto não tem transcrição.');
  if (!daTimeline && !projeto.narracao && !projeto.narradoPor) throw new Error('Este projeto não tem narração.');
  const transcritas = JSON.parse(fs.readFileSync(caminho, 'utf8')).palavras;
  // Com roteiro, os tempos continuam vindo do áudio, mas a grafia e a pontuação vêm dele.
  const roteiro = daTimeline ? null : textoDosRoteiros(id);
  let correcao = null;
  if (roteiro) {
    try {
      correcao = corrigirPalavras(transcritas, roteiro);
    } catch {
      correcao = { usado: false, acerto: 0, palavras: transcritas };
    }
  }
  const palavras = correcao?.usado ? correcao.palavras : transcritas;
  const t = lerTimeline(id);
  // A faixa das legendas é a que já tem legendas; sem nenhuma, a "legendas" do modelo ou uma faixa de vídeo nova no topo.
  let trilha = t.trilhas.find((tr) => tr.tipo !== 'audio' && tr.itens.some((i) => i.tipo === 'legenda')) ?? t.trilhas.find((tr) => tr.id === 'legendas' && tr.tipo !== 'audio');
  if (!trilha) {
    trilha = { id: novoId('t'), tipo: 'video', itens: [] };
    const ultimaVideo = t.trilhas.map((tr) => tr.tipo).lastIndexOf('video');
    t.trilhas.splice(ultimaVideo + 1, 0, trilha);
  }
  const exemplo = trilha.itens.find((i) => i.tipo === 'legenda');
  // A fala vem do áudio de narração ou, quando a narração está no vídeo, dos pedaços desse vídeo na timeline.
  const pedacos = daTimeline
    ? []
    : projeto.narracao
    ? t.trilhas.filter((tr) => tr.tipo === 'audio').flatMap((tr) => tr.itens).filter((i) => i.arquivo === projeto.narracao.arquivo)
    : t.trilhas.flatMap((tr) => tr.itens).filter((i) => i.tipo === 'video' && i.arquivo === projeto.narradoPor);

  const itens = [];
  // Da timeline, as palavras já estão nos tempos dela; da narração, cada pedaço dela na timeline leva o seu trecho.
  const listas = daTimeline
    ? [palavras]
    : pedacos.map((a) => {
        const corte = a.corteInicio ?? 0;
        const vel = a.velocidade ?? 1;
        return palavras
          .filter((w) => w.inicio >= corte && w.inicio < corte + a.duracao * vel)
          .map((w) => ({
            texto: w.texto,
            inicio: a.inicio + (w.inicio - corte) / vel,
            fim: Math.min(a.inicio + a.duracao, a.inicio + (w.fim - corte) / vel),
          }));
      });
  for (const dentro of listas) {
    for (const g of agrupar(dentro, { maxPalavras, maxCaracteres })) {
      const inicio = g[0].inicio;
      const duracao = Math.max(0.1, g.at(-1).fim - inicio);
      itens.push({
        id: novoId('l'),
        tipo: 'legenda',
        inicio,
        duracao,
        texto: g.map((w) => w.texto).join(' '),
        palavras: g.map((w) => ({ texto: w.texto, inicio: w.inicio - inicio, fim: w.fim - inicio })),
        estilo: estilo ?? exemplo?.estilo ?? { fonte: 'Montserrat', tamanho: Math.round(t.largura * 0.065), peso: 800, cor: '#ffffff', contorno: '#000000', contornoLargura: 6 },
        x: x ?? exemplo?.x ?? 0,
        y: y ?? exemplo?.y ?? Math.round(t.altura * 0.2),
      });
    }
  }
  // Uma legenda não invade a seguinte.
  itens.sort((a, b) => a.inicio - b.inicio);
  itens.forEach((it, n) => {
    const prox = itens[n + 1];
    if (prox && it.inicio + it.duracao > prox.inicio) it.duracao = Math.max(0.05, prox.inicio - it.inicio);
  });
  // Só as legendas são trocadas: o que mais estiver nessa faixa fica.
  trilha.itens = [...trilha.itens.filter((i) => i.tipo !== 'legenda'), ...itens];
  gravarTimeline(id, t);
  return { total: itens.length, roteiro: correcao && { usado: correcao.usado, acerto: correcao.acerto } };
}

// Frase pronta para o usuário e para o Claude.
export function resumoLegendas({ total, roteiro }) {
  if (!roteiro) return `${total} legendas criadas.`;
  return roteiro.usado
    ? `${total} legendas criadas com a grafia do roteiro (${roteiro.acerto}% do áudio igual a ele).`
    : `${total} legendas criadas só pela transcrição: o roteiro enviado não bate com este áudio.`;
}

// ---------- prévia ao vivo ----------

// Impressão do código da timeline pelo conteúdo (não pela data: um blocos.tsx copiado de outro vídeo mantém a data
// antiga e a prévia não perceberia a troca).
export function impressaoDoSrc(pasta) {
  const h = crypto.createHash('sha1');
  const visitar = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const c = path.join(dir, d.name);
      if (d.isDirectory()) visitar(c);
      else h.update(path.relative(pasta, c)).update('\0').update(fs.readFileSync(c));
    }
  };
  visitar(pasta);
  return h.digest('hex').slice(0, 16);
}

// O player do app (Chromium) não toca ProRes e afins. Esses vídeos ganham uma cópia leve só para a prévia;
// o render continua usando o original. VP9 porque mantém a transparência de selos e overlays.
const CODECS_DO_PLAYER = ['h264', 'vp8', 'vp9', 'av1'];
// Vídeo HDR (HLG/PQ de celular e câmera) também ganha cópia: nela as cores já vão para SDR BT.709, senão a prévia fica lavada.
// O nome muda (.sdr) para não reaproveitar uma cópia antiga, feita sem o tone mapping.
// Com transparência (ProRes 4444, selos e overlays) a cópia é VP9 na CPU; sem ela, H.264 na GPU, bem mais rápido.
// .leve: cópia inteira em 540p e ~1,5 Mbit/s. Sem o .leve, as de antes (720p, até 40 Mbit/s): valem até virarem .leve.
const caminhoProxy = (id, arquivo, { hdr = false, alpha = false } = {}, leve = true) =>
  path.join(caminhoCache(id), 'proxy', arquivo + (hdr ? '.sdr' : '') + (leve ? '.leve' : '') + (alpha ? '.webm' : '.mp4'));
const LADO_CURTO_PROXY = 540;

// Cópias parciais (só dos trechos usados): <arquivo>[.sdr].p<chave>.mp4 ao lado de um .json com os trechos cobertos.
function parciaisDe(id, v) {
  const pasta = path.join(caminhoCache(id), 'proxy');
  const prefixo = v.arquivo + (v.hdr ? '.sdr' : '') + '.p';
  let nomes;
  try {
    nomes = fs.readdirSync(pasta);
  } catch {
    return [];
  }
  const r = [];
  for (const n of nomes) {
    if (!n.startsWith(prefixo) || !n.endsWith('.json')) continue;
    const video = path.join(pasta, n.slice(0, -5));
    if (!fs.existsSync(video) || (v.alpha && !video.endsWith('.webm'))) continue;
    try {
      r.push({ video, trechos: JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8')).trechos, quando: fs.statSync(video).mtimeMs });
    } catch {}
  }
  return r.sort((a, b) => b.quando - a.quando);
}

// Trechos que esta timeline usa do vídeo, ou null se não der para ler a timeline.
function trechosPedidos(id, v) {
  try {
    return trechosDaTimeline(JSON.parse(fs.readFileSync(arquivoTimeline(id), 'utf8')), v.arquivo, v.duracao);
  } catch {
    return null;
  }
}

// A cópia inteira, se houver: a leve, senão a antiga.
const inteiras = (id, v, leve) => [v.alpha ? null : caminhoProxy(id, v.arquivo, { ...v, alpha: false }, leve), caminhoProxy(id, v.arquivo, { ...v, alpha: true }, leve)].filter(Boolean);
const proxyInteiro = (id, v) => [...inteiras(id, v, true), ...inteiras(id, v, false)].find((c) => fs.existsSync(c)) ?? null;
const inteiraLeve = (id, v) => inteiras(id, v, true).find((c) => fs.existsSync(c)) ?? null;

// Cópia para mostrar na prévia: a inteira ou a parcial mais nova, mesmo que ainda não cubra um corte novo
// (enquanto a nova é feita, o trecho de fora mostra o último quadro em vez de "Preparando prévia…").
const proxyPronto = (id, v) => proxyInteiro(id, v) ?? parciaisDe(id, v)[0]?.video ?? null;

// Cópia que já cobre tudo o que a timeline usa deste vídeo.
function proxyQueCobre(id, v, pedidos = trechosPedidos(id, v)) {
  const inteiro = proxyInteiro(id, v);
  if (inteiro) return inteiro;
  return parciaisDe(id, v).find((p) => cobre(p.trechos, pedidos ?? []))?.video ?? null;
}
const TEM_ALPHA = /yuva|gbra|^(rgba|bgra|argb|abgr|yad|ayuv)/;

// Acima de Full HD o player até toca, mas decodificar 4K na prévia pesa muito mais que a cópia leve.
const LADO_MAXIMO_NA_PREVIA = 1920;

// O que a prévia precisa da cópia leve deste vídeo, ou null se toca direto.
// grande: a cópia só deixa mais leve. Enquanto ela não fica pronta, a prévia usa o original.
async function copiaNecessaria(id, arquivo) {
  const i = await infoVideo(path.join(caminhoAssets(id), arquivo));
  const grande = Math.max(i.largura ?? 0, i.altura ?? 0) > LADO_MAXIMO_NA_PREVIA;
  if (!i.hdr && CODECS_DO_PLAYER.includes(i.codec) && !grande) return null;
  return {
    arquivo, fps: i.fps, duracao: i.duracao, largura: i.largura, altura: i.altura, temAudio: i.temAudio,
    hdr: i.hdr, alpha: TEM_ALPHA.test(i.pixFmt ?? ''), grande: grande && !i.hdr && CODECS_DO_PLAYER.includes(i.codec),
  };
}

async function videosSemSuporte(id) {
  const videos = lerProjeto(id).materiais.filter((m) => m.tipo === 'video');
  return (await Promise.all(videos.map((m) => copiaNecessaria(id, m.arquivo)))).filter(Boolean);
}

// A cópia é só para a prévia: taxa fixa e baixa. Com a qualidade do render (cqp 19) ela saía com 30-40 Mbit/s em 720p,
// quase o peso do original 4K, e pesava para tocar e folhear.
const ENCODER_LEVE = {
// 540p a 1,5 Mbit/s: no painel da prévia (~500 px) fica igual à de 720p a 3 Mbit/s, com 40% menos peso.
  nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p3', '-rc', 'vbr', '-b:v', '1500k', '-maxrate', '2500k', '-bufsize', '3M', '-profile:v', 'high'],
  amf: ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'speed', '-rc', 'vbr_peak', '-b:v', '1500k', '-maxrate', '2500k', '-profile:v', 'high'],
};

// inteira: cópia do arquivo todo (a fila de fundo, para todos os vídeos do projeto). Sem ela: a cópia parcial, só dos
// trechos que a timeline usa, que fica pronta em segundos para a prévia não esperar.
async function gerarProxy(id, v, { inteira = false } = {}) {
  const pedidos = trechosPedidos(id, v);
  const existente = inteira ? inteiraLeve(id, v) : proxyQueCobre(id, v, pedidos);
  if (existente) return existente;
  // Parcial: o que esta timeline pede mais o que as cópias parciais anteriores cobriam (a cobertura só cresce,
  // e outra timeline do projeto que usa o mesmo vídeo continua coberta). Usando mais da metade, vai inteira.
  const antigas = parciaisDe(id, v);
  let trechos = !inteira && pedidos?.length && v.duracao > 0 && v.largura && v.altura ? juntar([...pedidos, ...antigas.flatMap((p) => p.trechos)], v.duracao) : null;
  if (trechos && somaTrechos(trechos) > v.duracao * 0.5) trechos = null;
  const chave = trechos ? '.p' + crypto.createHash('sha1').update(JSON.stringify(trechos)).digest('hex').slice(0, 8) : '.leve';
  const destino = (alpha) => path.join(caminhoCache(id), 'proxy', v.arquivo + (v.hdr ? '.sdr' : '') + chave + (alpha ? '.webm' : '.mp4'));
  fs.mkdirSync(path.join(caminhoCache(id), 'proxy'), { recursive: true });
  // Cópia antiga pesada (720p, até 40 Mbit/s): encolher a partir dela é ~3x mais rápido que voltar ao 4K HDR,
  // e as cores já estão em SDR.
  const antiga = trechos ? null : inteiras(id, v, false).find((c) => fs.existsSync(c));
  const fonte = antiga ? { ...v, hdr: false, fps: 0 } : v;
  const entrada = antiga ?? path.join(caminhoAssets(id), v.arquivo);
  const ff = carregar().ffmpegPath;
  // No máximo 30 fps (o iPhone grava 60) e o lado curto em 540.
  // Na parcial o tamanho vai fixo: o quadro preto do começo precisa ter o mesmo.
  const L = v.largura || 720;
  const A = v.altura || 1280;
  const fator = Math.min(1, LADO_CURTO_PROXY / Math.min(L, A));
  const largura = Math.round((L * fator) / 2) * 2;
  const altura = Math.round((A * fator) / 2) * 2;
  const reduzir = trechos
    ? `scale=${largura}:${altura}`
    : `fps='min(30,source_fps)',scale='if(gt(iw,ih),-2,min(${LADO_CURTO_PROXY},iw))':'if(gt(iw,ih),min(${LADO_CURTO_PROXY},ih),-2)'`;
  // Acima de 40 fps, pular os quadros que não servem de referência corta ~30% da decodificação (o gargalo do 4K HEVC).
  const pular = fonte.fps > 40 ? ['-skip_frame', 'noref'] : [];
  // global: antes de tudo; porEntrada: antes de cada -i; filtro: redução e cor.
  const montar = ({ global = [], porEntrada = [], filtro, pixFmt, codec, saida }) => [
    '-y', '-hide_banner', ...global,
    ...(trechos
      ? argsParciais({ entrada, trechos, largura, altura, filtro, pixFmt, temAudio: v.temAudio, porEntrada: [...porEntrada, ...pular] })
      : [...porEntrada, ...pular, '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?', '-vf', filtro]),
    ...codec, saida,
  ];
  const tmpMp4 = destino(false) + '.tmp.mp4';
  const tmpWebm = destino(true) + '.tmp.webm';
  const tentativas = [];
  const idEncoder = v.alpha ? null : await encoderGpu();
  const encoder = ENCODERS_GPU[idEncoder];
  if (encoder) {
    const codec = [...ENCODER_LEVE[idEncoder], '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart'];
    const gpu = (global, porEntrada, filtro) => montar({ global, porEntrada, filtro, pixFmt: 'yuv420p', codec, saida: tmpMp4 });
    // HDR: tone mapping na GPU (libplacebo/Vulkan); se não rolar, tone mapping na CPU e só a codificação na GPU.
    if (fonte.hdr) {
      tentativas.push(gpu(['-init_hw_device', 'vulkan'], [], reduzir + ',' + TONEMAP_GPU));
      tentativas.push(gpu([], [], reduzir + ',' + TONEMAP));
    } else tentativas.push(gpu([], ['-hwaccel', encoder.hwaccel], reduzir + ',format=yuv420p'), gpu([], [], reduzir + ',format=yuv420p'));
  }
  // Sem GPU, ou com transparência: VP9 na CPU, que mantém o canal alfa.
  const pixVp9 = v.alpha ? 'yuva420p' : 'yuv420p';
  tentativas.push(montar({
    global: ['-threads', '2', '-filter_threads', '2'],
    filtro: reduzir + (fonte.hdr ? ',' + TONEMAP : '') + `,format=${pixVp9}`,
    pixFmt: pixVp9,
    codec: ['-c:v', 'libvpx-vp9', '-pix_fmt', pixVp9, '-auto-alt-ref', '0', '-deadline', 'realtime', '-cpu-used', '8', '-crf', '32', '-b:v', '0', '-c:a', 'libopus'],
    saida: tmpWebm,
  }));
  let ultimo = '';
  for (const args of tentativas) {
    const r = await rodar(ff, args, { baixa: true });
    const arq = args[args.length - 1];
    if (r.codigo === 0 && fs.existsSync(arq)) {
      const final = destino(arq === tmpWebm);
      fs.renameSync(arq, final);
      if (trechos) {
        fs.writeFileSync(final + '.json', JSON.stringify({ trechos }));
        // As parciais antigas ficam cobertas pela nova. Se a tela ainda estiver lendo uma, fica para a próxima.
        for (const p of antigas) for (const c of [p.video, p.video + '.json']) try { fs.rmSync(c, { force: true }); } catch {}
      } else {
        // A inteira leve substitui a antiga pesada e as parciais. Se a tela ainda estiver lendo uma, fica para a próxima.
        for (const c of [...inteiras(id, v, false), ...antigas.flatMap((p) => [p.video, p.video + '.json'])]) try { fs.rmSync(c, { force: true }); } catch {}
      }
      return final;
    }
    ultimo = r.cauda;
    fs.rmSync(arq, { force: true });
  }
  throw new Error(ultimo);
}

// Pelo conteúdo: timelines com o mesmo código têm a mesma versão, e a tela reaproveita o pacote já carregado.
const versoes = new Map();
function versaoDoPacote(arquivo) {
  const st = fs.statSync(arquivo);
  const chave = `${arquivo}|${st.mtimeMs}|${st.size}`;
  if (!versoes.has(chave)) versoes.set(chave, crypto.createHash('sha1').update(fs.readFileSync(arquivo)).digest('hex').slice(0, 16));
  return versoes.get(chave);
}

// Empacota a composição para o player do app. Só refaz quando o código do projeto mudou.
export async function prepararPrevia(id) {
  escreverModelo(lerProjeto(id));
  const dir = caminhoTimeline(id);
  const saida = path.join(dir, '.previa', 'previa.js');
  const src = path.join(dir, 'src');
  const marca = path.join(dir, '.previa', 'previa.marca');
  const versao = impressaoDoSrc(src);
  if (!fs.existsSync(saida) || !fs.existsSync(marca) || fs.readFileSync(marca, 'utf8') !== versao) {
    const ws = dirs().ws;
    let log = '';
    const r = await rodar(
      carregar().nodePath,
      [
        path.join(ws, 'node_modules', 'esbuild', 'bin', 'esbuild'),
        path.join(src, 'previa.tsx'),
        '--bundle', '--format=iife', '--platform=browser', '--target=chrome120', '--jsx=automatic', '--minify',
        '--define:process.env.NODE_ENV="production"',
        '--banner:js=window.process=window.process||{env:{}};',
        `--outfile=${saida}`, '--log-level=error',
      ],
      { cwd: ws, onLinha: (l) => (log += l + '\n') },
    );
    if (r.codigo !== 0) throw new Error(log || r.cauda);
    fs.writeFileSync(marca, versao);
  }
  // null = ainda sem cópia: a prévia mostra um aviso no lugar do vídeo até ela ficar pronta.
  const proxies = {};
  for (const v of await videosSemSuporte(id)) {
    const pronta = proxyPronto(id, v);
    if (pronta || !v.grande) proxies[v.arquivo] = pronta;
  }
  return { arquivo: saida, versao: versaoDoPacote(saida), assets: caminhoAssets(id), proxies };
}

// Cópias leves uma por vez e em segundo plano (prioridade baixa), depois que o material já está na timeline.
let filaProxy = Promise.resolve();
export function gerarProxyDe(id, arquivo, opcoes) {
  const tarefa = filaProxy.then(async () => {
    while (trabalhoPesado.renders > 0) await new Promise((ok) => setTimeout(ok, 2000));
    const precisa = await copiaNecessaria(id, arquivo);
    return precisa ? await gerarProxy(id, precisa, opcoes) : null;
  });
  filaProxy = tarefa.catch(() => null);
  return tarefa;
}

// Depois de gravar a timeline: o vídeo que ganhou um corte fora da cópia parcial (ou entrou agora) ganha cópia nova.
// aoPronto(arquivo, caminho) avisa a tela, que troca a cópia sem esperar reabrir a timeline.
export async function atualizarProxies(id, aoPronto) {
  for (const v of await videosSemSuporte(id)) {
    const pedidos = trechosPedidos(id, v);
    const chave = id + '|' + v.arquivo;
    if (naFila.has(chave) || !pedidos?.length || proxyQueCobre(id, v, pedidos)) continue;
    naFila.add(chave);
    gerarProxyDe(id, v.arquivo)
      .then((c) => c && aoPronto(v.arquivo, c), () => {})
      .finally(() => naFila.delete(chave));
  }
}
// Gravar várias vezes seguidas não enfileira o mesmo vídeo de novo.
const naFila = new Set();

// Fila de fundo: cópia inteira e leve de todo vídeo do projeto que precisa dela (HDR, codec que o player não toca,
// acima de Full HD), primeiro os desta timeline. Um por vez: as parciais que a tela pede entram entre um e outro,
// então a prévia nunca espera mais que uma cópia. continuar() false (outra timeline aberta) para a fila.
let projetoNaFila = null;
export async function proxiesDoProjeto(id, aoPronto, continuar) {
  const projeto = id.split('/')[0];
  if (projetoNaFila === projeto) return;
  projetoNaFila = projeto;
  try {
    const vs = await videosSemSuporte(id);
    const usados = vs.filter((v) => trechosPedidos(id, v)?.length);
    for (const v of [...usados, ...vs.filter((x) => !usados.includes(x))]) {
      // shortcut: só espera entre um arquivo e outro; um encode já começado segue até o fim (suspender o ffmpeg no Windows exigiria NtSuspendProcess).
      while (trabalhoPesado.tocando && continuar()) await new Promise((r) => setTimeout(r, 1000));
      if (!continuar()) return;
      if (inteiraLeve(id, v)) {
        // Sobra de quando a tela ainda lia a antiga ou uma parcial.
        for (const c of [...inteiras(id, v, false), ...parciaisDe(id, v).flatMap((p) => [p.video, p.video + '.json'])]) try { fs.rmSync(c, { force: true }); } catch {}
        continue;
      }
      const c = await gerarProxyDe(id, v.arquivo, { inteira: true }).catch(() => null);
      if (c) aoPronto(v.arquivo, c);
    }
  } finally {
    projetoNaFila = null;
  }
}

// ---------- mídia da timeline: miniaturas e forma de onda ----------

// Picos do som para a forma de onda da janela de Origem: 200 por segundo (0-255, relativos ao pico do arquivo,
// para narração baixa também aparecer). Uma vez por arquivo, no cache do projeto.
export const PICOS_POR_SEGUNDO = 200;
export async function picosDoAudio(id, arquivo) {
  const pasta = path.join(caminhoCache(id), 'midia');
  fs.mkdirSync(pasta, { recursive: true });
  const saida = path.join(pasta, `${arquivo}.picos`);
  if (!fs.existsSync(saida)) {
    const taxa = 8000;
    const bruto = saida + '.tmp.pcm';
    const r = await rodar(carregar().ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', '-i', path.join(caminhoAssets(id), arquivo), '-vn', '-ac', '1', '-ar', String(taxa), '-f', 's16le', bruto], { baixa: true });
    if (r.codigo !== 0 || !fs.existsSync(bruto)) {
      fs.rmSync(bruto, { force: true });
      return null;
    }
    const pcm = fs.readFileSync(bruto);
    fs.rmSync(bruto, { force: true });
    fs.writeFileSync(saida, calcularPicos(pcm, taxa / PICOS_POR_SEGUNDO));
  }
  return new Uint8Array(fs.readFileSync(saida));
}



const PASSO_MINIATURA = (dur) => Math.max(1, Math.ceil(dur / 150));

// Capa nítida do cartão, folha de quadros para folhear ao passar o mouse (como no CapCut) e forma de onda do som
// do vídeo, para quando ele entra numa faixa de áudio. Tudo uma vez só, no cache do projeto.
const ALTURA_PREVIA = 160;
async function extrasDoVideo(entrada, pasta, arquivo, m, duracao, hdr) {
  const ff = carregar().ffmpegPath;
  const tom = hdr ? ',' + TONEMAP : '';
  const extras = {};
  const capa = path.join(pasta, `${arquivo}.capa.jpg`);
  if (!fs.existsSync(capa)) {
    await rodar(ff, ['-y', '-ss', String(Math.min(1, duracao * 0.1)), '-i', entrada, '-an', '-frames:v', '1', '-vf', `scale=-2:240${tom}`, '-q:v', '4', capa], { baixa: true });
  }
  if (fs.existsSync(capa)) extras.capa = capa;
  if (m.temAudio) {
    const onda = path.join(pasta, `${arquivo}.onda.png`);
    if (!fs.existsSync(onda)) {
      const largura = Math.min(8000, Math.max(200, Math.round(duracao * 30)));
      await rodar(ff, ['-y', '-vn', '-i', entrada, '-filter_complex', `aformat=channel_layouts=mono,showwavespic=s=${largura}x48:colors=#7fb4f0`, '-frames:v', '1', onda], { baixa: true });
    }
    if (fs.existsSync(onda)) extras.onda = onda;
  }
  const quadros = Math.max(8, Math.min(40, Math.ceil(duracao * 2)));
  const larguraPrevia = Math.round((ALTURA_PREVIA * ((m.largura ?? 16) / (m.altura ?? 9))) / 2) * 2;
  const previa = path.join(pasta, `${arquivo}.previa.jpg`);
  for (const rapido of [['-skip_frame', 'nokey'], []]) {
    if (fs.existsSync(previa)) break;
    await rodar(ff, [
      '-y', ...rapido, '-threads', '2', '-i', entrada, '-an',
      '-vf', `fps=${quadros}/${duracao.toFixed(3)},scale=${larguraPrevia}:${ALTURA_PREVIA}${tom},tile=${quadros}x1`,
      '-frames:v', '1', '-q:v', '5', previa,
    ], { baixa: true });
  }
  if (fs.existsSync(previa)) extras.previa = { arquivo: previa, quadros, largura: larguraPrevia, altura: ALTURA_PREVIA };
  return extras;
}

// Gera (uma vez) a tira de miniaturas do vídeo ou a forma de onda do áudio.
// extras: false devolve só o que a timeline precisa (tira e onda); a capa e a folha de quadros vêm num segundo pedido.
export async function midiaDoArquivo(id, arquivo, { extras: comExtras = true } = {}) {
  const p = lerProjeto(id);
  const entrada = path.join(caminhoAssets(id), arquivo);
  // Miniaturas e formas de onda são do arquivo, não da timeline: valem para o projeto todo.
  const pasta = path.join(caminhoCache(id), 'midia');
  fs.mkdirSync(pasta, { recursive: true });
  const m = [...p.materiais, ...p.narracoes.map((n) => ({ ...n, tipo: 'audio' }))].find((x) => x.arquivo === arquivo);
  const duracao = m?.duracao ?? 0;
  const ff = carregar().ffmpegPath;
  // offline: o arquivo sumiu de assets/ (apagado ou movido); a tela marca de vermelho e oferece religar.
  const base = { arquivo, duracao, tipo: m?.tipo, offline: !fs.existsSync(entrada) };
  if (base.offline) return base;

  if (m?.tipo === 'video' && duracao > 0) {
    const passo = PASSO_MINIATURA(duracao);
    const quadros = Math.ceil(duracao / passo);
    const altura = 44;
    const larguraQuadro = Math.round(altura * ((m.largura ?? 16) / (m.altura ?? 9)) / 2) * 2;
    const saida = path.join(pasta, `${arquivo}.tira.jpg`);
    const precisa = await copiaNecessaria(id, arquivo);
    // Só keyframes é bem mais rápido, mas falha em vídeos com poucos deles; aí decodifica tudo.
    for (const rapido of [['-skip_frame', 'nokey'], []]) {
      if (fs.existsSync(saida)) break;
      await rodar(ff, [
        '-y', ...rapido, '-threads', '2', '-i', entrada, '-an',
        '-vf', `fps=1/${passo},scale=${larguraQuadro}:${altura}${precisa?.hdr ? ',' + TONEMAP : ''},tile=${quadros}x1`,
        '-frames:v', '1', '-q:v', '6', saida,
      ], { baixa: true });
    }
    // A cópia leve NÃO é feita aqui: demora e travava o app logo depois de enviar o material.
    // A tela pede depois, uma por vez, com gerarProxyDe.
    const pronta = precisa ? proxyPronto(id, precisa) : null;
    const proxy = pronta;
    // Uma parcial que não cobre um corte novo aparece já, e a cópia que cobre entra na fila.
    base.precisaProxy = !!precisa && !proxyQueCobre(id, precisa);
    const extras = comExtras ? await extrasDoVideo(entrada, pasta, arquivo, m, duracao, precisa?.hdr) : {};
    return fs.existsSync(saida) ? { ...base, ...extras, proxy, tira: saida, passo, larguraQuadro, altura, quadros } : { ...base, ...extras, proxy };
  }
  if (m?.tipo === 'audio' && duracao > 0) {
    const saida = path.join(pasta, `${arquivo}.onda.png`);
    if (!fs.existsSync(saida)) {
      const largura = Math.min(8000, Math.max(200, Math.round(duracao * 30)));
      await rodar(ff, [
        '-y', '-i', entrada,
        '-filter_complex', `aformat=channel_layouts=mono,showwavespic=s=${largura}x48:colors=#7fd1b9`,
        '-frames:v', '1', saida,
      ], { baixa: true });
    }
    return fs.existsSync(saida) ? { ...base, onda: saida } : base;
  }
  return base;
}

// Traz arquivos novos para o projeto e devolve os materiais prontos para entrar na timeline.
// A pasta é a do projeto todo: o material novo aparece em todas as timelines.
export async function importarParaProjeto(id, caminhos, onLinha) {
  const assets = caminhoAssets(id);
  const inicial = lerProjeto(id);
  const usados = new Set(fs.readdirSync(assets));
  const conhecidos = new Map(inicial.materiais.map((m) => [m.original, m]));
  const pastas = new Map();
  const novos = [];
  const criados = [];
  for (const { caminho, pasta } of listarMateriais(caminhos)) {
    // O mesmo arquivo importado de novo não vira cópia; só atualiza a pasta quando veio de uma.
    const existente = conhecidos.get(caminho);
    if (existente) {
      if (pasta) pastas.set(existente.arquivo, pasta);
      novos.push(pasta ? { ...existente, pasta } : existente);
      continue;
    }
    const m = await importarMaterial(caminho, assets, usados, onLinha);
    if (!m) continue;
    if (pasta) m.pasta = pasta;
    conhecidos.set(caminho, m);
    criados.push(m);
    novos.push(m);
  }
  // Relido só agora: a importação pode demorar, e o projeto é gravado por outras timelines enquanto isso.
  const atual = lerProjeto(id);
  atual.materiais = [...atual.materiais.map((m) => (pastas.has(m.arquivo) ? { ...m, pasta: pastas.get(m.arquivo) } : m)), ...criados];
  gravarProjeto(atual);
  return novos;
}
