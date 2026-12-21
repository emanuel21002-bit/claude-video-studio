import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularPicos } from '../src/main/proxy-parcial-nucleo.mjs';

test('picos: maior amplitude por grupo, normalizada pelo pico do arquivo', () => {
  const pcm = Buffer.alloc(8 * 2);
  [0, 100, -200, 50, 0, 0, 1000, -10].forEach((v, i) => pcm.writeInt16LE(v, i * 2));
  assert.deepEqual([...calcularPicos(pcm, 3)], [51, 13, 255]);
});

test('expressão de volume: linear entre keyframes, segurar e fora das pontas', async () => {
  const { expressaoVolume } = await import('../src/main/abaixar-nucleo.mjs');
  const e = expressaoVolume([{ t: 1, v: 0.2 }, { t: 0, v: 1 }]);
  const valor = (t) => Function('t', 'lt', 'return ' + e.replace(/if\(/g, 'se(') + ';function se(c,a,b){return c?a:b}')(t, (a, b) => a < b);
  assert.equal(valor(0.5), 0.6);
  assert.equal(valor(2), 0.2);
  assert.equal(valor(-1), 1);
});
