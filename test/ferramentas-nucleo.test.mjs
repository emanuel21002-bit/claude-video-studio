import test from 'node:test';
import assert from 'node:assert/strict';
import { resumoBlocos, trocarTexto } from '../src/main/ferramentas-nucleo.mjs';
import { doGroq, limparTranscricao } from '../src/main/transcricao-nucleo.mjs';

test('Groq: a palavra que começa antes da frase dela não se perde na limpeza', () => {
  const t = doGroq({
    segments: [{ start: 0.12, end: 1, text: ' Trabalha muito.' }, { start: 1.2, end: 2, text: ' E descansa.' }],
    words: [{ start: 0.02, end: 0.52, word: 'Trabalha' }, { start: 0.52, end: 1, word: 'muito.' }, { start: 1.05, end: 1.4, word: 'E' }, { start: 1.4, end: 2, word: 'descansa.' }],
  });
  assert.deepEqual(limparTranscricao(t).palavras.map((p) => p.texto), ['Trabalha', 'muito.', 'E', 'descansa.']);
  assert.equal(t.segmentos[0].texto, 'Trabalha muito.');
});

test('resumo dos blocos: props sem duracaoFrames, com tipos ou valores padrão, e cores', () => {
  const codigo = `const VERDE = '#0E9F3E';
const Titulo: React.FC<any> = ({titulo = '', subtitulo = '', duracaoFrames}) => {
const Selo: React.FC<{ texto: string; duracaoFrames: number }> = ({ texto, duracaoFrames }) => {
export const blocos: Record<string, React.FC<any>> = {
  Titulo,
  Selo,
};`;
  assert.equal(resumoBlocos(codigo), 'blocos: Titulo{titulo, subtitulo} Selo{texto} | cores: VERDE #0E9F3E');
  assert.equal(resumoBlocos('export const blocos: Record<string, any> = {};'), '');
});

test('trocar_texto: muda frase, palavra com tempo e bloco, sem tocar em pedaço de palavra', () => {
  const t = { trilhas: [{ itens: [
    { tipo: 'legenda', texto: 'lavagem prêmio, aqui', palavras: [{ texto: 'lavagem' }, { texto: 'prêmio,' }, { texto: 'aqui' }] },
    { tipo: 'bloco', props: { texto: 'Prêmio $1', topo: 3 } },
    { tipo: 'legenda', texto: 'premiozinho prêmios', palavras: [] },
  ] }] };
  assert.equal(trocarTexto(t, 'prêmio', 'premium'), 2);
  assert.equal(t.trilhas[0].itens[0].texto, 'lavagem premium, aqui');
  assert.equal(t.trilhas[0].itens[0].palavras[1].texto, 'premium,');
  assert.equal(t.trilhas[0].itens[1].props.texto, 'premium $1');
  assert.equal(t.trilhas[0].itens[2].texto, 'premiozinho prêmios');
  assert.throws(() => trocarTexto(t, 'duas palavras', 'x'));
});
