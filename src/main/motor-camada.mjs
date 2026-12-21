// Motor próprio da camada de textos: em vez do Remotion (que abre um Chrome à parte, tira uma "foto" PNG de cada
// quadro e depois junta tudo), o próprio app desenha a composição em janelas invisíveis (offscreen) com a mesma prévia
// da tela, captura cada quadro cru da janela e manda direto para o ffmpeg, que grava em QuickTime Animation (qtrle,
// sem perda, com transparência e leve quando quase tudo é vazio).
//
// Medido no DRE de 01/12 (1.071 quadros, Ryzen 5 5500): 46 quadros/s contra uns 32 do Remotion, com a imagem igual
// (diferença média 0,04 na escala 0-255). Os quadros repetidos (ver camada-quadros.mjs) nem são desenhados.
//
// Cuidados que o protótipo mostrou:
// - A pintura que a janela entrega pode ser de um quadro anterior (chegou a 25 quadros de atraso com a máquina
//   ocupada). Por isso a janela tem uma linha a mais embaixo da composição: depois que a composição mostra o quadro
//   (marcador data-quadro-atual em TimelineVideo.tsx) e nada está carregando, a página pinta nessa linha a cor que
//   codifica o número do quadro. Só a pintura com o número certo é aceita, e a linha sai antes de ir ao ffmpeg.
// - A janela entrega a cor já multiplicada pelo alfa: o arquivo fica assim e o ffmpeg do export usa
//   overlay=alpha=premultiplied (premultiplicada: true no resultado). O Filmcraft e o Premiere não usam este motor.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BrowserWindow } from 'electron';
import { carregar } from './settings.mjs';
import { caminhoTimeline } from './workspace.mjs';
import { prepararPrevia } from './timeline.mjs';

const url = (p) => 'file:///' + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23');
const ESPERA_QUADRO = 30_000; // ms para um quadro ficar pronto (fontes, imagens dos blocos)

function pagina(previaJs, W, H) {
  return `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:transparent;overflow:hidden">
<div id="r" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px"></div>
<div id="m" style="position:absolute;left:0;top:${H}px;width:16px;height:1px;background:rgb(255,255,255)"></div>
<script src="${url(previaJs)}"></script>
<script>
window.iniciar = (o) => { window.__p = PreviaTimeline.montar(document.getElementById('r'), { ...o, aoQuadro: () => {}, aoTocar: () => {} }); };
const raf = () => new Promise((ok) => requestAnimationFrame(ok));
window.irPara = async (f) => {
  window.__p.ref.current.irPara(f);
  const t0 = performance.now();
  for (;;) {
    await raf();
    const m = document.querySelector('[data-quadro-atual]');
    if (m && Number(m.dataset.quadroAtual) === f && !(window.remotion_delayRenderHandles || []).length) break;
    if (performance.now() - t0 > ${ESPERA_QUADRO}) throw new Error('o quadro ' + f + ' não ficou pronto');
  }
  document.getElementById('m').style.background = 'rgb(' + (f & 255) + ',' + ((f >> 8) & 255) + ',' + ((f >> 16) & 255) + ')';
  return f;
};
</script></body></html>`;
}

async function abrirJanela(arquivoPagina, opcoes, W, H) {
  const w = new BrowserWindow({
    width: W, height: H + 1, useContentSize: true, show: false, transparent: true, frame: false, enableLargerThanScreen: true,
    webPreferences: { offscreen: true, backgroundThrottling: false, webSecurity: false, zoomFactor: 1 },
  });
  w.webContents.setFrameRate(240);
  let alvo = -1;
  let entrega = null;
  w.webContents.on('paint', (_e, _sujo, img) => {
    if (!entrega) return;
    const t = img.getSize();
    if (t.width !== W || t.height !== H + 1) return;
    const b = img.getBitmap();
    const o = H * W * 4; // primeiro pixel da linha extra (BGRA)
    if ((b[o + 2] | (b[o + 1] << 8) | (b[o] << 16)) !== alvo) return;
    const r = entrega;
    entrega = null;
    r(Buffer.from(b.subarray(0, W * H * 4)));
  });
  w.quadro = async (f) => {
    alvo = f;
    const pronto = new Promise((ok) => (entrega = ok));
    const inicio = Date.now();
    // A pintura às vezes não vem sozinha: pede de novo a cada 50 ms. Se em 5 s não chegou a certa (aconteceu uma vez
    // no primeiro quadro de uma janela nova), pede o quadro inteiro de novo, até ESPERA_QUADRO.
    const repetir = setInterval(() => !w.isDestroyed() && w.webContents.invalidate(), 50);
    try {
      for (;;) {
        await w.webContents.executeJavaScript(`window.irPara(${f})`);
        w.webContents.invalidate();
        const r = await Promise.race([pronto, new Promise((ok) => setTimeout(() => ok(null), 5000))]);
        if (r) return r;
        if (Date.now() - inicio > ESPERA_QUADRO) throw new Error(`o quadro ${f} não chegou da janela`);
        if (!w.isDestroyed()) w.webContents.startPainting();
      }
    } finally {
      clearInterval(repetir);
      entrega = null;
    }
  };
  await w.loadFile(arquivoPagina);
  w.setContentSize(W, H + 1);
  await w.webContents.executeJavaScript(`window.iniciar(${JSON.stringify(opcoes)}); true`);
  // Fontes: o primeiro quadro só depois de carregadas.
  await w.webContents.executeJavaScript('window.irPara(0).then(() => document.fonts.ready).then(() => new Promise((ok) => setTimeout(ok, 300)))');
  return w;
}

