// Pré-render em segundo plano, como o Premiere faz com as prévias: um tempo depois da última edição, com o app sem
// render, prepara o que o export vai precisar, em prioridade baixa. Primeiro a mídia otimizada (ver otimizada.mjs),
// depois a camada de textos do Remotion e, por fim, os trechos de vídeo do motor rápido. Começar um render ou editar de novo cancela na hora; o que já ficou pronto
// fica guardado e o export só aproveita.

import { trabalhoPesado } from './proc.mjs';

const ESPERA = 20_000; // ms depois da última edição
let timer = null;
let controle = null;
let ultimo = null; // { id, onLinha } do último agendamento
let pausado = null; // o que foi cancelado porque a prévia começou a tocar

function parar() {
  clearTimeout(timer);
  timer = null;
  controle?.abort();
  controle = null;
}

export function pararSegundoPlano() {
  parar();
  pausado = null;
}

export function agendarSegundoPlano(id, onLinha) {
  pararSegundoPlano();
  ultimo = { id, onLinha };
  timer = setTimeout(() => rodar(id, onLinha), ESPERA);
}

// A prévia tocando divide a RX 570 com o trabalho de fundo e engasga: tocar cancela, parar agenda de novo.
export function previaTocando(tocando) {
  trabalhoPesado.tocando = tocando;
  if (tocando) {
    if (!timer && !controle) return;
    pausado = ultimo;
    parar();
  } else if (pausado) {
    const { id, onLinha } = pausado;
    agendarSegundoPlano(id, onLinha);
  }
}

async function rodar(id, onLinha) {
  timer = null;
  // Render em andamento: tenta de novo depois.
  if (trabalhoPesado.renders > 0) {
    timer = setTimeout(() => rodar(id, onLinha), ESPERA);
    return;
  }
  const meu = new AbortController();
  controle = meu;
  const sinal = meu.signal;
  try {
    const { lerProjeto } = await import('./workspace.mjs');
    const { lerTimelineDoRender } = await import('./timeline.mjs');
    const projeto = lerProjeto(id);
    if (projeto.engine !== 'remotion' || !projeto.timeline) return;
    const t = lerTimelineDoRender(id);
    const { prepararOtimizadas } = await import('./otimizada.mjs');
    await prepararOtimizadas(id, t, { sinal, onLinha: (l) => onLinha?.(`Segundo plano: ${l}`) });
    if (sinal.aborted) return;
    const { renderizarCamadas } = await import('./filmcraft.mjs');
    await renderizarCamadas(id, t, (l) => onLinha?.(`Segundo plano: ${l}`), { sinal, baixa: true, motor: true });
    if (sinal.aborted) return;
    // Por último, os trechos de vídeo com as escolhas da última exportação: exportar sem mudar nada vira juntar e pôr
    // o som (medido: 104 s → 2 s num vídeo de 28 s).
    const { preRenderizarTrechos } = await import('./render.mjs');
    const trechos = await preRenderizarTrechos(id, { sinal, onLinha: (l) => onLinha?.(`Segundo plano: ${l}`) });
    if (!sinal.aborted) onLinha?.(trechos ? 'Segundo plano: vídeo pré-renderizado, o export só vai juntar os trechos.' : 'Segundo plano: tudo pronto para o export.');
  } catch (e) {
    if (!sinal.aborted) onLinha?.(`Segundo plano parou: ${String(e.message ?? e).split('\n')[0]}`);
  } finally {
    if (controle === meu) controle = null;
  }
}
