import { test } from 'node:test';
import assert from 'node:assert/strict';
import { juntar, trechosDaTimeline, cobre, argsParciais, FOLGA } from '../src/main/proxy-parcial-nucleo.mjs';

test('juntar prende, põe na grade e junta trechos próximos', () => {
  assert.deepEqual(juntar([[-1, 3], [4, 6], [20, 25]], 22), [[0, 6], [20, 22]]);
  assert.deepEqual(juntar([[1.01, 2.001]]), [[1, 2.0333333333333332]]);
  assert.deepEqual(juntar([[5, 4]]), []);
});

test('trechosDaTimeline pega só o arquivo pedido, com folga, velocidade e aninhadas', () => {
  const t = {
    trilhas: [
      { itens: [{ tipo: 'video', arquivo: 'a.mov', corteInicio: 10, duracao: 1, velocidade: 2 }, { tipo: 'video', arquivo: 'b.mov', corteInicio: 0, duracao: 3 }] },
      { itens: [{ tipo: 'aninhada', trilhas: [{ itens: [{ tipo: 'video', arquivo: 'a.mov', corteInicio: 60, duracao: 1 }] }] }] },
    ],
  };
  assert.deepEqual(trechosDaTimeline(t, 'a.mov', 90), [[10 - FOLGA, 12 + FOLGA], [60 - FOLGA, 61 + FOLGA]]);
  assert.deepEqual(trechosDaTimeline(t, 'c.mov', 90), []);
});

test('cobre', () => {
  assert.equal(cobre([[0, 10], [20, 30]], [[2, 5], [21, 29]]), true);
  assert.equal(cobre([[0, 10]], [[8, 12]]), false);
  assert.equal(cobre([[0, 10]], []), true);
});

test('argsParciais: uma entrada por trecho e os quadros voltam ao tempo do original', () => {
  const args = argsParciais({ entrada: 'x.mov', trechos: [[10, 14], [50, 53.5]], largura: 720, altura: 1280, filtro: 'scale=720:1280', pixFmt: 'yuv420p', temAudio: true, porEntrada: ['-skip_frame', 'noref'] });
  assert.deepEqual(args.slice(0, 8), ['-skip_frame', 'noref', '-ss', '10.000', '-t', '4.000', '-i', 'x.mov']);
  const grafo = args[args.indexOf('-filter_complex') + 1];
  assert.match(grafo, /trim=end_frame=120/);
  assert.match(grafo, /trim=end_frame=105/);
  // quadro preto em 0, trecho 1 a partir do quadro 300 do original, trecho 2 a partir do 1500
  assert.match(grafo, /setpts='\(if\(lt\(N,1\),N-0\+0,if\(lt\(N,121\),N-1\+300,N-121\+1500\)\)\)\/30\/TB'/);
  assert.match(grafo, /\[s0\]\[a0\]\[s1\]\[a1\]concat=n=4:v=0:a=1\[a\]/);
  assert.deepEqual(args.slice(-2), ['-fps_mode', 'passthrough']);
});

test('argsParciais: trecho no começo não ganha quadro preto e sem áudio não mapeia áudio', () => {
  const args = argsParciais({ entrada: 'x.mov', trechos: [[0, 2]], largura: 720, altura: 1280, filtro: 'scale=720:1280', pixFmt: 'yuv420p', temAudio: false });
  const grafo = args[args.indexOf('-filter_complex') + 1];
  assert.doesNotMatch(grafo, /color=/);
  assert.match(grafo, /\[v0\]concat=n=1:v=1:a=0,setpts='\(N-0\+0\)\/30\/TB'\[v\]/);
  assert.equal(args.includes('[a]'), false);
});
