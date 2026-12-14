// Prévia ao vivo dos projetos HyperFrames: o `hyperframes play` serve a composição (com o runtime injetado) num servidor
// local, e a janela mostra só o <hyperframes-player> apontando para ela. Um servidor por vez, o da timeline aberta.
// Quando o Claude (ou você) muda um arquivo da timeline, a janela recebe um aviso e recarrega a prévia.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { carregar } from './settings.mjs';
import { caminhoTimeline, hyperframesBin, lerProjeto } from './workspace.mjs';

// Pastas que mudam sem mexer no vídeo: renders, caches e o histórico do HyperFrames.
const IGNORAR = /^(renders|\.hyperframes|\.previa|node_modules|\.hf-tmp)([\\/]|$)/;

let atual = null; // { id, filho, observador, porta }

function portaLivre() {
  return new Promise((ok, falha) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', falha);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => ok(port));
    });
  });
}

function responde(url) {
  return new Promise((ok) => {
    const req = http.get(url, (r) => {
      r.resume();
      ok(r.statusCode === 200);
    });
    req.on('error', () => ok(false));
    req.setTimeout(2000, () => {
      req.destroy();
      ok(false);
    });
  });
}

function encerrarProcesso(filho) {
  if (!filho || filho.exitCode !== null) return;
  // No Windows o node do CLI pode ter abrido filhos (conversão de vídeo): derruba a árvore toda.
  if (process.platform === 'win32') spawn('taskkill', ['/T', '/F', '/PID', String(filho.pid)], { windowsHide: true });
  else filho.kill();
}

export function fecharPreviaHf() {
  if (!atual) return;
  atual.observador?.close();
  clearTimeout(atual.espera);
  encerrarProcesso(atual.filho);
  atual = null;
}

// Sobe (ou reaproveita) o servidor da timeline e devolve onde o player busca a composição.
export async function abrirPreviaHf(id, aoMudar) {
  const projeto = lerProjeto(id);
  if (projeto.engine === 'remotion') throw new Error('Este projeto é Remotion: a prévia dele é a da timeline.');
  const dir = caminhoTimeline(id);
  if (!fs.existsSync(path.join(dir, 'index.html'))) return { pendente: true };

  const bin = hyperframesBin();
  const player = path.join(path.dirname(path.dirname(bin)), 'dist', 'hyperframes-player.global.js');
  const tamanho = { largura: projeto.largura || 1080, altura: projeto.altura || 1920 };

  // A sessão é registrada antes de qualquer espera: um segundo pedido da mesma timeline (abrir o projeto duas vezes
  // seguidas) aguarda o mesmo servidor em vez de derrubá-lo e subir outro.
  if (atual?.id === id && !atual.falhou && (atual.filho?.exitCode ?? null) === null) {
    const url = await atual.pronta;
    return url ? { url, player, ...tamanho } : { cancelado: true };
  }
  fecharPreviaHf();
  const sessao = { id };
  atual = sessao;
  sessao.pronta = subirServidor(sessao, dir, bin, aoMudar);
  sessao.pronta.catch(() => (sessao.falhou = true));
  // null: outra timeline (ou o mesmo projeto reaberto) tomou o lugar antes de o servidor ficar pronto.
  const url = await sessao.pronta;
  return url ? { url, player, ...tamanho } : { cancelado: true };
}

// Studio do HyperFrames (a timeline de edição dele) para a timeline aberta: um servidor `hyperframes preview` por vez.
let studio = null; // { id, filho, url }

export function fecharStudioHf() {
  if (!studio) return;
  encerrarProcesso(studio.filho);
  studio = null;
}

export async function abrirStudioHf(id) {
  const projeto = lerProjeto(id);
  if (projeto.engine === 'remotion') throw new Error('Este projeto é Remotion: ele usa a timeline do próprio app.');
  const dir = caminhoTimeline(id);
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error('A composição ainda não existe: peça ao Claude para montar o vídeo primeiro.');
  if (studio?.id === id && studio.filho.exitCode === null) return studio.url;
  fecharStudioHf();
  const porta = await portaLivre();
  let log = '';
  const filho = spawn(carregar().nodePath, [hyperframesBin(), 'preview', dir, '--no-open', '--foreground', '--force-new', '--port', String(porta)], {
    cwd: dir,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const guardar = (b) => (log = (log + b.toString()).slice(-4000));
  filho.stdout.on('data', guardar);
  filho.stderr.on('data', guardar);
  const sessao = { id, filho };
  studio = sessao;
  const base = `http://127.0.0.1:${porta}/`;
  const limite = Date.now() + 60000;
  while (!(await responde(base))) {
    if (studio !== sessao) throw new Error('Outra timeline abriu o Studio antes deste.');
    if (filho.exitCode !== null || Date.now() > limite) {
      fecharStudioHf();
      throw new Error('O Studio do HyperFrames não abriu: ' + (log.trim().split('\n').pop() || 'sem resposta'));
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  sessao.url = `${base}#project/${encodeURIComponent(path.basename(dir))}`;
  return sessao.url;
}

async function subirServidor(sessao, dir, bin, aoMudar) {
  const { id } = sessao;
  const porta = await portaLivre();
  if (atual !== sessao) return null;
  let log = '';
  const filho = spawn(carregar().nodePath, [bin, 'play', dir, '--no-open', '--port', String(porta)], {
    cwd: dir,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const guardar = (b) => {
    log = (log + b.toString()).slice(-4000);
  };
  filho.stdout.on('data', guardar);
  filho.stderr.on('data', guardar);
  sessao.filho = filho;
  sessao.porta = porta;

  const url = `http://127.0.0.1:${porta}/composition/index.html`;
  const limite = Date.now() + 45000;
  while (!(await responde(url))) {
    if (atual !== sessao) return null;
    if (filho.exitCode !== null || Date.now() > limite) {
      if (atual === sessao) fecharPreviaHf();
      throw new Error('O player do HyperFrames não abriu: ' + (log.trim().split('\n').pop() || 'sem resposta'));
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  try {
    sessao.observador = fs.watch(dir, { recursive: true }, (_tipo, nome) => {
      if (nome && IGNORAR.test(nome)) return;
      clearTimeout(sessao.espera);
      sessao.espera = setTimeout(() => atual === sessao && aoMudar?.(id), 700);
    });
  } catch {
    // Sem observar a pasta a prévia ainda funciona; só não recarrega sozinha.
  }
  return url;
}
