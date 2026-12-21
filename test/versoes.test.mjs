import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardarVersao, listarVersoes, lerVersao, VERSOES_GUARDADAS } from '../src/main/versoes-nucleo.mjs';

const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'versoes-'));
const gravar = (dir, t) => fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(t, null, 2));

test('guarda, lista da mais nova para a mais velha e lê de volta', () => {
  const dir = pasta();
  gravar(dir, { v: 1 });
  assert.ok(guardarVersao(dir, 'antes do Claude: deixa mais rápido', 1000000000000));
  gravar(dir, { v: 2 });
  guardarVersao(dir, 'antes do render', 1000000000500);
  const lista = listarVersoes(dir);
  assert.deepEqual(lista.map((v) => v.motivo), ['antes do render', 'antes do Claude: deixa mais rápido']);
  assert.deepEqual(lerVersao(dir, lista[1].nome), { v: 1 });
});

test('igual à última não grava de novo; sem timeline não faz nada', () => {
  const dir = pasta();
  assert.equal(guardarVersao(dir, 'x'), null);
  gravar(dir, { v: 1 });
  assert.ok(guardarVersao(dir, 'a', 1000000000000));
  assert.equal(guardarVersao(dir, 'b', 1000000000001), null);
  assert.equal(listarVersoes(dir).length, 1);
});

test('mesmo milissegundo não sobrescreve e guarda só as últimas', () => {
  const dir = pasta();
  for (let i = 0; i < VERSOES_GUARDADAS + 5; i++) {
    gravar(dir, { v: i });
    guardarVersao(dir, `v${i}`, 1000000000000);
  }
  const lista = listarVersoes(dir);
  assert.equal(lista.length, VERSOES_GUARDADAS);
  assert.equal(lista[0].motivo, `v${VERSOES_GUARDADAS + 4}`);
});

test('nome de versão fora do padrão é recusado', () => {
  assert.throws(() => lerVersao(pasta(), '../timeline.json'), /inválida/);
});
