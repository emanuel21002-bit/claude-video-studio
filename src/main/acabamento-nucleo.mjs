// Pré-acabamento por estilo, sem o Claude. Olha as timelines prontas do MESMO estilo e guarda só o que aparece em
// todas elas (o que o estilo sempre usa): efeito nos clipes da V1, logo/camadas fixas, legenda, música, transições e
// efeitos de corte (bloco curto + som no corte, como light leak com whoosh). Nada é universal: um estilo que nunca
// usou logo não ganha logo. Com menos de 2 vídeos prontos do estilo não há o que aprender e nada é aplicado.

export const MIN_EXEMPLOS = 2;

const fimDe = (i) => i.inicio + i.duracao;
const chave = (v) => JSON.stringify(v);
const semPosicao = ({ id, inicio, duracao, ...resto }) => resto;

// O valor mais comum e em que fração dos itens ele aparece (ausente conta como undefined).
function moda(valores) {
  const conta = new Map();
  for (const v of valores) conta.set(chave(v), (conta.get(chave(v)) ?? 0) + 1);
  let melhor = null;
  let n = 0;
  for (const [k, c] of conta) if (c > n) [melhor, n] = [k, c];
  return { valor: melhor === undefined || melhor === 'undefined' || melhor === null ? undefined : JSON.parse(melhor), freq: valores.length ? n / valores.length : 0 };
}

const mediana = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

const v1De = (t) => t.trilhas.find((x) => x.id === 'video' && x.tipo === 'video') ?? t.trilhas.find((x) => x.tipo === 'video');

// O que uma timeline pronta tem de acabamento. narracao: nome do arquivo da narração (fica de fora da música e dos sons).
export function analisar(t, { narracao } = {}) {
  const dur = Math.max(0, ...t.trilhas.flatMap((tr) => tr.itens.map(fimDe)));
  const v1 = v1De(t);
  const clipes = (v1?.itens ?? []).filter((i) => i.tipo === 'video' || i.tipo === 'imagem').sort((a, b) => a.inicio - b.inicio);
  const cortes = clipes.slice(1).map((c) => c.inicio);
  const r = { clipe: {}, fixos: [], cortes: {}, blocos: [] };

  // Efeito repetido nos clipes da V1 (zoom, cor, entrada…): vale se está em 70% deles.
  for (const k of ['zoom', 'efeitos', 'entrada', 'saida', 'mesclagem', 'opacidade']) {
    const m = moda(clipes.map((c) => c[k]));
    if (m.valor !== undefined && m.freq >= 0.7) r.clipe[k] = m.valor;
  }

  const outrasVideo = t.trilhas.filter((tr) => tr.tipo === 'video' && tr !== v1);
  // Camadas que ficam o vídeo todo: logo (imagem), camada de ajuste (cor/LUT) e bloco sem texto (moldura, grão).
  for (const i of outrasVideo.flatMap((tr) => tr.itens)) {
    if (i.duracao < 0.8 * dur) continue;
    if (i.tipo === 'imagem' || i.tipo === 'ajuste' || (i.tipo === 'bloco' && !Object.keys(i.props ?? {}).length)) r.fixos.push(semPosicao(i));
  }

  const legendas = outrasVideo.flatMap((tr) => tr.itens).filter((i) => i.tipo === 'legenda');
  if (legendas.length) {
    const palavras = legendas.map((l) => (l.palavras?.length ?? l.texto.split(/\s+/).length));
    r.legenda = {
      estilo: moda(legendas.map((l) => l.estilo)).valor,
      x: moda(legendas.map((l) => l.x ?? 0)).valor,
      y: moda(legendas.map((l) => l.y ?? 0)).valor,
      entrada: moda(legendas.map((l) => l.entrada)).valor,
      saida: moda(legendas.map((l) => l.saida)).valor,
      maxPalavras: Math.max(1, Math.min(8, Math.round(mediana(palavras) + 1))),
    };
  }

  const audios = t.trilhas.filter((tr) => tr.tipo === 'audio').flatMap((tr) => tr.itens).filter((i) => i.arquivo !== narracao);
  const musica = audios.filter((i) => i.duracao >= 0.5 * dur).sort((a, b) => b.duracao - a.duracao)[0];
  if (musica) r.musica = Object.fromEntries(['volume', 'fadeIn', 'fadeOut', 'abaixar'].filter((k) => musica[k] !== undefined).map((k) => [k, musica[k]]));

  const tx = v1?.transicoes ?? [];
  if (tx.length && cortes.length) {
    r.transicao = { tipo: moda(tx.map((x) => x.tipo)).valor, duracao: moda(tx.map((x) => x.duracao)).valor, alinhamento: moda(tx.map((x) => x.alinhamento ?? 'centro')).valor, direcao: moda(tx.map((x) => x.direcao)).valor, freq: tx.length / cortes.length };
  }

  // Efeito de corte: bloco curto cujo meio cai num corte da V1, sempre o mesmo componente, com os sons que o acompanham.
  const sons = audios.filter((i) => i !== musica && i.duracao <= 3);
  const curtos = outrasVideo.flatMap((tr) => tr.itens).filter((i) => i.tipo === 'bloco' && i.duracao <= 0.8);
  const porComp = new Map();
  for (const b of curtos) {
    const meio = b.inicio + b.duracao / 2;
    const corte = cortes.find((c) => Math.abs(c - meio) <= 0.35);
    if (!porComp.has(b.componente)) porComp.set(b.componente, []);
    porComp.get(b.componente).push({ b, corte });
  }
  for (const [comp, lista] of porComp) {
    const noCorte = lista.filter((x) => x.corte !== undefined);
    if (noCorte.length < 2 || noCorte.length / lista.length < 0.8) continue;
    // Sons que tocam junto (até 0,5 s do corte) na maioria das vezes, pelo arquivo.
    const somPorArq = new Map();
    for (const { corte } of noCorte) {
      const vistos = new Set();
      for (const s of sons) {
        if (Math.abs(s.inicio - corte) > 0.5 || vistos.has(s.arquivo)) continue;
        vistos.add(s.arquivo);
        if (!somPorArq.has(s.arquivo)) somPorArq.set(s.arquivo, []);
        somPorArq.get(s.arquivo).push({ s, rel: s.inicio - corte });
      }
    }
    const sonsDoEfeito = [...somPorArq.values()]
      .filter((v) => v.length / noCorte.length >= 0.7)
      .map((v) => ({ ...semPosicao(v[0].s), duracao: v[0].s.duracao, rel: mediana(v.map((x) => x.rel)) }));
    r.cortes[comp] = {
      item: { ...semPosicao(noCorte[0].b), duracao: noCorte[0].b.duracao },
      rel: mediana(noCorte.map(({ b, corte }) => b.inicio - corte)),
      freq: noCorte.length / Math.max(1, cortes.length),
      sons: sonsDoEfeito,
    };
  }

  // Blocos com conteúdo (título, selo, etiqueta): não dá para pôr sem entender a fala, mas o Claude reaproveita.
  const vistos = new Map();
  for (const b of outrasVideo.flatMap((tr) => tr.itens)) {
    if (b.tipo !== 'bloco' || r.cortes[b.componente] || vistos.has(b.componente)) continue;
    vistos.set(b.componente, Object.keys(b.props ?? {}));
  }
  r.blocos = [...vistos].map(([componente, props]) => ({ componente, props }));
  return r;
}

