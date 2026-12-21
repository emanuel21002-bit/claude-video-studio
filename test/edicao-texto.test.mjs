import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(fs.readFileSync(new URL('../src/renderer/edicao-texto.js', import.meta.url), 'utf8'), { globalThis: ctx });
const { detectarVicios, intervalosDosIndices, ajustarPalavras } = ctx.EdicaoTexto;

// Palavras seguidas, 0,3 s cada, sem pausa, a não ser onde `pausas` mandar (índice -> pausa antes).
const frase = (texto, pausas = {}) => {
  let t = 0;
  return texto.split(' ').map((w, i) => {
    t += pausas[i] ?? 0;
    const p = { texto: w, inicio: t, fim: t + 0.3 };
    t += 0.3;
    return p;
  });
};
const tipos = (s) => s.map((x) => `${x.tipo}:${x.texto}`).join('|');

test('acha hesitação, repetição e "é" solto, mas não o "é" verbo', () => {
  const p = frase('o carro é lindo eh eu fui eu fui lá é ok', { 10: 0.5 });
  assert.equal(tipos(detectarVicios(p)), 'vicio:eh|repeticao:eu fui|vicio:é');
});

test('gaguejo de uma palavra vira repetição; palavras iguais longe não', () => {
  assert.equal(tipos(detectarVicios(frase('o o carro'))), 'repeticao:o');
  assert.equal(tipos(detectarVicios(frase('sim sim', { 1: 2 }))), '');
});

test('intervalo vai até a próxima palavra e ajustar desloca o resto', () => {
  const p = frase('a b c d');
  const cortes = intervalosDosIndices(p, [2, 1]);
  assert.equal(cortes.length, 1);
  assert.ok(Math.abs(cortes[0].inicio - 0.3) < 1e-9 && Math.abs(cortes[0].fim - 0.9) < 1e-9);
  const depois = ajustarPalavras(p, cortes);
  assert.equal(depois.map((x) => `${x.texto}@${x.inicio.toFixed(1)}`).join(' '), 'a@0.0 d@0.3');
});
