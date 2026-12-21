import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregar } from './settings.mjs';
import { rodar, rodarOuFalhar } from './proc.mjs';
import { dirs, caminhoProjeto, caminhoTimeline, caminhoAssets, lerProjeto } from './workspace.mjs';
import { lerTimeline, gravarTimeline, escreverModelo, novoId, impressaoDoSrc } from './timeline.mjs';
import { pastaPublica, extrairQuadros } from './render.mjs';
import { semAcento, resumoBlocos, trocarTexto } from './ferramentas-nucleo.mjs';

// Ferramentas do Claude pensadas para gastar pouco: uma imagem só com vários quadros, em vez de um Read por quadro,
// e leitura e edição parciais da timeline, em vez de ler e reescrever o arquivo inteiro.

const aqui = path.dirname(fileURLToPath(import.meta.url));
const FONTE = "C\\:/Windows/Fonts/arialbd.ttf";
const COLUNAS = 4;

// Um ffmpeg por quadro, alguns de cada vez: em fila, uma folha de 30 clipes 4K levava uns 20 s.
async function emParalelo(tarefas, n = 6) {
  const fila = [...tarefas];
  await Promise.all(Array.from({ length: n }, async () => {
    while (fila.length) await fila.shift()();
  }));
}

// Junta imagens numeradas numa grade. O tile do ffmpeg precisa da sequência sem buracos.
// Todas no mesmo formato de pixel: um logo em PNG virava JPG 4:4:4, o tile recomeçava nele e os vídeos saíam pretos.
async function grade(pasta, padrao, colunas, total, saida) {
  await rodarOuFalhar(carregar().ffmpegPath, [
    '-y', '-hide_banner', '-loglevel', 'error', '-framerate', '1', '-i', path.join(pasta, padrao),
    '-vf', `tile=${colunas}x${Math.ceil(total / colunas)}`, '-frames:v', '1', '-q:v', '4', saida,
  ]);
}

// Quadros pedidos, tirados direto da timeline: conferir não exige renderizar o vídeo inteiro.
export async function folhaDeQuadros(id, segundos) {
  const projeto = lerProjeto(id);
  const dir = caminhoTimeline(id);
  const previa = path.join(dir, '.previa');
  const pasta = path.join(previa, 'quadros');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });

  // Sem timeline (HyperFrames e projetos antigos), os quadros só existem no último render.
  if (!projeto.timeline) {
    const pngs = await extrairQuadros(id, segundos);
    pngs.forEach((p, n) => fs.renameSync(p, path.join(pasta, `f${String(n + 1).padStart(3, '0')}.png`)));
    const saida = path.join(pasta, 'folha.jpg');
    await grade(pasta, 'f%03d.png', Math.min(COLUNAS, pngs.length), pngs.length, saida);
    return saida;
  }

  const t = lerTimeline(id);
  const quadros = [...new Set(segundos.map((s) => Math.round(s * t.fps)))];
  // Até dois quadros: maiores, para conferir detalhe. Mais que isso: quarto do tamanho, ainda legível.
  await tirarQuadros(id, quadros, { escala: quadros.length <= 2 ? 0.5 : 0.25, saida: pasta });
  const ordem = quadros.slice().sort((a, b) => a - b);
  for (const [n, q] of ordem.entries()) fs.renameSync(path.join(pasta, `q${String(q).padStart(6, '0')}.jpg`), path.join(pasta, `f${String(n + 1).padStart(3, '0')}.jpg`));
  const saida = path.join(pasta, 'folha.jpg');
  await grade(pasta, 'f%03d.jpg', Math.min(COLUNAS, ordem.length), ordem.length, saida);
  return saida;
}

