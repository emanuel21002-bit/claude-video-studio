// Cópia leve só dos trechos que a timeline usa (núcleo puro, sem Electron; coberto por test/proxy-parcial.test.mjs).
// Os takes do celular têm 30-90 s de 4K 60 fps e a timeline usa 1-2 s de cada: decodificar o arquivo inteiro levava
// 1-2 min por take. A cópia parcial guarda os tempos do original (o trecho de 50 s fica em 50 s), então a composição
// usa o mesmo corteInicio; fora dos trechos ela não tem quadros novos (fica o último, ou preto no começo).

export const FPS_PARCIAL = 30;
// Folga em volta de cada trecho, para pequenos ajustes de corte não pedirem outra cópia.
export const FOLGA = 2;

const piso = (x) => Math.floor(x * FPS_PARCIAL + 1e-6) / FPS_PARCIAL;
const teto = (x) => Math.ceil(x * FPS_PARCIAL - 1e-6) / FPS_PARCIAL;

// Ordena, prende entre 0 e a duração, põe na grade de 1/30 s e junta trechos que se tocam ou ficam a menos da folga.
export function juntar(trechos, duracao = Infinity) {
  const fim = Number.isFinite(duracao) && duracao > 0 ? teto(duracao) : Infinity;
  const r = [];
  for (const [a0, b0] of [...trechos].sort((x, y) => x[0] - y[0])) {
    const a = Math.max(0, piso(a0));
    const b = Math.min(fim, teto(b0));
    if (b <= a) continue;
    const ult = r.at(-1);
    if (ult && a <= ult[1] + FOLGA) ult[1] = Math.max(ult[1], b);
    else r.push([a, b]);
  }
  return r;
}

// Trechos do arquivo que os clipes de vídeo da timeline usam (segundos do original), com folga.
// Percorre o JSON inteiro: clipes dentro de sequências aninhadas também contam.
export function trechosDaTimeline(timeline, arquivo, duracao) {
  const r = [];
  JSON.stringify(timeline, (_k, v) => {
    if (v && typeof v === 'object' && v.tipo === 'video' && v.arquivo === arquivo && v.duracao > 0) {
      const a = v.corteInicio ?? 0;
      r.push([a - FOLGA, a + v.duracao * Math.abs(v.velocidade ?? 1) + FOLGA]);
    }
    return v;
  });
  return juntar(r, duracao);
}

export const somaTrechos = (trechos) => trechos.reduce((s, [a, b]) => s + b - a, 0);

// A cópia cobre o que a timeline pede?
export function cobre(cobertos, pedidos) {
  return pedidos.every(([a, b]) => cobertos.some(([c, d]) => c <= a + 1e-3 && b <= d + 1e-3));
}

// Comando do ffmpeg para a cópia parcial: um -ss/-t por trecho (só ele é decodificado), cada um com exatamente
// N quadros a 30 fps, e depois os tempos de cada quadro voltam para o lugar do original.
// porEntrada: opções antes de cada -i (-hwaccel, -skip_frame); filtro: redução e cor de cada trecho, já no tamanho
// largura x altura; pixFmt: o formato que o filtro entrega (para o quadro preto do começo combinar).
export function argsParciais({ entrada, trechos, largura, altura, filtro, pixFmt, temAudio, porEntrada = [] }) {
  const R = FPS_PARCIAL;
  const args = [];
  const partes = [];
  const audios = [];
  const pontos = []; // [primeiro índice do trecho no fluxo juntado, quadro dele no original]
  let indice = 0;
  if (trechos[0][0] > 0) {
    partes.push(`color=c=black:s=${largura}x${altura}:r=${R},format=${pixFmt},trim=end_frame=1,setsar=1[g]`);
    pontos.push([0, 0]);
    indice = 1;
  }
  let ate = 0; // fim do áudio já montado
  trechos.forEach(([a, b], i) => {
    const n = Math.round((b - a) * R);
    args.push(...porEntrada, '-ss', a.toFixed(3), '-t', (n / R).toFixed(3), '-i', entrada);
    // tpad repete o último quadro se o arquivo acabar antes: o trecho sempre tem n quadros.
    partes.push(`[${i}:v:0]${filtro},fps=${R},tpad=stop_mode=clone:stop=${R},trim=end_frame=${n},setpts=N/${R}/TB,setsar=1[v${i}]`);
    pontos.push([indice, Math.round(a * R)]);
    indice += n;
    if (temAudio) {
      const amostras = (s) => Math.round(s * 48000);
      if (a > ate) audios.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${amostras(a - ate)}[s${i}]`);
      audios.push(`[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=${amostras(n / R)}[a${i}]`);
      ate = a + n / R;
    }
  });
  // Quadro k do fluxo juntado vai para o tempo do original: if(lt(N,c1), N-c0+s0, if(lt(N,c2), N-c1+s1, ... ))
  let expr = `N-${pontos.at(-1)[0]}+${pontos.at(-1)[1]}`;
  for (let k = pontos.length - 2; k >= 0; k--) expr = `if(lt(N,${pontos[k + 1][0]}),N-${pontos[k][0]}+${pontos[k][1]},${expr})`;
  const nomes = [...(trechos[0][0] > 0 ? ['[g]'] : []), ...trechos.map((_t, i) => `[v${i}]`)];
  partes.push(`${nomes.join('')}concat=n=${nomes.length}:v=1:a=0,setpts='(${expr})/${R}/TB'[v]`);
  const mapas = ['-map', '[v]'];
  if (temAudio) {
    const ordem = trechos.flatMap((_t, i) => [audios.some((x) => x.endsWith(`[s${i}]`)) ? `[s${i}]` : null, `[a${i}]`]).filter(Boolean);
    partes.push(...audios, `${ordem.join('')}concat=n=${ordem.length}:v=0:a=1[a]`);
    mapas.push('-map', '[a]');
  }
  return [...args, '-filter_complex', partes.join(';'), ...mapas, '-fps_mode', 'passthrough'];
}

// PCM s16le mono -> maior amplitude de cada grupo de `porPico` amostras, de 0 a 255.
export function calcularPicos(pcm, porPico) {
  const total = pcm.length >> 1;
  const n = Math.ceil(total / porPico);
  const brutos = new Uint16Array(n);
  let maior = 1;
  for (let i = 0; i < total; i++) {
    const a = Math.abs(pcm.readInt16LE(i * 2));
    const k = (i / porPico) | 0;
    if (a > brutos[k]) brutos[k] = a;
    if (a > maior) maior = a;
  }
  const picos = new Uint8Array(n);
  for (let k = 0; k < n; k++) picos[k] = Math.round((brutos[k] / maior) * 255);
  return picos;
}
