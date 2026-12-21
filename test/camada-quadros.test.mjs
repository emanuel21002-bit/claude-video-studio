import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quadrosDaCamada } from '../src/main/camada-quadros.mjs';

const t = (itens) => ({ fps: 30, trilhas: [{ id: 'V', tipo: 'video', itens }] });

test('quadros vazios e legenda parada são desenhados uma vez só', () => {
  const leg = { id: 'l', tipo: 'legenda', inicio: 1, duracao: 1, estilo: { corDestaque: '#f00' }, palavras: [{ texto: 'a', inicio: 0, fim: 0.5 }, { texto: 'b', inicio: 0.5, fim: 1 }] };
  const { lista, indice } = quadrosDaCamada(t([leg]), 0, 89);
  // Vazio, palavra "a" ativa, palavra "b" ativa: três quadros diferentes em 90.
  assert.deepEqual(lista, [0, 30, 45]);
  assert.equal(indice[29], 0);
  assert.equal(indice[44], 1);
  assert.equal(indice[59], 2);
  assert.equal(indice[60], 0, 'depois da legenda volta a ser o quadro vazio');
});

test('bloco, zoom e animação de entrada são desenhados quadro a quadro', () => {
  const bloco = { id: 'b', tipo: 'bloco', componente: 'Selo', inicio: 0, duracao: 0.5 };
  assert.equal(quadrosDaCamada(t([bloco]), 0, 14).lista.length, 15);
  const texto = { id: 'x', tipo: 'texto', texto: 'oi', inicio: 0, duracao: 2, entrada: { tipo: 'fade', duracao: 0.3 } };
  const { lista } = quadrosDaCamada(t([texto]), 0, 59);
  // 10 quadros de fade (0 a 9) mais o quadro 9 já parado em diante: 11 desenhados em 60.
  assert.ok(lista.length <= 11, String(lista.length));
});