// Junta as análises (a primeira é a mais recente) e fica só com o que aparece em todas.
export function aprender(analises) {
  if (analises.length < MIN_EXEMPLOS) return null;
  const [rec, ...outras] = analises;
  const emTodas = (f) => outras.every(f);
  const receita = { exemplos: analises.length, clipe: {}, fixos: [], cortes: {}, blocos: [] };
  for (const [k, v] of Object.entries(rec.clipe)) if (emTodas((a) => a.clipe[k] !== undefined)) receita.clipe[k] = v;
  // Fixo do mesmo tipo (logo, ajuste…) em todas; o arquivo do logo muda por cliente e é resolvido na hora.
  for (const f of rec.fixos) {
    const igual = (g) => g.tipo === f.tipo && (f.tipo !== 'bloco' || g.componente === f.componente);
    if (emTodas((a) => a.fixos.some(igual))) receita.fixos.push(f);
  }
  if (rec.legenda && emTodas((a) => a.legenda)) receita.legenda = rec.legenda;
  if (rec.musica && emTodas((a) => a.musica)) receita.musica = rec.musica;
  if (rec.transicao && emTodas((a) => a.transicao)) receita.transicao = rec.transicao;
  for (const [comp, c] of Object.entries(rec.cortes)) if (emTodas((a) => a.cortes[comp])) receita.cortes[comp] = c;
  receita.blocos = rec.blocos.filter((b) => emTodas((a) => a.blocos.some((x) => x.componente === b.componente)));
  const vazia = !Object.keys(receita.clipe).length && !receita.fixos.length && !receita.legenda && !receita.musica && !receita.transicao && !Object.keys(receita.cortes).length && !receita.blocos.length;
  return vazia ? null : receita;
}

// Logo de outro cliente não serve: o mesmo arquivo se existir aqui, senão uma imagem com "logo" no nome, senão a única
// imagem dos materiais.
export function resolverImagem(arquivo, materiais) {
  const imagens = materiais.filter((m) => m.tipo === 'imagem');
  if (imagens.some((m) => m.arquivo === arquivo)) return arquivo;
  const logo = imagens.find((m) => /logo|marca/i.test(m.arquivo) || /logo|marca/i.test(m.pasta ?? ''));
  if (logo) return logo.arquivo;
  return imagens.length === 1 ? imagens[0].arquivo : null;
}

