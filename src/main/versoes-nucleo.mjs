// Versões da timeline em disco: uma cópia antes de cada pedido ao Claude e de cada render, para voltar mesmo depois de
// fechar o app (o desfazer da tela vive só na memória). Ficam em <timeline>/.versoes/<ms>.json.
import fs from 'node:fs';
import path from 'node:path';

export const VERSOES_GUARDADAS = 20;
const NOME = /^\d{13}\.json$/;

const pastaDe = (pastaTimeline) => path.join(pastaTimeline, '.versoes');

export function listarVersoes(pastaTimeline) {
  const dir = pastaDe(pastaTimeline);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => NOME.test(n)).sort().reverse().map((nome) => {
    let motivo = '';
    try {
      motivo = JSON.parse(fs.readFileSync(path.join(dir, nome), 'utf8')).motivo ?? '';
    } catch {}
    return { nome, quando: Number(nome.slice(0, 13)), motivo };
  });
}

export function lerVersao(pastaTimeline, nome) {
  if (!NOME.test(String(nome))) throw new Error('Versão inválida.');
  return JSON.parse(fs.readFileSync(path.join(pastaDe(pastaTimeline), nome), 'utf8')).timeline;
}

// Grava o timeline.json atual como versão. Igual à última versão não grava de novo. Devolve o nome, ou null.
export function guardarVersao(pastaTimeline, motivo, agora = Date.now()) {
  let texto;
  try {
    texto = fs.readFileSync(path.join(pastaTimeline, 'timeline.json'), 'utf8');
  } catch {
    return null;
  }
  const timeline = JSON.parse(texto);
  const dir = pastaDe(pastaTimeline);
  const ultima = listarVersoes(pastaTimeline)[0];
  if (ultima) {
    try {
      if (JSON.stringify(lerVersao(pastaTimeline, ultima.nome)) === JSON.stringify(timeline)) return null;
    } catch {}
  }
  fs.mkdirSync(dir, { recursive: true });
  // Dois pedidos no mesmo milissegundo não se sobrescrevem.
  const ms = Math.max(agora, (ultima?.quando ?? 0) + 1);
  const nome = `${ms}.json`;
  fs.writeFileSync(path.join(dir, nome), JSON.stringify({ motivo: String(motivo ?? '').slice(0, 120), timeline }));
  for (const v of listarVersoes(pastaTimeline).slice(VERSOES_GUARDADAS)) fs.rmSync(path.join(dir, v.nome), { force: true });
  return nome;
}