// Desenha quadros da composição (sem renderizar o vídeo) em saida/qNNNNNN.jpg (ou .png).
// timeline: uma versão recortada, para não preparar cópias de clipes que não aparecem nos quadros.
async function tirarQuadros(id, quadros, { escala, saida, formato = 'jpeg', timeline = null }) {
  const projeto = lerProjeto(id);
  const dir = caminhoTimeline(id);
  const previa = path.join(dir, '.previa');
  escreverModelo(projeto);
  const t = timeline ?? lerTimeline(id);
  const ws = dirs().ws;
  const pacote = path.join(previa, 'pacote');
  const marca = path.join(previa, 'pacote.marca');
  const versao = impressaoDoSrc(path.join(dir, 'src'));
  const refazer = !fs.existsSync(marca) || fs.readFileSync(marca, 'utf8') !== versao;
  const publica = await pastaPublica(id, t, path.join(previa, 'publico'));
  const config = path.join(previa, 'quadros.json');
  fs.writeFileSync(config, JSON.stringify({ ws, entrada: path.join(dir, 'src', 'index.ts'), publica, pacote, refazer, timeline: t, quadros, escala, saida, formato }));
  const r = await rodar(carregar().nodePath, [path.join(aqui, 'quadros-still.cjs'), config], { cwd: ws });
  fs.rmSync(publica, { recursive: true, force: true });
  if (r.codigo !== 0) throw new Error(resumirErro(r.cauda));
  fs.writeFileSync(marca, versao);
}

// O quadro do cursor em PNG, no tamanho do projeto: capa do Reels, miniatura do YouTube, prova para o cliente.
export async function salvarQuadro(id, segundo, destino) {
  if (!lerProjeto(id).timeline) throw new Error('Este projeto não tem timeline.');
  const t = lerTimeline(id);
  const pasta = path.join(caminhoTimeline(id), '.previa', 'quadro');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  const quadro = Math.max(0, Math.round(segundo * t.fps));
  // Só o que está perto do cursor (as transições usam o clipe vizinho): num projeto 4K HDR, cada clipe na pasta do
  // render ganha uma cópia SDR, e preparar todos para um quadro só levava minutos. Os tempos ficam os mesmos.
  const perto = (i) => i.inicio < segundo + 3 && i.inicio + i.duracao > segundo - 3;
  const recortada = { ...t, trilhas: t.trilhas.map((tr) => ({ ...tr, itens: tr.itens.filter(perto) })) };
  await tirarQuadros(id, [quadro], { escala: 1, saida: pasta, formato: 'png', timeline: recortada });
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(path.join(pasta, fs.readdirSync(pasta).find((n) => n.endsWith('.png'))), destino);
  fs.rmSync(pasta, { recursive: true, force: true });
  return destino;
}

// Uma imagem com todos os materiais numerados. Substitui dezenas de leituras de quadros soltos.
const POR_PAGINA = 30;
export async function folhaDeMateriais(id, { arquivos, pagina = 1 } = {}) {
  const projeto = lerProjeto(id);
  const assets = caminhoAssets(id);
  const pasta = path.join(caminhoTimeline(id), '.previa', 'materiais');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  const visuais = projeto.materiais.filter((m) => m.tipo !== 'audio' && (!arquivos?.length || arquivos.includes(m.arquivo)));
  const inicio = (pagina - 1) * POR_PAGINA;
  const usados = visuais.slice(inicio, inicio + POR_PAGINA);
  if (!usados.length) throw new Error('Não há materiais visuais nessa página.');
  // Pedindo clipes específicos, vêm três momentos de cada; na visão geral, só o do meio.
  const momentos = arquivos?.length ? [0.2, 0.5, 0.8] : [0.5];
  const linhas = [];
  const tarefas = [];
  let n = 0;
  for (const [i, m] of usados.entries()) {
    const num = inicio + i + 1;
    linhas.push(`${num}. ${m.arquivo}${m.pasta ? ` [${m.pasta}]` : ''} ${m.tipo === 'imagem' ? 'imagem' : `${(m.duracao ?? 0).toFixed(1)}s`}${m.largura ? ` ${m.largura}x${m.altura}` : ''}`);
    for (const f of m.tipo === 'imagem' ? [0] : momentos) {
      n++;
      const saida = path.join(pasta, `f${String(n).padStart(3, '0')}.jpg`);
      const filtro = `scale=240:240:force_original_aspect_ratio=decrease,pad=240:240:(ow-iw)/2:(oh-ih)/2,drawtext=fontfile='${FONTE}':text='${num}':x=6:y=6:fontsize=30:fontcolor=yellow:borderw=3,format=yuvj420p`;
      tarefas.push(async () => {
        const r = await rodar(carregar().ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...(m.tipo === 'imagem' ? [] : ['-ss', String((m.duracao ?? 0) * f)]), '-i', path.join(assets, m.arquivo), '-frames:v', '1', '-vf', filtro, '-q:v', '5', saida]);
        if (r.codigo !== 0 || !fs.existsSync(saida)) throw new Error(`Não consegui ler ${m.arquivo}.\n${r.cauda.slice(-300)}`);
      });
    }
  }
  await emParalelo(tarefas);
  const saida = path.join(pasta, 'folha.jpg');
  await grade(pasta, 'f%03d.jpg', 6, n, saida);
  const resto = visuais.length - inicio - usados.length;
  return { saida, texto: linhas.join('\n') + (resto > 0 ? `\nHá mais ${resto} materiais: peça a página ${pagina + 1}.` : '') };
}

