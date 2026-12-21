// Volta do Premiere: o FCP XML (xmeml) que o Premiere exporta vira um OTIO no formato que deOtio (otio.mjs) já lê,
// e os textos e legendas do app (que não vão como clipes) seguem os cortes feitos lá.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------- XML mínimo (o xmeml do Premiere é bem formado e sem namespaces) ----------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const desescapar = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));

export function lerXml(texto) {
  const raiz = { nome: '#', attrs: {}, filhos: [], texto: '' };
  const pilha = [raiz];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(texto))) {
    const topo = pilha.at(-1);
    if (m[1] != null) topo.texto += m[1];
    else if (m[2]) pilha.length > 1 && pilha.pop();
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = desescapar(a[2] ?? a[3]);
      const no = { nome: m[3], attrs, filhos: [], texto: '' };
      topo.filhos.push(no);
      if (!m[5]) pilha.push(no);
    } else if (m[6]) topo.texto += desescapar(m[6]);
  }
  return raiz;
}

const filho = (no, nome) => no?.filhos.find((f) => f.nome === nome);
const filhos = (no, nome) => no?.filhos.filter((f) => f.nome === nome) ?? [];
const txt = (no, ...nomes) => {
  for (const n of nomes) no = filho(no, n);
  return no?.texto.trim();
};
const num = (no, ...nomes) => {
  const v = txt(no, ...nomes);
  return v == null || v === '' ? null : Number(v);
};

function taxa(no, padrao) {
  const r = filho(no, 'rate');
  const base = num(r, 'timebase');
  if (!base) return padrao;
  return txt(r, 'ntsc') === 'TRUE' ? (base * 1000) / 1001 : base;
}

// "file://localhost/D%3a/Pasta/x.mp4" -> "D:/Pasta/x.mp4"
function caminhoDoPathurl(url) {
  let p = decodeURIComponent(url.replace(/^file:\/\/(localhost)?/i, ''));
  if (/^\/[a-z]:/i.test(p)) p = p.slice(1);
  return path.normalize(p);
}

const TRANSICOES = [
  [/dissol|dissolve|cruzad/i, 'cross_dissolve'],
  [/branco|white/i, 'dip_to_white'],
  [/preto|black/i, 'dip_to_black'],
];
const EXT_VIDEO = /\.(mp4|mov|m4v|mkv|webm|avi|mts|m2ts|mxf)$/i;
const ID_NO_NOME = /\s*⟦([^⟧]+)⟧$/;

const rt = (s, fps) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: fps, value: s * fps });
const faixa = (ini, dur, fps) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: rt(ini, fps), duration: rt(dur, fps) });

