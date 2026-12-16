// Partes das ferramentas do Claude sem dependências: dá para testar à parte.

export const semAcento = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Componentes de blocos.tsx com as props e as cores: o Claude lia o arquivo (7 a 11 KB) só para saber isto.
export function resumoBlocos(codigo) {
  const nomes = codigo.match(/export const blocos[^=]*=\s*\{([^}]*)\}/)?.[1].match(/[A-Z]\w*/g) ?? [];
  if (!nomes.length) return '';
  const props = (nome) => {
    const lista = codigo.match(new RegExp(`const ${nome}\\b[^\\n]*?=\\s*\\(\\{([^}]*)\\}`))?.[1];
    return lista == null ? '' : `{${lista.split(',').map((x) => x.split(/[=:]/)[0].trim()).filter((x) => x && x !== 'duracaoFrames').join(', ')}}`;
  };
  const cores = [...codigo.matchAll(/^const (\w+) = '(#[0-9a-f]{3,8})'/gim)].map((m) => `${m[1]} ${m[2]}`);
  return `blocos: ${[...new Set(nomes)].map((n) => n + props(n)).join(' ')}${cores.length ? ` | cores: ${cores.join(', ')}` : ''}`;
}

// Troca uma palavra nas legendas, nos textos e nos blocos (o texto inteiro e a palavra com tempo mudam juntos).
export function trocarTexto(t, de, para) {
  if (!String(de ?? '').trim() || /\s/.test(String(de).trim()) || typeof para !== 'string') throw new Error('trocar_texto: "de" é uma palavra só e "para" é o texto novo. Para uma expressão, uma operação por palavra.');
  const exp = new RegExp(`(?<![\\p{L}\\p{N}])${String(de).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');
  const troca = (s) => s.replace(exp, () => para);
  let n = 0;
  const visitar = (trilhas) => {
    for (const i of trilhas.flatMap((tr) => tr.itens)) {
      const antes = JSON.stringify(i);
      if (typeof i.texto === 'string') i.texto = troca(i.texto);
      for (const p of i.palavras ?? []) p.texto = troca(p.texto);
      for (const [k, v] of Object.entries(i.props ?? {})) if (typeof v === 'string') i.props[k] = troca(v);
      if (JSON.stringify(i) !== antes) n++;
      if (Array.isArray(i.trilhas)) visitar(i.trilhas);
    }
  };
  visitar(t.trilhas);
  return n;
}
