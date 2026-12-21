import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(fs.readFileSync(new URL('../src/renderer/colar-atributos.js', import.meta.url), 'utf8'), { globalThis: ctx });
const { colarAtributos, gruposPossiveis } = ctx.ColarAtributos;

const origem = () => ({
  id: 'a', tipo: 'video', inicio: 0, duracao: 3, arquivo: 'a.mov', escala: 1.2, x: 40,
  efeitos: { cor: { lut: 'x.cube', lutIntensidade: 60 }, desfoque: 4 },
  keyframes: { 'efeitos.cor.saturacao': [{ t: 0, v: 1 }], escala: [{ t: 0, v: 1 }] }, volume: 0.5,
});

test('colar só Cor e LUT não mexe em escala, posição, duração nem outros efeitos', () => {
  const d = { id: 'b', tipo: 'video', inicio: 5, duracao: 2, arquivo: 'b.mov', escala: 0.8, y: -10, efeitos: { cor: { brilho: 20 }, vinheta: 30 } };
  assert.equal(colarAtributos(origem(), [d], ['cor']), 1);
  assert.deepEqual(JSON.parse(JSON.stringify(d)), {
    id: 'b', tipo: 'video', inicio: 5, duracao: 2, arquivo: 'b.mov', escala: 0.8, y: -10,
    efeitos: { cor: { lut: 'x.cube', lutIntensidade: 60 }, vinheta: 30 },
    keyframes: { 'efeitos.cor.saturacao': [{ t: 0, v: 1 }] },
  });
});

test('grupo colado substitui o do destino, inclusive apagando o que a origem não tem', () => {
  const o = { id: 'a', tipo: 'video', escala: 1 };
  const d = { id: 'b', tipo: 'video', x: 99, rotacao: 10, keyframes: { x: [{ t: 0, v: 1 }] } };
  colarAtributos(o, [d], ['transformacao']);
  assert.deepEqual(d, { id: 'b', tipo: 'video', escala: 1 });
});

test('grupos só valem entre tipos compatíveis', () => {
  const audio = { id: 'c', tipo: 'audio', volume: 1 };
  assert.equal(gruposPossiveis(origem(), [audio]).map((g) => g.id).join(), 'audio');
  assert.equal(colarAtributos(origem(), [audio], ['cor']), 0);
  colarAtributos(origem(), [audio], ['audio']);
  assert.equal(audio.volume, 0.5);
});
