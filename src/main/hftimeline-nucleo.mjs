// Núcleo de HTML da timeline HyperFrames (sem Electron, para testar com node puro): acha um elemento pelo id ou pelo
// data-hf-id, troca atributos, remove, duplica e desloca as animações GSAP que miram o elemento.
// ---------- HTML ----------

const VAZIOS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Fim da tag que começa em `ini` (o índice do '<'), respeitando aspas.
function fimDaTag(html, ini) {
  let aspa = null;
  for (let i = ini + 1; i < html.length; i++) {
    const c = html[i];
    if (aspa) {
      if (c === aspa) aspa = null;
    } else if (c === '"' || c === "'") aspa = c;
    else if (c === '>') return i + 1;
  }
  return -1;
}

// Acha a tag de abertura do elemento pelo id ou pelo data-hf-id. Devolve { ini, fim, tag, nome }.
export function acharTag(html, alvo) {
  const attr = alvo.id ? 'id' : 'data-hf-id';
  const valor = alvo.id ?? alvo.hfId;
  if (!valor) return null;
  const re = new RegExp(`\\s${escapar(attr)}=(["'])${escapar(valor)}\\1`, 'g');
  let m;
  while ((m = re.exec(html))) {
    const ini = html.lastIndexOf('<', m.index);
    if (ini < 0 || !/[a-zA-Z]/.test(html[ini + 1] ?? '')) continue;
    const fim = fimDaTag(html, ini);
    if (fim < m.index) continue;
    const tag = html.slice(ini, fim);
    const nome = /^<([a-zA-Z][\w-]*)/.exec(tag)[1].toLowerCase();
    return { ini, fim, tag, nome };
  }
  return null;
}

// Fim do elemento inteiro (com filhos e a tag de fechamento).
export function fimDoElemento(html, t) {
  if (VAZIOS.has(t.nome) || /\/>$/.test(t.tag)) return t.fim;
  const re = new RegExp(`<(/?)${escapar(t.nome)}(?=[\\s>/])`, 'gi');
  re.lastIndex = t.fim;
  let nivel = 1;
  let m;
  while ((m = re.exec(html))) {
    const fimTag = fimDaTag(html, m.index);
    if (fimTag < 0) break;
    if (m[1]) nivel--;
    else if (!/\/>$/.test(html.slice(m.index, fimTag))) nivel++;
    if (nivel === 0) return fimTag;
    re.lastIndex = fimTag;
  }
  throw new Error(`não achei onde termina o elemento <${t.nome}>`);
}

const numero = (n) => String(Math.round(n * 1000) / 1000);

// Troca (ou põe, ou tira com null) atributos na tag de abertura.
export function mudarAtributos(tag, attrs) {
  let t = tag;
  for (const [nome, valor] of Object.entries(attrs)) {
    const re = new RegExp(`(\\s)${escapar(nome)}(?:=(?:"[^"]*"|'[^']*'|[^\\s>]+))?(?=[\\s/>])`);
    const texto = valor == null ? null : typeof valor === 'number' ? numero(valor) : String(valor);
    if (re.test(t)) t = t.replace(re, texto == null ? '' : `$1${nome}="${texto.replace(/"/g, '&quot;')}"`);
    else if (texto != null) t = t.replace(/\s*(\/?>)$/, ` ${nome}="${texto.replace(/"/g, '&quot;')}"$1`);
  }
  return t;
}

