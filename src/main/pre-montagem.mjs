import fs from 'node:fs';
import path from 'node:path';
import { lerTimeline, gravarTimeline, novoId, gerarLegendas } from './timeline.mjs';
import { lerProjeto, gravarProjeto, caminhoTimeline, caminhoAssets, listarProjetos } from './workspace.mjs';
import { preMontar } from './pre-montagem-nucleo.mjs';
import { analisar, aprender, aplicarAcabamento } from './acabamento-nucleo.mjs';

const BLOCOS_VAZIO = /export const blocos[^=]*=\s*\{\s*\}\s*;/;

// Timelines prontas do mesmo estilo (as mais recentes primeiro). "Personalizado" só junta as de texto igual.
function exemplosDoEstilo(p, maximo = 3) {
  if (!p.estiloId) return [];
  const mesmo = (x) => x.estiloId === p.estiloId && (p.estiloId !== 'personalizado' || (x.estiloTexto ?? '') === (p.estiloTexto ?? ''));
  const lista = [];
  for (const x of listarProjetos()) {
    if (x.id === p.id || !x.timeline || !mesmo(x)) continue;
    const arq = path.join(caminhoTimeline(x.id), 'timeline.json');
    try {
      const t = JSON.parse(fs.readFileSync(arq, 'utf8'));
      const v1 = t.trilhas.find((tr) => tr.id === 'video' && tr.tipo === 'video') ?? t.trilhas.find((tr) => tr.tipo === 'video');
      // Pronta: a V1 foi montada e há camadas por cima (não é uma timeline recém-criada nem só pré-montada).
      const camadas = t.trilhas.filter((tr) => tr.tipo === 'video' && tr !== v1).reduce((n, tr) => n + tr.itens.length, 0);
      if ((v1?.itens.length ?? 0) < 5 || !camadas) continue;
      lista.push({ vista: x, t, quando: fs.statSync(arq).mtimeMs });
    } catch {}
  }
  return lista.sort((a, b) => b.quando - a.quando).slice(0, maximo);
}

// Os sons do efeito de corte vêm de um pack ou dos materiais do vídeo anterior: liga o mesmo arquivo aqui, sem
// sobrescrever nada. Os que não dá para trazer saem da receita.
function trazerSons(id, receita, exemplos) {
  const p = lerProjeto(id);
  const assets = caminhoAssets(id);
  let novos = 0;
  for (const c of Object.values(receita.cortes)) {
    c.sons = c.sons.flatMap((s) => {
      for (const { vista } of exemplos) {
        const origem = vista.materiais?.find((m) => m.arquivo === s.arquivo);
        if (!origem) continue;
        const aqui = p.materiais.find((m) => (origem.pack ? m.pack === origem.pack && m.arquivoPack === origem.arquivoPack : m.original && m.original === origem.original));
        if (aqui) return [{ ...s, arquivo: aqui.arquivo }];
        const destino = path.join(assets, s.arquivo);
        const fonte = path.join(caminhoAssets(vista.id), s.arquivo);
        if (fs.existsSync(destino) || !fs.existsSync(fonte)) continue;
        try {
          fs.linkSync(fonte, destino);
        } catch {
          fs.copyFileSync(fonte, destino);
        }
        p.materiais.push({ ...origem });
        novos++;
        return [s];
      }
      return [];
    });
  }
  if (novos) gravarProjeto(p);
}