// Estuda um material de referência: uma imagem com quadros rotulados com o segundo, mais os dados medidos pelo ffmpeg
// (duração, resolução, instantes dos cortes). Os cortes saem de graça aqui, sem o Claude precisar contar quadro a quadro.
export async function folhaDeReferencia(id, { arquivo, momentos } = {}) {
  const projeto = lerProjeto(id);
  const refs = projeto.referencias ?? [];
  if (!refs.length) throw new Error('Este projeto não tem material de referência.');
  const ref = arquivo ? refs.find((r) => r.arquivo === arquivo) : refs[0];
  if (!ref) throw new Error(`Referência "${arquivo}" não existe. Disponíveis: ${refs.map((r) => r.arquivo).join(', ')}`);
  const origem = path.join(caminhoProjeto(id), 'referencia', ref.arquivo);
  const pasta = path.join(caminhoTimeline(id), '.previa', 'referencia');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });

  const dur = ref.tipo === 'imagem' ? 0 : ref.duracao ?? 0;
  const linhas = [`${ref.arquivo}: ${ref.tipo === 'imagem' ? 'imagem' : `${dur.toFixed(1)}s`}${ref.largura ? ` ${ref.largura}x${ref.altura}` : ''}${ref.temAudio ? ' com áudio' : ' sem áudio'}`];

  let cortes = [];
  if (dur > 0) {
    await rodar(carregar().ffmpegPath, ['-hide_banner', '-nostats', '-i', origem, '-vf', "scale=320:-2,select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-'], {
      onLinha: (l) => {
        const m = l.match(/pts_time:([\d.]+)/);
        if (m) cortes.push(Number(m[1]));
      },
    });
    cortes = cortes.filter((t) => t > 0.2);
    const duracoes = [0, ...cortes, dur].map((t, i, a) => (i ? t - a[i - 1] : null)).filter((x) => x != null);
    const media = duracoes.reduce((s, x) => s + x, 0) / duracoes.length;
    linhas.push(`${cortes.length} cortes detectados, plano médio de ${media.toFixed(1)}s (${(60 / media).toFixed(0)} cortes por minuto).`);
    if (cortes.length) linhas.push(`Instantes dos cortes (s): ${cortes.slice(0, 60).map((t) => t.toFixed(1)).join(', ')}${cortes.length > 60 ? ' …' : ''}`);
  }

  const instantes = ref.tipo === 'imagem' ? [0] : (momentos?.length ? momentos : Array.from({ length: Math.min(12, Math.max(4, Math.ceil(dur / 2))) }).map((_, i, a) => (dur * (i + 0.5)) / a.length)).slice(0, 12);
  const tarefas = [];
  for (const [n, t] of instantes.entries()) {
    const saida = path.join(pasta, `f${String(n + 1).padStart(3, '0')}.jpg`);
    const filtro = `scale=270:270:force_original_aspect_ratio=decrease,pad=270:270:(ow-iw)/2:(oh-ih)/2,drawtext=fontfile='${FONTE}':text='${t.toFixed(1)}s':x=6:y=6:fontsize=26:fontcolor=yellow:borderw=3,format=yuvj420p`;
    tarefas.push(async () => {
      const r = await rodar(carregar().ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...(ref.tipo === 'imagem' ? [] : ['-ss', String(Math.max(0, t))]), '-i', origem, '-frames:v', '1', '-vf', filtro, '-q:v', '5', saida]);
      if (r.codigo !== 0 || !fs.existsSync(saida)) throw new Error(`Não consegui ler ${ref.arquivo}.\n${r.cauda.slice(-300)}`);
    });
  }
  await emParalelo(tarefas);
  const saida = path.join(pasta, 'folha.jpg');
  await grade(pasta, 'f%03d.jpg', Math.min(4, instantes.length), instantes.length, saida);
  if (refs.length > 1) linhas.push(`Outras referências: ${refs.filter((r) => r !== ref).map((r) => r.arquivo).join(', ')}`);
  return { saida, texto: linhas.join('\n') };
}

