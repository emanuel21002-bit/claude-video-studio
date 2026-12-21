import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(fs.readFileSync(new URL('../src/renderer/rampas.js', import.meta.url), 'utf8'), { globalThis: ctx });
const { pedacosDaRampa } = ctx.Rampas;
const perto = (a, b) => Math.abs(a - b) < 1e-6;

test('rampa mantém a duração e o trecho do arquivo, e as velocidades seguem a curva', () => {
  const c = { inicio: 10, duracao: 4, corteInicio: 2, velocidade: 1.5 };
  const p = pedacosDaRampa(c, 'acelerar');
  assert.equal(p.length, 8);
  assert.ok(perto(p[0].inicio, 10) && perto(p.at(-1).inicio + p.at(-1).duracao, 14));
  // Cada pedaço usa 1/8 do trecho do arquivo (4 s × 1,5 = 6 s), em sequência.
  for (let k = 0; k < 8; k++) {
    assert.ok(perto(p[k].duracao * p[k].velocidade, 0.75));
    assert.ok(perto(p[k].corteInicio, 2 + 0.75 * k));
    if (k) assert.ok(perto(p[k].inicio, p[k - 1].inicio + p[k - 1].duracao));
  }
  assert.ok(p[0].velocidade < p[7].velocidade);
});

test('na grade de quadros, as fronteiras ficam em quadros inteiros', () => {
  const grade = (x) => Math.round(x * 30) / 30;
  const p = pedacosDaRampa({ inicio: 0, duracao: 3, corteInicio: 0 }, 'u', grade);
  for (const x of p) assert.ok(perto(Math.round(x.inicio * 30), x.inicio * 30));
  assert.ok(p[3].velocidade < p[0].velocidade);
});