// Monta a V1 da timeline pela narração transcrita, sem o Claude (ver pre-montagem-nucleo.mjs), e aplica o acabamento
// que o estilo sempre usa nos vídeos anteriores (ver acabamento-nucleo.mjs). Só age numa timeline com narração,
// transcrição e a V1 vazia. Devolve o resumo para a primeira mensagem do Claude, ou null.
export function aplicarPreMontagem(id) {
  const p = lerProjeto(id);
  if (!p.timeline || !p.narracao?.duracao) return null;
  let tr;
  try {
    tr = JSON.parse(fs.readFileSync(path.join(caminhoTimeline(id), 'transcricao.json'), 'utf8'));
  } catch {
    return null;
  }
  const t = lerTimeline(id);
  const v1 = t.trilhas.find((x) => x.id === 'video') ?? t.trilhas.find((x) => x.tipo === 'video');
  if (!v1 || v1.itens.length) return null;
  const duracao = p.narracao.duracao;
  const { itens, resumo } = preMontar({ materiais: p.materiais, segmentos: tr.segmentos, palavras: tr.palavras, duracao, fps: t.fps });
  if (!itens.length) return null;
  v1.itens = itens.map(({ inicio, duracao: d, arquivo, corteInicio }) => ({ id: novoId(), tipo: 'video', arquivo, inicio, duracao: d, ajuste: 'cover', corteInicio, volume: 0 }));
  // A música não passa do fim da narração.
  for (const tr2 of t.trilhas) {
    if (tr2.id !== 'trilha') continue;
    for (const i of tr2.itens) i.duracao = Math.min(i.duracao, duracao - i.inicio);
    tr2.itens = tr2.itens.filter((i) => i.duracao > 0.1);
  }
  const base = JSON.parse(JSON.stringify(t));
  let acabamento = null;
  try {
    acabamento = preAcabar(id, p, t, itens, duracao);
  } catch (e) {
    // Fica só a pré-montagem; o Claude faz o acabamento.
    gravarTimeline(id, base);
    return resumo + ` (O pré-acabamento falhou: ${e.message.split('\n')[0]}. Faça o acabamento você.)`;
  }
  if (!acabamento) gravarTimeline(id, t);
  return resumo + (acabamento ? textoDoAcabamento(acabamento) : '');
}

function preAcabar(id, p, t, itens, duracao) {
  const exemplos = exemplosDoEstilo(p);
  const receita = aprender(exemplos.map((e) => analisar(e.t, { narracao: e.vista.narracao?.arquivo })));
  if (!receita) return null;
  trazerSons(id, receita, exemplos);
  const atual = lerProjeto(id);
  // Os componentes (light leak, selo, título…) do vídeo mais recente do estilo, se este ainda não tem nenhum.
  let blocosDe = null;
  const blocosAqui = path.join(caminhoTimeline(id), 'src', 'blocos.tsx');
  const semBlocos = () => !fs.existsSync(blocosAqui) || BLOCOS_VAZIO.test(fs.readFileSync(blocosAqui, 'utf8'));
  if (Object.keys(receita.cortes).length || receita.blocos.length || receita.fixos.some((f) => f.tipo === 'bloco')) {
    const fonte = exemplos.find((e) => fs.existsSync(path.join(caminhoTimeline(e.vista.id), 'src', 'blocos.tsx')));
    if (semBlocos() && fonte) {
      fs.mkdirSync(path.dirname(blocosAqui), { recursive: true });
      fs.copyFileSync(path.join(caminhoTimeline(fonte.vista.id), 'src', 'blocos.tsx'), blocosAqui);
      const agora = new Date();
      fs.utimesSync(blocosAqui, agora, agora); // a cópia mantém a data do original
      if (!semBlocos()) blocosDe = fonte.vista.rotulo;
    }
    if (semBlocos()) {
      receita.cortes = {};
      receita.fixos = receita.fixos.filter((f) => f.tipo !== 'bloco');
      receita.blocos = [];
    }
  }
  const feito = aplicarAcabamento(t, receita, { itens, duracao, materiais: atual.materiais, narracao: p.narracao.arquivo, novoId });
  gravarTimeline(id, t);
  if (receita.legenda) {
    const { estilo, x, y, entrada, saida, maxPalavras } = receita.legenda;
    gerarLegendas(id, { estilo, x, y, maxPalavras });
    if (entrada || saida) {
      const t2 = lerTimeline(id);
      for (const i of t2.trilhas.flatMap((x2) => x2.itens)) {
        if (i.tipo !== 'legenda') continue;
        if (entrada) i.entrada = entrada;
        if (saida) i.saida = saida;
      }
      gravarTimeline(id, t2);
    }
    feito.push('legendas no estilo');
  }
  return { feito, blocosDe, blocos: receita.blocos, exemplos: receita.exemplos };
}

function textoDoAcabamento({ feito, blocosDe, blocos, exemplos }) {
  let s = ` O app também já aplicou o que este estilo sempre usa (aprendido de ${exemplos} vídeos anteriores dele): ${feito.join('; ') || 'nada'}. Não refaça isso.`;
  if (blocosDe) s += ` src/blocos.tsx já tem os componentes do estilo (copiados de "${blocosDe}"): use-os, não reescreva nem leia o arquivo inteiro.`;
  if (blocos?.length) s += ` Falta o que depende da fala, com estes componentes: ${blocos.map((b) => `${b.componente} {${b.props.join(', ')}}`).join('; ')}.`;
  return s;
}