const seg = (x) => Number(x.toFixed(2));

// Onde algo é falado ou escrito: palavras da transcrição com o tempo e textos da timeline com o id.
function buscarNaTimeline(id, t, busca) {
  const termos = semAcento(busca).split(',').map((x) => x.trim()).filter(Boolean);
  const bate = (s) => termos.some((x) => semAcento(s).includes(x));
  let palavras = [];
  for (const nome of ['transcricao.json', 'transcricao-timeline.json']) {
    try {
      palavras = JSON.parse(fs.readFileSync(path.join(caminhoTimeline(id), nome), 'utf8')).palavras;
      break;
    } catch {}
  }
  const faladas = palavras.filter((p) => bate(p.texto)).slice(0, 80).map((p) => `${seg(p.inicio)}-${seg(p.fim)} ${p.texto}`);
  const escritos = t.trilhas.flatMap((tr) => tr.itens).filter((i) => bate(i.texto ?? '') || Object.values(i.props ?? {}).some((v) => typeof v === 'string' && bate(v))).slice(0, 40)
    .map((i) => `${i.id} ${i.tipo} ${seg(i.inicio)}+${seg(i.duracao)} ${JSON.stringify(i.texto ?? i.props)}`);
  return `falado (tempos da narração): ${faladas.join(' | ') || 'nada'}\nna tela: ${escritos.join('\n') || 'nada'}`;
}

// A timeline sem o que pesa: palavras das legendas e detalhes de estilo. Quem precisa de um item pede pelo id.
export function resumoTimeline(id, { ids, busca } = {}) {
  const t = lerTimeline(id);
  if (busca?.trim()) return buscarNaTimeline(id, t, busca);
  if (ids?.length) {
    const achados = t.trilhas.flatMap((tr) => tr.itens).filter((i) => ids.includes(i.id));
    return JSON.stringify(achados.map(({ palavras, ...resto }) => ({ ...resto, ...(palavras ? { palavras: palavras.length } : {}) })));
  }
  const linhas = [`${t.largura}x${t.altura} ${t.fps}fps duração ${seg(Math.max(0, ...t.trilhas.flatMap((tr) => tr.itens.map((i) => i.inicio + i.duracao))))}s`];
  for (const tr of t.trilhas) {
    linhas.push(`# ${tr.id} (${tr.tipo}) ${tr.itens.length} itens${tr.oculta ? ' oculta' : ''}${tr.muda ? ' muda' : ''}`);
    if (tr.itens.length && tr.itens.every((i) => i.tipo === 'legenda')) {
      if (tr.itens.length) linhas.push(`  de ${seg(tr.itens[0].inicio)}s a ${seg(tr.itens.at(-1).inicio + tr.itens.at(-1).duracao)}s (use ids para ver uma legenda)`);
      continue;
    }
    for (const i of tr.itens) {
      const extras = [i.corteInicio != null && `corte ${seg(i.corteInicio)}`, i.velocidade && `vel ${i.velocidade}`, i.volume != null && `vol ${i.volume}`, i.keyframes && 'kf', i.efeitos && 'fx', i.mesclagem].filter(Boolean).join(' ');
      linhas.push(`  ${i.id} ${i.tipo} ${i.arquivo ?? i.componente ?? JSON.stringify((i.texto ?? '').slice(0, 30))} ${seg(i.inicio)}+${seg(i.duracao)} ${extras}`.trimEnd());
    }
    for (const x of tr.transicoes ?? []) linhas.push(`  ~ ${x.id} ${x.tipo} ${x.duracao}s ${x.de ?? ''}>${x.para ?? ''}`);
  }
  try {
    const blocos = resumoBlocos(fs.readFileSync(path.join(caminhoTimeline(id), 'src', 'blocos.tsx'), 'utf8'));
    if (blocos) linhas.push(blocos);
  } catch {}
  return linhas.join('\n');
}

