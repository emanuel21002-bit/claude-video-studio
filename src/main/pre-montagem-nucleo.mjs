// Pré-montador: monta a V1 sem o Claude (sem gastar crédito). Corta a narração em cenas de 1 a 2 s nos limites das
// palavras e escolhe para cada cena um clipe da pasta que combina com o que está sendo dito ("Lavagem/Roda" quando a
// fala cita roda, "Aspiração" quando cita banco e tapete…). O assunto tem memória: a etapa e o lado (dentro/fora) que a
// narração citou valem até ela mudar de assunto ("agora o interior" vale para as frases seguintes). Sem pista na fala,
// segue a ordem das pastas (que costuma ser a ordem do serviço). O gancho do começo e a chamada do fim usam o resultado.
// Pasta com poucos takes não repete o mesmo take: as cenas ficam mais longas e alternam com outra pasta do mesmo
// assunto. Dentro da pasta, os takes saem espaçados (os vizinhos foram gravados em sequência e parecem iguais).
// O Claude depois só troca o que não combinar e faz o acabamento.

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palavrasDe = (s) => sem(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2);

// Grupos de palavras que significam a mesma coisa (estética automotiva, que é o uso do app).
const GRUPOS = {
  antes: ['antes', 'sujo', 'suja', 'sujeira', 'chegou', 'chegada', 'estado', 'barro', 'poeira'],
  depois: ['depois', 'resultado', 'pronto', 'pronta', 'final', 'transformacao', 'transformado', 'brilhando', 'novo', 'nova', 'entrega',
    'limpo', 'limpinho', 'cheiroso', 'cheirinho', 'impecavel', 'recem', 'zerado'],
  roda: ['roda', 'pneu', 'aro', 'caixa'],
  lavagem: ['lavagem', 'lavar', 'lava', 'lavacao', 'lavado', 'espuma', 'shampoo', 'produto', 'tecnica', 'limpeza', 'emblema', 'grade', 'cantinho'],
  enxague: ['enxague', 'enxaguar', 'agua', 'jato', 'pressao'],
  secagem: ['secagem', 'secar', 'seca', 'microfibra', 'toalha', 'toalho', 'risco', 'sopro', 'soprador'],
  cera: ['cera', 'seira', 'selante', 'brilho', 'protege', 'protecao', 'protegida', 'chuva'],
  vitrificacao: ['vitrificacao', 'vitrificar', 'vitrificado', 'ceramica', 'coating'],
  polimento: ['polimento', 'polir', 'polido', 'politriz', 'verniz', 'riscos', 'mancha', 'lixamento', 'correcao'],
  aspiracao: ['aspiracao', 'aspirar', 'aspirado', 'aspirador', 'banco', 'tapete', 'objeto', 'carpete'],
  bactericida: ['bactericida', 'batericida', 'bacteria', 'higienizacao', 'higienizar', 'higienizado', 'volante', 'macaneta', 'cambio', 'encosta', 'toca'],
  interna: ['interna', 'interno', 'interior', 'dentro', 'cabine', 'painel'],
  externa: ['externa', 'externo', 'exterior', 'fora', 'lataria', 'pintura'],
  motor: ['motor', 'cofre'],
  chassi: ['chassi', 'embaixo', 'assoalho'],
  pelicula: ['pelicula', 'insulfilm', 'vidro'],
  farol: ['farol', 'farois', 'lanterna'],
  couro: ['couro', 'hidratacao', 'hidratar'],
};
// Palavras que só valem no nome da pasta: na fala são ambíguas ("depois vem a secagem", "solta a sujeira",
// "cada produto", "pronto para receber a cera").
const SO_PASTA = new Set(['depois', 'pronto', 'pronta', 'final', 'sujeira', 'barro', 'poeira', 'estado', 'produto', 'tecnica', 'limpeza', 'caixa', 'entrega', 'seca']);
const ESTADOS = new Set(['antes', 'depois']);
const LADOS = new Set(['interna', 'externa']);
// O lado do carro de cada etapa, e a etapa "mãe" (secagem e roda fazem parte da lavagem).
const LADO_DA = { roda: 'externa', lavagem: 'externa', enxague: 'externa', secagem: 'externa', cera: 'externa', vitrificacao: 'externa',
  polimento: 'externa', motor: 'externa', chassi: 'externa', pelicula: 'externa', farol: 'externa', aspiracao: 'interna', bactericida: 'interna', couro: 'interna' };
