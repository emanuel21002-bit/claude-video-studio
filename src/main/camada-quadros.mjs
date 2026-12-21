// Quais quadros da camada de textos o Remotion precisa de fato desenhar. Cada quadro do Chrome custa o mesmo (desenhar
// a página de 1080x1920 e salvar o PNG), mas boa parte é repetida: quadro vazio entre um light leak e outro, legenda
// parada entre uma palavra destacada e a próxima. Medido na timeline do DRE (01/12): a camada em tela tinha 851
// quadros e só 8 diferentes; a da frente, 1.071 quadros e 686 que mudam.
//
// Cada quadro ganha uma chave do que aparece nele. Quadros com a mesma chave são iguais: um só é desenhado e os outros
// são ligados a ele. Bloco (componente React), keyframes, zoom e animação de entrada ou saída mudam a cada quadro e
// ganham chave própria. Mesma conta de quadros da composição (Sequence em TimelineVideo.tsx).

const DURACAO_ANIMACAO = 0.3;

function chaveDoItem(i, f, fps) {
  const de = Math.round(i.inicio * fps);
  const ate = Math.max(de + 1, Math.round((i.inicio + i.duracao) * fps));
  if (f < de || f >= ate) return null;
  const rel = f - de;
  const total = ate - de;
  if (i.tipo === 'bloco' || i.tipo === 'aninhada' || Object.keys(i.keyframes ?? {}).length || (i.zoom && (i.zoom.de ?? 1) !== (i.zoom.para ?? 1))) return false;
  if (i.entrada?.tipo) {
    const d = Math.max(1, Math.round((i.entrada.duracao ?? DURACAO_ANIMACAO) * fps));
    // O "pop" é uma mola: ainda balança um pouco depois da duração.
    if (rel <= (i.entrada.tipo === 'pop' ? d * 3 : d)) return false;
  }
  if (i.saida?.tipo) {
    const d = Math.max(1, Math.round((i.saida.duracao ?? DURACAO_ANIMACAO) * fps));
    if (rel >= total - d - 1) return false;
  }
  if (i.tipo === 'legenda' && i.palavras?.length && i.estilo?.corDestaque) {
    const t = rel / fps;
    return `${i.id}:${i.palavras.findIndex((p) => t >= p.inicio && t < p.fim)}`;
  }
  return String(i.id);
}

// Quadros q0..q1 (inclusive) da timeline t. Devolve { lista, indice }: lista são os quadros a desenhar, na ordem, e
// indice[f - q0] é a posição em lista do quadro que vale para f.
export function quadrosDaCamada(t, q0, q1) {
  const fps = t.fps;
  const itens = t.trilhas.flatMap((tr) => tr.itens);
  const lista = [];
  const indice = new Array(Math.max(0, q1 - q0 + 1));
  const vistos = new Map();
  for (let f = q0; f <= q1; f++) {
    let chave = '';
    for (const i of itens) {
      const c = chaveDoItem(i, f, fps);
      if (c === null) continue;
      if (c === false) {
        chave = `#${f}`;
        break;
      }
      chave += (chave ? '|' : '') + c;
    }
    if (!vistos.has(chave)) {
      vistos.set(chave, lista.length);
      lista.push(f);
    }
    indice[f - q0] = vistos.get(chave);
  }
  return { lista, indice };
}
