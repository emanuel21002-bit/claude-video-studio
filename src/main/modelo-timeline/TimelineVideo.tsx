import React, { createContext, useContext, useLayoutEffect, useMemo } from 'react';
import {
  AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, staticFile, interpolate, spring, useCurrentFrame, useVideoConfig, delayRender, continueRender, getRemotionEnvironment,
} from 'remotion';
import { loadFont as anton } from '@remotion/google-fonts/Anton';
import { loadFont as bebas } from '@remotion/google-fonts/BebasNeue';
import { loadFont as calSans } from '@remotion/google-fonts/CalSans';
import { loadFont as inter } from '@remotion/google-fonts/Inter';
import { loadFont as montserrat } from '@remotion/google-fonts/Montserrat';
import { loadFont as oswald } from '@remotion/google-fonts/Oswald';
import { loadFont as playfair } from '@remotion/google-fonts/PlayfairDisplay';
import { loadFont as poppins } from '@remotion/google-fonts/Poppins';
import { loadFont as redHatDisplay } from '@remotion/google-fonts/RedHatDisplay';
import { loadFont as redHatText } from '@remotion/google-fonts/RedHatText';
import { loadFont as roboto } from '@remotion/google-fonts/Roboto';
import { blocos } from './blocos';
import { ImagemComLut, VideoComLut, type PedidoLut } from './lut';

// Desenha o vídeo a partir de timeline.json. O mesmo componente roda no render e na prévia ao vivo do app.
// Este arquivo é mantido pelo app: efeitos novos vão em blocos.tsx.