// original: a timeline do app que foi para o Premiere; dá os nomes das trilhas pelos ids ⟦…⟧ dos clipes.
// Devolve { otio, largura, altura, fps, avisos, trechos }.
export function otioDoFcpXml(texto, original) {
  const raiz = lerXml(texto);
  const seq = achar(raiz, 'sequence');
  if (!seq) throw new Error('O XML não tem uma sequência do Premiere.');
  const fps = taxa(seq, 30);
  const midia = filho(seq, 'media');
  const sc = filho(filho(filho(midia, 'video'), 'format'), 'samplecharacteristics');
  const avisos = [];
  const arquivos = new Map(); // id do <file> -> caminho (o Premiere só escreve o pathurl na primeira vez)
  const ondeEsta = new Map((original?.trilhas ?? []).flatMap((tr) => tr.itens.map((i) => [i.id, tr])));
  const ehVideoDoApp = (id) => ondeEsta.get(id)?.itens.find((i) => i.id === id)?.tipo === 'video';
  const doArquivo = (caminho, entrada) => {
    const base = path.parse(caminho).name;
    return [...ondeEsta.values()].flatMap((tr) => tr.itens).find((i) => i.arquivo && path.parse(i.arquivo).name === base
      && entrada >= (i.corteInicio ?? 0) - 0.02 && entrada < (i.corteInicio ?? 0) + i.duracao * (i.velocidade ?? 1))?.id;
  };
  let ignorados = 0;
  const trechos = []; // pedaços dos clipes que já estavam no app: do tempo antigo ao novo (para seguirCortes)

  const lerTrilha = (tr, audio, n) => {
    const pecas = []; // { ini, fim, clipe } e transições
    for (const el of tr.filhos) {
      if (el.nome === 'transitionitem') {
        const ini = num(el, 'start');
        const fim = num(el, 'end');
        const alin = txt(el, 'alignment') ?? 'center';
        const corte = /^start/.test(alin) ? ini : /^end/.test(alin) ? fim : (ini + fim) / 2;
        const nome = txt(el, 'effect', 'name') ?? '';
        pecas.push({ transicao: true, ini, fim, corte, alin, tipo: TRANSICOES.find(([re]) => re.test(nome))?.[1] ?? 'cross_dissolve' });
        continue;
      }
      if (el.nome !== 'clipitem') {
        if (el.nome === 'generatoritem') ignorados++;
        continue;
      }
      const f = filho(el, 'file');
      const fid = f?.attrs.id;
      const url = txt(f, 'pathurl');
      if (fid && url) arquivos.set(fid, caminhoDoPathurl(url));
      const caminho = url ? caminhoDoPathurl(url) : arquivos.get(fid);
      let nome = txt(el, 'name') ?? '';
      const entrada = num(el, 'in') / taxa(el, fps);
      // Sem o ⟦id⟧ no nome (o Premiere pode renomear): acha o item do app pelo arquivo e pelo trecho da mídia.
      const id = nome.match(ID_NO_NOME)?.[1] ?? (caminho && doArquivo(caminho, entrada));
      if (id && !ID_NO_NOME.test(nome)) nome += ` ⟦${id}⟧`;
      if (id === 'camada') continue; // textos e legendas renderizados na ida: voltam do próprio app
      if (!caminho) {
        ignorados++;
        continue;
      }
      const vel = filhos(el, 'filter').map((x) => filho(x, 'effect')).find((e) => txt(e, 'effectid') === 'timeremap');
      const speed = vel ? Number(filhos(vel, 'parameter').find((p) => txt(p, 'parameterid') === 'speed')?.filhos.find((x) => x.nome === 'value')?.texto) : 100;
      const reverso = vel && filhos(vel, 'parameter').find((p) => txt(p, 'parameterid') === 'reverse')?.filhos.find((x) => x.nome === 'value')?.texto.trim() === 'TRUE';
      pecas.push({ ini: num(el, 'start'), fim: num(el, 'end'), entrada, nome, id, caminho, ligado: txt(el, 'enabled') !== 'FALSE', vel: (speed || 100) / 100 * (reverso ? -1 : 1) });
    }
    // Clipe encostado numa transição vem com start/end = -1: vale o ponto de corte dela.
    pecas.forEach((p, k) => {
      if (p.transicao) return;
      if (p.ini < 0) p.ini = pecas[k - 1]?.transicao ? pecas[k - 1].corte : pecas[k - 1]?.fim ?? 0;
      if (p.fim < 0) p.fim = pecas[k + 1]?.transicao ? pecas[k + 1].corte : pecas[k + 1]?.ini ?? p.ini;
    });
    // Separa o som dos vídeos (no app ele é o volume do item de vídeo) do áudio de verdade.
    const grupos = new Map();
    for (const p of pecas) {
      const doVideo = audio && !p.transicao && (EXT_VIDEO.test(p.caminho) || (p.id && ehVideoDoApp(p.id)));
      const chave = doVideo ? 'v' : 'a';
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push(p);
    }
    return [...grupos].map(([chave, lista]) => {
      const nomeApp = lista.map((p) => p.id && ondeEsta.get(p.id)).find(Boolean);
      const nomeTrilha = chave === 'v' ? 'Áudio dos vídeos' : nomeApp ? nomeApp.nome ?? nomeApp.id : `Premiere ${audio ? 'A' : 'V'}${n}`;
      const children = [];
      let pos = 0;
      for (const p of lista) {
        if (p.transicao) {
          children.push({ OTIO_SCHEMA: 'Transition.1', name: p.tipo, transition_type: p.tipo === 'cross_dissolve' ? 'SMPTE_Dissolve' : 'Custom_Transition',
            in_offset: rt((p.corte - p.ini) / fps, fps), out_offset: rt((p.fim - p.corte) / fps, fps),
            metadata: { filmcraft: { effect: { effect: p.tipo, enabled: true, params: {} }, align: /^start/.test(p.alin) ? 'StartAtCut' : /^end/.test(p.alin) ? 'EndAtCut' : 'CenterAtCut' } } });
          continue;
        }
        if (p.ini > pos) children.push({ OTIO_SCHEMA: 'Gap.1', source_range: faixa(0, (p.ini - pos) / fps, fps) });
        children.push({
          OTIO_SCHEMA: 'Clip.2', name: p.nome, enabled: p.ligado,
          source_range: faixa(p.entrada, (p.fim - p.ini) / fps, fps),
          media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: pathToFileURL(p.caminho).href } },
          active_media_reference_key: 'DEFAULT_MEDIA',
          effects: p.vel !== 1 ? [{ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: p.vel }] : [],
        });
        pos = Math.max(pos, p.fim);
        const a = p.id && ondeEsta.get(p.id)?.itens.find((i) => i.id === p.id);
        if (a?.corteInicio != null && p.vel > 0) trechos.push({ de: a.inicio + (p.entrada - a.corteInicio) / (a.velocidade ?? 1), para: p.ini / fps, dur: (p.fim - p.ini) / fps, audio });
      }
      return { OTIO_SCHEMA: 'Track.1', name: nomeTrilha, kind: audio ? 'Audio' : 'Video', enabled: txt(tr, 'enabled') !== 'FALSE', children, metadata: {} };
    });
  };

  const videos = filhos(filho(midia, 'video'), 'track').flatMap((tr, k) => lerTrilha(tr, false, k + 1));
  const audios = filhos(filho(midia, 'audio'), 'track').flatMap((tr, k) => lerTrilha(tr, true, k + 1));
  if (ignorados) avisos.push(`${ignorados} item(ns) do Premiere sem arquivo (títulos, gráficos, legendas do Premiere) não voltaram; os textos e legendas do app seguem os cortes.`);
  return {
    otio: { OTIO_SCHEMA: 'Timeline.1', name: txt(seq, 'name') ?? 'Premiere', tracks: { OTIO_SCHEMA: 'Stack.1', children: [...videos, ...audios] } },
    largura: num(sc, 'width'), altura: num(sc, 'height'), fps, avisos, trechos,
  };
}

