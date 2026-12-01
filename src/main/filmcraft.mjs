import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { carregar } from './settings.mjs';
import { recurso, temRecurso } from './recursos.mjs';
import { rodar, rodarOuFalhar } from './proc.mjs';
import { dirs, caminhoTimeline, caminhoAssets, relTimeline, lerProjeto, gravarProjeto } from './workspace.mjs';
import { lerTimeline, gravarTimeline, escreverModelo, importarParaProjeto, novoId, semDesativados } from './timeline.mjs';
import { paraOtio, deOtio, arquivosDeFora } from './otio.mjs';
import { pastaPublica } from './render.mjs';
import { infoVideo } from './transcodificar.mjs';
import { entradaDoRender } from './pacote-remotion.mjs';
import { graficosDaParte, CAMADAS_MESCLA } from './exportar-ffmpeg.mjs';
import { achatarAninhadas, aplicarSolo } from './aninhada-nucleo.mjs';
import { quadrosDaCamada } from './camada-quadros.mjs';
import { renderizarCamadaMotor } from './motor-camada.mjs';

// Ponte com o Filmcraft (editor nativo, à parte). O app gera um projeto a partir de timeline.json,
// o usuário edita e salva lá, e "Trazer de volta" lê o que foi salvo.

const exe = () => recurso('filmcraft', 'filmcraft.exe');
export const cli = () => recurso('filmcraft', 'filmcraft-cli.exe');

export const filmcraftDisponivel = () => temRecurso('filmcraft', 'filmcraft.exe') && temRecurso('filmcraft', 'filmcraft-cli.exe');

const pasta = (id) => path.join(caminhoTimeline(id), 'filmcraft');
const projetoFc = (id) => path.join(pasta(id), 'projeto.fcproj');


const CAMADAS_GUARDADAS = 16; // frente e fundo de algumas versões, e os pedaços renderizados por intervalo
// Só texto e gráficos: mais quadros ao mesmo tempo aceleram bem (medido: 2 → 10 deixou a camada cerca de duas vezes mais rápida).
// Cada aba do Chrome desenhando 1080x1920 gasta uns 600 MB: o paralelo também respeita a memória livre (deixa 2 GB).
const paraleloCamada = () => Math.max(2, Math.min(10, os.cpus().length - 2, Math.floor((os.freemem() - 2 * 1024 ** 3) / (600 * 1024 ** 2))));

// Tudo o que muda o desenho da camada: os itens gráficos, o código do modelo e dos blocos e os arquivos que os blocos citam
// (logo, selo, música de fundo). Mexer só nos cortes dos vídeos não muda nada disso.
export function hashDaCamada(id, soGraficos) {
  const src = path.join(caminhoTimeline(id), 'src');
  const h = crypto.createHash('sha1').update(JSON.stringify(soGraficos));
  let codigo = '';
  for (const n of ['index.ts', 'Root.tsx', 'TimelineVideo.tsx', 'lut.tsx', 'blocos.tsx']) {
    const c = path.join(src, n);
    if (!fs.existsSync(c)) continue;
    const txt = fs.readFileSync(c, 'utf8');
    codigo += txt;
    h.update(n).update(txt);
  }
  const assets = caminhoAssets(id);
  if (fs.existsSync(assets)) {
    for (const e of fs.readdirSync(assets, { withFileTypes: true })) {
      if (!e.isFile() || !codigo.includes(e.name)) continue;
      const info = fs.statSync(path.join(assets, e.name));
      h.update(`${e.name}:${info.size}:${info.mtimeMs}`);
    }
  }
  return h.digest('hex');
}

