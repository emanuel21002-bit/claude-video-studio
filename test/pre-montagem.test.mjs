import test from 'node:test';
import assert from 'node:assert/strict';
import { cenasDaFala, preMontar } from '../src/main/pre-montagem-nucleo.mjs';

const fala = (texto, inicio, passo = 0.35) => texto.split(' ').map((w, n) => ({ texto: w, inicio: inicio + n * passo, fim: inicio + (n + 1) * passo }));

test('cenas de 1 a 2 s, contínuas, até o fim da narração', () => {
  const palavras = fala('um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze', 0.2);
  for (const dur of [3.3, 7, 12.8, 30]) {
    const c = cenasDaFala(palavras, dur);
    assert.equal(c[0].inicio, 0);
    assert.ok(Math.abs(c.at(-1).fim - dur) < 1e-9);
    c.forEach((x, n) => {
      if (n) assert.ok(Math.abs(x.inicio - c[n - 1].fim) < 1e-9);
      assert.ok(x.fim - x.inicio >= 0.99 && x.fim - x.inicio <= 2.01, `${dur}: cena ${n} com ${x.fim - x.inicio}`);
    });
  }
});

test('escolhe a pasta pela fala, a subpasta citada, e o resultado no gancho', () => {
  const v = (arquivo, pasta) => ({ arquivo, pasta, tipo: 'video', duracao: 10 });
  const materiais = [v('a1', 'Lavagem/Antes'), v('l1', 'Lavagem/Lavagem'), v('r1', 'Lavagem/Lavagem/Roda'), v('r2', 'Lavagem/Lavagem/Roda'),
    v('s1', 'Lavagem/Aspiração'), v('d1', 'Lavagem/Depois externa'), v('d2', 'Lavagem/Depois interna'), { arquivo: 'm.mp3', tipo: 'audio', pasta: 'Pack: Musica' }];
  const segmentos = [
    { inicio: 0, fim: 4, texto: 'Quanto custa lavar um carro aqui?' },
    { inicio: 4, fim: 9, texto: 'Roda, caixa de roda e a lavagem nos cantinhos.' },
    { inicio: 9, fim: 14, texto: 'Aspiração no banco e no tapete.' },
    { inicio: 14, fim: 30, texto: 'Pronto, chama no WhatsApp.' },
  ];
  const palavras = segmentos.flatMap((s) => fala(s.texto, s.inicio, (s.fim - s.inicio) / s.texto.split(' ').length));
  const { itens } = preMontar({ materiais, segmentos, palavras, duracao: 30 });
  const em = (t) => itens.find((i) => i.inicio <= t && i.inicio + i.duracao > t);
  assert.match(em(1).pasta, /Depois/);
  assert.equal(em(6).pasta, 'Lavagem/Lavagem/Roda');
  assert.equal(em(11).pasta, 'Lavagem/Aspiração');
  assert.match(em(28).pasta, /Depois/);
  assert.ok(itens.every((i) => i.arquivo !== 'm.mp3'));
  assert.ok(itens.every((i) => i.corteInicio + i.duracao <= 10));
});
