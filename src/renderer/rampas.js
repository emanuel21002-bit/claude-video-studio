// Rampas de velocidade: o clipe vira 8 pedaços seguidos com velocidades em curva, usando o mesmo trecho do arquivo
// e com a mesma duração na timeline (o que vem depois não sai do lugar, nem a sincronia com a narração).
// shortcut: degraus em vez de curva contínua (o Remotion não remapeia tempo quadro a quadro); 8 degraus a 30 fps
// já parecem contínuos. Script comum, como os outros da tela; o teste carrega com vm.
(() => {
  const PEDACOS = 8;
  // Multiplicadores relativos de cada pedaço (a escala geral é ajustada para manter a duração).
  const RAMPAS = {
    acelerar: { nome: 'Acelerar (lento → rápido)', m: [0.45, 0.55, 0.7, 0.9, 1.15, 1.5, 1.9, 2.4] },
    desacelerar: { nome: 'Frear (rápido → lento)', m: [2.4, 1.9, 1.5, 1.15, 0.9, 0.7, 0.55, 0.45] },
    u: { nome: 'Rápido, lento no meio, rápido', m: [2.4, 1.7, 0.9, 0.45, 0.45, 0.9, 1.7, 2.4] },
  };

  // De um clipe { inicio, duracao, corteInicio, velocidade } -> pedaços { inicio, duracao, corteInicio, velocidade }.
  // `grade` põe as fronteiras no quadro (ex.: x => Math.round(x * 30) / 30).
  function pedacosDaRampa(clipe, rampa, grade = (x) => x) {
    const m = RAMPAS[rampa].m;
    const fonte = clipe.duracao * (clipe.velocidade ?? 1); // segundos do arquivo usados
    const porPedaco = fonte / PEDACOS;
    // Duração de cada pedaço proporcional a 1/m, somando a duração original.
    const pesos = m.map((x) => 1 / x);
    const soma = pesos.reduce((a, b) => a + b, 0);
    const fronteiras = [clipe.inicio];
    let acc = 0;
    for (const p of pesos) {
      acc += p;
      fronteiras.push(grade(clipe.inicio + (clipe.duracao * acc) / soma));
    }
    fronteiras[PEDACOS] = clipe.inicio + clipe.duracao;
    return m.map((_, k) => {
      const duracao = fronteiras[k + 1] - fronteiras[k];
      return { inicio: fronteiras[k], duracao, corteInicio: (clipe.corteInicio ?? 0) + porPedaco * k, velocidade: porPedaco / duracao };
    });
  }

  globalThis.Rampas = { RAMPAS, pedacosDaRampa };
})();
