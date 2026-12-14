// Timeline editável dos projetos HyperFrames. A leitura usa o próprio CLI (`hyperframes timeline --json`), que já sabe
// resolver composições aninhadas, durações de mídia e trilhas. A escrita é feita aqui, direto nos atributos do HTML
// (data-start, data-duration, data-media-start…), porque o CLI não ajusta o ponto de entrada da mídia ao aparar o
// começo de um clipe e cada chamada dele leva uns 2 s. Cada edição guarda o antes e o depois dos arquivos: desfazer e
// refazer só voltam um arquivo se ninguém (o Claude, outro editor) mexeu nele depois.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { carregar } from './settings.mjs';
import { caminhoTimeline, hyperframesBin, lerProjeto } from './workspace.mjs';
import { acharTag, aplicar, textoDoElemento } from './hftimeline-nucleo.mjs';

const historico = new Map(); // id -> { desfazer: [passo], refazer: [passo] }
const filas = new Map(); // id -> Promise (uma edição por vez em cada timeline)

function emFila(id, tarefa) {
  const antes = filas.get(id) ?? Promise.resolve();
  const agora = antes.catch(() => {}).then(tarefa);
  filas.set(id, agora);
  return agora;
}

function rodarCli(dir, args) {
  return new Promise((ok, falha) => {
    const filho = spawn(carregar().nodePath, [hyperframesBin(), ...args], {
      cwd: dir,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1' },
    });
    let saida = '';
    let erro = '';
    filho.stdout.on('data', (b) => (saida += b));
    filho.stderr.on('data', (b) => (erro = (erro + b).slice(-4000)));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida, erro }));
  });
}

function dirDe(id) {
  const projeto = lerProjeto(id);
  if (projeto.engine === 'remotion') throw new Error('Este projeto é Remotion: ele usa a outra timeline.');
  return caminhoTimeline(id);
}

// ---------- leitura ----------

function resumir(linha, fontes) {
  const ehCena = typeof linha.src === 'string' && /\.html?$/i.test(linha.src);
  const alvo = linha.elementId ? { id: linha.elementId } : linha.hfId ? { hfId: linha.hfId } : null;
  let texto = '';
  if (alvo && !linha.src && linha.kind !== 'video' && linha.kind !== 'audio') {
    const html = fontes.get(linha.file);
    if (html) {
      try {
        texto = textoDoElemento(html, alvo);
      } catch {}
    }
  }
  return {
    ref: linha.ref,
    id: linha.elementId ?? linha.id ?? null,
    hfId: linha.hfId ?? null,
    alvo,
    rotulo: linha.label ?? null,
    texto,
    tipo: linha.kind === 'audio' ? 'audio' : linha.kind === 'video' ? 'video' : linha.trackKind === 'captions' ? 'legendas' : ehCena ? 'cena' : linha.kind === 'img' ? 'imagem' : 'elemento',
    tag: linha.kind,
    faixaTipo: linha.trackKind,
    inicio: linha.start,
    duracao: linha.duration,
    absInicio: linha.absStart,
    absFim: linha.absEnd,
    arquivo: linha.file,
    faixa: linha.trackIndex ?? 0,
    src: linha.src ?? null,
    volume: linha.volume,
    taxa: linha.playbackRate,
    midiaInicio: linha.mediaStart,
    playbackInicio: null,
    duracaoEscrita: !!linha.durationAuthored,
    aninhado: !!linha.nested,
    hospedeiro: linha.host ?? null,
    avisos: (linha.warnings ?? []).map((w) => (typeof w === 'string' ? w : w.message ?? JSON.stringify(w))),
  };
}