// Edição por item: mudar um corte não exige reescrever um arquivo de dezenas de KB.
export function editarTimeline(id, operacoes) {
  const t = lerTimeline(id);
  const acharItem = (itemId) => {
    for (const tr of t.trilhas) {
      const n = tr.itens.findIndex((i) => i.id === itemId);
      if (n >= 0) return { tr, n };
    }
    throw new Error(`Item "${itemId}" não existe.`);
  };
  const trilha = (trilhaId) => t.trilhas.find((tr) => tr.id === trilhaId) ?? (() => { throw new Error(`Trilha "${trilhaId}" não existe. Existem: ${t.trilhas.map((tr) => tr.id).join(', ')}.`); })();
  const criados = [];
  const avisos = [];
  // Faixa que ainda não existe é criada: recusar fazia o Claude reenviar a lista inteira de operações.
  const trilhaOuNova = (trilhaId, tipoItem) => {
    const achada = t.trilhas.find((tr) => tr.id === trilhaId);
    if (achada) return achada;
    if (!trilhaId) throw new Error('Operação "adicionar" sem "trilha".');
    const nova = { id: trilhaId, tipo: tipoItem === 'audio' ? 'audio' : 'video', itens: [] };
    const depois = nova.tipo === 'audio' ? t.trilhas.length : t.trilhas.findLastIndex((tr) => tr.tipo !== 'audio') + 1;
    t.trilhas.splice(depois, 0, nova);
    avisos.push(`Faixa "${trilhaId}" criada (${nova.tipo}).`);
    return nova;
  };
  for (const o of operacoes) {
    if (o.op === 'alterar') {
      const { tr, n } = acharItem(o.id);
      const item = tr.itens[n];
      for (const [k, v] of Object.entries(o.campos ?? {})) {
        if (v === null) delete item[k];
        else item[k] = v;
      }
    } else if (o.op === 'adicionar') {
      const item = { id: o.item?.id ?? novoId('c'), ...o.item };
      trilhaOuNova(o.trilha, item.tipo).itens.push(item);
      criados.push(item.id);
    } else if (o.op === 'remover') {
      const { tr, n } = acharItem(o.id);
      tr.itens.splice(n, 1);
      if (tr.transicoes) {
        tr.transicoes = tr.transicoes.filter((x) => x.de !== o.id && x.para !== o.id);
        if (!tr.transicoes.length) delete tr.transicoes;
      }
    } else if (o.op === 'transicoes') {
      const tr = trilha(o.trilha);
      if (o.lista?.length) tr.transicoes = o.lista;
      else delete tr.transicoes;
    } else if (o.op === 'trocar_texto') {
      avisos.push(`"${o.de}" trocado em ${trocarTexto(t, o.de, o.para)} item(ns).`);
    } else {
      throw new Error(`Operação "${o.op}" não existe.`);
    }
  }
  gravarTimeline(id, t);
  return `${operacoes.length} alteração(ões) gravada(s).${criados.length ? ` Novos ids: ${criados.join(', ')}.` : ''}${avisos.length ? ` ${avisos.join(' ')}` : ''}`;
}

// Saída do CLI do Remotion: dezenas de linhas de código-fonte. Para decidir o que fazer bastam as linhas com o erro.
export function resumirErro(texto) {
  const limpo = String(texto).replace(/\x1b\[[0-9;]*m/g, '');
  const linhas = limpo.split('\n');
  const uteis = linhas.filter((l) => /(error|timeout|timed out|delayRender|fetching|não |falhou|could not|cannot|enoent|out of memory)/i.test(l) && !/^\s*\d+\s*│/.test(l));
  return (uteis.length ? uteis : linhas.slice(-8)).join('\n').slice(0, 900);
}