function achar(no, nome) {
  for (const f of no.filhos) {
    if (f.nome === nome) return f;
    const r = achar(f, nome);
    if (r) return r;
  }
  return null;
}

// ---------- textos e legendas seguem os cortes ----------

const r3 = (x) => Math.round(x * 1000) / 1000;

// trechos: [{ de, para, dur, audio }] do tempo antigo ao novo (de otioDoFcpXml). Itens sem arquivo (textos, blocos,
// legendas) andam junto; o que caiu num pedaço cortado sai, e a legenda perde as palavras cortadas.
export function seguirCortes(nova, trechos) {
  // O áudio (narração) manda: os vídeos de cobertura podem ter sido mexidos à parte.
  trechos.sort((x, y) => y.audio - x.audio);
  const ninguemMexeu = trechos.every((x) => Math.abs(x.de - x.para) < 0.001);
  if (!trechos.length || ninguemMexeu) return { removidos: 0 };
  const mapear = (t) => {
    const x = trechos.find((x) => t >= x.de - 0.001 && t <= x.de + x.dur + 0.001);
    return x ? x.para + Math.min(x.dur, Math.max(0, t - x.de)) : null;
  };
  let removidos = 0;
  for (const tr of nova.trilhas) {
    tr.itens = tr.itens.filter((i) => {
      if (i.arquivo) return true;
      if (i.palavras?.length) {
        const palavras = i.palavras.map((p) => ({ ...p, a: mapear(i.inicio + p.inicio), b: mapear(i.inicio + p.fim) })).filter((p) => p.a != null && p.b != null);
        if (!palavras.length) return (removidos++, false);
        const ini = palavras[0].a;
        i.duracao = r3(Math.max(palavras.at(-1).b, mapear(i.inicio + i.duracao) ?? 0) - ini);
        if (palavras.length !== i.palavras.length) i.texto = palavras.map((p) => p.texto).join(' ');
        i.inicio = r3(ini);
        i.palavras = palavras.map(({ a, b, ...p }) => ({ ...p, inicio: r3(a - ini), fim: r3(b - ini) }));
        return true;
      }
      const a = mapear(i.inicio);
      const b = mapear(i.inicio + i.duracao);
      if (a == null && b == null) return (removidos++, false);
      const ini = a ?? (b - Math.min(i.duracao, b));
      i.inicio = r3(ini);
      i.duracao = r3(Math.max(0.1, (b ?? ini + i.duracao) - ini));
      return true;
    });
  }
  return { removidos };
}