// Troca o z-index que está no style da tag (a ordem de pintura das camadas). null tira.
export function mudarZ(tag, z) {
  const m = /(\sstyle=)(["'])([^"']*)\2/.exec(tag);
  let estilo = (m ? m[3] : '')
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p && !/^z-index\s*:/i.test(p))
    .join('; ');
  if (z != null) estilo = (estilo ? estilo + '; ' : '') + `z-index: ${Math.round(z)}`;
  if (m) return tag.slice(0, m.index) + (estilo ? `${m[1]}${m[2]}${estilo}${m[2]}` : '') + tag.slice(m.index + m[0].length);
  return estilo ? mudarAtributos(tag, { style: estilo }) : tag;
}

// Fim da chamada que abre em `abre` (o índice do '('), respeitando aspas e chaves.
function fimDaChamada(js, abre) {
  let nivel = 0;
  let aspa = null;
  for (let i = abre; i < js.length; i++) {
    const c = js[i];
    if (aspa) {
      if (c === '\\') i++;
      else if (c === aspa) aspa = null;
    } else if (c === '"' || c === "'" || c === '`') aspa = c;
    else if (c === '(' || c === '{' || c === '[') nivel++;
    else if (c === ')' || c === '}' || c === ']') {
      nivel--;
      if (nivel === 0) return i;
    }
  }
  return -1;
}

// As animações GSAP do arquivo que miram o elemento (#id ou #id-alguma-coisa) e têm a posição em segundos no fim da
// chamada andam junto com o clipe. Sem isso a legenda movida apareceria sem o "pop" de entrada.
export function deslocarAnimacoes(html, id, delta) {
  if (!id || !delta) return html;
  const re = new RegExp(`\\.(?:to|from|fromTo|set)\\(\\s*(["'])#${escapar(id)}(?:[-_][^"']*)?\\1`, 'g');
  const trocas = [];
  let m;
  while ((m = re.exec(html))) {
    const abre = html.indexOf('(', m.index);
    const fecha = fimDaChamada(html, abre);
    if (fecha < 0) continue;
    const dentro = html.slice(abre, fecha);
    const pos = /,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(dentro);
    if (!pos) continue;
    trocas.push([abre + pos.index + pos[0].indexOf(pos[1]), pos[1]]);
  }
  for (const [onde, valor] of trocas.reverse()) {
    const novo = numero(Math.max(0, Number(valor) + delta));
    html = html.slice(0, onde) + novo + html.slice(onde + valor.length);
  }
  return html;
}

export function textoDoElemento(html, alvo) {
  const t = acharTag(html, alvo);
  if (!t) return '';
  const fim = fimDoElemento(html, t);
  return html
    .slice(t.fim, fim)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function idLivre(html, base) {
  let n = 2;
  while (new RegExp(`\\sid=(["'])${escapar(`${base}-${n}`)}\\1`).test(html)) n++;
  return `${base}-${n}`;
}

// Aplica uma edição no texto de um arquivo.
export function aplicar(html, op) {
  const t = acharTag(html, op.alvo);
  if (!t) throw new Error(`o clipe ${op.alvo.id ?? op.alvo.hfId} não está mais em ${op.arquivo}`);
  if (op.tipo === 'mudar') {
    const { __z: z, ...attrs } = op.attrs ?? {};
    let tag = mudarAtributos(t.tag, attrs);
    if (z !== undefined) tag = mudarZ(tag, z);
    const novo = html.slice(0, t.ini) + tag + html.slice(t.fim);
    return deslocarAnimacoes(novo, op.alvo.id, op.animar ?? 0);
  }
  if (op.tipo === 'remover') {
    const fim = fimDoElemento(html, t);
    // Leva junto a quebra de linha e o recuo, para não deixar linhas vazias.
    let ini = t.ini;
    while (ini > 0 && (html[ini - 1] === ' ' || html[ini - 1] === '\t')) ini--;
    let fimLinha = fim;
    if (html[fimLinha] === '\r') fimLinha++;
    if (html[fimLinha] === '\n' && (ini === 0 || html[ini - 1] === '\n')) fimLinha++;
    return html.slice(0, ini) + html.slice(fimLinha);
  }
  if (op.tipo === 'duplicar') {
    const fim = fimDoElemento(html, t);
    const original = op.alvo.id ?? op.alvo.hfId;
    const novoId = op.novoId && !new RegExp(`\\sid=(["'])${escapar(op.novoId)}\\1`).test(html) ? op.novoId : idLivre(html, original);
    let copia = html.slice(t.ini, fim);
    // Os ids de dentro (lg3-in…) ganham o prefixo do novo id; outros ganham "-copia", para nenhum se repetir.
    const tagNova = mudarAtributos(t.tag, { id: novoId, 'data-hf-id': null, ...(op.attrs ?? {}) });
    let resto = copia.slice(t.tag.length);
    if (op.alvo.id) {
      resto = resto.replace(new RegExp(`(\\sid=["'])${escapar(op.alvo.id)}([-_])`, 'g'), `$1${novoId}$2`);
    }
    resto = resto.replace(/(\sid=["'])(?![^"']*-copia)([^"']+)(["'])/g, (tudo, a, v, b) => (v.startsWith(novoId) ? tudo : `${a}${v}-copia${b}`));
    resto = resto.replace(/\sdata-hf-id=(["'])[^"']*\1/g, '');
    copia = tagNova + resto;
    // A cópia entra logo depois do original, na mesma linha de recuo.
    let recuo = '';
    let i = t.ini;
    while (i > 0 && (html[i - 1] === ' ' || html[i - 1] === '\t')) recuo = html[--i] + recuo;
    const quebra = i === 0 || html[i - 1] === '\n' ? '\n' + recuo : '';
    op.criado = novoId;
    return html.slice(0, fim) + quebra + copia + html.slice(fim);
  }
  throw new Error(`edição desconhecida: ${op.tipo}`);
}

