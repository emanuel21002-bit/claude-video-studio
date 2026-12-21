// Edição pelo texto: as palavras da transcrição da timeline ({ texto, inicio, fim }, nos tempos dela) viram trechos
// de corte. Script comum, como os outros da tela; o teste carrega com vm.
(() => {
  const norm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

  // Sempre vício: sons de hesitação.
  const HESITACAO = /^(e+h+|e{2,}|ha+|ah+n?|hu+m+|hm+|u+h*m+|um+|a{2,}|ahm|eer+|o{2,})$/;
  // Vício só com pausa encostada (antes ou depois) ou reticências: "é", "né" e "tipo" também são palavras de verdade.
  const FRACOS = new Set(['e', 'ne', 'tipo', 'entao', 'assim']);
  const PAUSA = 0.25;

  function detectarVicios(palavras) {
    const sugestoes = [];
    const usados = new Set();
    // Repetições imediatas de 1 a 6 palavras ("eu fui eu fui", "o o"): corta a primeira vez, fica a última.
    for (let i = 0; i < palavras.length; i++) {
      for (let n = 6; n >= 1; n--) {
        if (i + 2 * n > palavras.length) continue;
        let igual = true;
        for (let k = 0; k < n; k++) if (norm(palavras[i + k].texto) !== norm(palavras[i + n + k].texto) || !norm(palavras[i + k].texto)) igual = false;
        if (!igual) continue;
        // Uma palavra só repetida precisa estar perto (gaguejo), não numa frase seguinte.
        if (n === 1 && palavras[i + 1].inicio - palavras[i].fim > 0.8) continue;
        const indices = Array.from({ length: n }, (_, k) => i + k);
        if (indices.some((x) => usados.has(x))) continue;
        indices.forEach((x) => usados.add(x));
        sugestoes.push({ tipo: 'repeticao', indices, texto: indices.map((x) => palavras[x].texto).join(' ') });
        break;
      }
    }
    palavras.forEach((p, i) => {
      if (usados.has(i)) return;
      const w = norm(p.texto);
      if (!w) return;
      const antes = i > 0 ? p.inicio - palavras[i - 1].fim : Infinity;
      const depois = i < palavras.length - 1 ? palavras[i + 1].inicio - p.fim : Infinity;
      const solto = antes >= PAUSA || depois >= PAUSA || /\.\.\.|…/.test(p.texto);
      if (HESITACAO.test(w) || (FRACOS.has(w) && solto)) sugestoes.push({ tipo: 'vicio', indices: [i], texto: p.texto });
    });
    return sugestoes.sort((a, b) => a.indices[0] - b.indices[0]);
  }

  // Trecho de tempo que tira as palavras i..j: do começo da primeira até o começo da seguinte (leva junto a pausa
  // que ficaria sobrando), mas sem engolir uma pausa longa: aí para um pouco depois da última.
  function intervaloDasPalavras(palavras, i, j) {
    const inicio = palavras[i].inicio;
    const prox = palavras[j + 1];
    const fim = prox && prox.inicio - palavras[j].fim <= 0.4 ? prox.inicio : palavras[j].fim + 0.05;
    return { inicio, fim: Math.max(fim, inicio + 0.01) };
  }

  // Índices (em qualquer ordem) -> trechos contínuos de palavras -> intervalos de tempo, juntos e em ordem.
  function intervalosDosIndices(palavras, indices) {
    const ord = [...new Set(indices)].sort((a, b) => a - b);
    const blocos = [];
    for (const x of ord) {
      const b = blocos.at(-1);
      if (b && x === b[1] + 1) b[1] = x;
      else blocos.push([x, x]);
    }
    return juntar(blocos.map(([i, j]) => intervaloDasPalavras(palavras, i, j)));
  }

  function juntar(intervalos) {
    const ord = [...intervalos].sort((a, b) => a.inicio - b.inicio);
    const out = [];
    for (const it of ord) {
      const u = out.at(-1);
      if (u && it.inicio <= u.fim + 0.001) u.fim = Math.max(u.fim, it.fim);
      else out.push({ ...it });
    }
    return out;
  }

  // Depois dos cortes: some quem ficou dentro deles e o resto anda para trás o quanto foi cortado antes.
  function ajustarPalavras(palavras, cortes) {
    const desloc = (t) => cortes.reduce((d, c) => d + (c.fim <= t + 0.0001 ? c.fim - c.inicio : 0), 0);
    return palavras
      .filter((p) => !cortes.some((c) => p.inicio >= c.inicio - 0.0001 && p.inicio < c.fim - 0.0001))
      .map((p) => ({ ...p, inicio: p.inicio - desloc(p.inicio), fim: p.fim - desloc(p.inicio) }));
  }

  globalThis.EdicaoTexto = { detectarVicios, intervalosDosIndices, ajustarPalavras, juntar };
})();