const FONTES: Record<string, () => { fontFamily: string }> = {
  Anton: () => anton('normal', { subsets: ['latin', 'latin-ext'] }),
  'Bebas Neue': () => bebas('normal', { subsets: ['latin', 'latin-ext'] }),
  // Só existe num peso: o desenho é o SemiBold do Cal Sans.
  'Cal Sans': () => calSans('normal', { subsets: ['latin', 'latin-ext'] }),
  Inter: () => inter('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '600', '800'] }),
  Montserrat: () => montserrat('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '600', '800'] }),
  Oswald: () => oswald('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '600', '700'] }),
  'Playfair Display': () => playfair('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '700'] }),
  Poppins: () => poppins('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '600', '800'] }),
  'Red Hat Display': () => redHatDisplay('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '700', '900'] }),
  'Red Hat Text': () => redHatText('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '500', '700'] }),
  Roboto: () => roboto('normal', { subsets: ['latin', 'latin-ext'], weights: ['400', '500', '700'] }),
};

// Fontes de um peso só: o peso do estilo é ignorado, senão o navegador engrossa a letra por conta própria.
const PESO_UNICO: Record<string, number> = { 'Cal Sans': 400 };

const carregadas = new Map<string, string>();
function familia(nome = 'Montserrat'): string {
  if (!FONTES[nome]) return nome;
  if (!carregadas.has(nome)) carregadas.set(nome, FONTES[nome]().fontFamily);
  return carregadas.get(nome)!;
}

export const semDesativados = (t: any) =>
  t?.trilhas?.some((tr: any) => tr.itens?.some((i: any) => i.desativado))
    ? { ...t, trilhas: t.trilhas.map((tr: any) => ({ ...tr, itens: tr.itens.filter((i: any) => !i.desativado) })) }
    : t;

export const duracaoTimeline = (t: any): number =>
  Math.max(1, ...t.trilhas.flatMap((tr: any) => tr.itens.map((i: any) => i.inicio + i.duracao)));

// ---------- música sob a voz ----------
// Mesma conta de abaixar-nucleo.mjs (export rápido): um áudio com "abaixar" (0 a 1) desce para esse volume enquanto
// algum outro som longo (narração, fala do vídeo) toca, com rampa para descer e subir.
const VOZ_MINIMA = 1.5;
const JUNTAR = 0.5;
const RAMPA = 0.3;

export function intervalosDeVoz(t: any): number[][] {
  const brutos: number[][] = [];
  for (const tr of t?.trilhas ?? []) {
    const audio = tr.tipo === 'audio';
    if (audio ? tr.muda : tr.oculta) continue;
    for (const i of tr.itens ?? []) {
      if (i.desativado || i.abaixar != null || !(i.duracao >= VOZ_MINIMA)) continue;
      const vol = i.tipo === 'audio' ? i.volume ?? 1 : i.tipo === 'video' ? i.volume ?? 0 : 0;
      if (vol > 0.05) brutos.push([i.inicio, i.inicio + i.duracao]);
    }
  }
  brutos.sort((a, b) => a[0] - b[0]);
  const juntos: number[][] = [];
  for (const [a, b] of brutos) {
    const ultimo = juntos[juntos.length - 1];
    if (ultimo && a - ultimo[1] < JUNTAR) ultimo[1] = Math.max(ultimo[1], b);
    else juntos.push([a, b]);
  }
  return juntos;
}

const prender = (x: number) => Math.max(0, Math.min(1, x));
function ganhoAbaixado(vozes: number[][], T: number, nivel: number) {
  let w = 0;
  for (const [a, b] of vozes) {
    if (a - RAMPA > T) break;
    w = Math.max(w, prender((T - (a - RAMPA)) / RAMPA) * prender((b + RAMPA - T) / RAMPA));
  }
  return 1 - (1 - nivel) * w;
}

const VozesCtx = createContext<number[][]>([]);

// ---------- keyframes ----------
// { t (segundos desde o início do item), v, curva: linear|hold|bezier|easeIn|easeOut }.
// A curva vale para o trecho que sai do keyframe, como no Filmcraft.

function bezierY(x1: number, y1: number, x2: number, y2: number, x: number) {
  let lo = 0;
  let hi = 1;
  let s = x;
  for (let n = 0; n < 40; n++) {
    s = (lo + hi) / 2;
    const bx = 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
    if (bx < x) lo = s;
    else hi = s;
  }
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}

function facilitar(a: any, b: any, u: number) {
  const sai = a.curva === 'bezier' || a.curva === 'easeOut';
  const chega = b.curva === 'bezier' || b.curva === 'easeIn' || a.curva === 'bezier';
  if (!sai && !chega) return u;
  return bezierY(1 / 3, sai ? 0 : 1 / 3, 2 / 3, chega ? 1 : 2 / 3, u);
}

// Chamado em todo quadro, para cada parâmetro animado: só copia e ordena quando os keyframes não estão em ordem.
const emOrdem = (k: any[]) => (k.every((x, n) => !n || k[n - 1].t <= x.t) ? k : [...k].sort((a, b) => a.t - b.t));

export function valorEm(kfs: any[], t: number) {
  const k = emOrdem(kfs);
  if (t <= k[0].t) return k[0].v;
  if (t >= k[k.length - 1].t) return k[k.length - 1].v;
  const i = k.findIndex((x) => x.t > t);
  const a = k[i - 1];
  const b = k[i];
  if (a.curva === 'hold') return a.v;
  return a.v + (b.v - a.v) * facilitar(a, b, (t - a.t) / (b.t - a.t));
}

function parametro(item: any, caminho: string, t: number, padrao: number): number {
  const kfs = item.keyframes?.[caminho];
  if (kfs?.length) return valorEm(kfs, t);
  return caminho.split('.').reduce((o: any, k) => o?.[k], item) ?? padrao;
}

// ---------- efeitos ----------

// Curva de tons do Lumetri (destaques, sombras, brancos, pretos), em 17 pontos para o feComponentTransfer.
function curvaDeTons(destaques: number, sombras: number, brancos: number, pretos: number) {
  const pts: string[] = [];
  for (let k = 0; k <= 16; k++) {
    const x = k / 16;
    let y = x;
    y += (sombras / 100) * 0.35 * x * (1 - x) * (1 - x) * 2.2;
    y += (destaques / 100) * 0.35 * x * x * (1 - x) * 2.2;
    y += (pretos / 100) * 0.12 * Math.pow(1 - x, 3);
    y += (brancos / 100) * 0.12 * Math.pow(x, 3);
    pts.push(Math.max(0, Math.min(1, y)).toFixed(4));
  }
  return pts.join(' ');
}

// LUTs pedidas por um item: a dele (efeitos.cor.lut) e as das camadas de ajuste ativas acima dele.
function lutsDe(item: any, ajustes: any[], tAbs: number, url: (a: string) => string): PedidoLut[] {
  const lista: PedidoLut[] = [];
  const de = (alvo: any) => {
    const c = alvo.efeitos?.cor;
    if (c?.lut) lista.push({ url: url(c.lut), intensidade: c.lutIntensidade ?? 100 });
  };
  de(item);
  for (const aj of ajustes) if (tAbs >= aj.inicio && tAbs < aj.inicio + aj.duracao) de(aj);
  return lista;
}

function filtroCss(item: any, e: any, t: number, idCor: string, temCor: boolean) {
  const f: string[] = [];
  const n = (c: string, p: number) => parametro(item, 'efeitos.' + c, t, p);
  if (e.cor) {
    f.push(`brightness(${Math.pow(2, n('cor.exposicao', 0))})`);
    f.push(`contrast(${Math.max(0, 1 + n('cor.contraste', 0) / 100)})`);
    f.push(`saturate(${n('cor.saturacao', 100) / 100})`);
    if (temCor) f.push(`url(#${idCor})`);
  }
  if (e.pb) f.push('grayscale(1)');
  if (e.inverter) f.push('invert(1)');
  // No Filmcraft o sigma é metade do valor de Blurriness.
  if (e.desfoque) f.push(`blur(${n('desfoque.raio', 0) * 0.5}px)`);
  return f.join(' ') || undefined;
}

// soCor: a camada de ajuste passando seus efeitos para quem está embaixo (cor, desfoque, P&B, inverter);
// a vinheta dela é desenhada uma vez só, na própria camada.
function Efeitos({ item, t, children, soCor = false, sufixo = '' }: { item: any; t: number; children: React.ReactNode; soCor?: boolean; sufixo?: string }) {
  const e0 = item.efeitos ?? {};
  if (!item.efeitos) return <>{children}</>;
  const e = soCor ? { cor: e0.cor, desfoque: e0.desfoque, pb: e0.pb, inverter: e0.inverter } : e0;
  const idCor = `cor-${String(item.id).replace(/[^\w-]/g, '')}${sufixo}`;
  const n = (c: string, p: number) => parametro(item, 'efeitos.' + c, t, p);
  const temp = e.cor ? n('cor.temperatura', 0) / 100 : 0;
  const matiz = e.cor ? n('cor.matiz', 0) / 100 : 0;
  const tons = e.cor ? [n('cor.destaques', 0), n('cor.sombras', 0), n('cor.brancos', 0), n('cor.pretos', 0)] : [0, 0, 0, 0];
  const temTons = tons.some((x) => x);
  const vib = e.cor ? n('cor.vibracao', 0) / 100 : 0;
  const temCor = !!(temp || matiz || temTons || vib);
  const corte = e.corte
    ? `inset(${n('corte.cima', 0)}% ${n('corte.direita', 0)}% ${n('corte.baixo', 0)}% ${n('corte.esquerda', 0)}%)`
    : undefined;
  const espelho = [e.espelhoH ? 'scaleX(-1)' : '', e.espelhoV ? 'scaleY(-1)' : ''].join(' ').trim() || undefined;
  const vinheta = e.vinheta ? n('vinheta.quantidade', -50) : 0;
  return (
    <AbsoluteFill style={{ clipPath: corte, transform: espelho, filter: filtroCss(item, e, t, idCor, temCor), alignItems: 'center', justifyContent: 'center' }}>
      {temCor ? (
        <svg style={{ position: 'absolute', width: 0, height: 0 }}>
          <filter id={idCor} colorInterpolationFilters="sRGB">
            {temTons ? (
              <feComponentTransfer>
                <feFuncR type="table" tableValues={curvaDeTons(tons[0], tons[1], tons[2], tons[3])} />
                <feFuncG type="table" tableValues={curvaDeTons(tons[0], tons[1], tons[2], tons[3])} />
                <feFuncB type="table" tableValues={curvaDeTons(tons[0], tons[1], tons[2], tons[3])} />
              </feComponentTransfer>
            ) : null}
            <feColorMatrix type="matrix" values={`${1 + temp * 0.25} 0 0 0 0 0 ${1 - matiz * 0.2} 0 0 0 0 0 ${1 - temp * 0.25} 0 0 0 0 0 1 0`} />
            {vib ? <feColorMatrix type="saturate" values={String(Math.max(0, 1 + vib * 0.6))} /> : null}
          </filter>
        </svg>
      ) : null}
      {children}
      {vinheta ? (
        <AbsoluteFill style={{ background: `radial-gradient(ellipse at center, transparent 45%, ${vinheta < 0 ? 'rgba(0,0,0,' : 'rgba(255,255,255,'}${Math.abs(vinheta) / 100}) 100%)` }} />
      ) : null}
    </AbsoluteFill>
  );
}

// ---------- transições ----------
// trilha.transicoes: [{ id, tipo, duracao, alinhamento: centro|inicio|fim, de, para, direcao }].
// O tipo é o id do Filmcraft; os que a prévia não sabe desenhar viram dissolve aqui e seguem intactos lá.

function folgas(tr: any) {
  const d = tr.duracao;
  if (tr.alinhamento === 'inicio') return { antes: 0, depois: d };
  if (tr.alinhamento === 'fim') return { antes: d, depois: 0 };
  return { antes: d / 2, depois: d / 2 };
}

function planoTransicoes(trilha: any) {
  const plano = new Map<string, any>();
  const de = (id: string) => {
    if (!plano.has(id)) plano.set(id, { adiantar: 0, estender: 0 });
    return plano.get(id);
  };
  for (const tr of trilha.transicoes ?? []) {
    const a = trilha.itens.find((i: any) => i.id === tr.de);
    const b = trilha.itens.find((i: any) => i.id === tr.para);
    if (!a && !b) continue;
    const { antes, depois } = folgas(tr);
    const corte = b ? b.inicio : a.inicio + a.duracao;
    if (a) {
      const p = de(a.id);
      if (b) p.estender = depois;
      p.saindo = { tr, ini: corte - antes, fim: corte + depois, comPar: !!b };
    }
    if (b) {
      const p = de(b.id);
      const vel = b.velocidade ?? 1;
      // Sem sobra de arquivo antes do corte, a transição começa quando o clipe começa.
      p.adiantar = b.tipo === 'video' ? Math.min(antes, (b.corteInicio ?? 0) / vel) : antes;
      p.entrando = { tr, ini: corte - antes, fim: corte + depois, comPar: !!a };
    }
  }
  return plano;
}

// O último item desenhado fica por cima: quem entra precisa vir depois de quem sai.
function ordemDesenho(trilha: any) {
  const itens = [...trilha.itens];
  for (const tr of trilha.transicoes ?? []) {
    const ia = itens.findIndex((i) => i.id === tr.de);
    const ib = itens.findIndex((i) => i.id === tr.para);
    if (ia >= 0 && ib >= 0 && ib < ia) [itens[ia], itens[ib]] = [itens[ib], itens[ia]];
  }
  return itens;
}

const CORTINAS: Record<string, string> = { dip_to_black: '#000000', dip_to_white: '#ffffff', flash: '#ffffff' };
const DIRECOES: Record<string, [number, number]> = { esq: [-1, 0], dir: [1, 0], cima: [0, -1], baixo: [0, 1] };

function estiloTransicao(tr: any, papel: 'sai' | 'entra', p: number, comPar: boolean): { estilo: React.CSSProperties; cortina?: { cor: string; opacidade: number } } {
  const tipo = tr.tipo;
  const cortina = tr.cor ?? CORTINAS[tipo];
  if (cortina || tipo === 'dip_to_color') {
    const cor = cortina ?? '#000000';
    if (papel === 'sai') return { estilo: { opacity: !comPar || p < 0.5 ? 1 : 0 }, cortina: { cor, opacidade: Math.min(1, p * 2) } };
    return { estilo: { opacity: !comPar || p >= 0.5 ? 1 : 0 }, cortina: { cor, opacidade: Math.min(1, (1 - p) * 2) } };
  }
  const [dx, dy] = DIRECOES[tr.direcao ?? 'esq'] ?? DIRECOES.esq;
  const mover = (q: number) => `translate(${dx * q * 100}%, ${dy * q * 100}%)`;
  if (tipo === 'push' || tipo === 'whip') {
    const blur = tipo === 'whip' ? `blur(${Math.sin(p * Math.PI) * 30}px)` : undefined;
    return { estilo: { transform: papel === 'sai' ? mover(p) : mover(p - 1), filter: blur } };
  }
  if (tipo === 'slide') return { estilo: papel === 'entra' ? { transform: mover(p - 1) } : {} };
  if (tipo === 'linear_wipe' || tipo === 'wipe' || tipo === 'soft_wipe') {
    const r = (1 - p) * 100;
    const lados: Record<string, string> = { dir: `inset(0 ${r}% 0 0)`, esq: `inset(0 0 0 ${r}%)`, baixo: `inset(0 0 ${r}% 0)`, cima: `inset(${r}% 0 0 0)` };
    return { estilo: papel === 'entra' ? { clipPath: lados[tr.direcao ?? 'dir'] ?? lados.dir } : {} };
  }
  // Transições só do app (como as do CapCut); no Filmcraft vão como a mais parecida dele.
  const pico = Math.sin(p * Math.PI);
  const suave = p * p * (3 - 2 * p);
  if (tipo === 'app_girar') {
    if (papel === 'sai') return { estilo: { transform: `rotate(${suave * 180}deg) scale(${1 + suave})`, opacity: comPar ? 1 : 1 - p } };
    return { estilo: { transform: `rotate(${(suave - 1) * 180}deg) scale(${0.4 + 0.6 * suave})`, opacity: suave } };
  }
  if (tipo === 'app_zoom_in') {
    if (papel === 'sai') return { estilo: { transform: `scale(${1 + suave * 1.5})`, opacity: 1 - suave } };
    return { estilo: { transform: `scale(${0.5 + 0.5 * suave})`, opacity: suave } };
  }
  if (tipo === 'app_zoom_out') {
    if (papel === 'sai') return { estilo: { transform: `scale(${1 - 0.5 * suave})`, opacity: 1 - suave } };
    return { estilo: { transform: `scale(${1.6 - 0.6 * suave})`, opacity: suave } };
  }
  if (tipo === 'app_desfoque') {
    if (papel === 'sai') return { estilo: { filter: `blur(${p * 30}px)` } };
    return { estilo: { filter: `blur(${(1 - p) * 30}px)`, opacity: p } };
  }
  if (tipo === 'app_luz') {
    const brilho = `brightness(${1 + pico * 2.5}) saturate(${1 - pico * 0.4})`;
    if (papel === 'sai') return { estilo: { filter: brilho } };
    return { estilo: { filter: brilho, opacity: p } };
  }
  if (tipo === 'app_glitch') {
    const salto = pico * 6;
    const t = `translate(${Math.sin(p * 71) * salto}%, ${Math.cos(p * 53) * salto * 0.4}%)`;
    const f = `hue-rotate(${pico * 160}deg) saturate(${1 + pico * 2}) contrast(${1 + pico * 0.6})`;
    if (papel === 'sai') return { estilo: { transform: t, filter: f } };
    return { estilo: { transform: t, filter: f, opacity: p >= 0.5 ? 1 : 0 } };
  }
  if (tipo === 'app_tremer') {
    const t = `translate(${Math.sin(p * 47) * pico * 4}%, ${Math.cos(p * 39) * pico * 3}%) rotate(${Math.sin(p * 31) * pico * 3}deg)`;
    if (papel === 'sai') return { estilo: { transform: t } };
    return { estilo: { transform: t, opacity: p } };
  }
  if (tipo === 'app_abrir') return { estilo: papel === 'entra' ? { clipPath: `inset(0 ${(1 - suave) * 50}% 0 ${(1 - suave) * 50}%)` } : {} };
  if (tipo === 'app_losango') {
    const r = suave * 100;
    return { estilo: papel === 'entra' ? { clipPath: `polygon(50% ${50 - r}%, ${50 + r}% 50%, 50% ${50 + r}%, ${50 - r}% 50%)` } : {} };
  }
  if (tipo === 'app_persiana') {
    const faixas = 8;
    const partes = Array.from({ length: faixas }, (_, k) => {
      const a = (k / faixas) * 100;
      const b = a + (suave * 100) / faixas;
      return `0% ${a}%, 100% ${a}%, 100% ${b}%, 0% ${b}%, 0% ${a}%`;
    });
    return { estilo: papel === 'entra' ? { clipPath: `polygon(evenodd, ${partes.join(', ')})` } : {} };
  }
  if (tipo === 'iris_round') return { estilo: papel === 'entra' ? { clipPath: `circle(${p * 75}% at 50% 50%)` } : {} };
  if (tipo === 'cross_zoom' || tipo === 'zoom_blur') {
    const blur = `blur(${Math.sin(p * Math.PI) * 18}px)`;
    if (papel === 'sai') return { estilo: { transform: `scale(${1 + p})`, filter: blur } };
    return { estilo: { transform: `scale(${2 - p})`, filter: blur, opacity: p } };
  }
  // Dissolve e qualquer tipo que só existe no Filmcraft.
  if (papel === 'entra') return { estilo: { opacity: p } };
  return { estilo: comPar ? {} : { opacity: 1 - p } };
}

function Transicao({ plano, inicio, fps, children }: { plano: any; inicio: number; fps: number; children: React.ReactNode }) {
  const frame = useCurrentFrame();
  if (!plano?.saindo && !plano?.entrando) return <>{children}</>;
  const agora = inicio + frame / fps;
  const f = agora < (plano.entrando?.fim ?? -Infinity) ? plano.entrando : plano.saindo;
  // Mesma árvore dentro e fora da transição: trocar o invólucro remontava o vídeo e a prévia piscava preto.
  if (!f || agora < f.ini || agora > f.fim) return <AbsoluteFill>{children}</AbsoluteFill>;
  const p = Math.max(0, Math.min(1, (agora - f.ini) / Math.max(1 / fps, f.fim - f.ini)));
  const { estilo, cortina } = estiloTransicao(f.tr, f === plano.entrando ? 'entra' : 'sai', p, f.comPar);
  return (
    <AbsoluteFill style={estilo}>
      {children}
      {cortina ? <AbsoluteFill style={{ background: cortina.cor, opacity: cortina.opacidade }} /> : null}
    </AbsoluteFill>
  );
}

// Entrada e saída: valores de opacidade e transform para o quadro atual.
function animacao(item: any, frame: number, fps: number, total: number) {
  let opacidade = 1;
  let dx = 0;
  let dy = 0;
  let escala = 1;
  const aplicar = (a: any, p: number) => {
    const longe = 200;
    if (a.tipo === 'fade') opacidade *= p;
    if (a.tipo === 'slide-cima') { dy += (1 - p) * longe; opacidade *= p; }
    if (a.tipo === 'slide-baixo') { dy -= (1 - p) * longe; opacidade *= p; }
    if (a.tipo === 'slide-esq') { dx += (1 - p) * longe; opacidade *= p; }
    if (a.tipo === 'slide-dir') { dx -= (1 - p) * longe; opacidade *= p; }
    if (a.tipo === 'zoom') { escala *= interpolate(p, [0, 1], [1.25, 1]); opacidade *= p; }
    if (a.tipo === 'pop') { escala *= p; }
  };
  if (item.entrada?.tipo) {
    const d = Math.max(1, Math.round((item.entrada.duracao ?? 0.3) * fps));
    const p = item.entrada.tipo === 'pop'
      ? spring({ frame, fps, durationInFrames: d, config: { damping: 11, stiffness: 180 } })
      : interpolate(frame, [0, d], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    aplicar(item.entrada, p);
  }
  if (item.saida?.tipo) {
    const d = Math.max(1, Math.round((item.saida.duracao ?? 0.3) * fps));
    aplicar(item.saida, interpolate(frame, [total - d, total], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));
  }
  return { opacidade, dx, dy, escala };
}

function Caixa({ item, durFrames, atraso = 0, ajustes = [], children }: { item: any; durFrames: number; atraso?: number; ajustes?: any[]; children: React.ReactNode }) {
  const { fps } = useVideoConfig();
  // Quem entra por transição começa antes do seu início: tempos e animações continuam contando dele.
  const frame = useCurrentFrame() - Math.round(atraso * fps);
  const t = frame / fps;
  const a = animacao(item, frame, fps, durFrames);
  const zoom = item.zoom
    ? interpolate(frame, [0, durFrames], [item.zoom.de ?? 1, item.zoom.para ?? 1], { extrapolateRight: 'clamp' })
    : 1;
  const rotacao = parametro(item, 'rotacao', t, 0);
  const transform = [
    `translate(${parametro(item, 'x', t, 0) + a.dx}px, ${parametro(item, 'y', t, 0) + a.dy}px)`,
    `scale(${parametro(item, 'escala', t, 1) * zoom * a.escala})`,
    rotacao ? `rotate(${rotacao}deg)` : '',
  ].join(' ');
  return (
    <AbsoluteFill data-item={item.id} style={{ opacity: parametro(item, 'opacidade', t, 1) * a.opacidade, transform, alignItems: 'center', justifyContent: 'center' }}>
      <Efeitos item={item} t={t}>
        {ajustes.reduce((dentro: React.ReactNode, aj: any) => {
          const tAj = item.inicio + t - aj.inicio;
          if (tAj < 0 || tAj >= aj.duracao) return dentro;
          return (
            <Efeitos item={aj} t={tAj} soCor sufixo={`-${String(item.id).replace(/[^\w-]/g, '')}`}>
              {dentro}
            </Efeitos>
          );
        }, children)}
      </Efeitos>
    </AbsoluteFill>
  );
}

function estiloTexto(e: any = {}): React.CSSProperties {
  return {
    fontFamily: familia(e.fonte),
    fontSize: e.tamanho ?? 64,
    fontWeight: PESO_UNICO[e.fonte] ?? e.peso ?? 800,
    color: e.cor ?? '#ffffff',
    textAlign: e.alinhamento ?? 'center',
    textTransform: e.maiusculas ? 'uppercase' : 'none',
    lineHeight: e.entrelinha ?? 1.15,
    WebkitTextStroke: e.contorno ? `${e.contornoLargura ?? 4}px ${e.contorno}` : undefined,
    paintOrder: 'stroke fill',
    textShadow: e.sombra ?? undefined,
    background: e.fundo ?? undefined,
    padding: e.fundo ? '0.15em 0.4em' : undefined,
    borderRadius: e.fundo ? '0.2em' : undefined,
    whiteSpace: 'pre-wrap',
  };
}

// Quebra as palavras em linhas de até `max` caracteres (sem cortar palavra). Sem limite, uma linha só e o navegador quebra.
export function linhasDaLegenda<T extends { texto: string }>(palavras: T[], max?: number): T[][] {
  if (!max) return [palavras];
  const linhas: T[][] = [];
  let atual: T[] = [];
  let tam = 0;
  for (const p of palavras) {
    const extra = (atual.length ? 1 : 0) + p.texto.length;
    if (atual.length && tam + extra > max) {
      linhas.push(atual);
      atual = [];
      tam = 0;
    }
    tam += (atual.length ? 1 : 0) + p.texto.length;
    atual.push(p);
  }
  if (atual.length) linhas.push(atual);
  return linhas;
}

// Destaque da palavra falada: cor (padrão), fundo colorido atrás dela ou cor + aumentar.
function estiloDestaque(e: any, ativa: boolean): React.CSSProperties | undefined {
  if (!ativa || !e.corDestaque) return undefined;
  if (e.destaque === 'fundo') return { background: e.corDestaque, borderRadius: '0.18em', padding: '0 0.12em', margin: '0 -0.12em', WebkitTextStroke: '0px transparent' };
  if (e.destaque === 'escala') return { color: e.corDestaque, display: 'inline-block', transform: 'scale(1.15)' };
  return { color: e.corDestaque };
}

function Legenda({ item }: { item: any }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const t = frame / fps;
  const e = item.estilo ?? {};
  // Texto digitado sem tempos nem limite: como foi escrito, com as quebras de linha manuais.
  if (!item.palavras?.length && !e.caracteresPorLinha) return <div style={{ ...estiloTexto(e), maxWidth: width * 0.86 }}>{item.texto}</div>;
  const palavras: any[] = item.palavras?.length
    ? item.palavras
    : String(item.texto ?? '').split(/\s+/).filter(Boolean).map((texto: string) => ({ texto }));
  const linhas = linhasDaLegenda(palavras, e.caracteresPorLinha);
  return (
    <div style={{ ...estiloTexto(e), maxWidth: width * 0.86 }}>
      {linhas.map((linha, l) => (
        <div key={l}>
          {linha.map((p, i) => {
            // Tempos das palavras são relativos ao início da legenda.
            const ativa = p.inicio != null && t >= p.inicio && t < p.fim;
            return (
              <React.Fragment key={i}>
                <span style={estiloDestaque(e, ativa)}>{p.texto}</span>
                {i < linha.length - 1 ? ' ' : ''}
              </React.Fragment>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// Camada de ajuste: os efeitos valem para tudo o que está nas faixas de baixo (ver Caixa); aqui só a vinheta.
function CamadaAjuste({ item }: { item: any }) {
  const { fps } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  if (!item.efeitos?.vinheta) return null;
  const v = parametro(item, 'efeitos.vinheta.quantidade', t, -50);
  if (!v) return null;
  return <AbsoluteFill style={{ opacity: parametro(item, 'opacidade', t, 1), background: `radial-gradient(ellipse at center, transparent 45%, ${v < 0 ? 'rgba(0,0,0,' : 'rgba(255,255,255,'}${Math.abs(v) / 100}) 100%)` }} />;
}

function Item({ item, fps, url, volumeTrilha, proxies, atraso = 0, ajustes = [] }: { item: any; fps: number; url: (a: string) => string; volumeTrilha: number; proxies?: Record<string, string | null>; atraso?: number; ajustes?: any[] }) {
  const quadro = useCurrentFrame();
  const vozes = useContext(VozesCtx);
  if (item.tipo === 'ajuste') return <CamadaAjuste item={item} />;
  const tAbs = item.inicio - atraso + quadro / fps;
  const luts = item.tipo === 'video' || item.tipo === 'imagem' ? lutsDe(item, ajustes, tAbs, url) : [];
  const durFrames = Math.max(1, Math.round(item.duracao * fps));
  const velocidade = item.velocidade ?? 1;
  const trim = Math.max(0, Math.round(((item.corteInicio ?? 0) - atraso * velocidade) * fps));
  if (item.tipo === 'audio') {
    const volume = (f: number) => {
      const fi = (item.fadeIn ?? 0) * fps;
      const fo = (item.fadeOut ?? 0) * fps;
      const entrada = fi > 0 ? Math.min(1, f / fi) : 1;
      const saida = fo > 0 ? Math.min(1, (durFrames - f) / fo) : 1;
      const abaixar = item.abaixar != null ? ganhoAbaixado(vozes, item.inicio + f / fps, item.abaixar) : 1;
      return Math.max(0, parametro(item, 'volume', f / fps, item.volume ?? 1) * volumeTrilha * entrada * saida * abaixar);
    };
    return <Audio src={url(item.arquivo)} trimBefore={trim} volume={volume} playbackRate={velocidade} />;
  }
  if (item.tipo === 'video') {
    // Só na prévia: arquivo que o player não toca e cuja cópia leve ainda não ficou pronta.
    if (proxies?.[item.arquivo] === null) {
      return (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', background: '#1f2027', color: '#9a9cab', fontFamily: 'sans-serif', fontSize: 40 }}>
          Preparando prévia…
        </AbsoluteFill>
      );
    }
    const estilo: React.CSSProperties = { width: '100%', height: '100%', objectFit: item.ajuste ?? 'cover' };
    return (
      <Caixa item={item} durFrames={durFrames} atraso={atraso} ajustes={ajustes}>
        {luts.length ? (
          <VideoComLut luts={luts} src={proxies?.[item.arquivo] ?? url(item.arquivo)} trimBefore={trim} playbackRate={velocidade} volume={(f: number) => parametro(item, 'volume', f / fps, item.volume ?? 0) * volumeTrilha} muted={!(item.volume ?? 0) && !item.keyframes?.volume?.length || !volumeTrilha} style={estilo} />
        ) : (
          <OffthreadVideo src={proxies?.[item.arquivo] ?? url(item.arquivo)} trimBefore={trim} playbackRate={velocidade} volume={(f: number) => parametro(item, 'volume', f / fps, item.volume ?? 0) * volumeTrilha} muted={!(item.volume ?? 0) && !item.keyframes?.volume?.length || !volumeTrilha} style={estilo} />
        )}
      </Caixa>
    );
  }
  if (item.tipo === 'imagem') {
    const ajuste = item.ajuste ?? 'contain';
    const estilo: React.CSSProperties = item.largura
      ? { width: item.largura }
      : { width: '100%', height: '100%', objectFit: ajuste };
    return (
      <Caixa item={item} durFrames={durFrames} atraso={atraso} ajustes={ajustes}>
        {luts.length ? <ImagemComLut luts={luts} src={url(item.arquivo)} style={estilo} /> : <Img src={url(item.arquivo)} style={estilo} />}
      </Caixa>
    );
  }
  if (item.tipo === 'texto') {
    return (
      <Caixa item={item} durFrames={durFrames} ajustes={ajustes}>
        <div style={estiloTexto(item.estilo)}>{item.texto}</div>
      </Caixa>
    );
  }
  if (item.tipo === 'legenda') {
    return (
      <Caixa item={item} durFrames={durFrames} ajustes={ajustes}>
        <Legenda item={item} />
      </Caixa>
    );
  }
  if (item.tipo === 'aninhada') {
    return (
      <Caixa item={item} durFrames={durFrames} atraso={atraso} ajustes={ajustes}>
        <Aninhada item={item} fps={fps} url={url} proxies={proxies} volumeFora={volumeTrilha} />
      </Caixa>
    );
  }
  if (item.tipo === 'bloco') {
    const Bloco = blocos[item.componente];
    if (!Bloco) return null;
    return (
      <Caixa item={item} durFrames={durFrames} ajustes={ajustes}>
        {/* props novas remontam e tentam de novo; código novo já remonta o player */}
        <ProtecaoBloco key={JSON.stringify(item.props ?? {})} nome={item.componente}>
          <Bloco {...(item.props ?? {})} duracaoFrames={durFrames} />
        </ProtecaoBloco>
      </Caixa>
    );
  }
  return null;
}

// Bloco escrito pela IA que dá erro: na prévia, vira um aviso no lugar dele em vez de derrubar o player inteiro.
// No render o erro segue adiante, para o vídeo não sair sem o bloco sem ninguém perceber.
class ProtecaoBloco extends React.Component<{ nome: string; children: React.ReactNode }, { erro: string | null }> {
  state = { erro: null as string | null };
  static getDerivedStateFromError(e: any) {
    if (getRemotionEnvironment().isRendering) throw e;
    return { erro: String(e?.message ?? e).split('\n')[0] };
  }
  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div style={{ position: 'absolute', left: 16, top: 16, maxWidth: '80%', padding: '10px 14px', borderRadius: 8, background: 'rgba(160,20,20,0.85)', color: '#fff', font: '600 26px/1.3 sans-serif' }}>
        Bloco "{this.props.nome}" com erro: {this.state.erro}
        <div style={{ fontWeight: 400, fontSize: 22, opacity: 0.85 }}>Peça ao Claude para corrigir ou remova o bloco.</div>
      </div>
    );
  }
}

type PropsTrilha = { trilha: any; fps: number; url: (a: string) => string; proxies?: Record<string, string | null>; ajustes?: any[] };

// Só na prévia: cada Sequence é refeita a cada quadro, mesmo fora da tela. Com janela, entram só os itens por perto.
// A janela anda em blocos, para não refazer a lista a cada quadro; a folga cobre o tempo de preparar o próximo vídeo.
const SEGUNDOS_JANELA = 4;
const FOLGA_JANELA = 2;

const TrilhaNaJanela: React.FC<PropsTrilha> = (props) => {
  const { trilha, fps } = props;
  const bloco = Math.floor(useCurrentFrame() / fps / SEGUNDOS_JANELA);
  const plano = useMemo(() => planoTransicoes(trilha), [trilha]);
  const itens = useMemo(() => {
    const de = bloco * SEGUNDOS_JANELA - FOLGA_JANELA;
    const ate = (bloco + 1) * SEGUNDOS_JANELA + FOLGA_JANELA;
    return ordemDesenho(trilha).filter((i: any) => {
      const pl = plano.get(i.id);
      return i.inicio + i.duracao + (pl?.estender ?? 0) >= de && i.inicio - (pl?.adiantar ?? 0) <= ate;
    });
  }, [trilha, plano, bloco]);
  return <ItensDaTrilha {...props} itens={itens} plano={plano} />;
};

const Trilha: React.FC<PropsTrilha> = (props) => {
  const plano = useMemo(() => planoTransicoes(props.trilha), [props.trilha]);
  const itens = useMemo(() => ordemDesenho(props.trilha), [props.trilha]);
  return <ItensDaTrilha {...props} itens={itens} plano={plano} />;
};

const ItensDaTrilha = React.memo(({ trilha, fps, url, proxies, itens, plano, ajustes }: PropsTrilha & { itens: any[]; plano: Map<string, any> }) => {
  return (
    <>
      {itens.map((item: any) => {
        const pl = plano.get(item.id);
        const adiantar = pl?.adiantar ?? 0;
        const inicio = item.inicio - adiantar;
        // Fim pelo quadro onde o item termina, não pela duração arredondada à parte: com início e duração fora da grade
        // de quadros, os dois arredondamentos somados deixavam 1 quadro preto entre um clipe e o seguinte.
        const de = Math.round(inicio * fps);
        const ate = Math.round((item.inicio + item.duracao + (pl?.estender ?? 0)) * fps);
        return (
          <Sequence
            key={item.id}
            from={de}
            durationInFrames={Math.max(1, ate - de)}
            // Áudio também: sem pré-montar, o clipe colado depois de um corte pegava a tag <audio> que o anterior
            // acabou de esvaziar e carregava o arquivo já tocando; atrasado, o player voltava o tempo e o som repetia.
            premountFor={item.tipo === 'video' || item.tipo === 'audio' ? fps : undefined}
            name={item.texto ?? item.arquivo ?? item.componente ?? item.tipo}
            style={item.mesclagem ? { mixBlendMode: item.mesclagem } : undefined}
          >
            <Transicao plano={pl} inicio={inicio} fps={fps}>
              <Item item={item} fps={fps} url={url} volumeTrilha={trilha.muda ? 0 : 1} proxies={proxies} atraso={adiantar} ajustes={ajustes} />
            </Transicao>
          </Sequence>
        );
      })}
    </>
  );
});

// Fontes que o usuário adicionou no app: "fontes" na timeline mapeia a família para o arquivo em assets/. O render espera o carregamento.
// Sequência aninhada: as faixas de dentro, desenhadas como a timeline de fora, a partir do corte de dentro
// (corteInicio). Movimento, opacidade e efeitos da aninhada valem para tudo (Caixa em volta).
function Aninhada({ item, fps, url, proxies, volumeFora }: { item: any; fps: number; url: (a: string) => string; proxies?: Record<string, string | null>; volumeFora: number }) {
  const trilhas = useMemo(() => {
    const lista = (item.trilhas ?? []).map((tr: any) => ({ ...tr, itens: (tr.itens ?? []).filter((i: any) => !i.desativado) }));
    const solo = lista.some((tr: any) => tr.tipo === 'audio' && tr.solo);
    return lista.map((tr: any) => (tr.tipo === 'audio' && (!volumeFora || (solo && !tr.solo)) ? { ...tr, muda: true } : tr));
  }, [item.trilhas, volumeFora]);
  const ajustesAcima = useMemo(() => {
    const visiveis = trilhas.map((tr: any) => (tr.tipo !== 'audio' && !tr.oculta ? tr.itens.filter((i: any) => i.tipo === 'ajuste' && i.efeitos) : []));
    return trilhas.map((_: any, k: number) => visiveis.slice(k + 1).flat());
  }, [trilhas]);
  return (
    <Sequence from={-Math.round((item.corteInicio ?? 0) * fps)} name={`Aninhada: ${item.nome ?? item.id}`}>
      {trilhas.map((tr: any, k: number) => (tr.oculta ? null : <Trilha key={tr.id} trilha={tr} fps={fps} url={url} proxies={proxies} ajustes={tr.tipo === 'audio' ? undefined : ajustesAcima[k]} />))}
    </Sequence>
  );
}

// Marcador invisível com o quadro desenhado: o motor próprio do app (motor-camada.mjs) só captura a tela quando ele
// mostra o quadro pedido. Não aparece na imagem.
function Marcador() {
  return <div data-quadro-atual={useCurrentFrame()} style={{ display: 'none' }} />;
}

const fontesRegistradas = new Set<string>();
function useFontesDoUsuario(fontes: Record<string, string> | undefined, url: (a: string) => string) {
  const chave = JSON.stringify(fontes ?? {});
  useLayoutEffect(() => {
    const pendentes = Object.entries(fontes ?? {}).filter(([nome, arq]) => !fontesRegistradas.has(nome + '|' + arq));
    if (!pendentes.length) return;
    const espera = delayRender('fontes do usuário');
    Promise.all(
      pendentes.map(async ([nome, arq]) => {
        const f = new FontFace(nome, `url("${url(arq)}")`, { weight: '100 900' });
        await f.load();
        document.fonts.add(f);
        fontesRegistradas.add(nome + '|' + arq);
      }),
    )
      .catch(() => {})
      .finally(() => continueRender(espera));
  }, [chave, url]);
}

export const TimelineVideo: React.FC<{ timeline: any; baseAssets?: string; proxies?: Record<string, string | null>; janela?: boolean }> = ({ timeline: bruta, baseAssets, proxies, janela }) => {
  // Clipe desativado (V na timeline) continua no arquivo, mas não aparece nem toca.
  // Solo numa faixa de áudio (S no cabeçalho): as outras faixas de áudio ficam mudas.
  const timeline = useMemo(() => {
    const t = semDesativados(bruta);
    if (!t.trilhas.some((tr: any) => tr.tipo === 'audio' && tr.solo)) return t;
    return { ...t, trilhas: t.trilhas.map((tr: any) => (tr.tipo === 'audio' && !tr.solo ? { ...tr, muda: true } : tr)) };
  }, [bruta]);
  const { fps } = useVideoConfig();
  const Componente = janela ? TrilhaNaJanela : Trilha;
  const url = useMemo(
    () => (a: string) => (baseAssets ? baseAssets + encodeURIComponent(a) : staticFile(a)),
    [baseAssets],
  );
  useFontesDoUsuario(timeline.fontes, url);
  // Para cada faixa, as camadas de ajuste das faixas de vídeo acima dela (a mais próxima primeiro).
  const ajustesAcima = useMemo(() => {
    const visiveis = timeline.trilhas.map((tr: any) => (tr.tipo !== 'audio' && !tr.oculta ? tr.itens.filter((i: any) => i.tipo === 'ajuste' && i.efeitos) : []));
    return timeline.trilhas.map((_: any, k: number) => visiveis.slice(k + 1).flat());
  }, [timeline]);
  const vozes = useMemo(() => (timeline.trilhas.some((tr: any) => tr.itens.some((i: any) => i.abaixar != null)) ? intervalosDeVoz(timeline) : []), [timeline]);
  return (
    <VozesCtx.Provider value={vozes}>
    <AbsoluteFill data-comp-raiz="" style={{ backgroundColor: timeline.fundo ?? '#000' }}>
      <Marcador />
      {timeline.trilhas.map((trilha: any, k: number) =>
        trilha.oculta ? null : <Componente key={trilha.id} trilha={trilha} fps={fps} url={url} proxies={proxies} ajustes={trilha.tipo === 'audio' ? undefined : ajustesAcima[k]} />,
      )}
    </AbsoluteFill>
    </VozesCtx.Provider>
  );
};
