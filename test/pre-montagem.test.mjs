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

test('segue o assunto da narração: interior vale até mudar, "depois" e "sujeira" não puxam pasta, secagem sem pasta usa o depois', () => {
  const v = (arquivo, pasta, duracao = 10) => ({ arquivo, pasta, tipo: 'video', duracao });
  const materiais = [
    ...[1, 2, 3, 4, 5, 6].map((n) => v(`l${n}`, 'Carro/Lavagem')),
    ...[1, 2, 3].map((n) => v(`ai${n}`, 'Carro/antes interior')),
    ...[1, 2, 3].map((n) => v(`ae${n}`, 'Carro/antes exterior')),
    ...[1, 2, 3, 4].map((n) => v(`de${n}`, 'Carro/Depois Exterior')),
    ...[1, 2, 3, 4].map((n) => v(`di${n}`, 'Carro/Depois Interior')),
  ];
  const segmentos = [
    { inicio: 0, fim: 4, texto: 'Olha o que esse carro recebeu hoje aqui.' },
    { inicio: 4, fim: 10, texto: 'Começamos pela lavagem nas rodas, que solta a sujeira sem agredir.' },
    { inicio: 10, fim: 14, texto: 'Depois vem a secagem com toalha de microfibra.' },
    { inicio: 14, fim: 17, texto: 'Agora nós vamos para o interior.' },
    { inicio: 17, fim: 24, texto: 'Canto por canto, cada superfície recebe o cuidado certo.' },
    { inicio: 24, fim: 40, texto: 'Chama no WhatsApp e agenda o seu horário.' },
  ];
  const palavras = segmentos.flatMap((s) => fala(s.texto, s.inicio, (s.fim - s.inicio) / s.texto.split(' ').length));
  const { itens } = preMontar({ materiais, segmentos, palavras, duracao: 40 });
  const em = (t) => itens.find((i) => i.inicio <= t && i.inicio + i.duracao > t);
  for (const t of [5, 7, 9]) assert.equal(em(t).pasta, 'Carro/Lavagem', `${t}s`);
  for (const t of [11, 13]) assert.equal(em(t).pasta, 'Carro/Depois Exterior', `${t}s`);
  for (const t of [18, 21, 23]) assert.match(em(t).pasta, /interior/i, `${t}s`);
  // Nunca o mesmo take duas vezes seguidas, e com material sobrando nenhum take repete.
  itens.forEach((i, n) => n && assert.notEqual(i.arquivo, itens[n - 1].arquivo));
});

test('pasta com poucos takes: cenas mais longas e trechos diferentes do take, sem repetir imagem', () => {
  const materiais = [{ arquivo: 'a.mp4', pasta: 'X/Aspiração', tipo: 'video', duracao: 12 }, { arquivo: 'b.mp4', pasta: 'X/Aspiração', tipo: 'video', duracao: 12 }];
  const texto = 'aspiração no banco tapete e porta objeto aspirados com cuidado em cada canto do carro sempre';
  const palavras = fala(texto, 0, 0.6);
  const { itens } = preMontar({ materiais, segmentos: [{ inicio: 0, fim: 10, texto }], palavras, duracao: 10 });
  itens.forEach((i, n) => n && assert.notEqual(i.arquivo, itens[n - 1].arquivo));
  // Os trechos usados do mesmo take não se sobrepõem.
  for (const arq of ['a.mp4', 'b.mp4']) {
    const t = itens.filter((i) => i.arquivo === arq).map((i) => [i.corteInicio, i.corteInicio + i.duracao]).sort((x, y) => x[0] - y[0]);
    t.forEach((x, n) => n && assert.ok(x[0] >= t[n - 1][1], `${arq}: ${JSON.stringify(t)}`));
    t.forEach(([, f]) => assert.ok(f <= 12));
  }
});