// As camadas do Remotion: { frente, fundo } ({ arquivo, duracao } ou null) e mescla, a lista das camadas em
// multiplicar/tela ({ arquivo, duracao, modo }), da de baixo para a de cima.
// intervalo [de, ate]: só esse pedaço da timeline (o pré-render refaz só os trechos que mudaram). A camada começa em
// `de`: quem usa desconta `inicio` do tempo.
// mov: o Filmcraft e o Premiere recebem a camada como vídeo (ProRes 4444 com transparência); o export rápido lê a
// sequência de PNG direto (ver renderizarCamada).
// motor: o export rápido aceita a camada do motor próprio (motor-camada.mjs); o Filmcraft e o Premiere (mov) não.
export async function renderizarCamadas(id, t, onLinha, { intervalo = null, sinal, baixa = false, mov = false, motor = false } = {}) {
  const pronta = async (c) => (c && mov ? camadaEmVideo(c, { sinal, baixa, onLinha }) : c);
  const usarMotor = motor && !mov;
  const fundo = await pronta(await renderizarCamada(id, t, onLinha, { parte: 'fundo', intervalo, sinal, baixa, motor: usarMotor }));
  const mescla = [];
  for (const [parte, { modo }] of Object.entries(CAMADAS_MESCLA)) {
    const c = await pronta(await renderizarCamada(id, t, onLinha, { parte, intervalo, sinal, baixa, motor: usarMotor }));
    if (c) mescla.push({ ...c, modo });
  }
  const frente = await pronta(await renderizarCamada(id, t, onLinha, { parte: 'frente', intervalo, sinal, baixa, motor: usarMotor }));
  return { frente, fundo, mescla };
}

// A sequência de PNG vira um .mov ao lado (uma vez só; depois é reaproveitado). Camadas antigas já são .mov.
export async function camadaEmVideo(c, { sinal, baixa = false, onLinha } = {}) {
  if (!c?.sequencia) return c;
  const mov = c.arquivo + '.mov';
  if (!fs.existsSync(mov)) {
    onLinha?.('Convertendo a camada de textos em vídeo (ProRes 4444)…');
    const parcial = c.arquivo + '.tmp.mov';
    await rodarOuFalhar(carregar().ffmpegPath, [
      '-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(c.fps), '-i', path.join(c.arquivo, 'q%06d.png'),
      '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', parcial,
    ], { sinal, baixa });
    fs.renameSync(parcial, mov);
  }
  return { ...c, arquivo: mov, sequencia: false };
}

const NOME_PARTE = { fundo: 'o fundo (gráficos por baixo dos vídeos)', multiplicar: 'os gráficos em multiplicar', tela: 'os gráficos em tela' };

