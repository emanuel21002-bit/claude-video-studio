import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(fs.readFileSync(new URL('../src/renderer/verificar.js', import.meta.url), 'utf8'), { globalThis: ctx });
const { verificar } = ctx.Verificar;
const tipos = (a) => a.map((x) => `${x.tipo}@${x.tempo}`).join(' ');

test('acha tela preta, trecho mudo, legenda no rodapé e mídia offline', () => {
  const t = {
    largura: 1080, altura: 1920,
    trilhas: [
      { id: 'v', tipo: 'video', itens: [
        { id: 'a', tipo: 'video', arquivo: 'a.mov', inicio: 0, duracao: 2, volume: 0 },
        { id: 'b', tipo: 'video', arquivo: 'b.mov', inicio: 3, duracao: 2, volume: 0 },
      ] },
      { id: 'l', tipo: 'video', itens: [
        { id: 'l1', tipo: 'legenda', texto: 'ok', inicio: 0, duracao: 1, y: 0, estilo: { tamanho: 70 } },
        { id: 'l2', tipo: 'legenda', texto: 'embaixo', inicio: 1, duracao: 1, y: 800, estilo: { tamanho: 70 } },
      ] },
      { id: 'n', tipo: 'audio', itens: [{ id: 'n1', tipo: 'audio', arquivo: 'n.mp3', inicio: 0, duracao: 4 }] },
    ],
  };
  const r = verificar(t, { offline: (a) => a === 'b.mov' });
  assert.equal(tipos(r), 'zona@1 preto@2 offline@3 mudo@4');
});

test('timeline sem problema não dá aviso', () => {
  const t = { largura: 1080, altura: 1920, trilhas: [
    { id: 'v', tipo: 'video', itens: [{ id: 'a', tipo: 'video', arquivo: 'a.mov', inicio: 0, duracao: 3, volume: 1 }] },
  ] };
  assert.equal(verificar(t).length, 0);
});