// Aplica a receita numa timeline com a V1 já pré-montada. itens: as cenas do pré-montador (com a pasta de cada uma),
// para pôr o efeito de corte só na troca de etapa quando o estilo não o usa em todo corte. Devolve o que foi feito.
export function aplicarAcabamento(t, receita, { itens, duracao, materiais, narracao, novoId }) {
  const feito = [];
  const v1 = v1De(t);
  const clipes = v1.itens.filter((i) => i.tipo === 'video' || i.tipo === 'imagem').sort((a, b) => a.inicio - b.inicio);
  const pastaDe = new Map(itens.map((x) => [Math.round(x.inicio * 1000), x.pasta]));
  const trocaDeEtapa = (n) => pastaDe.get(Math.round(clipes[n].inicio * 1000)) !== pastaDe.get(Math.round(clipes[n - 1].inicio * 1000));
  const cortesDe = (freq) => {
    const todos = clipes.map((_, n) => n).slice(1);
    return freq >= 0.6 ? todos : todos.filter(trocaDeEtapa);
  };
  const faixaNova = (tipo, antesDe) => {
    const tr = { id: novoId('t'), tipo, itens: [] };
    const pos = antesDe ? t.trilhas.indexOf(antesDe) : -1;
    if (pos >= 0) t.trilhas.splice(pos, 0, tr);
    else if (tipo === 'video') t.trilhas.splice(t.trilhas.map((x) => x.tipo).lastIndexOf('video') + 1, 0, tr);
    else t.trilhas.push(tr);
    return tr;
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  if (Object.keys(receita.clipe).length) {
    for (const c of clipes) Object.assign(c, clone(receita.clipe));
    feito.push(`clipes da V1 com ${Object.keys(receita.clipe).join(', ')}`);
  }

  // Fixos logo acima da V1, abaixo de legendas e gráficos.
  const acimaDaV1 = t.trilhas[t.trilhas.indexOf(v1) + 1];
  for (const f of receita.fixos) {
    const item = { id: novoId(), ...clone(f), inicio: 0, duracao };
    if (f.tipo === 'imagem') {
      const arq = resolverImagem(f.arquivo, materiais);
      if (!arq) {
        feito.push('logo: nenhuma imagem de logo nos materiais (ponha uma com "logo" no nome)');
        continue;
      }
      item.arquivo = arq;
    }
    faixaNova('video', acimaDaV1).itens.push(item);
    feito.push(f.tipo === 'imagem' ? `logo ${item.arquivo}` : f.tipo === 'ajuste' ? 'camada de ajuste de cor' : `bloco fixo ${f.componente}`);
  }

  if (receita.musica) {
    // Só a trilha longa: efeitos sonoros curtos que estejam nos materiais ficam como estão.
    const musicas = t.trilhas.filter((tr) => tr.tipo === 'audio').flatMap((tr) => tr.itens).filter((i) => i.arquivo !== narracao && i.duracao >= Math.min(8, 0.5 * duracao));
    for (const m of musicas) Object.assign(m, clone(receita.musica));
    if (musicas.length) feito.push('música no volume do estilo');
  }

  if (receita.transicao && clipes.length > 1) {
    const { tipo, duracao: d, alinhamento, direcao, freq } = receita.transicao;
    v1.transicoes = cortesDe(freq).map((n) => ({ id: novoId('x'), tipo, duracao: d, alinhamento, ...(direcao ? { direcao } : {}), de: clipes[n - 1].id, para: clipes[n].id }));
    if (v1.transicoes.length) feito.push(`${v1.transicoes.length} transições ${tipo}`);
  }

  for (const [comp, c] of Object.entries(receita.cortes)) {
    const ns = cortesDe(c.freq);
    if (!ns.length) continue;
    const faixa = faixaNova('video');
    // Um som por faixa: whoosh e clique tocam juntos e se sobreporiam numa faixa só.
    const faixasSom = c.sons.map(() => faixaNova('audio'));
    for (const n of ns) {
      const corte = clipes[n].inicio;
      faixa.itens.push({ id: novoId(), ...clone(c.item), inicio: Math.max(0, corte + c.rel) });
      c.sons.forEach((s, k) => {
        const { rel, ...som } = s;
        faixasSom[k].itens.push({ id: novoId(), ...clone(som), inicio: Math.max(0, corte + rel) });
      });
    }
    // Efeitos em cortes próximos não podem se sobrepor na mesma faixa: encurta o anterior.
    for (const tr of [faixa, ...faixasSom]) {
      tr.itens.sort((a, b) => a.inicio - b.inicio);
      tr.itens.forEach((i, k) => {
        const prox = tr.itens[k + 1];
        if (prox && fimDe(i) > prox.inicio) i.duracao = Math.max(0.05, prox.inicio - i.inicio);
      });
      tr.itens = tr.itens.filter((i) => i.inicio < duracao);
    }
    feito.push(`${ns.length}× ${comp}${c.sons.length ? ' com som' : ''} ${c.freq >= 0.6 ? 'em cada corte' : 'nas trocas de etapa'}`);
  }
  return feito;
}
