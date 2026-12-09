// Pré-montador: monta a V1 sem o Claude (sem gastar crédito). Corta a narração em cenas de 1 a 2 s nos limites das
// palavras e escolhe para cada cena um clipe da pasta que combina com o que está sendo dito ("Lavagem/Roda" quando a
// fala cita roda, "Aspiração" quando cita banco e tapete…). Sem pista na fala, segue a ordem das pastas (que costuma
// ser a ordem do serviço) conforme o vídeo avança. O gancho do começo e a chamada do fim usam o "depois"/resultado.
// O Claude depois só troca o que não combinar e faz o acabamento.

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palavrasDe = (s) => sem(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2);

// Grupos de palavras que significam a mesma etapa (estética automotiva, que é o uso do app).
const GRUPOS = [
  ['antes', 'sujo', 'suja', 'sujeira', 'chegou', 'chegada', 'estado', 'barro', 'poeira'],
  ['depois', 'resultado', 'pronto', 'pronta', 'final', 'transformacao', 'transformado', 'brilhando', 'novo', 'nova', 'entrega'],
  ['roda', 'rodas', 'pneu', 'pneus', 'aro', 'aros', 'caixa'],
  ['lavagem', 'lavar', 'lava', 'lavacao', 'lavado', 'espuma', 'shampoo', 'produto', 'tecnica', 'limpeza', 'emblema', 'grade', 'cantinhos'],
  ['enxague', 'enxaguar', 'agua', 'jato', 'alta', 'pressao'],
  ['secagem', 'secar', 'seca', 'microfibra', 'toalha', 'toalho', 'risco', 'sopro', 'soprador'],
  ['cera', 'selante', 'brilho', 'protege', 'protecao', 'protegida', 'chuva', 'sol'],
  ['vitrificacao', 'vitrificar', 'vitrificado', 'ceramica', 'coating'],
  ['polimento', 'polir', 'polido', 'politriz', 'verniz', 'riscos', 'manchas', 'lixamento', 'correcao'],
  ['aspiracao', 'aspirar', 'aspirado', 'aspirador', 'banco', 'bancos', 'tapete', 'tapetes', 'objeto', 'carpete'],
  ['bactericida', 'batericida', 'bacteria', 'bacterias', 'higienizacao', 'higienizar', 'higienizado', 'volante', 'macaneta', 'mao', 'encosta'],
  ['interna', 'interno', 'interior', 'dentro', 'cabine', 'painel'],
  ['externa', 'externo', 'fora', 'lataria', 'pintura'],
  ['motor', 'cofre'],
  ['chassi', 'embaixo', 'baixo', 'assoalho'],
  ['pelicula', 'insulfilm', 'vidro', 'vidros'],
  ['farol', 'farois', 'lanterna', 'lanternas'],
  ['couro', 'hidratacao', 'hidratar'],
];
const grupoDa = new Map();
GRUPOS.forEach((g, n) => g.forEach((w) => grupoDa.set(w, n)));

// Grupos que uma pasta representa, pelo último nível do caminho ("Lavagem/Depois externa" → depois, externa). As pastas
// de cima ("Lavagem/") são comuns a quase tudo e fariam "lavar" puxar qualquer uma; só contam se o último não diz nada.
function gruposDaPasta(pasta) {
  const niveis = String(pasta ?? '').split('/').reverse();
  for (const nivel of niveis) {
    const g = new Set();
    for (const w of palavrasDe(nivel)) if (grupoDa.has(w)) g.add(grupoDa.get(w));
    if (g.size) return g;
  }
  return new Set();
}
const GRUPO_DEPOIS = grupoDa.get('depois');

// Cortes: cenas de 1 a 2 s (alvo 1,5) que terminam no fim de uma palavra; o último trecho vai até `duracao`.
export function cenasDaFala(palavras, duracao, { min = 1, max = 2, alvo = 1.5 } = {}) {
  const fins = palavras.map((p) => p.fim).filter((f) => f > 0 && f < duracao).sort((a, b) => a - b);
  const cenas = [];
  let t = 0;
  while (duracao - t > max) {
    // O fim de palavra mais perto do alvo dentro da janela [min, max]; sem nenhum (silêncio longo), corta no alvo.
    const dentro = fins.filter((f) => f - t >= min && f - t <= max);
    const fim = dentro.length ? dentro.reduce((a, b) => (Math.abs(b - t - alvo) < Math.abs(a - t - alvo) ? b : a)) : t + alvo;
    cenas.push({ inicio: t, fim });
    t = fim;
  }
  if (duracao - t > 0.05) {
    // Sobra curta demais: junta com a anterior, e se passar de max divide as duas ao meio.
    if (duracao - t < min && cenas.length) {
      const ult = cenas.pop();
      if (duracao - ult.inicio > max) {
        const meio = (ult.inicio + duracao) / 2;
        cenas.push({ inicio: ult.inicio, fim: meio }, { inicio: meio, fim: duracao });
      } else cenas.push({ inicio: ult.inicio, fim: duracao });
    } else cenas.push({ inicio: t, fim: duracao });
  }
  return cenas;
}

// O que é dito durante a cena (a frase em andamento conta: a cena mostra o assunto da frase).
function textoDaCena(c, segmentos) {
  return segmentos.filter((s) => s.inicio < c.fim && s.fim > c.inicio).map((s) => s.texto).join(' ');
}

