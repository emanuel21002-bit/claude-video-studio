// Verificação antes de exportar, sem IA: tela preta (vão sem imagem), trechos sem som, legendas e textos nas zonas
// da interface do Reels/TikTok, mídia offline e legendas vazias. Cada aviso tem o tempo, para a tela ir até ele.
// Script comum, como os outros da tela; o teste carrega com vm.
(() => {
  const IMAGEM = new Set(['video', 'imagem', 'aninhada', 'bloco']);
  // As mesmas medidas das zonas seguras da prévia (timeline.js, ZONAS), em fração do quadro 9:16.
  const ZONAS = { topo: 250 / 1920, base: 340 / 1920, direita: 150 / 1080, direitaDe: 0.45 };

  // Partes de [0, total) que nenhum intervalo cobre, maiores que `minimo`.
  function vaos(intervalos, total, minimo) {
    const ord = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    const out = [];
    let t = 0;
    for (const [a, b] of ord) {
      if (a - t > minimo) out.push([t, a]);
      t = Math.max(t, b);
    }
    if (total - t > minimo) out.push([t, total]);
    return out;
  }

  // Caixa aproximada do texto na tela: largura pela contagem de letras (0,5 do tamanho cada, medido na prévia com
  // Red Hat Display 900), até 86% do quadro.
  function caixaDoTexto(item, t) {
    const e = item.estilo ?? {};
    const tam = e.tamanho ?? 64;
    const texto = String(item.texto ?? '');
    const larguraMax = t.largura * 0.86;
    const porLinha = e.caracteresPorLinha || Math.max(1, Math.floor(larguraMax / (tam * 0.5)));
    const linhas = texto.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / porLinha)), 0);
    const maiorLinha = Math.min(texto.length, porLinha);
    const w = Math.min(larguraMax, maiorLinha * tam * 0.5) * (item.escala ?? 1);
    const h = linhas * tam * (e.entrelinha ?? 1.15) * (item.escala ?? 1);
    const cx = t.largura / 2 + (item.x ?? 0);
    const cy = t.altura / 2 + (item.y ?? 0);
    return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
  }

  function verificar(t, { offline = () => false, umQuadro = 1 / 30 } = {}) {
    const avisos = [];
    const trilhas = t.trilhas ?? [];
    const audio = (tr) => tr.tipo === 'audio';
    const itensVivos = (tr) => tr.itens.filter((i) => !i.desativado);
    const total = Math.max(0, ...trilhas.flatMap((tr) => itensVivos(tr).map((i) => i.inicio + i.duracao)));
    if (!total) return avisos;

    const comImagem = trilhas.filter((tr) => !audio(tr) && !tr.oculta).flatMap((tr) => itensVivos(tr).filter((i) => IMAGEM.has(i.tipo)).map((i) => [i.inicio, i.inicio + i.duracao]));
    for (const [a, b] of vaos(comImagem, total, umQuadro * 1.5)) avisos.push({ tipo: 'preto', tempo: a, texto: `Tela preta de ${(b - a).toFixed(2)} s (nenhum vídeo ou imagem)` });

    const comSom = trilhas
      .filter((tr) => !tr.muda)
      .flatMap((tr) => itensVivos(tr).filter((i) => (i.tipo === 'audio' && (i.volume ?? 1) > 0) || (i.tipo === 'video' && (i.volume ?? 0) > 0) || (i.keyframes?.volume?.length && (i.tipo === 'audio' || i.tipo === 'video'))))
      .map((i) => [i.inicio, i.inicio + i.duracao]);
    for (const [a, b] of vaos(comSom, total, 0.5)) avisos.push({ tipo: 'mudo', tempo: a, texto: `${(b - a).toFixed(1)} s sem som` });

    const vertical = t.altura > t.largura;
    for (const tr of trilhas) {
      if (audio(tr) || tr.oculta) continue;
      for (const i of itensVivos(tr)) {
        if (i.arquivo && offline(i.arquivo)) avisos.push({ tipo: 'offline', tempo: i.inicio, texto: `Mídia offline: ${i.arquivo}`, id: i.id });
        if (i.tipo !== 'legenda' && i.tipo !== 'texto') continue;
        if (!String(i.texto ?? '').trim()) {
          avisos.push({ tipo: 'vazio', tempo: i.inicio, texto: `${i.tipo === 'legenda' ? 'Legenda' : 'Texto'} vazio`, id: i.id });
          continue;
        }
        if (!vertical) continue;
        const c = caixaDoTexto(i, t);
        const H = t.altura;
        const W = t.largura;
        const onde = [];
        if (c.y0 < ZONAS.topo * H) onde.push('na barra do topo');
        if (c.y1 > H - ZONAS.base * H) onde.push('atrás do perfil e da legenda do post');
        // A largura é estimada pela contagem de letras: só avisa quando entra mais de 30 px na coluna de botões.
        if (c.x1 > W - ZONAS.direita * W + 30 && c.y1 > ZONAS.direitaDe * H && c.y0 < H - ZONAS.base * H) onde.push('atrás dos botões da direita');
        if (onde.length) avisos.push({ tipo: 'zona', tempo: i.inicio, texto: `“${String(i.texto).slice(0, 30)}” ${onde.join(' e ')}`, id: i.id });
      }
    }
    for (const tr of trilhas) if (audio(tr) && !tr.muda) for (const i of itensVivos(tr)) if (i.arquivo && offline(i.arquivo)) avisos.push({ tipo: 'offline', tempo: i.inicio, texto: `Mídia offline: ${i.arquivo}`, id: i.id });
    return avisos.sort((a, b) => a.tempo - b.tempo);
  }

  globalThis.Verificar = { verificar, vaos, caixaDoTexto };
})();