const MAE = { roda: 'lavagem', enxague: 'lavagem' };
// Etapas do fim do serviço: sem pasta própria, mostram o "depois" do mesmo lado (o carro seco, brilhando).
const FINAIS = new Set(['secagem', 'cera', 'vitrificacao']);

const grupoDa = new Map();
for (const [g, ws] of Object.entries(GRUPOS)) for (const w of ws) grupoDa.set(w, g);
// "rodas", "bancos", "aspirados", "bactericidas"… também valem.
const grupoDe = (w, fala) => {
  if (fala && (SO_PASTA.has(w) || SO_PASTA.has(w.replace(/s$/, '')))) return null;
  return grupoDa.get(w) ?? (w.endsWith('s') ? grupoDa.get(w.slice(0, -1)) : null) ?? null;
};

// O que uma pasta mostra, pelo último nível do caminho que diz algo ("Lavagem/Depois externa" → depois, externa). As
// pastas de cima ("Lavagem/") são comuns a quase tudo e fariam "lavar" puxar qualquer uma.
function perfilDaPasta(pasta) {
  const niveis = String(pasta ?? '').split('/').reverse();
  let g = new Set();
  for (const nivel of niveis) {
    for (const w of palavrasDe(nivel)) if (grupoDe(w, false)) g.add(grupoDe(w, false));
    if (g.size) break;
  }
  const etapas = [...g].filter((x) => !ESTADOS.has(x) && !LADOS.has(x));
  const estado = [...g].find((x) => ESTADOS.has(x)) ?? null;
  let lado = [...g].find((x) => LADOS.has(x)) ?? null;
  if (!lado) {
    const lados = new Set(etapas.map((e) => LADO_DA[e]).filter(Boolean));
    if (lados.size === 1) lado = [...lados][0];
  }
  return { etapas, estado, lado };
}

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

// As palavras ditas durante a cena (pelo meio da palavra). Sem tempos de palavra, cai no texto dos segmentos.
function palavrasDaCena(c, palavras, segmentos) {
  if (palavras.length) return palavras.filter((w) => (w.inicio + w.fim) / 2 >= c.inicio && (w.inicio + w.fim) / 2 < c.fim).map((w) => w.texto).join(' ');
  return segmentos.filter((s) => s.inicio < c.fim && s.fim > c.inicio).map((s) => s.texto).join(' ');
}

const MAX_CENA_LONGA = 3; // até quanto uma cena estica quando a pasta não tem takes para todas