// materiais: [{arquivo, tipo, duracao, pasta}]; segmentos/palavras: transcrição da narração (segundos); duracao: da narração.
// Devolve { itens: clipes da V1, resumo: texto curto do que foi feito }.
export function preMontar({ materiais, segmentos = [], palavras = [], duracao, fps = 30 }) {
  const usaveis = materiais.filter((m) => (m.tipo === 'video' && m.duracao > 1) && !/^pack[: ]/i.test(m.pasta ?? ''));
  if (!usaveis.length || !(duracao > 0)) return { itens: [], resumo: 'Sem vídeos para montar.' };
  const pastas = [...new Set(usaveis.map((m) => m.pasta ?? ''))];
  const doGrupo = new Map(pastas.map((p) => [p, gruposDaPasta(p)]));
  const daPasta = new Map(pastas.map((p) => [p, usaveis.filter((m) => (m.pasta ?? '') === p)]));
  const depois = pastas.filter((p) => doGrupo.get(p).has(GRUPO_DEPOIS));
  const cenas = cenasDaFala(palavras, duracao);
  const usos = new Map();
  const itens = [];
  let anterior = null;
  let pastaAnterior = null;
  const quadro = (x) => Math.round(x * fps) / fps;
  const porPista = { fala: 0, ordem: 0, gancho: 0 };
  cenas.forEach((c, n) => {
    const fracao = (c.inicio + c.fim) / 2 / duracao;
    const texto = textoDaCena(c, segmentos);
    const gruposFala = new Map();
    for (const w of palavrasDe(texto)) if (grupoDa.has(w)) gruposFala.set(grupoDa.get(w), (gruposFala.get(grupoDa.get(w)) ?? 0) + 1);
    // Pontos de cada pasta: quantas palavras da fala caem nos grupos dela; empate fica com a que já estava (continuidade).
    const nota = new Map();
    for (const p of pastas) {
      let s = 0;
      for (const g of doGrupo.get(p)) s += gruposFala.get(g) ?? 0;
      if (p === pastaAnterior) s += 0.5 * (s > 0);
      nota.set(p, s);
    }
    // Subpasta citada ganha da pasta de cima ("Lavagem/Roda" quando a fala diz roda, mesmo falando de lavagem).
    for (const p of pastas) if (nota.get(p) > 0 && pastas.some((q) => q !== p && nota.get(q) > 0 && p.startsWith(q + '/'))) nota.set(p, nota.get(p) + 1.5);
    let melhor = null;
    let pontos = 0;
    for (const p of pastas) if (nota.get(p) > pontos) [melhor, pontos] = [p, nota.get(p)];
    // Gancho (primeiros 4 s), chamada final (último quinto) e trechos sem fala mostram o resultado, como o editor faz.
    // Entre as pastas do resultado, "interna"/"externa" seguem a fala; sem pista, alternam.
    const semFala = !texto.trim();
    const gancho = c.inicio < 4 || fracao > 0.8 || semFala;
    let pasta = null;
    if (gancho && depois.length) {
      const pontoDe = (p) => [...doGrupo.get(p)].reduce((a, g) => a + (gruposFala.get(g) ?? 0), 0);
      const ordenadas = [...depois].sort((a, b) => pontoDe(b) - pontoDe(a));
      pasta = pontoDe(ordenadas[0]) > 0 ? ordenadas[0] : depois[n % depois.length];
      porPista.gancho++;
    } else if (melhor) {
      pasta = melhor;
      porPista.fala++;
    } else {
      // Ordem das pastas acompanhando o andamento do vídeo (as do "depois" ficam para o fim).
      const meio = pastas.filter((p) => !depois.includes(p));
      const lista = meio.length ? meio : pastas;
      pasta = lista[Math.min(lista.length - 1, Math.floor(fracao * lista.length))];
      porPista.ordem++;
    }
    // O clipe menos usado da pasta, sem repetir o da cena anterior.
    const opcoes = [...daPasta.get(pasta)].sort((a, b) => (usos.get(a.arquivo) ?? 0) - (usos.get(b.arquivo) ?? 0));
    const m = opcoes.find((x) => x.arquivo !== anterior) ?? opcoes[0];
    const vez = usos.get(m.arquivo) ?? 0;
    usos.set(m.arquivo, vez + 1);
    const dur = c.fim - c.inicio;
    // Cada uso pega outro trecho do clipe; pula o primeiro meio segundo (câmera acomodando).
    const livre = Math.max(0, m.duracao - dur - 0.3);
    const corte = livre <= 0.5 ? 0 : Math.min(livre, 0.5 + ((vez * (dur + 1)) % Math.max(0.01, livre - 0.5)));
    itens.push({ inicio: quadro(c.inicio), duracao: quadro(c.fim) - quadro(c.inicio), arquivo: m.arquivo, corteInicio: Math.round(corte * 100) / 100, pasta });
    anterior = m.arquivo;
    pastaAnterior = pasta;
  });
  const resumo = `${itens.length} cenas de 1 a 2 s em ${duracao.toFixed(1)} s; clipe escolhido pela fala em ${porPista.fala}, pelo resultado (gancho/final) em ${porPista.gancho} e pela ordem das pastas em ${porPista.ordem}.`;
  return { itens, resumo };
}