// Texto, legendas e blocos são desenhados pelo Remotion: vão como um vídeo transparente, só para referência.
// parte: 'frente' (por cima dos vídeos, o padrão) ou 'fundo' (por baixo deles; ver graficosDaParte).
export async function renderizarCamada(id, t, onLinha, { parte = 'frente', intervalo = null, sinal, baixa = false, soSePronta = false, motor = false } = {}) {
  const soGraficos = graficosDaParte(t, parte);
  // A camada inteira já pronta (feita em segundo plano, por exemplo) serve a qualquer intervalo.
  if (intervalo) {
    const inteira = await renderizarCamada(id, t, null, { parte, soSePronta: true, motor });
    if (inteira) {
      onLinha?.(NOME_PARTE[parte] ? `Camada com ${NOME_PARTE[parte]} já pronta: reaproveitando.` : 'Textos, legendas e efeitos já prontos: reaproveitando a camada.');
      return inteira;
    }
  }
  const [de, ate] = intervalo ?? [0, Infinity];
  const itens = soGraficos.trilhas.flatMap((tr) => tr.itens).filter((i) => i.inicio < ate - 0.0005 && i.inicio + i.duracao > de + 0.0005);
  if (!itens.length) return null;
  const hash = crypto.createHash('sha1').update(hashDaCamada(id, soGraficos)).update(JSON.stringify(intervalo)).digest('hex');
  // A camada sai como sequência de PNG (q000000.png… a partir do quadro de "de"): sem montar o ProRes no fim, o render
  // fica cerca de um terço mais rápido (medido: 25 s contra 38 s em 803 quadros) e o ffmpeg lê os PNG em menos da
  // metade do tempo. O .mov só é feito quando o Filmcraft ou o Premiere pedem (camadaEmVideo).
  const saida = path.join(pasta(id), `camada-${hash.slice(0, 12)}`);
  const antiga = saida + '.mov';
  const fimDosGraficos = Math.max(...itens.map((i) => i.inicio + i.duracao));
  const fim = Math.min(ate, fimDosGraficos);
  const duracao = fim - de;
  const marca = path.join(saida, '.pronta');
  // Feita pelo motor próprio: alfa pré-multiplicado, só para o export rápido (ver motor-camada.mjs).
  const doMotor = saida + '.motor.mov';
  const pronta = fs.existsSync(marca) ? { arquivo: saida, sequencia: true, fps: t.fps, duracao, inicio: de }
    : motor && fs.existsSync(doMotor) ? { arquivo: doMotor, premultiplicada: true, duracao, inicio: de }
      : fs.existsSync(antiga) ? { arquivo: antiga, duracao, inicio: de } : null;
  if (pronta) {
    // Mesmo texto, legenda e efeito de antes: nada a renderizar. Marca o uso para o arquivo não ser descartado.
    fs.utimesSync(pronta.sequencia ? marca : pronta.arquivo, new Date(), new Date());
    onLinha?.(NOME_PARTE[parte] ? `Camada com ${NOME_PARTE[parte]} igual à da última vez: reaproveitando a camada pronta.` : 'Textos, legendas e efeitos iguais aos da última vez: reaproveitando a camada pronta.');
    return pronta;
  }
  if (soSePronta) return null;
  // Timeline nova ainda não tem a pasta: sem ela, a leitura abaixo falhava (ENOENT) e o export rápido inteiro caía
  // para o Filmcraft (medido no log de 30/11: 505 s em vez de uns 70 s).
  fs.mkdirSync(pasta(id), { recursive: true });
  // Guarda as últimas camadas: voltar a uma versão anterior (desfazer uma troca de cor, por exemplo) não renderiza de novo.
  // Pastas de PNG (com o .mov ao lado, se foi feito) e camadas antigas em .mov; a data é a do último uso.
  const usoDe = (n) => {
    const c = path.join(pasta(id), n);
    return fs.statSync(fs.existsSync(path.join(c, '.pronta')) ? path.join(c, '.pronta') : c).mtimeMs;
  };
  const antigas = fs.readdirSync(pasta(id)).filter((n) => /^camada-[0-9a-f]{12}(\.motor)?(\.mov)?$/.test(n))
    .map((n) => ({ n, t: usoDe(n) })).sort((a, b) => b.t - a.t);
  for (const { n } of antigas.slice(CAMADAS_GUARDADAS - 1)) {
    fs.rmSync(path.join(pasta(id), n), { recursive: true, force: true });
    if (!n.endsWith('.mov')) for (const ext of ['.mov', '.motor.mov']) fs.rmSync(path.join(pasta(id), n + ext), { force: true });
  }
  const props = path.join(pasta(id), 'camada-props.json');
  // Só os quadros que mudam vão para o Chrome; os repetidos são ligados a eles no fim (ver camada-quadros.mjs).
  const q0 = Math.round(de * t.fps);
  const q1 = Math.max(q0, Math.ceil(fim * t.fps) - 1);
  // MOVAI_CAMADA_INTEIRA=1 desenha todos os quadros, como antes (para comparar e para diagnóstico).
  const { lista, indice } = process.env.MOVAI_CAMADA_INTEIRA === '1'
    ? { lista: Array.from({ length: q1 - q0 + 1 }, (_, k) => q0 + k), indice: Array.from({ length: q1 - q0 + 1 }, (_, k) => k) }
    : quadrosDaCamada(soGraficos, q0, q1);
  // Motor próprio primeiro (export rápido); se ele falhar por qualquer motivo, a camada sai pelo Remotion como antes.
  // MOVAI_MOTOR=0 desliga o motor (diagnóstico).
  if (motor && process.env.MOVAI_MOTOR !== '0') {
    try {
      onLinha?.(NOME_PARTE[parte] ? `Desenhando ${NOME_PARTE[parte]} (motor próprio)…` : 'Desenhando textos, legendas e efeitos (motor próprio)…');
      await renderizarCamadaMotor(id, soGraficos, { q0, q1, indice, saida: doMotor, onLinha, sinal });
      return { arquivo: doMotor, premultiplicada: true, duracao, inicio: de };
    } catch (e) {
      fs.rmSync(doMotor, { force: true });
      if (sinal?.aborted) throw e;
      onLinha?.(`O motor próprio falhou, usando o Remotion: ${String(e.message ?? e).split('\n')[0]}`);
    }
  }
  fs.writeFileSync(props, JSON.stringify({ timeline: soGraficos, quadros: lista }));
  onLinha?.(NOME_PARTE[parte] ? `Renderizando ${NOME_PARTE[parte]} para o Filmcraft…` : 'Renderizando textos, legendas e efeitos para o Filmcraft…');
  const s = carregar();
  const { ws } = dirs();
  // Sem extensão: o Remotion recusa pasta de sequência com ponto no nome.
  const parcial = saida + '-parcial';
  const tmp = path.join(pasta(id), 'tmp');
  let soltar = () => {};
  try {
    const publica = await pastaPublica(id, soGraficos, path.join(tmp, 'publico'));
    // Pacote pronto da composição: sem empacotar com o webpack a cada render (ver pacote-remotion.mjs).
    const ent = await entradaDoRender(id, publica, onLinha);
    soltar = ent.soltar;
    await rodarOuFalhar(s.nodePath, [
      path.join(ws, 'node_modules', '@remotion', 'cli', 'remotion-cli.js'), 'render',
      ent.entrada, 'Main', parcial,
      ...ent.publicDir, `--props=${props}`, `--concurrency=${paraleloCamada()}`, '--timeout=120000',
      '--sequence', '--image-format=png', '--gl=angle', `--frames=0-${lista.length - 1}`,
    ], { cwd: ws, env: { TEMP: tmp, TMP: tmp }, sinal, baixa });
    // O Remotion numera pela posição na lista, com zeros conforme o total. Cada quadro da camada (q000000.png…) vira um
    // link para o desenhado que vale para ele: sem cópia, sem disco a mais.
    const pngs = fs.readdirSync(parcial).filter((n) => n.endsWith('.png'))
      .sort((a, b) => Number(a.match(/(\d+)\.png$/)[1]) - Number(b.match(/(\d+)\.png$/)[1]));
    if (pngs.length !== lista.length) throw new Error(`O Remotion gerou ${pngs.length} de ${lista.length} quadros da camada.`);
    const desenhados = pngs.map((n, k) => {
      const d = path.join(parcial, `d${String(k).padStart(6, '0')}.png`);
      fs.renameSync(path.join(parcial, n), d);
      return d;
    });
    indice.forEach((k, f) => {
      const q = path.join(parcial, `q${String(f).padStart(6, '0')}.png`);
      try {
        fs.linkSync(desenhados[k], q);
      } catch {
        fs.copyFileSync(desenhados[k], q);
      }
    });
    onLinha?.(`Camada: ${lista.length} de ${indice.length} quadros desenhados; os outros eram repetidos.`);
    fs.writeFileSync(path.join(parcial, '.pronta'), '');
    fs.rmSync(saida, { recursive: true, force: true });
    fs.renameSync(parcial, saida);
  } catch (e) {
    fs.rmSync(parcial, { recursive: true, force: true });
    throw e;
  } finally {
    soltar();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { arquivo: saida, sequencia: true, fps: t.fps, duracao, inicio: de };
}

const estado = (p) => p.filmcraft ?? {};

// Lê do arquivo o tamanho do que a timeline usa: o salvo em materiais pode faltar (logo que o Claude pôs em assets/)
// ou ser anterior à leitura da rotação, e a escala no Filmcraft sairia errada. Também diz se há material HDR.
// tamanhoAntigo: projeto salvo no Filmcraft antes disso, cujas escalas foram calculadas com o tamanho sem girar.
async function comTamanhos(projeto, t, { tamanhoAntigo = false } = {}) {
  const assets = caminhoAssets(projeto.id);
  const medidos = new Map();
  let hdr = false;
  for (const arquivo of new Set(t.trilhas.flatMap((tr) => tr.itens).map((i) => i.arquivo).filter(Boolean))) {
    if (projeto.narracao?.arquivo === arquivo || !fs.existsSync(path.join(assets, arquivo))) continue;
    const info = await infoVideo(path.join(assets, arquivo));
    hdr ||= info.hdr;
    if (!info.largura) continue;
    medidos.set(arquivo, tamanhoAntigo && info.girado ? { largura: info.altura, altura: info.largura } : { largura: info.largura, altura: info.altura });
  }
  const materiais = projeto.materiais.map((m) => {
    if (tamanhoAntigo && m.largura) medidos.delete(m.arquivo);
    return medidos.has(m.arquivo) ? { ...m, ...medidos.get(m.arquivo) } : m;
  });
  const conhecidos = new Set(materiais.map((m) => m.arquivo));
  const extras = [...medidos].filter(([a]) => !conhecidos.has(a)).map(([arquivo, tam]) => ({ arquivo, ...tam }));
  return { ...projeto, materiais: [...materiais, ...extras], hdr };
}

// Salvo no Filmcraft depois da última ida ou volta: abrir de novo descartaria essas edições.
function editadoLa(id) {
  const arq = projetoFc(id);
  if (!fs.existsSync(arq)) return false;
  return fs.statSync(arq).mtimeMs > (estado(lerProjeto(id)).sincronizadoEm ?? 0) + 1000;
}

function marcarSincronizado(id) {
  const p = lerProjeto(id);
  p.filmcraft = { ...estado(p), sincronizadoEm: fs.statSync(projetoFc(id)).mtimeMs, tamanhoGirado: true };
  gravarProjeto(p);
}

// Monta o projeto do Filmcraft a partir da timeline. Devolve o caminho do projeto e os avisos da conversão.
export async function prepararProjetoFilmcraft(id, destino, onLinha) {
  const projeto = lerProjeto(id);
  escreverModelo(projeto);
  const desmontadas = [];
  const t = aplicarSolo(achatarAninhadas(semDesativados(lerTimeline(id)), { todas: true, avisos: desmontadas }));
  fs.mkdirSync(pasta(id), { recursive: true });
  const { frente: camada, fundo: camadaFundo, mescla: camadasMescla } = await renderizarCamadas(id, t, onLinha, { mov: true });
  const comTam = await comTamanhos(projeto, t);
  const { otio, avisos } = paraOtio(t, comTam, { assets: caminhoAssets(id), camada, camadaFundo, camadasMescla, hdr: comTam.hdr });
  avisos.unshift(...desmontadas);
  const arqOtio = path.join(pasta(id), 'ida.otio');
  fs.writeFileSync(arqOtio, JSON.stringify(otio, null, 1));
  fs.rmSync(destino, { force: true });
  await rodarOuFalhar(cli(), ['--compact', '--save-as', destino, 'exec', 'file.import', JSON.stringify({ paths: [arqOtio] })], { cwd: pasta(id) });
  return { avisos };
}

// A mesma conversão, para o Premiere: o OTIO da timeline (sem os itens desativados) com as camadas do Remotion
// (textos, legendas, selos) já renderizadas por cima. Devolve { otio, avisos, largura, altura, fps }.
export async function otioDaTimeline(id, onLinha) {
  const projeto = lerProjeto(id);
  const desmontadas = [];
  const t = aplicarSolo(achatarAninhadas(semDesativados(lerTimeline(id)), { todas: true, avisos: desmontadas }));
  fs.mkdirSync(pasta(id), { recursive: true });
  const { frente: camada, fundo: camadaFundo, mescla: camadasMescla } = await renderizarCamadas(id, t, onLinha, { mov: true });
  const comTam = await comTamanhos(projeto, t);
  const { otio, avisos } = paraOtio(t, comTam, { assets: caminhoAssets(id), camada, camadaFundo, camadasMescla, hdr: comTam.hdr });
  avisos.unshift(...desmontadas);
  return { otio, avisos, largura: t.largura, altura: t.altura, fps: t.fps };
}

export async function abrirNoFilmcraft(id, { descartar = false } = {}, onLinha) {
  if (!filmcraftDisponivel()) throw new Error('O Filmcraft não está em recursos\\filmcraft.');
  if (!descartar && editadoLa(id)) return { pendente: true };
  const projeto = lerProjeto(id);
  escreverModelo(projeto);
  const desmontadas = [];
  const t = achatarAninhadas(lerTimeline(id), { todas: true, avisos: desmontadas });
  fs.mkdirSync(pasta(id), { recursive: true });
  const { frente: camada, fundo: camadaFundo, mescla: camadasMescla } = await renderizarCamadas(id, t, onLinha, { mov: true });
  const comTam = await comTamanhos(projeto, t);
  const { otio, avisos } = paraOtio(t, comTam, { assets: caminhoAssets(id), camada, camadaFundo, camadasMescla, hdr: comTam.hdr });
  avisos.unshift(...desmontadas);
  const arqOtio = path.join(pasta(id), 'ida.otio');
  fs.writeFileSync(arqOtio, JSON.stringify(otio, null, 1));
  onLinha?.('Preparando o projeto do Filmcraft…');
  const destino = projetoFc(id);
  if (fs.existsSync(destino)) fs.copyFileSync(destino, destino + '.anterior');
  fs.rmSync(destino, { force: true });
  await rodarOuFalhar(cli(), ['--compact', '--save-as', destino, 'exec', 'file.import', JSON.stringify({ paths: [arqOtio] })], { cwd: pasta(id) });
  marcarSincronizado(id);
  spawn(exe(), [destino], { cwd: pasta(id), detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return { avisos };
}

export async function trazerDoFilmcraft(id, onLinha) {
  if (!filmcraftDisponivel()) throw new Error('O Filmcraft não está em recursos\\filmcraft.');
  const destino = projetoFc(id);
  if (!fs.existsSync(destino)) throw new Error('Este vídeo ainda não foi aberto no Filmcraft.');
  const volta = path.join(pasta(id), 'volta.otio');
  fs.rmSync(volta, { force: true });
  onLinha?.('Lendo o projeto salvo no Filmcraft…');
  const r = await rodar(cli(), ['--compact', '--project', destino, 'exec', 'file.exportOtio', JSON.stringify({ path: volta })], { cwd: pasta(id) });
  if (r.codigo !== 0 || !fs.existsSync(volta)) throw new Error('O Filmcraft não exportou o projeto:\n' + r.cauda);
  const otio = JSON.parse(fs.readFileSync(volta, 'utf8'));
  // Mídia nova que o usuário importou lá entra em assets/ como qualquer outro material.
  const assets = caminhoAssets(id);
  const mapaArquivos = {};
  for (const caminho of arquivosDeFora(otio, assets, pasta(id))) {
    if (!fs.existsSync(caminho)) continue;
    const [m] = await importarParaProjeto(id, [caminho], onLinha);
    if (m) mapaArquivos[caminho] = m.arquivo;
  }
  const atual = lerTimeline(id);
  const { timeline, avisos } = deOtio(otio, atual, await comTamanhos(lerProjeto(id), atual, { tamanhoAntigo: !estado(lerProjeto(id)).tamanhoGirado }), { novoId, mapaArquivos, base: pasta(id) });
  gravarTimeline(id, timeline);
  marcarSincronizado(id);
  return { avisos };
}