// data-playback-start não vem no JSON do CLI: lê direto da tag (é o ponto de entrada de uma cena cortada).
function completar(linhas, fontes) {
  for (const l of linhas) {
    if (!l.alvo) continue;
    const html = fontes.get(l.arquivo);
    const t = html && acharTag(html, l.alvo);
    if (!t) continue;
    const pb = /\sdata-playback-start=(["'])([^"']*)\1/.exec(t.tag);
    l.playbackInicio = pb ? Number(pb[2]) || 0 : null;
    const z = /\sstyle=(["'])[^"']*z-index\s*:\s*(-?\d+)/i.exec(t.tag);
    l.z = z ? Number(z[2]) : null;
    const ms = /\sdata-media-start=(["'])([^"']*)\1/.exec(t.tag);
    if (ms) l.midiaInicio = Number(ms[2]) || 0;
  }
}

async function lerCru(dir) {
  const r = await rodarCli(dir, ['timeline', '--json']);
  const ini = r.saida.indexOf('{');
  if (ini < 0) throw new Error((r.erro || r.saida).trim().split('\n').pop() || 'o HyperFrames não respondeu');
  const dados = JSON.parse(r.saida.slice(ini));
  if (dados.ok === false) throw new Error(dados.reason ?? dados.error?.message ?? 'falha ao ler a timeline');
  return dados.timeline;
}

export async function lerTimelineHf(id) {
  const dir = dirDe(id);
  if (!fs.existsSync(path.join(dir, 'index.html'))) return { pendente: true };
  let tl = await lerCru(dir);
  let linhas = tl.tracks.flatMap((t) => t.rows);
  // Clipe sem id nem data-hf-id não tem como ser editado: o CLI carimba ids estáveis e a leitura recomeça.
  if (linhas.some((l) => !l.elementId && !l.hfId)) {
    await rodarCli(dir, ['timeline', 'ids']);
    tl = await lerCru(dir);
    linhas = tl.tracks.flatMap((t) => t.rows);
  }
  const fontes = new Map();
  for (const arq of new Set(linhas.map((l) => l.file))) {
    try {
      fontes.set(arq, fs.readFileSync(path.join(dir, arq), 'utf8'));
    } catch {}
  }
  const resumo = linhas.map((l) => resumir(l, fontes));
  completar(resumo, fontes);
  const h = historico.get(id);
  return {
    duracao: tl.duration,
    linhas: resumo,
    podeDesfazer: !!h?.desfazer.length,
    podeRefazer: !!h?.refazer.length,
  };
}

// ---------- escrita ----------

function seguro(dir, arquivo) {
  const abs = path.resolve(dir, arquivo);
  if (!abs.startsWith(path.resolve(dir) + path.sep)) throw new Error('arquivo fora da timeline');
  return abs;
}

export function editarTimelineHf(id, ops) {
  return emFila(id, () => {
    const dir = dirDe(id);
    const textos = new Map();
    for (const op of ops) {
      const abs = seguro(dir, op.arquivo);
      if (!textos.has(op.arquivo)) textos.set(op.arquivo, { antes: fs.readFileSync(abs, 'utf8') });
      const t = textos.get(op.arquivo);
      t.depois = aplicar(t.depois ?? t.antes, op);
    }
    const passo = {};
    for (const [arq, t] of textos) {
      if (t.depois === t.antes) continue;
      fs.writeFileSync(seguro(dir, arq), t.depois, 'utf8');
      passo[arq] = t;
    }
    if (Object.keys(passo).length) {
      const h = historico.get(id) ?? { desfazer: [], refazer: [] };
      h.desfazer.push(passo);
      if (h.desfazer.length > 100) h.desfazer.shift();
      h.refazer = [];
      historico.set(id, h);
    }
    return { ok: true, criados: ops.map((o) => o.criado ?? null) };
  });
}

function voltar(id, de, para, lado) {
  return emFila(id, () => {
    const dir = dirDe(id);
    const h = historico.get(id);
    const passo = h?.[de].pop();
    if (!passo) return { ok: false, motivo: 'Nada para ' + (de === 'desfazer' ? 'desfazer.' : 'refazer.') };
    const esperado = lado === 'antes' ? 'depois' : 'antes';
    for (const [arq, t] of Object.entries(passo)) {
      const atual = fs.readFileSync(seguro(dir, arq), 'utf8');
      if (atual !== t[esperado]) {
        // Alguém mexeu no arquivo depois desta edição: voltar apagaria o trabalho dele.
        h.desfazer = [];
        h.refazer = [];
        return { ok: false, motivo: `${arq} mudou por fora (o Claude ou outro editor). O histórico desta timeline recomeça daqui.` };
      }
    }
    for (const [arq, t] of Object.entries(passo)) fs.writeFileSync(seguro(dir, arq), t[lado], 'utf8');
    h[para].push(passo);
    return { ok: true };
  });
}

export const desfazerHf = (id) => voltar(id, 'desfazer', 'refazer', 'antes');
export const refazerHf = (id) => voltar(id, 'refazer', 'desfazer', 'depois');