// Desenha os quadros q0..q1 da timeline t (só os gráficos de uma parte, como em renderizarCamada) e grava em saida
// (.mov, qtrle). indice[f - q0] diz qual quadro desenhado vale para f (quadros com o mesmo índice são iguais).
export async function renderizarCamadaMotor(id, t, { q0, q1, indice, saida, onLinha, sinal }) {
  const W = t.largura;
  const H = t.altura;
  const info = await prepararPrevia(id);
  // Pasta própria por chamada: a camada seguinte começa enquanto o Windows ainda solta os arquivos da anterior.
  const trab = path.join(caminhoTimeline(id), `.motor-${process.pid}-${Date.now().toString(36)}`);
  fs.rmSync(trab, { recursive: true, force: true });
  fs.mkdirSync(trab, { recursive: true });
  const arquivoPagina = path.join(trab, 'motor.html');
  fs.writeFileSync(arquivoPagina, pagina(info.arquivo, W, H));
  const total = q1 - q0 + 1;
  // Medido: 4 janelas já ocupam os 6 núcleos; mais não acelera.
  const n = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 3), Math.ceil(total / 60)));
  const opcoes = { timeline: t, baseAssets: url(info.assets) + '/', proxies: {}, frameInicial: q0 };
  const janelas = [];
  const ffs = [];
  const parar = () => {
    for (const w of janelas) if (!w.isDestroyed()) w.destroy();
    for (const f of ffs) if (f.exitCode == null) f.kill();
  };
  sinal?.addEventListener('abort', parar);
  const ff = carregar().ffmpegPath;
  try {
    for (let k = 0; k < n; k++) janelas.push(await abrirJanela(arquivoPagina, opcoes, W, H));
    const porJanela = Math.ceil(total / n);
    let feitos = 0;
    let desenhados = 0;
    const partes = [];
    await Promise.all(janelas.map(async (w, k) => {
      const de = q0 + k * porJanela;
      const ate = Math.min(q1 + 1, de + porJanela);
      if (de >= ate) return;
      const parte = path.join(trab, `parte-${k}.mov`);
      partes[k] = parte;
      const proc = spawn(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(t.fps), '-i', '-', '-c:v', 'qtrle', '-pix_fmt', 'argb', '-g', '30', parte], { windowsHide: true });
      ffs.push(proc);
      let erroFf = '';
      proc.stderr.on('data', (d) => (erroFf += d));
      const fim = new Promise((ok, falha) => proc.on('close', (c) => (c === 0 ? ok() : falha(new Error(`ffmpeg do motor saiu com ${c}: ${erroFf.slice(-300)}`)))));
      fim.catch(() => {});
      // ffmpeg encerrado no meio (cancelado ao editar de novo, ou erro): escrever nele dava EPIPE sem tratamento, e o
      // Electron mostrava "A JavaScript error occurred in the main process". Agora o erro vira uma falha normal do motor.
      let erroEscrita = null;
      proc.stdin.on('error', (e) => (erroEscrita = e));
      proc.on('error', (e) => (erroEscrita = e));
      const fechado = () => erroEscrita || proc.exitCode != null || proc.killed;
      let ultimo = -1;
      let buf = null;
      for (let f = de; f < ate; f++) {
        if (sinal?.aborted) throw new Error('Render cancelado.');
        const rep = indice[f - q0];
        if (rep !== ultimo || !buf) {
          buf = await w.quadro(f);
          ultimo = rep;
          desenhados++;
        }
        if (sinal?.aborted) throw new Error('Render cancelado.');
        if (fechado()) throw new Error(`o ffmpeg do motor parou: ${String(erroEscrita?.message ?? erroFf.slice(-200))}`);
        if (!proc.stdin.write(buf)) await new Promise((ok) => {
          proc.stdin.once('drain', ok);
          proc.once('close', ok);
        });
        feitos++;
        if (feitos % 120 === 0) onLinha?.(`Motor próprio: ${feitos} de ${total} quadros`);
      }
      proc.stdin.end();
      await fim;
    }));
    // Junta as partes (o vídeo é copiado, sem codificar de novo).
    const lista = path.join(trab, 'partes.txt');
    fs.writeFileSync(lista, partes.filter(Boolean).map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const parcial = saida + '.tmp.mov';
    await new Promise((ok, falha) => {
      const p = spawn(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', parcial], { windowsHide: true });
      let e = '';
      p.stderr.on('data', (d) => (e += d));
      p.on('close', (c) => (c === 0 ? ok() : falha(new Error(`juntar as partes do motor: ${e.slice(-300)}`))));
    });
    fs.renameSync(parcial, saida);
    onLinha?.(`Motor próprio: ${desenhados} de ${total} quadros desenhados; os outros eram repetidos.`);
    return { desenhados, total };
  } finally {
    sinal?.removeEventListener('abort', parar);
    parar();
    fs.rmSync(trab, { recursive: true, force: true });
  }
}
