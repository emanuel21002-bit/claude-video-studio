import test from 'node:test';
import assert from 'node:assert/strict';
import { analisar, aprender, aplicarAcabamento } from '../src/main/acabamento-nucleo.mjs';

let n = 0;
const novoId = (p = 'i') => p + n++;

// Timeline pronta: 8 clipes de 1,5 s com zoom, logo, legenda, música e light leak + som em 2 cortes.
function pronta({ logo = true, leak = true, zoom = true } = {}) {
  const clipes = Array.from({ length: 8 }, (_, k) => ({ id: 'c' + k, tipo: 'video', arquivo: `v${k}.mp4`, inicio: k * 1.5, duracao: 1.5, ...(zoom ? { zoom: { de: 1, para: 1.06 } } : {}) }));
  return {
    largura: 1080, altura: 1920, fps: 30,
    trilhas: [
      { id: 'video', tipo: 'video', itens: clipes },
      { id: 'logo', tipo: 'video', itens: logo ? [{ id: 'l', tipo: 'imagem', arquivo: 'cliente-a.png', inicio: 0, duracao: 12, opacidade: 0.6, largura: 300, y: 800 }] : [] },
      { id: 'leg', tipo: 'video', itens: [{ id: 'g', tipo: 'legenda', inicio: 0, duracao: 1, texto: 'oi tudo bem', estilo: { fonte: 'Inter' }, y: 300 }] },
      { id: 'fx', tipo: 'video', itens: leak ? [3, 7.5].map((c, k) => ({ id: 'x' + k, tipo: 'bloco', componente: 'LightLeak', props: {}, inicio: c - 0.12, duracao: 0.27 })) : [] },
      { id: 'narr', tipo: 'audio', itens: [{ id: 'n', tipo: 'audio', arquivo: 'narr.mp3', inicio: 0, duracao: 12 }] },
      { id: 'mus', tipo: 'audio', itens: [{ id: 'm', tipo: 'audio', arquivo: 'musica.mp3', inicio: 0, duracao: 12, volume: 0.06, fadeOut: 4 }] },
      { id: 'sfx', tipo: 'audio', itens: leak ? [3, 7.5].map((c, k) => ({ id: 's' + k, tipo: 'audio', arquivo: 'whoosh.mp3', inicio: c - 0.3, duracao: 0.5, volume: 0.3 })) : [] },
    ],
  };
}

test('aprende só o que está em todos os vídeos do estilo', () => {
  const a = analisar(pronta(), { narracao: 'narr.mp3' });
  assert.deepEqual(a.clipe.zoom, { de: 1, para: 1.06 });
  assert.equal(a.fixos[0].tipo, 'imagem');
  assert.ok(a.cortes.LightLeak);
  assert.equal(a.cortes.LightLeak.sons[0].arquivo, 'whoosh.mp3');
  assert.equal(a.musica.volume, 0.06);

  assert.equal(aprender([a]), null, 'um vídeo só não diz o que o estilo sempre usa');
  const r = aprender([a, analisar(pronta({ logo: false, leak: false }), { narracao: 'narr.mp3' })]);
  assert.ok(r.clipe.zoom && r.legenda && r.musica);
  assert.equal(r.fixos.length, 0, 'logo não está em todos');
  assert.deepEqual(r.cortes, {}, 'light leak não está em todos');
  assert.equal(aprender([analisar(pronta({ logo: false, leak: false, zoom: false })), analisar(pronta({ logo: false, leak: false, zoom: false }))]).clipe.zoom, undefined);
});

test('aplica numa V1 pré-montada: logo do cliente, efeito na troca de etapa', () => {
  const r = aprender([analisar(pronta(), { narracao: 'narr.mp3' }), analisar(pronta(), { narracao: 'narr.mp3' })]);
  const itens = Array.from({ length: 6 }, (_, k) => ({ inicio: k * 2, duracao: 2, arquivo: `n${k}.mp4`, pasta: k < 3 ? 'Lavagem' : 'Depois' }));
  const t = {
    trilhas: [
      { id: 'video', tipo: 'video', itens: itens.map((x, k) => ({ id: 'v' + k, tipo: 'video', ...x })) },
      { id: 'legendas', tipo: 'video', itens: [] },
      { id: 'narracao', tipo: 'audio', itens: [{ id: 'n', tipo: 'audio', arquivo: 'narr.mp3', inicio: 0, duracao: 12 }] },
      { id: 'trilha', tipo: 'audio', itens: [{ id: 'm', tipo: 'audio', arquivo: 'outra.mp3', inicio: 0, duracao: 12, volume: 0.15 }] },
    ],
  };
  const materiais = [{ arquivo: 'logo-cliente-b.png', tipo: 'imagem' }, { arquivo: 'foto.jpg', tipo: 'imagem' }];
  const feito = aplicarAcabamento(t, r, { itens, duracao: 12, materiais, narracao: 'narr.mp3', novoId });
  assert.ok(feito.length >= 4, feito.join('; '));
  assert.deepEqual(t.trilhas[0].itens[2].zoom, { de: 1, para: 1.06 });
  const logo = t.trilhas.flatMap((x) => x.itens).find((i) => i.tipo === 'imagem');
  assert.equal(logo.arquivo, 'logo-cliente-b.png');
  assert.equal(t.trilhas[1].itens[0], logo, 'logo logo acima da V1');
  const leaks = t.trilhas.flatMap((x) => x.itens).filter((i) => i.componente === 'LightLeak');
  assert.equal(leaks.length, 1, 'só na troca Lavagem → Depois');
  assert.ok(Math.abs(leaks[0].inicio - (6 - 0.12)) < 1e-9);
  const som = t.trilhas.flatMap((x) => x.itens).find((i) => i.arquivo === 'whoosh.mp3');
  assert.ok(Math.abs(som.inicio - 5.7) < 1e-9);
  assert.equal(t.trilhas.find((x) => x.id === 'trilha').itens[0].volume, 0.06);
});