// materiais: [{arquivo, tipo, duracao, pasta}]; segmentos/palavras: transcrição da narração (segundos); duracao: da narração.
// Devolve { itens: clipes da V1, resumo: texto curto do que foi feito }.
export function preMontar({ materiais, segmentos = [], palavras = [], duracao, fps = 30 }) {
  const usaveis = materiais.filter((m) => (m.tipo === 'video' && m.duracao > 1) && !/^pack[: ]/i.test(m.pasta ?? ''));
  if (!usaveis.length || !(duracao > 0)) return { itens: [], resumo: 'Sem vídeos para montar.' };
  const pastas = [...new Set(usaveis.map((m) => m.pasta ?? ''))];
  const perfil = new Map(pastas.map((p) => [p, perfilDaPasta(p)]));
  const ordemNome = (a, b) => a.arquivo.localeCompare(b.arquivo, undefined, { numeric: true });
  const daPasta = new Map(pastas.map((p) => [p, usaveis.filter((m) => (m.pasta ?? '') === p).sort(ordemNome)]));
  const depois = pastas.filter((p) => perfil.get(p).estado === 'depois');
  const cobertas = new Set(pastas.flatMap((p) => perfil.get(p).etapas));
  const porPista = { fala: 0, ordem: 0, gancho: 0 };

  // 1) O assunto de cada cena e a pasta que mais combina, com a lista das outras que também servem.
  let etapaAtual = new Map(); // etapa → peso, vale até a fala mudar de assunto
  let ladoAtual = null;
  let estadoAtual = null;
  let topoAnterior = null;
  const cenas = cenasDaFala(palavras, duracao).map((c, n) => {
    const fracao = (c.inicio + c.fim) / 2 / duracao;
    const texto = palavrasDaCena(c, palavras, segmentos);
    const conta = new Map();
    for (const w of palavrasDe(texto)) {
      const g = grupoDe(w, true);
      if (g) conta.set(g, (conta.get(g) ?? 0) + 1);
    }
    const etapasDaCena = [...conta].filter(([g]) => !ESTADOS.has(g) && !LADOS.has(g));
    const ladosDaCena = [...LADOS].filter((l) => conta.has(l));
    const estadoDaCena = conta.has('antes') && !conta.has('depois') ? 'antes' : conta.has('depois') && !conta.has('antes') ? 'depois' : null;
    const semFala = !texto.trim();
    const gancho = (c.inicio < 4 || fracao > 0.8 || semFala) && depois.length > 0;
    // O gancho fala do vídeo todo ("limpo por fora e por dentro"): não muda o assunto das cenas seguintes.
    if (!gancho) {
      if (etapasDaCena.length) {
        const principal = etapasDaCena.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
        const novoLado = LADO_DA[principal] ?? ladoAtual;
        if (novoLado !== ladoAtual || !etapasDaCena.some(([e]) => etapaAtual.has(e))) estadoAtual = null;
        etapaAtual = new Map(etapasDaCena);
        ladoAtual = novoLado;
      }
      if (ladosDaCena.length === 1) {
        // Mudou de lado sem dizer a etapa ("agora o interior"): a etapa de antes não vale mais.
        if (ladoAtual !== ladosDaCena[0]) {
          if (!etapasDaCena.length) etapaAtual = new Map();
          estadoAtual = null;
        }
        ladoAtual = ladosDaCena[0];
      }
      if (estadoDaCena) estadoAtual = estadoDaCena; // "tapete limpo" vale até mudar de assunto
    }
    const estado = estadoDaCena ?? (gancho ? null : estadoAtual);
    const ambos = ladosDaCena.length === 2;
    const persistiu = !etapasDaCena.length;
    // Só o lado lembrado, sem etapa nem estado, não basta para escolher a pasta (cai na ordem das pastas).
    const ladoValido = gancho ? (ladosDaCena.length === 1 ? ladosDaCena[0] : null) : etapaAtual.size || ladosDaCena.length || estado ? ladoAtual : null;

    const nota = (p, { estadoForcado } = {}) => {
      const f = perfil.get(p);
      let s = 0;
      let direto = 0;
      for (const e of f.etapas) direto += (etapaAtual.get(e) ?? 0) * (persistiu ? 0.6 : 1);
      if (!direto) for (const [e, k] of etapaAtual) if (MAE[e] && f.etapas.includes(MAE[e])) direto += 0.5 * k * (persistiu ? 0.6 : 1);
      let finalSemPasta = false;
      if (f.estado === 'depois') {
        for (const [e, k] of etapaAtual) {
          if (FINAIS.has(e) && !cobertas.has(e)) {
            direto += k * (persistiu ? 0.6 : 1);
            finalSemPasta = true;
          }
        }
      }
      s += 2 * direto;
      if (ladoValido && f.lado && !ambos) s += f.lado === ladoValido ? 1.5 : -4;
      const est = estadoForcado ?? estado;
      if (est) s += f.estado === est ? 3 : f.estado ? -2 : 0;
      else if (f.estado && !finalSemPasta) s -= 1; // no meio do serviço, o processo vale mais que o antes/depois
      return s;
    };
    const notas = new Map(pastas.map((p) => [p, nota(p)]));
    // Subpasta citada ganha da pasta de cima ("Lavagem/Roda" quando a fala diz roda, mesmo falando de lavagem).
    for (const p of pastas) {
      if (notas.get(p) > 0 && pastas.some((q) => q !== p && notas.get(q) > 0 && p.startsWith(q + '/'))) notas.set(p, notas.get(p) + 1.5);
    }
    let ranking;
    if (gancho) {
      // Gancho (primeiros 4 s), chamada final (último quinto) e trechos sem fala mostram o resultado; o lado segue a fala.
      ranking = depois.map((p) => [p, nota(p, { estadoForcado: 'depois' })]);
      porPista.gancho++;
    } else {
      ranking = [...notas].filter(([, s]) => s > 0);
      if (ranking.length) porPista.fala++;
      else {
        // Ordem das pastas acompanhando o andamento do vídeo (as do "depois" ficam para o fim).
        const meio = pastas.filter((p) => !depois.includes(p));
        const lista = meio.length ? meio : pastas;
        ranking = [[lista[Math.min(lista.length - 1, Math.floor(fracao * lista.length))], 0]];
        porPista.ordem++;
      }
    }
    // Empate: no gancho alterna entre as pastas do resultado; no resto fica na da cena anterior (sem pula-pula).
    const pref = (p) => (gancho ? -((depois.indexOf(p) - n + depois.length * 99) % depois.length) : p === topoAnterior ? 1 : 0);
    ranking.sort((a, b) => b[1] - a[1] || pref(b[0]) - pref(a[0]));
    topoAnterior = ranking[0][0];
    return { ...c, n, ranking };
  });

  // 2) Cenas seguidas da mesma pasta formam um trecho. Cada cena pega um take novo ou um trecho ainda não usado de um
  //    take longo (é outra imagem). Se a pasta não tem o bastante, junta cenas (até MAX_CENA_LONGA s); o que ainda
  //    faltar vai para outra pasta que combine quase tão bem com a fala, e só em último caso repete imagem.
  const usos = new Map();
  const trechosUsados = new Map(); // arquivo → [[início, fim]] que já apareceram
  const ultimoUso = new Map(); // arquivo → índice da cena em que apareceu por último
  // O ponto de corte mais longe do que já apareceu do take (pula o primeiro meio segundo, câmera acomodando).
  // folga: distância até o trecho usado mais perto (Infinity se o take ainda não apareceu).
  const melhorCorte = (m, dur) => {
    const fimMax = Math.max(0, m.duracao - dur - 0.1);
    const usados = trechosUsados.get(m.arquivo) ?? [];
    if (!usados.length) return { corte: Math.min(0.5, fimMax), folga: Infinity };
    let melhor = { corte: Math.min(0.5, fimMax), folga: -Infinity };
    for (let x = Math.min(0.5, fimMax); x <= fimMax + 1e-9; x += 0.25) {
      const folga = Math.min(...usados.map(([a, b]) => (x + dur <= a ? a - x - dur : x >= b ? x - b : -1)));
      if (folga > melhor.folga) melhor = { corte: x, folga };
    }
    return melhor;
  };
  const MIN_SALTO = 1; // um trecho do mesmo take só conta como imagem nova se ficar a 1 s do que já apareceu
  const trechoNovo = (m, dur) => melhorCorte(m, dur).folga >= MIN_SALTO;
  const pedacos = (p, dur) => daPasta.get(p).reduce((n, m) => n + (usos.get(m.arquivo) ? (trechoNovo(m, dur) ? Math.max(1, Math.floor((melhorCorte(m, dur).folga - MIN_SALTO) / (dur + MIN_SALTO)) + 1) : 0) : Math.max(1, Math.floor((m.duracao - 0.6) / (dur + MIN_SALTO)))), 0);
  const trechos = [];
  for (const c of cenas) {
    const p = c.ranking[0][0];
    const ult = trechos.at(-1);
    if (ult && ult.pasta === p) ult.cenas.push(c);
    else trechos.push({ pasta: p, cenas: [c] });
  }
  // Take novo e longe (no nome) dos já usados da pasta; senão um trecho não usado de um take que já apareceu (o que
  // apareceu há mais tempo). Com repetir = true, aceita repetir imagem (o menos usado e há mais tempo).
  const escolher = (p, dur, anterior, n, repetir = false) => {
    const lista = daPasta.get(p);
    const usadosIdx = lista.map((m, i) => (usos.get(m.arquivo) ? i : -1)).filter((i) => i >= 0);
    const longe = ({ i }) => (usadosIdx.length ? Math.min(...usadosIdx.map((j) => Math.abs(i - j))) : lista.length - i);
    const comI = lista.map((m, i) => ({ m, i })).filter(({ m }) => m.arquivo !== anterior);
    const novos = comI.filter(({ m }) => !usos.get(m.arquivo) && m.duracao >= dur + 0.1);
    if (novos.length) return novos.reduce((a, b) => (longe(b) > longe(a) ? b : a)).m;
    const parte = comI.filter(({ m }) => usos.get(m.arquivo) && trechoNovo(m, dur) && n - ultimoUso.get(m.arquivo) > 2);
    if (parte.length) return parte.reduce((a, b) => (ultimoUso.get(b.m.arquivo) < ultimoUso.get(a.m.arquivo) ? b : a)).m;
    if (!repetir) return null;
    const curtos = comI.filter(({ m }) => !usos.get(m.arquivo));
    if (curtos.length) return curtos[0].m;
    if (!comI.length) return null;
    const custo = ({ m }) => (usos.get(m.arquivo) ?? 0) * 100 - (n - (ultimoUso.get(m.arquivo) ?? -99));
    return comI.reduce((a, b) => (custo(b) < custo(a) ? b : a)).m;
  };

  const itens = [];
  const quadro = (x) => Math.round(x * fps) / fps;
  let anterior = null;
  let repeticoes = 0;
  for (const tr of trechos) {
    let grupo = tr.cenas;
    const total = grupo.at(-1).fim - grupo[0].inicio;
    const disponiveis = pedacos(tr.pasta, total / grupo.length);
    if (grupo.length > disponiveis) {
      const maiorTake = Math.max(...daPasta.get(tr.pasta).map((m) => m.duracao - 0.6));
      const teto = Math.max(2, Math.min(MAX_CENA_LONGA, maiorTake));
      const alvo = Math.min(grupo.length, Math.max(disponiveis, Math.ceil(total / teto)));
      grupo = juntar(grupo, alvo);
    }
    for (const c of grupo) {
      const dur = c.fim - c.inicio;
      let m = escolher(tr.pasta, dur, anterior, c.n);
      let pastaUsada = tr.pasta;
      if (!m) {
        // Outra pasta que combine quase tão bem com a fala.
        const topo = c.ranking[0][1];
        for (const [p, s] of c.ranking.slice(1)) {
          if (s < topo - 1.5 || (s <= 0 && topo > 0)) break;
          if ((m = escolher(p, dur, anterior, c.n))) {
            pastaUsada = p;
            break;
          }
        }
      }
      if (!m) m = escolher(tr.pasta, dur, anterior, c.n, true);
      if (!m) for (const [p] of c.ranking.slice(1)) if ((m = escolher(p, dur, anterior, c.n, true))) { pastaUsada = p; break; }
      if (!m) m = daPasta.get(tr.pasta)[0];
      const vez = usos.get(m.arquivo) ?? 0;
      usos.set(m.arquivo, vez + 1);
      ultimoUso.set(m.arquivo, c.n);
      const { corte, folga } = melhorCorte(m, dur);
      if (vez && folga < MIN_SALTO) repeticoes++;
      trechosUsados.set(m.arquivo, [...(trechosUsados.get(m.arquivo) ?? []), [corte, corte + dur]]);
      // `pasta` é o assunto do trecho (o acabamento põe as transições nas trocas de assunto, não a cada alternância).
      itens.push({ inicio: quadro(c.inicio), duracao: quadro(c.fim) - quadro(c.inicio), arquivo: m.arquivo, corteInicio: Math.round(corte * 100) / 100, pasta: tr.pasta, ...(pastaUsada !== tr.pasta ? { pastaClipe: pastaUsada } : {}) });
      anterior = m.arquivo;
    }
  }
  const repetidos = repeticoes;
  const resumo = `${itens.length} cenas em ${duracao.toFixed(1)} s; clipe escolhido pela fala em ${porPista.fala}, pelo resultado (gancho/final) em ${porPista.gancho} e pela ordem das pastas em ${porPista.ordem}${repetidos ? `; ${repetidos} cenas repetem imagem (pastas com poucos takes; troque se tiver outro material)` : ''}.`;
  return { itens, resumo };
}

// Junta cenas seguidas em `alvo` cenas de duração parecida, cortando só onde já havia corte (fim de palavra).
function juntar(cenas, alvo) {
  if (alvo >= cenas.length) return cenas;
  const inicio = cenas[0].inicio;
  const total = cenas.at(-1).fim - inicio;
  const out = [];
  let atual = null;
  cenas.forEach((c, i) => {
    if (!atual) atual = { ...c };
    else atual.fim = c.fim;
    const faltamGrupos = alvo - out.length - 1; // grupos ainda por formar depois deste
    const sobram = cenas.length - i - 1;
    if (faltamGrupos > 0 && sobram >= faltamGrupos && (sobram === faltamGrupos || atual.fim - inicio >= (total * (out.length + 1)) / alvo - 0.4)) {
      out.push(atual);
      atual = null;
    }
  });
  if (atual) out.push(atual);
  return out;
}
