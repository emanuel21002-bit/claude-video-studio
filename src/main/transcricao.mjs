import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { carregar } from './settings.mjs';
import { rodarOuFalhar } from './proc.mjs';
import { caminhoTimeline, caminhoAssets } from './workspace.mjs';
import { doGroq } from './transcricao-nucleo.mjs';

// Com GROQ_API_KEY no Windows, a transcrição sai em segundos pela nuvem (o áudio é enviado ao Groq); sem ela, ou se o
// Groq falhar, vale o Whisper local.
const chaveGroq = () => process.env.GROQ_API_KEY?.trim();

// Versões novas do whisper.cpp usam whisper-cli.exe (o main.exe delas é só um aviso de descontinuação).
function whisperExe() {
  const dir = carregar().whisperDir;
  return ['whisper-cli.exe', 'main.exe'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
}

export function whisperDisponivel() {
  return !!chaveGroq() || whisperLocal();
}

function whisperLocal() {
  const s = carregar();
  return !!whisperExe() && fs.existsSync(path.join(s.whisperDir, s.whisperModelo));
}

// Transcreve a narração do projeto com whisper.cpp e grava transcricao.json
// { segmentos: [{inicio, fim, texto}], palavras: [{inicio, fim, texto}] } em segundos.
export async function transcrever(projeto, onLinha) {
  const dir = caminhoTimeline(projeto.id);
  const resultado = await transcreverArquivo(path.join(caminhoAssets(projeto.id), (projeto.narracao?.arquivo ?? projeto.narradoPor)), onLinha);
  fs.writeFileSync(path.join(dir, 'transcricao.json'), JSON.stringify(resultado, null, 2));
  onLinha?.(`Transcrição pronta: ${resultado.segmentos.length} frases.`);
  return resultado;
}

// O Whisper ocupa o processador inteiro: tudo o que transcreve (montagem, painel, chat) passa por esta fila.
let cadeia = Promise.resolve();
export function transcreverArquivo(entrada, onLinha, sinal) {
  const r = cadeia.then(() => transcreverAgora(entrada, onLinha, sinal));
  cadeia = r.catch(() => {});
  return r;
}

async function transcreverNoGroq(entrada, onLinha, sinal) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cvs-groq-'));
  try {
    const flac = path.join(tmp, 'audio.flac');
    await rodarOuFalhar(carregar().ffmpegPath, ['-y', '-i', entrada, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'flac', flac], { sinal });
    // shortcut: o Groq aceita até 25 MB (~12 min de fala); acima disso vai pelo Whisper local. Dividir o áudio se virar rotina.
    if (fs.statSync(flac).size > 25e6) throw new Error('áudio longo demais para o Groq');
    onLinha?.('Transcrevendo com o Groq…');
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(flac)]), 'audio.flac');
    form.append('model', 'whisper-large-v3');
    form.append('language', 'pt');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('timestamp_granularities[]', 'segment');
    const limite = AbortSignal.timeout(90000);
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${chaveGroq()}` }, body: form, signal: sinal ? AbortSignal.any([sinal, limite]) : limite,
    });
    if (!r.ok) throw new Error(`o Groq respondeu ${r.status}`);
    return doGroq(await r.json());
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Transcreve qualquer áudio/vídeo e devolve { segmentos, palavras } sem gravar nada.
async function transcreverAgora(entrada, onLinha, sinal) {
  if (sinal?.aborted) throw new Error('Cancelado.');
  if (chaveGroq()) {
    try {
      return await transcreverNoGroq(entrada, onLinha, sinal);
    } catch (e) {
      if (sinal?.aborted) throw new Error('Cancelado.');
      if (!whisperLocal()) throw e;
      onLinha?.(`Groq indisponível (${e.message.split('\n')[0]}); usando o Whisper local.`);
    }
  }
  const s = carregar();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cvs-whisper-'));
  const wav = path.join(tmp, 'narracao.wav');
  const base = path.join(tmp, 'saida');

  onLinha?.('Convertendo narração para 16 kHz…');
  await rodarOuFalhar(s.ffmpegPath, ['-y', '-i', entrada, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);

  onLinha?.('Transcrevendo com Whisper (modelo ' + s.whisperModelo.replace(/^ggml-|\.bin$/g, '') + ')…');
  await rodarOuFalhar(
    whisperExe(),
    [
      '-m', path.join(s.whisperDir, s.whisperModelo),
      '-f', wav,
      '-l', 'pt',
      '-t', String(Math.max(2, os.cpus().length - 2)),
      // Sem isto o Whisper carrega o texto anterior de uma janela de 30 s para a outra e às vezes "pula" trechos
      // inteiros (no Ranger de 09/12 sumiu dos 7 aos 30 s) e os tempos saem de 2 em 2 s.
      '-mc', '0',
      '-pp',
      '-ojf',
      '-of', base,
    ],
    {
      sinal,
      onLinha: (l) => {
        const m = l.match(/progress\s*=\s*(\d+)%/);
        if (m) onLinha?.(`Transcrevendo… ${m[1]}%`);
      },
    },
  );

  const bruto = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
  const segmentos = [];
  const palavras = [];
  for (const seg of bruto.transcription ?? []) {
    const texto = seg.text.trim();
    if (!texto) continue;
    segmentos.push({ inicio: seg.offsets.from / 1000, fim: seg.offsets.to / 1000, texto });
    // Tokens que começam com espaço iniciam uma palavra nova; os outros continuam a anterior.
    for (const tok of seg.tokens ?? []) {
      if (!tok.text || tok.text.startsWith('[_')) continue;
      const inicio = tok.offsets.from / 1000;
      const fim = tok.offsets.to / 1000;
      if (tok.text.startsWith(' ') || palavras.length === 0) {
        palavras.push({ inicio, fim, texto: tok.text.trim() });
      } else {
        const ult = palavras.at(-1);
        ult.texto += tok.text;
        ult.fim = fim;
      }
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return { segmentos, palavras: palavras.filter((p) => p.texto) };
}
