// Colar atributos, como o do Premiere (Ctrl+Alt+V): copia grupos de propriedades de um clipe para outros, sem mexer
// em lugar, duração, arquivo ou corte. Cada grupo substitui o do destino por inteiro: o que a origem não tem, o destino
// também perde (senão um destino com LUT continuaria com LUT depois de colar a cor de um clipe sem LUT).
// Script comum (sem import), como os outros da tela; o teste carrega com vm.
(() => {
  const VISUAIS = ['video', 'imagem', 'texto', 'legenda', 'bloco', 'aninhada', 'ajuste'];
  const COM_SOM = ['video', 'audio', 'aninhada'];
  const GRUPOS = [
    { id: 'transformacao', nome: 'Transformação (posição, escala, rotação, opacidade, zoom)', tipos: VISUAIS,
      campos: ['x', 'y', 'escala', 'rotacao', 'opacidade', 'zoom'], kf: (p) => ['x', 'y', 'escala', 'rotacao', 'opacidade'].includes(p) },
    { id: 'cor', nome: 'Cor e LUT', tipos: VISUAIS, efeitos: (k) => k === 'cor', kf: (p) => p.startsWith('efeitos.cor.') },
    { id: 'efeitos', nome: 'Efeitos, mesclagem e animações de entrada e saída', tipos: VISUAIS,
      campos: ['mesclagem', 'entrada', 'saida'], efeitos: (k) => k !== 'cor', kf: (p) => p.startsWith('efeitos.') && !p.startsWith('efeitos.cor.') },
    { id: 'audio', nome: 'Áudio (volume, fades, abaixar sob a voz)', tipos: COM_SOM,
      campos: ['volume', 'fadeIn', 'fadeOut', 'abaixar'], kf: (p) => p === 'volume' },
    { id: 'texto', nome: 'Estilo de texto e legenda', tipos: ['texto', 'legenda'], campos: ['estilo', 'largura'], kf: () => false },
  ];

  const copia = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // Grupos que fazem sentido entre a origem e pelo menos um destino.
  function gruposPossiveis(origem, destinos) {
    return GRUPOS.filter((g) => g.tipos.includes(origem.tipo) && destinos.some((d) => g.tipos.includes(d.tipo)));
  }

  // Muda os destinos no lugar. Devolve quantos clipes mudaram.
  function colarAtributos(origem, destinos, ids) {
    const grupos = GRUPOS.filter((g) => ids.includes(g.id) && g.tipos.includes(origem.tipo));
    let mudou = 0;
    for (const d of destinos) {
      if (d === origem) continue;
      const deste = grupos.filter((g) => g.tipos.includes(d.tipo));
      if (!deste.length) continue;
      for (const g of deste) {
        for (const c of g.campos ?? []) {
          if (origem[c] === undefined) delete d[c];
          else d[c] = copia(origem[c]);
        }
        if (g.efeitos) {
          const novos = { ...(d.efeitos ?? {}) };
          for (const k of Object.keys(novos)) if (g.efeitos(k)) delete novos[k];
          for (const [k, v] of Object.entries(origem.efeitos ?? {})) if (g.efeitos(k)) novos[k] = copia(v);
          if (Object.keys(novos).length) d.efeitos = novos;
          else delete d.efeitos;
        }
        const kfs = { ...(d.keyframes ?? {}) };
        for (const p of Object.keys(kfs)) if (g.kf(p)) delete kfs[p];
        for (const [p, v] of Object.entries(origem.keyframes ?? {})) if (g.kf(p)) kfs[p] = copia(v);
        if (Object.keys(kfs).length) d.keyframes = kfs;
        else delete d.keyframes;
      }
      mudou++;
    }
    return mudou;
  }

  globalThis.ColarAtributos = { GRUPOS, gruposPossiveis, colarAtributos };
})();
