import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motivosSemFfmpeg, planoFfmpeg } from '../src/main/exportar-ffmpeg.mjs';

const base = (itensV, extra = {}) => ({
  largura: 1080, altura: 1920, fps: 30, fundo: '#000',
  trilhas: [{ id: 'V1', tipo: 'video', itens: itensV, ...extra }, { id: 'A1', tipo: 'audio', itens: [{ id: 'n', tipo: 'audio', arquivo: 'n.mp3', inicio: 0, duracao: 4, volume: 1, fadeOut: 0.5 }] }],
});
const clipe = (id, inicio, extra = {}) => ({ id, tipo: 'video', arquivo: `${id}.mov`, inicio, duracao: 2, ajuste: 'cover', corteInicio: 1, volume: 0, ...extra });

test('o que o modo rápido não cobre vai para o Filmcraft', () => {
  assert.deepEqual(motivosSemFfmpeg(base([clipe('a', 0, { zoom: { de: 1, para: 1.06 }, efeitos: { cor: { contraste: 10 } } })])), []);
  assert.deepEqual(motivosSemFfmpeg(base([clipe('a', 0, { keyframes: { escala: [{ t: 0, v: 1 }] } })])), ['keyframes em clipe']);
  assert.deepEqual(motivosSemFfmpeg(base([clipe('a', 0), clipe('b', 2)], { transicoes: [{ id: 'x', tipo: 'push', duracao: 0.5, de: 'a', para: 'b' }] })), ['transição "push"']);
  assert.deepEqual(motivosSemFfmpeg(base([clipe('a', 0), clipe('b', 2)], { transicoes: [{ id: 'x', tipo: 'cross_dissolve', duracao: 0.5, de: 'a', para: 'b' }] })), []);
  const t = base([clipe('a', 0)]);
  t.trilhas.push({ id: 'V2', tipo: 'video', itens: [{ id: 'aj', tipo: 'ajuste', inicio: 0, duracao: 1, efeitos: {} }] });
  // Cobre só metade do clipe "a" (0 a 1 s de 0 a 2 s): a prévia mudaria a cor no meio do clipe.
  assert.deepEqual(motivosSemFfmpeg(t), ['camada de ajuste cobrindo só parte de um clipe']);
  t.trilhas[2].itens[0].duracao = 2;
  assert.deepEqual(motivosSemFfmpeg(t), []);
  t.trilhas[2].itens[0].efeitos = { vinheta: { quantidade: -40 } };
  assert.deepEqual(motivosSemFfmpeg(t), ['camada de ajuste com vinheta, desfoque ou outro efeito além da cor']);
});

test('grafo: corte, zoom, HDR, cor, mesclagem, camada e áudio', () => {
  const t = base([clipe('a', 0, { zoom: { de: 1, para: 1.1 }, efeitos: { cor: { saturacao: 120, lut: 'x.cube' } } }), clipe('b', 2, { velocidade: 2 })]);
  t.trilhas[0].itens.push({ id: 'logo', tipo: 'imagem', arquivo: 'l.png', inicio: 0, duracao: 4, largura: 300, y: 700, opacidade: 0.6, mesclagem: 'screen' });
  const p = planoFfmpeg(t, { infos: { 'a.mov': { hdr: true }, 'b.mov': {} }, assets: 'A', camada: { arquivo: 'cam.mov' }, tonemap: 'TONEMAP' });
  const args = p.entradas.map((e) => e.join(' '));
  assert.ok(args.some((a) => a.startsWith('-ss 1 -t 2.25 -i')), 'clipe a: corte 1 s, 2 s de arquivo');
  assert.ok(args.some((a) => a.startsWith('-ss 1 -t 4.25 -i')), 'clipe b: 2x pede 4 s de arquivo');
  assert.match(p.grafo, /TONEMAP/);
  assert.match(p.grafo, /scale=w='2\*ceil\(1080\*\(1\*\(1\+0\.1\*min\(1,max\(0,n-0\)\/60\)\)\)\/2\)'/);
  assert.match(p.grafo, /lut3d=file=lut0\.cube/);
  assert.match(p.grafo, /setpts=\(PTS-STARTPTS\)\/2/);
  assert.match(p.grafo, /blend=all_mode=screen:all_opacity=0\.6/);
  assert.match(p.grafo, /\[cam\]overlay/);
  assert.match(p.grafo, /afade=t=out:st=3\.5:d=0\.5/);
  assert.equal(p.temAudio, true);
  assert.deepEqual(p.auxiliares.map((a) => a.nome), ['lut0.cube']);
});

test('clipes fora de ordem na faixa entram em ordem de tempo (senão o ffmpeg estoura a memória)', () => {
  const p = planoFfmpeg(base([clipe('tarde', 26), clipe('cedo', 18), clipe('meio', 20)]), { infos: {}, assets: 'A' });
  const ordem = p.entradas.filter((e) => e.at(-1).endsWith('.mov')).map((e) => e.at(-1).split(/[\\/]/).pop());
  assert.deepEqual(ordem, ['cedo.mov', 'meio.mov', 'tarde.mov']);
});

test('LUT com intensidade: a opacidade vai para o quadro COM a LUT (20 % de LUT, não 80 %)', () => {
  const t = base([clipe('a', 0, { efeitos: { cor: { lut: 'x.cube', lutIntensidade: 20 } } })]);
  const p = planoFfmpeg(t, { infos: { 'a.mov': {} }, assets: 'A' });
  const m = p.grafo.match(/\[(l\d+_0)b\]lut3d[^;]*\[\1c\];\s*\[\1(\w)\]\[\1(\w)\]blend=all_mode=normal:all_opacity=0\.2/);
  assert.ok(m, p.grafo);
  assert.deepEqual([m[2], m[3]], ['c', 'a'], 'primeira entrada do blend é a com LUT');
});

test('camada de ajuste no modo rápido: LUT do clipe, LUT do ajuste (20 %), cor do ajuste, cor do clipe', () => {
  const t = base([clipe('a', 0, { efeitos: { cor: { lut: 'x.cube', exposicao: -0.2 } } })]);
  t.trilhas.push({ id: 'V2', tipo: 'video', itens: [{ id: 'aj', tipo: 'ajuste', inicio: 0, duracao: 2, efeitos: { cor: { lut: 'y.cube', lutIntensidade: 20, saturacao: 120 } } }] });
  assert.deepEqual(motivosSemFfmpeg(t), []);
  const p = planoFfmpeg(t, { infos: { 'a.mov': {} }, assets: 'A' });
  const iX = p.grafo.indexOf('lut3d=file=lut0.cube');
  const iY = p.grafo.indexOf('lut3d=file=lut1.cube');
  const iSat = p.grafo.indexOf('colorchannelmixer');
  const iExp = p.grafo.indexOf('lutrgb=');
  assert.ok(iX >= 0 && iY > iX && iSat > iY && iExp > iSat, p.grafo);
  assert.match(p.grafo, /blend=all_mode=normal:all_opacity=0\.2/);
  assert.deepEqual(p.auxiliares.map((a) => a.nome), ['lut0.cube', 'lut1.cube']);
});
