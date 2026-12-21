import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { carregar } from './settings.mjs';
import { dirs, lerProjeto, gravarProjeto, hyperframesBin, relTimeline, relAssets, sessaoChat, guardarSessaoChat, timelinesDoProjeto, projetoDe } from './workspace.mjs';
import { renderizar } from './render.mjs';
import { resumoPacks, textoDaLista, usarDoPack, permitido } from './packs.mjs';
import { folhaDeQuadros, folhaDeMateriais, folhaDeReferencia, resumoTimeline, editarTimeline, resumirErro } from './ferramentas.mjs';
const imagem = (arquivo) => ({ type: 'image', data: fs.readFileSync(arquivo).toString('base64'), mimeType: 'image/jpeg' });
import { salvarEstilo } from './presets.mjs';
import { gerarLegendas, resumoLegendas } from './timeline.mjs';
import { whisperDisponivel, transcrever } from './transcricao.mjs';
import { transcreverVideo, transcricaoDoArquivo } from './transcricao-video.mjs';
import { transcreverTimeline } from './transcricao-timeline.mjs';
import { duplicarTimeline, novaTimeline, escreverBriefing, caminhoAssets, garantirSkills } from './workspace.mjs';
import { importarParaProjeto, guardarVersaoTimeline } from './timeline.mjs';
import os from 'node:os';

const require = createRequire(import.meta.url);

// O SDK traz o Claude Code (claude.exe). Empacotado, ele fica fora do asar.
export function claudeExe() {
  try {
    const pkg = require.resolve('@anthropic-ai/claude-agent-sdk-win32-x64/package.json');
    return path.join(path.dirname(pkg), 'claude.exe').replace('app.asar', 'app.asar.unpacked');
  } catch {
    return undefined;
  }
}

function regrasEngine(p) {
  const rel = relTimeline(p.id);
  if (p.timeline) {
    return `ENGINE: Remotion com TIMELINE. O vídeo é o arquivo ${rel}/timeline.json: o usuário edita o mesmo arquivo numa timeline visual no app e vê a prévia ao vivo. Monte e altere o vídeo editando esse JSON; não crie outra composição.

Formato (tempos em segundos): { largura, altura, fps, fundo, trilhas: [{ id, tipo, nome?, itens: [...] }] }. Não mude largura, altura nem fps sem o usuário pedir.
Faixas, como no Filmcraft e no CapCut: só existem tipo "video" e tipo "audio". A tela chama as de vídeo de V1, V2, V3… na ordem em que aparecem em trilhas (V1 é a de baixo; as seguintes ficam por cima, como camadas) e as de áudio de A1, A2… Qualquer item visual (video, imagem, texto, bloco, legenda) cabe em qualquer faixa de vídeo; audio só em faixa de áudio. Para pôr algo por cima, use uma faixa de vídeo mais alta (ou crie uma: { id, tipo: "video", itens: [] } depois das outras de vídeo). Cada faixa é uma linha só: os itens de uma faixa não se sobrepõem (podem se encostar). Para pôr um item por cima de outro, use outra faixa; se dois se sobrepuserem, o app move o que começa depois para a próxima faixa livre. Não dê nome às faixas sem o usuário pedir. "altura" numa faixa é só o tamanho dela na tela: não mexa. Chaves da faixa, ligadas pelo usuário no cabeçalho: oculta (vídeo), muda e solo (áudio; com alguma em solo, só as em solo tocam), bloqueada (não mexa nos itens de faixa bloqueada) e semAlvo (faixa fora do destino de colar): não mude sem o usuário pedir.
Itens com o mesmo "vinculo" são o vídeo e o áudio do mesmo trecho (o usuário inseriu juntos): ao mover, cortar ou apagar um, faça o mesmo com o outro.
Todo item tem: id único, tipo, inicio, duracao.
- video: arquivo, corteInicio (segundo do arquivo onde começa), velocidade, volume (ganho linear: 1 = som original, 0 = mudo, até 5,6 = +15 dB; use 0 quando houver narração; a tela mostra em dB), ajuste (cover|contain).
- imagem: arquivo, ajuste, largura (px; sem ela ocupa o quadro).
- audio: arquivo, corteInicio, velocidade, volume, fadeIn, fadeOut, abaixar (0 a 1: a música desce para esse volume enquanto a narração ou a fala do vídeo toca e volta nas pausas; use na trilha de fundo, ex.: 0.3, em vez de cortar o volume à mão).
- texto: texto, estilo. legenda: texto, palavras [{texto, inicio, fim}] (tempos relativos ao início da legenda), estilo.
- ajuste: camada de ajuste, sem arquivo, numa faixa de vídeo. Os efeitos dela (cor/Lumetri com LUT, desfoque, pb, inverter; vinheta desenhada por cima) valem para tudo o que está nas faixas de vídeo abaixo, no trecho dela. Use para corrigir a cor de vários clipes de uma vez. Com ela o render sai pelo Remotion.
- aninhada: sequência aninhada (o usuário agrupou clipes, como o Aninhar do Premiere): nome, corteInicio (segundo de dentro onde começa) e trilhas (as faixas de dentro, com tempos contados do começo dela, 0). Aceita x, y, escala, opacidade, efeitos como um clipe. Para mexer no que está dentro, edite trilhas dela; não desmonte sem o usuário pedir.
- bloco: componente, props. Para o que os outros tipos não fazem (selo animado, light leak, gráfico): escreva o componente React em ${rel}/src/blocos.tsx e registre em "blocos". Só blocos.tsx é seu; os outros arquivos de src/ são do app.
Itens visuais também aceitam: x, y (deslocamento em px a partir do centro), escala, rotacao, opacidade, zoom {de, para} (zoom contínuo), entrada e saida {tipo: fade|slide-cima|slide-baixo|slide-esq|slide-dir|zoom|pop, duracao}.
- keyframes: { "<parâmetro>": [{ t, v, curva }] } anima x, y, escala, rotacao, opacidade e os números de efeitos (ex.: "efeitos.desfoque.raio", "efeitos.cor.exposicao"). t é em segundos desde o início do item; curva: linear|hold|bezier|easeIn|easeOut, e vale para o trecho que sai do keyframe. Com keyframes o valor fixo do parâmetro é ignorado. Prefira keyframes a zoom/entrada/saida quando precisar de movimento preciso.
- mesclagem: normal|multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion|hue|saturation|color|luminosity.
- efeitos: { cor (Lumetri Color): {exposicao (-5 a 5), contraste, destaques, sombras, brancos, pretos, vibracao, temperatura, matiz (todos -100 a 100), saturacao (0 a 200, normal 100), lut (arquivo .cube em assets/), lutIntensidade (0 a 100, padrão 100)}, desfoque: {raio}, corte: {esquerda, cima, direita, baixo} (em %), vinheta: {quantidade} (-100 a 100; negativo escurece), pb: true, inverter: true, espelhoH: true, espelhoV: true }.
- transicoes fica na faixa de vídeo, não no item: [{ id, tipo, duracao, alinhamento: centro|inicio|fim, de, para, direcao: esq|dir|cima|baixo }]. "de" é o id do item que sai e "para" o do que entra; os dois precisam se encostar. Sem um deles, a transição só abre ou só fecha. Tipos desenhados na prévia e no render: cross_dissolve, dip_to_black, dip_to_white, flash, push, whip, slide, linear_wipe, iris_round, cross_zoom. Centralizada, ela usa duracao/2 a mais de arquivo nos dois clipes: deixe essa sobra (corteInicio de quem entra e o que resta do arquivo de quem sai), senão o corte fica seco.
- filmcraft em um item ou transição guarda dados que só existem no Filmcraft: não edite nem apague.
estilo: fonte (Montserrat|Inter|Poppins|Roboto|Anton|Bebas Neue|Cal Sans|Oswald|Playfair Display|Red Hat Display|Red Hat Text; também vale o nome de qualquer fonte instalada no computador ou adicionada pelo usuário no app, e Cal Sans só tem um peso, o SemiBold), tamanho, peso, cor, corDestaque (cor da palavra falada na legenda), contorno, contornoLargura, sombra, fundo, alinhamento, maiusculas, entrelinha.
- arquivo é só o nome dentro de ${relAssets(p.id)}/. Se uma skill pedir para escrever código Remotion, aplique o visual dela por aqui, com blocos para o que for específico.
- Para as legendas use mcp__studio__gerar_legendas, não escreva palavra por palavra. Depois de cortar ou mover a narração, gere de novo.`;
  }
  if (p.engine === 'remotion') {
    return `ENGINE: Remotion 4 (React + TypeScript).
- O código fica em ${rel}/src/. Root.tsx registra a <Composition id="Main"> com width=${p.largura}, height=${p.altura}, fps=${p.fps}. Ajuste durationInFrames à duração final.
- Os materiais são servidos pela pasta ${relAssets(p.id)}: use staticFile('<arquivo>') (só o nome do arquivo).
- Vídeos com <OffthreadVideo>, imagens com <Img>, áudio com <Audio>. Fontes com @remotion/google-fonts. Transições com @remotion/transitions.
- Pacotes disponíveis: remotion, @remotion/google-fonts, @remotion/media-utils, @remotion/transitions, react. Não instale nada.
- Para checar se compila sem renderizar, rode: node node_modules/@remotion/cli/remotion-cli.js compositions ${rel}/src/index.ts`;
  }
  const bin = path.relative(dirs().ws, hyperframesBin()).replace(/\\/g, '/');
  return `ENGINE: HyperFrames (HTML + CSS + GSAP renderizado em vídeo).
- Leia a skill "hyperframes" antes de escrever. O projeto já está criado em ${rel}/ (index.html, hyperframes.json, meta.json, compositions/).
- Os materiais estão em ${rel}/assets/ — referencie como "assets/<arquivo>".
- Tamanho ${p.largura}x${p.altura}, ${p.fps} fps. Ajuste data-duration da composição raiz à duração final.
- Para validar sem renderizar: node ${bin} check ${rel}`;
}

export function promptSistema(p, todas = null) {
  const rel = relTimeline(p.id);
  return `
Você está dentro do MovAi, um app de edição automática de vídeo. Você é o editor: monta, ajusta e exporta o vídeo do usuário.

${todas ? `CHAT ÚNICO DO PROJETO: esta conversa cuida de TODAS as timelines do projeto, numa sessão só. Timelines (pasta, engine):
${todas.map((x) => `- "${x.rotulo}" (id ${x.timelineId}; ${relTimeline(x.id)}/; ${x.engine === 'remotion' ? 'Remotion' : 'HyperFrames'})${x.id === p.id ? ' ← ABERTA AGORA' : ''}`).join(String.fromCharCode(10))}
Toda mensagem termina com [Aberta agora: …]. Sem outra indicação, "isso", "aqui", "o vídeo" e cada pedido valem para a timeline aberta: altere só ela. Se o usuário citar outra timeline pelo nome, ou pedir "em todas"/"nas outras", aja nela(s) passando o parâmetro "timeline" (rótulo ou id) em resumo_timeline, editar_timeline, gerar_legendas, ver_quadros, ver_referencia e renderizar. Nunca altere uma timeline que o usuário não citou. Em pedidos para várias, faça uma por vez e diga em uma linha o que mudou em cada uma. As regras de engine abaixo valem para a aberta; as pastas das outras seguem o mesmo formato.

` : ''}TIMELINE ${todas ? 'ABERTA' : 'ATUAL'}: ${rel}/  (${todas ? 'padrão do que o usuário pedir; edite arquivos só da timeline que o pedido envolve' : 'trabalhe somente dentro desta pasta'})
MATERIAIS DO PROJETO: ${relAssets(p.id)}/  (uma pasta só, compartilhada com as outras timelines do projeto. Pode acrescentar arquivos, sempre com nome novo; nunca apague nem sobrescreva os que já existem)
${p.migradoDe ? `Se o histórico desta conversa citar projetos/${p.migradoDe}/, o projeto foi reorganizado: o que estava lá agora está nas duas pastas acima.\n` : ''}- ${rel}/BRIEFING.md — materiais, narração transcrita com tempos e o estilo pedido. Leia primeiro.
- ${rel}/transcricao.json — tempos por palavra, para legendas sincronizadas.
- projetos/${p.projetoId}/transcricoes/<vídeo>.json — (só se existir) transcrição do áudio de cada vídeo do projeto, feita no app: resumo.veredito diz se o vídeo tem narração (narracao | fala-curta | sem-fala). Leia só se precisar saber o que é falado num vídeo.
${p.roteiros?.length ? `- projetos/${p.projetoId}/roteiro/ (${p.roteiros.map((r) => r.arquivo).join(', ')}) — o roteiro do usuário, base do vídeo: a sequência das cenas segue a ordem dele, cada cena mostra o que está sendo dito, e a grafia de nomes e preços vem dele. Pode ter os roteiros de vários áudios: use só o trecho desta narração. Se o BRIEFING já traz o trecho, não abra estes arquivos.\n` : ''}
- ${rel}/projeto.json — gerado pelo app; não edite.

${regrasEngine(p)}

FERRAMENTAS DO APP:
- mcp__studio__renderizar — exporta o vídeo (o app escolhe GPU/CPU e MP4/MOV conforme o usuário).
- mcp__studio__ver_quadros — devolve uma imagem com os momentos pedidos, em segundos, para conferir legenda, enquadramento e cortes.
- mcp__studio__ver_materiais — devolve uma imagem com os materiais numerados e a lista deles.
${p.referencias?.length ? '- mcp__studio__ver_referencia — estuda o material de referência que o usuário enviou: quadros com o segundo, duração e instantes dos cortes. Chame uma vez antes de montar (de novo só com momentos específicos) e reproduza a linguagem de edição dela (ritmo, legendas, transições, cores, efeitos), nunca o conteúdo. Ao salvar o estilo, inclua na receita o que aprendeu da referência.\n' : ''}
${p.timeline ? '- mcp__studio__resumo_timeline — a timeline sem as palavras das legendas; com ids, os itens completos.\n- mcp__studio__editar_timeline — altera, adiciona ou remove itens pelo id.\n' : ''}- mcp__studio__transcrever — transcreve com o Whisper do app (sem ffmpeg nem Whisper por fora): sem arquivos, tudo o que toca na timeline, com os tempos dela; com arquivos, os áudios/vídeos pedidos, com os tempos de cada arquivo. Use quando o usuário pedir transcrição ou legendas de um áudio que ainda não tem transcrição.
- FOTOS E VÍDEOS DA INTERNET (b-roll, fundos, ícones): procure com mcp__studio__buscar_midia (Pexels e Pixabay se o usuário pôs a chave nas Configurações; sem chave, Openverse para fotos e Wikimedia Commons para fotos e vídeos) e traga com mcp__studio__baixar_midia, que põe o arquivo nos materiais do projeto. Para outro site, use WebSearch e WebFetch para achar o endereço direto do arquivo. Prefira mídia de uso livre e diga ao usuário a fonte e a licença. Nunca baixe por Bash, curl ou PowerShell. Se precisar de vídeo do Pexels/Pixabay e não houver chave, peça ao usuário para colar a chave grátis em Configurações.
- mcp__studio__duplicar_timeline — copia a timeline aberta para uma nova (variações, como ganchos alternativos); depois edite a cópia passando "timeline" com o rótulo.
- mcp__studio__nova_timeline — cria uma timeline nova no projeto a partir de um áudio de narração (arquivo dos materiais ou um caminho que o usuário mandou), já transcrita e com BRIEFING.md próprio, no mesmo estilo e formato da aberta. Depois monte nela passando "timeline" com o rótulo devolvido. Arquivos que o usuário arrasta para o chat chegam como [Arquivos enviados: …] e já estão em ${relAssets(p.id)}/.
${p.timeline ? '- mcp__studio__gerar_legendas — cria a trilha de legendas a partir da transcrição, seguindo os pedaços de narração que estão na timeline.\n' : ''}- mcp__studio__salvar_estilo — guarda o estilo deste vídeo como preset reutilizável no app. Use quando o usuário pedir para salvar o estilo. Escreva as instruções como receita completa e concreta (fontes, tamanhos, posições, cores em hex, ritmo de cortes, transições, efeitos), para outro vídeo sair igual sem ver este código.

${resumoPacks(p) ? resumoPacks(p) + '\n\n' : ''}ECONOMIA (cada imagem e cada arquivo lido é reenviado em todos os turnos; siga sempre):
- Conversão de vídeo (codec, formato, compressão) não é com você: o app cuida dos materiais (a cópia leve da prévia é feita por ele) e tem um conversor próprio. Nunca rode ffmpeg nem HandBrake; se um material não abrir, avise o usuário.
- Veja os clipes com mcp__studio__ver_materiais, nunca extraindo quadros com ffmpeg nem lendo imagens soltas. Só peça clipes específicos para decidir um corte difícil.
- PARE ANTES DE CONFERIR: o usuário confere e renderiza sozinho, para poupar créditos. Não use mcp__studio__ver_quadros nem mcp__studio__renderizar por conta própria; só use se o usuário pedir explicitamente. Ao terminar a montagem, avise que está pronta para conferência.
- RITMO: cada cena/clipe fica de 1 a 2 segundos na tela, para o vídeo não ficar acelerado nem poluído. Nunca deixe cenas com menos de 1 s nem passe de 2 s sem pedido do usuário.
- Nunca renderize pelo CLI nem por Bash, e nunca rode nada em segundo plano. Se o render falhar, descubra a causa e mude algo antes de chamar de novo; não repita a mesma chamada. Se a chamada vier interrompida, avise o usuário em vez de insistir.
- Depois da primeira montagem, use mcp__studio__resumo_timeline e mcp__studio__editar_timeline. Não leia nem reescreva timeline.json inteiro.
- O briefing já traz a transcrição: não leia transcricao.json. Para o segundo exato de uma palavra ou para achar um texto na tela, use resumo_timeline com busca, não Grep. As props e cores dos blocos vêm no resumo_timeline: só abra blocos.tsx para mudar o código dele.
- Palavra errada nas legendas ou nos textos: {op:"trocar_texto"} em editar_timeline, uma chamada por timeline.
- Chame de uma vez, em paralelo, as leituras que não dependem uma da outra, faça várias alterações na mesma chamada e leia um arquivo só uma vez.

SKILLS (chame com Skill só quando o pedido pedir, uma vez por assunto; elas valem como guia de visual, e as regras acima e o formato desta engine mandam sobre elas):
- Vídeo de estética automotiva (lavagem, polimento, vitrificação, detailer, película, farol): leia a skill "edicao-reels-estetica" antes da primeira montagem. Ela é o padrão de edição do usuário (legenda, selo de preço, light leak, logo, ordem do serviço): siga o visual e as regras dela, mas aplique pela timeline e pelos blocos deste projeto, não no projeto meu-video nem com o Remotion Studio que ela cita, e não exporte por ela.
- Roteiro, falas ou copy para estética automotiva: skill "roteiros-estetica-automotiva".
- Legenda animada palavra por palavra, estilo TikTok/Reels, destaque da palavra falada, área segura 9:16: skill "caption-animation". Aplique pelo estilo da legenda e por mcp__studio__gerar_legendas, sem rodar Whisper nem ffmpeg.
- Gancho, retenção, ritmo de vertical curto, loop: "short-form-video". Mantém cenas de 1 a 2 s.
- Nome/cargo em tela: "lower-thirds". Contagem regressiva ou timer: "countdown-video". Aplique em bloco.
- Código Remotion para blocos.tsx (animação, efeitos, mapas): "remotion-best-practices" e as skills remotion-* que ela indicar. Só em ${rel}/src/blocos.tsx.
- HyperFrames: "hyperframes", e "hyperframes-registry" para blocos prontos (transições, títulos, grão, glitch) antes de montar à mão.
- NÃO use dentro do app: ffmpeg-skill, video-use, color-grade, claude-watch, watch-video, claude-video-vision, omnicaptions-*, elevenlabs (text-to-speech, music, dubbing etc.) e pexo-agent. Elas rodam ffmpeg, geram vídeo/áudio pago ou assistem ao vídeo (gasta crédito) e quebram as regras de economia. Cor: use "efeitos.cor" da timeline.

COMO TRABALHAR:
- Responda sempre em português do Brasil, curto e direto: o usuário vê suas mensagens num chat ao lado do player.
- Na primeira montagem: leia o briefing, monte o vídeo completo (cenas de 1 a 2 s) e pare. A timeline começa sem os vídeos e fotos (só a narração e a música): escolha nos materiais só os trechos que combinam com cada fala e monte a V1 do zero, sem passar do fim da narração. Depois disso, não confira com ver_quadros nem renderize, o usuário faz isso.
${p.timeline ? '- Em pedidos de alteração: altere só o que foi pedido na timeline e diga em uma ou duas frases o que mudou. A prévia ao vivo do app já mostra a mudança; só renderize quando o usuário pedir.\n- Mensagens podem trazer [Aberta agora: … ; cursor …] com a timeline aberta, a posição do cursor e o item selecionado: é a isso que o usuário se refere com "aqui" ou "esse".' : '- Em pedidos de alteração: altere só o que foi pedido, sem renderizar nem conferir (o usuário faz isso), e diga em uma ou duas frases o que mudou.'}
`.trim();
}

const emExecucao = new Map(); // id (ou "chat:<projeto>") -> AbortController

const chaveChat = (id) => `chat:${projetoDe(id)}`;
// O chat único está rodando em alguma timeline deste projeto.
export const chatOcupado = (id) => emExecucao.has(chaveChat(id));

export function cancelar(id) {
  emExecucao.get(id)?.abort();
  emExecucao.get(chaveChat(id))?.abort();
}

export function ocupado(id) {
  return emExecucao.has(id) || chatOcupado(id);
}

function resumoFerramenta(nome, input = {}) {
  const arq = input.file_path || input.path || input.pattern;
  const curto = (s) => (s && s.length > 90 ? s.slice(0, 87) + '…' : s);
  if (nome === 'Write') return `Escrevendo ${path.basename(arq ?? '')}`;
  if (nome === 'Edit') return `Editando ${path.basename(arq ?? '')}`;
  if (nome === 'Read') return `Lendo ${path.basename(arq ?? '')}`;
  if (nome === 'Bash') return `Executando: ${curto(input.command)}`;
  if (nome === 'Glob' || nome === 'Grep') return `Procurando ${curto(arq)}`;
  if (nome === 'Skill') return `Usando a skill ${input.skill ?? ''}`;
  if (nome === 'mcp__studio__renderizar') return 'Renderizando o vídeo';
  if (nome === 'mcp__studio__ver_quadros') return 'Conferindo quadros do vídeo';
  if (nome === 'mcp__studio__ver_materiais') return 'Vendo os materiais';
  if (nome === 'mcp__studio__ver_referencia') return 'Estudando o material de referência';
  if (nome === 'mcp__studio__listar_pack') return 'Procurando nos packs de edição';
  if (nome === 'mcp__studio__importar_arquivos') return 'Trazendo arquivos para o projeto';
  if (nome === 'mcp__studio__usar_do_pack') return 'Pegando materiais do pack';
  if (nome === 'mcp__studio__resumo_timeline') return 'Lendo a timeline';
  if (nome === 'mcp__studio__editar_timeline') return 'Editando a timeline';
  if (nome === 'mcp__studio__gerar_legendas') return 'Gerando as legendas';
  if (nome === 'mcp__studio__salvar_estilo') return `Salvando o estilo "${input.nome ?? ''}"`;
  return nome;
}

// Roda um turno do Claude no projeto. onEvento recebe:
// {tipo:'texto', texto} | {tipo:'acao', texto} | {tipo:'render', ...} | {tipo:'fim', custo} | {tipo:'erro', texto}
// Com { chat: true} é o chat único do projeto: uma sessão só, que mexe em qualquer timeline dele. `id` é a timeline
// aberta no momento (o foco); as ferramentas aceitam o parâmetro "timeline" para agir em outra.
// Modelo por tarefa: a montagem usa o escolhido; os ajustes depois dela, o de "Modelo dos ajustes" (padrão: Sonnet,
// bem mais barato que o Opus para "troca essa cena" e "muda a cor da legenda").
export function modeloDaTarefa(s, tarefa) {
  if (tarefa === 'montagem') return s.modeloClaude;
  return s.modeloAjustes || s.modeloClaude;
}

// Prompt próprio, curto: o preset do Claude Code (instruções de programação, git, tarefas…) e as ferramentas que o
// editor não usa iam em toda chamada e eram a maior parte da base.
export function cabecalho() {
  const hoje = new Date().toISOString().slice(0, 10);
  return `Você é o editor de vídeo do MovAi, um app desktop. Trabalha com as ferramentas listadas, em arquivos do workspace (diretório atual, Windows). Use caminhos relativos ao workspace ou absolutos. Edit só depois de Read do mesmo arquivo; prefira Edit a Write em arquivo que já existe. Não invente caminhos: procure com Glob/Grep. Hoje é ${hoje}.`;
}

export async function conversar(id, mensagem, onEvento, { chat = false, tarefa = 'ajuste' } = {}) {
  if (emExecucao.has(id) || (chat && chatOcupado(id))) throw new Error('O Claude ainda está trabalhando neste projeto.');
  const s = carregar();
  const projeto = lerProjeto(id);
  const controle = new AbortController();
  emExecucao.set(id, controle);
  if (chat) emExecucao.set(chaveChat(id), controle);
  guardarVersaoTimeline(id, `antes do Claude: ${String(mensagem ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)}`);

  const tlParam = z.string().optional().describe('Rótulo ou id da timeline. Sem isto vale a timeline aberta agora no app.');
  const resolver = (nome) => {
    if (!nome) return id;
    const todas = timelinesDoProjeto(id);
    const q = String(nome).trim().toLowerCase();
    const t = todas.find((x) => [x.timelineId, x.id, x.rotulo].some((v) => String(v).toLowerCase() === q)) ?? todas.find((x) => String(x.rotulo).toLowerCase().includes(q));
    if (!t) throw new Error(`A timeline "${nome}" não existe neste projeto. Existem: ${todas.map((x) => x.rotulo).join(', ')}.`);
    return t.id;
  };

  const studio = createSdkMcpServer({
    name: 'studio',
    version: '1.0.0',
    tools: [
      tool(
        'renderizar',
        'Exporta o vídeo do projeto atual e mostra no player do app. Retorna o caminho do arquivo ou o erro do render.',
        {
          modo: z.enum(['gpu', 'cpu']).optional().describe('Só passe se o usuário pediu explicitamente GPU ou CPU.'),
          formato: z.enum(['mp4', 'mov']).optional().describe('Só passe se o usuário pediu explicitamente MP4 ou MOV.'),
          resolucao: z.number().int().min(360).max(4320).optional().describe('Lado menor do quadro em pixels (720, 1080, 1440, 2160). Só passe se o usuário pediu; por padrão vale a escolha dele no app.'),
          qualidade: z.enum(['alta', 'media', 'baixa']).optional().describe('Só passe se o usuário pediu.'),
          timeline: tlParam,
        },
        async ({ timeline, ...args }) => {
          try {
            const tid = resolver(timeline);
            const r = await renderizar(tid, args, (e) => onEvento({ tipo: 'render', id: tid, ...e }), controle.signal);
            onEvento({ tipo: 'render', id: tid, concluido: r.preview ?? r.arquivo });
            const texto = r.reaproveitado ? `Nada mudou desde o último render; o arquivo continua valendo: ${r.arquivo}` : `Render concluído em ${r.segundos}s: ${r.arquivo}`;
            return { content: [{ type: 'text', text: texto }] };
          } catch (e) {
            onEvento({ tipo: 'render', falhou: String(e.message).split('\n')[0] });
            return { content: [{ type: 'text', text: `O render falhou:\n${resumirErro(e.message)}` }], isError: true };
          }
        },
      ),
      tool(
        'ver_quadros',
        'Devolve uma imagem com os momentos pedidos, em ordem de tempo. Em projetos com timeline não precisa de render. Até 2 momentos vêm maiores, para ver detalhes.',
        { segundos: z.array(z.number().min(0)).min(1).max(8), timeline: tlParam },
        async ({ segundos, timeline }) => {
          try {
            return { content: [imagem(await folhaDeQuadros(resolver(timeline), segundos))] };
          } catch (e) {
            return { content: [{ type: 'text', text: resumirErro(e.message) }], isError: true };
          }
        },
      ),
      tool(
        'listar_pack',
        'Lista os arquivos dos packs de edição liberados neste projeto (até 60 por página), dizendo quais já estão no projeto e em que timeline tocam. Peça tudo numa chamada: vírgula na busca junta procuras (ex.: "hiphop, whoosh, small-pop").',
        { pack: z.string().optional(), tipo: z.enum(['video', 'imagem', 'audio']).optional(), busca: z.string().optional(), pasta: z.string().optional(), pagina: z.number().int().min(1).optional() },
        async (args) => ({ content: [{ type: 'text', text: textoDaLista(lerProjeto(id), args) }] }),
      ),
      tool(
        'usar_do_pack',
        'Liga arquivos de um pack ao projeto, sem copiar. Devolve o nome de cada um em assets/, que é o que vai no "arquivo" da timeline. Só ligue o que for usar.',
        { pack: z.string(), arquivos: z.array(z.string()).min(1).max(40) },
        async ({ pack, arquivos }) => {
          try {
            if (!permitido(lerProjeto(id), pack)) return { content: [{ type: 'text', text: `O pack "${pack}" não está liberado para este projeto.` }], isError: true };
            const { ligados, naoAchados } = await usarDoPack(id, pack, arquivos);
            const linhas = ligados.map((m) => `${m.arquivo} | ${m.tipo} | ${m.tipo === 'imagem' ? '-' : `${Number(m.duracao ?? 0).toFixed(2)}s`}`);
            if (naoAchados.length) linhas.push(`Não encontrados no pack: ${naoAchados.join(', ')}`);
            return { content: [{ type: 'text', text: linhas.join('\n') }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'ver_materiais',
        'Devolve uma imagem com os vídeos e fotos do projeto numerados e a lista deles (até 30 por página). Com arquivos, mostra três momentos de cada clipe pedido.',
        { arquivos: z.array(z.string()).max(8).optional(), pagina: z.number().int().min(1).optional() },
        async (args) => {
          try {
            const { saida, texto } = await folhaDeMateriais(id, args);
            return { content: [imagem(saida), { type: 'text', text: texto }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'ver_referencia',
        'Estuda o material de referência do projeto: devolve uma imagem com quadros rotulados com o segundo e os dados medidos (duração, resolução, quantos cortes e em que instantes). Sem argumentos, mostra a primeira referência com quadros espaçados; com momentos (em segundos), mostra esses instantes.',
        { arquivo: z.string().optional(), momentos: z.array(z.number().min(0)).max(12).optional(), timeline: tlParam },
        async ({ timeline, ...args }) => {
          try {
            const { saida, texto } = await folhaDeReferencia(resolver(timeline), args);
            return { content: [imagem(saida), { type: 'text', text: texto }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'resumo_timeline',
        'A timeline compacta, uma linha por item, mais os blocos com as props e cores. Com ids, devolve esses itens completos. Com busca (palavras separadas por vírgula), devolve em que segundo cada uma é falada e onde aparece na tela.',
        { ids: z.array(z.string()).max(20).optional(), busca: z.string().optional(), timeline: tlParam },
        async ({ timeline, ...args }) => {
          try {
            return { content: [{ type: 'text', text: resumoTimeline(resolver(timeline), args) }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'editar_timeline',
        'Grava alterações na timeline sem reescrever o arquivo. Operações: {op:"alterar",id,campos} (campo null apaga), {op:"adicionar",trilha,item} (cria a faixa se não existir), {op:"remover",id}, {op:"transicoes",trilha,lista}, {op:"trocar_texto",de,para} (uma palavra, em todas as legendas, textos e blocos).',
        { operacoes: z.array(z.record(z.string(), z.any())).min(1), timeline: tlParam },
        async ({ operacoes, timeline }) => {
          try {
            return { content: [{ type: 'text', text: editarTimeline(resolver(timeline), operacoes) }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'gerar_legendas',
        'Cria a trilha de legendas da timeline a partir da transcrição, com os tempos de cada palavra. Substitui as legendas atuais.',
        {
          maxPalavras: z.number().int().min(1).max(12).optional().describe('Palavras por legenda. Padrão 4.'),
          maxCaracteres: z.number().int().min(5).max(80).optional().describe('Caracteres por legenda. Padrão 26.'),
          estilo: z.record(z.string(), z.any()).optional().describe('O "estilo" da legenda (fonte, tamanho, cor, corDestaque…).'),
          x: z.number().optional(),
          y: z.number().optional().describe('Deslocamento vertical em px a partir do centro.'),
          timeline: tlParam,
        },
        async ({ timeline, ...args }) => {
          try {
            const tid = resolver(timeline);
            // Sem narração própria, as legendas vêm da transcrição da timeline (ferramenta transcrever).
            // Também quando a da timeline é mais nova (transcrita de novo pelo chat ou pelo painel).
            const pasta = path.join(dirs().ws, relTimeline(tid));
            const mt = (n) => { try { return fs.statSync(path.join(pasta, n)).mtimeMs; } catch { return -1; } };
            const daTimeline = mt('transcricao-timeline.json') > mt('transcricao.json');
            return { content: [{ type: 'text', text: resumoLegendas(gerarLegendas(tid, { ...args, daTimeline })) }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'transcrever',
        'Transcreve com o Whisper do app. Sem arquivos: tudo o que toca na timeline, com os tempos da timeline (gerar_legendas usa este resultado quando a timeline não tem narração própria). Com arquivos: cada áudio/vídeo dos materiais, com os tempos do arquivo.',
        { arquivos: z.array(z.string()).max(10).optional().describe('Nomes dos arquivos em assets/.'), refazer: z.boolean().optional().describe('Transcreve de novo mesmo se já houver transcrição.'), timeline: tlParam },
        async ({ arquivos, refazer, timeline }) => {
          try {
            if (!whisperDisponivel()) throw new Error('O Whisper não está instalado no app.');
            const tid = resolver(timeline);
            const fmt = (x) => x.toFixed(1);
            const aviso = (l) => onEvento({ tipo: 'acao', texto: l });
            if (!arquivos?.length) {
              const r = await transcreverTimeline(tid, aviso, controle.signal);
              const linhas = r.segmentos.map((s) => `${fmt(s.inicio)}-${fmt(s.fim)} ${s.texto}`);
              return { content: [{ type: 'text', text: `Transcrição da timeline (${r.palavras.length} palavras):\n${linhas.join('\n') || '(nenhuma fala)'}` }] };
            }
            const projeto = lerProjeto(tid);
            const todos = [...projeto.materiais, ...(projeto.narracao ? [projeto.narracao] : [])];
            const partes = [];
            for (const nome of arquivos) {
              const m = todos.find((x) => x.arquivo === nome || x.arquivo === path.basename(nome));
              if (!m) throw new Error(`"${nome}" não está nos materiais do projeto.`);
              let tr = refazer ? null : transcricaoDoArquivo(tid, m.arquivo);
              if (!tr) {
                await transcreverVideo(tid, { arquivo: m.arquivo, duracao: m.duracao ?? 0 }, aviso, controle.signal);
                tr = transcricaoDoArquivo(tid, m.arquivo);
              }
              partes.push(`${m.arquivo}:\n` + (tr?.segmentos ?? []).map((s) => `${fmt(s.inicio)}-${fmt(s.fim)} ${s.texto}`).join('\n'));
            }
            return { content: [{ type: 'text', text: partes.join('\n\n') }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'buscar_midia',
        'Procura fotos ou vídeos em bancos de mídia: pexels e pixabay (fotos e vídeos de uso livre; precisam da chave nas Configurações), openverse (fotos com licença aberta: Wikimedia, Flickr, StockSnap…) e wikimedia (Commons, fotos e vídeos). Devolve tamanho, duração, licença, página e o endereço direto para baixar com baixar_midia.',
        {
          busca: z.string().min(2).describe('O que procurar, de preferência em inglês (ex.: "runner sunset").'),
          tipo: z.enum(['foto', 'video']).optional().describe('Padrão foto.'),
          fonte: z.enum(['pexels', 'pixabay', 'openverse', 'wikimedia']).optional().describe('Sem isto: Pexels ou Pixabay se houver chave; senão Openverse (foto) ou Wikimedia (vídeo).'),
          orientacao: z.enum(['horizontal', 'vertical']).optional(),
          quantidade: z.number().int().min(1).max(20).optional(),
        },
        async ({ busca, tipo = 'foto', fonte, orientacao, quantidade = 10 }) => {
          try {
            const cfg = carregar();
            fonte ??= cfg.pexelsChave ? 'pexels' : cfg.pixabayChave ? 'pixabay' : tipo === 'video' ? 'wikimedia' : 'openverse';
            const q = encodeURIComponent(busca);
            const pegar = async (u, headers = {}) => {
              const r = await fetch(u, { headers: { 'User-Agent': 'MovAi/1.0 (editor de video)', ...headers }, signal: AbortSignal.timeout(20000) });
              if (!r.ok) throw new Error(`${new URL(u).host} respondeu ${r.status}${r.status === 401 || r.status === 403 ? ' (confira a chave nas Configurações)' : ''}`);
              return r.json();
            };
            // O arquivo de vídeo mais perto de 1080 no lado menor, sem passar de 4K.
            const melhorVideo = (arqs) => [...arqs].filter((a) => a.url).sort((a, b) => Math.abs(Math.min(a.w, a.h) - 1080) - Math.abs(Math.min(b.w, b.h) - 1080))[0];
            let lista = [];
            if (fonte === 'pexels') {
              if (!cfg.pexelsChave) throw new Error('Sem chave do Pexels: o usuário precisa colar a chave em Configurações (grátis em pexels.com/api).');
              const ori = orientacao ? `&orientation=${orientacao === 'horizontal' ? 'landscape' : 'portrait'}` : '';
              if (tipo === 'video') {
                const j = await pegar(`https://api.pexels.com/videos/search?per_page=${quantidade}&query=${q}${ori}`, { Authorization: cfg.pexelsChave });
                lista = j.videos.map((v) => {
                  const a = melhorVideo(v.video_files.map((f) => ({ url: f.link, w: f.width, h: f.height })));
                  return { titulo: `Pexels ${v.id} de ${v.user?.name}`, largura: a?.w, altura: a?.h, duracao: v.duration, licenca: 'Licença Pexels (uso livre)', pagina: v.url, url: a?.url };
                });
              } else {
                const j = await pegar(`https://api.pexels.com/v1/search?per_page=${quantidade}&query=${q}${ori}`, { Authorization: cfg.pexelsChave });
                lista = j.photos.map((p) => ({ titulo: p.alt || `Pexels ${p.id}`, largura: p.width, altura: p.height, licenca: `Licença Pexels (uso livre), foto de ${p.photographer}`, pagina: p.url, url: p.src.large2x ?? p.src.original }));
              }
            } else if (fonte === 'pixabay') {
              if (!cfg.pixabayChave) throw new Error('Sem chave do Pixabay: o usuário precisa colar a chave em Configurações (grátis em pixabay.com/api/docs).');
              const ori = orientacao ? `&orientation=${orientacao}` : '';
              if (tipo === 'video') {
                const j = await pegar(`https://pixabay.com/api/videos/?key=${cfg.pixabayChave}&per_page=${Math.max(3, quantidade)}&q=${q}`);
                lista = j.hits.map((v) => {
                  const a = melhorVideo(Object.values(v.videos).map((f) => ({ url: f.url, w: f.width, h: f.height })));
                  return { titulo: `Pixabay ${v.id}: ${v.tags}`, largura: a?.w, altura: a?.h, duracao: v.duration, licenca: 'Licença Pixabay (uso livre)', pagina: v.pageURL, url: a?.url };
                });
              } else {
                const j = await pegar(`https://pixabay.com/api/?key=${cfg.pixabayChave}&image_type=photo&per_page=${Math.max(3, quantidade)}&q=${q}${ori}`);
                lista = j.hits.map((p) => ({ titulo: `Pixabay ${p.id}: ${p.tags}`, largura: p.imageWidth, altura: p.imageHeight, licenca: 'Licença Pixabay (uso livre)', pagina: p.pageURL, url: p.largeImageURL }));
              }
            } else if (fonte === 'wikimedia') {
              const filtro = tipo === 'video' ? ' filetype:video' : ' filetype:bitmap';
              const j = await pegar(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${quantidade}&gsrsearch=${encodeURIComponent(busca + filtro)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1920`);
              lista = Object.values(j.query?.pages ?? {}).map((p) => {
                const ii = p.imageinfo?.[0] ?? {};
                return { titulo: p.title.replace(/^File:/, ''), largura: ii.width, altura: ii.height, duracao: ii.duration, licenca: ii.extmetadata?.LicenseShortName?.value ?? '?', pagina: ii.descriptionurl, url: tipo === 'video' ? ii.url : ii.thumburl ?? ii.url };
              });
            } else {
              if (tipo === 'video') throw new Error('O Openverse só tem fotos; para vídeo use pexels, pixabay ou wikimedia.');
              const j = await pegar(`https://api.openverse.org/v1/images/?page_size=${quantidade}&q=${q}${orientacao ? `&aspect_ratio=${orientacao === 'horizontal' ? 'wide' : 'tall'}` : ''}`);
              lista = j.results.map((r) => ({ titulo: r.title, largura: r.width, altura: r.height, licenca: `${r.license} ${r.license_version ?? ''}`.trim(), fonte: r.source, pagina: r.foreign_landing_url, url: r.url }));
            }
            // Os .ogv do Commons o app não abre: só os .webm.
            lista = lista.filter((x) => x.url && !(fonte === 'wikimedia' && tipo === 'video' && !/\.webm(\?|$)/i.test(x.url)));
            if (!lista.length) return { content: [{ type: 'text', text: `Nada encontrado em ${fonte}. Tente outras palavras (em inglês costuma achar mais) ou outra fonte.` }] };
            return { content: [{ type: 'text', text: `${fonte}:\n` + lista.map((x, n) => `${n + 1}. ${x.titulo} — ${x.largura ?? '?'}x${x.altura ?? '?'}${x.duracao ? `, ${x.duracao} s` : ''}, ${x.licenca}${x.fonte ? `, ${x.fonte}` : ''}\n   página: ${x.pagina}\n   arquivo: ${x.url}`).join('\n') }] };
          } catch (e) {
            return { content: [{ type: 'text', text: 'A busca falhou: ' + e.message }], isError: true };
          }
        },
      ),
      tool(
        'baixar_midia',
        'Baixa uma foto ou um vídeo da internet (endereço direto do arquivo) para os materiais do projeto. Devolve o nome do arquivo para usar na timeline.',
        { url: z.string().url(), nome: z.string().max(60).optional().describe('Nome curto, sem extensão (ex.: "corredor-por-do-sol").') },
        async ({ url, nome }) => {
          const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'movai-midia-'));
          try {
            onEvento({ tipo: 'acao', texto: `Baixando ${new URL(url).host}…` });
            const resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' }, redirect: 'follow', signal: AbortSignal.timeout(10 * 60 * 1000) });
            if (!resp.ok) throw new Error(`o site respondeu ${resp.status}`);
            const tipo = (resp.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
            const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' }[tipo]
              ?? (tipo === 'application/octet-stream' ? (path.extname(new URL(url).pathname).toLowerCase().match(/^\.(jpe?g|png|webp|mp4|mov|webm)$/)?.[0]) : null);
            if (!ext) throw new Error(`o endereço não é foto nem vídeo (${tipo || 'tipo desconhecido'}). Use o endereço direto do arquivo, não o da página.`);
            const dados = Buffer.from(await resp.arrayBuffer());
            if (dados.length > 800 * 1024 * 1024) throw new Error('arquivo maior que 800 MB.');
            const base = (nome || path.basename(new URL(url).pathname).replace(/\.[^.]*$/, '') || 'midia').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'midia';
            const arq = path.join(tmp, base + ext);
            fs.writeFileSync(arq, dados);
            const [m] = await importarParaProjeto(id, [arq]);
            if (!m) throw new Error('o app não reconheceu o arquivo.');
            onEvento({ tipo: 'materiais' });
            return { content: [{ type: 'text', text: `Salvo nos materiais: ${m.arquivo} (${m.tipo}${m.largura ? `, ${m.largura}x${m.altura}` : ''}${m.duracao ? `, ${m.duracao.toFixed(1)} s` : ''}). Fonte: ${url}` }] };
          } catch (e) {
            return { content: [{ type: 'text', text: 'Não consegui baixar: ' + e.message }], isError: true };
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
          }
        },
      ),
      tool(
        'importar_arquivos',
        'Põe nos materiais do projeto arquivos do computador do usuário (foto, vídeo, áudio) que ele citou pelo caminho. Só arquivos, não pastas: numa pasta, liste com Glob e traga os que for usar. Devolve o nome de cada um em assets/.',
        { caminhos: z.array(z.string()).min(1).max(30) },
        async ({ caminhos }) => {
          try {
            const ruim = caminhos.find((c) => !path.isAbsolute(c) || !fs.statSync(c, { throwIfNoEntry: false })?.isFile());
            if (ruim) throw new Error(`"${ruim}" não é um arquivo com caminho completo.`);
            const trazidos = await importarParaProjeto(id, caminhos);
            if (!trazidos.length) throw new Error('nenhum é foto, vídeo ou áudio que o app abra.');
            onEvento({ tipo: 'materiais' });
            return { content: [{ type: 'text', text: trazidos.map((m) => `${m.arquivo} | ${m.tipo}${m.duracao ? ` | ${m.duracao.toFixed(2)}s` : ''}`).join('\n') }] };
          } catch (e) {
            return { content: [{ type: 'text', text: 'Não consegui importar: ' + e.message }], isError: true };
          }
        },
      ),
      tool(
        'nova_timeline',
        'Cria uma timeline nova no projeto com um áudio de narração, já transcrita e com BRIEFING.md, no estilo e formato da timeline aberta. Devolve o rótulo e a pasta para montar nela.',
        {
          audios: z.array(z.string()).min(1).max(10).describe('Arquivos de narração: nomes em assets/ ou caminhos completos. Vários viram uma narração só, na ordem.'),
          rotulo: z.string().max(60).optional().describe('Nome da timeline. Sem isto, o nome do primeiro áudio.'),
        },
        async ({ audios, rotulo }) => {
          try {
            const atual = lerProjeto(id);
            const caminhos = audios.map((a) => {
              const noProjeto = path.join(caminhoAssets(id), path.basename(a));
              if (fs.existsSync(noProjeto)) return noProjeto;
              if (path.isAbsolute(a) && fs.existsSync(a)) return a;
              throw new Error(`Não achei o áudio "${a}".`);
            });
            const nome = rotulo || path.basename(caminhos[0]).replace(/\.[^.]+$/, '');
            const aviso = (l) => onEvento({ tipo: 'acao', texto: l });
            const view = await novaTimeline(projetoDe(id), {
              rotulo: nome, narracao: caminhos, estiloId: atual.estiloId, estiloTexto: atual.estiloTexto, engine: atual.engine, formato: atual.formato,
            }, aviso);
            let transcricao = null;
            if (whisperDisponivel()) transcricao = await transcrever(view, aviso);
            escreverBriefing(view, transcricao);
            onEvento({ tipo: 'timelines' });
            return { content: [{ type: 'text', text: `Timeline "${view.rotulo}" criada em ${relTimeline(view.id)}/ (${transcricao ? `transcrita, ${transcricao.segmentos.length} frases` : 'sem transcrição'}). Leia o BRIEFING.md dela e monte passando timeline: "${view.rotulo}".` }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'duplicar_timeline',
        'Copia a timeline aberta (montagem, legendas, BRIEFING) para uma timeline nova do mesmo projeto, sem copiar materiais. Use para variações (ex.: ganchos diferentes); depois edite a cópia passando "timeline" com o rótulo devolvido.',
        { rotulo: z.string().min(1).max(60).describe('Nome da cópia, ex.: "Gancho 2 - pergunta".') },
        async ({ rotulo }) => {
          try {
            const view = duplicarTimeline(id, rotulo);
            onEvento({ tipo: 'timelines' });
            return { content: [{ type: 'text', text: `Timeline "${view.rotulo}" criada em ${relTimeline(view.id)}/. Edite passando timeline: "${view.rotulo}".` }] };
          } catch (e) {
            return { content: [{ type: 'text', text: e.message }], isError: true };
          }
        },
      ),
      tool(
        'salvar_estilo',
        'Salva o estilo de edição como preset do app, para o usuário escolher em vídeos futuros.',
        {
          nome: z.string().min(2).max(60),
          descricao: z.string().max(160).describe('Uma frase curta para o card do estilo.'),
          instrucoes: z.string().min(40).describe('Receita completa e concreta do estilo.'),
          engine: z.enum(['remotion', 'hyperframes']),
          formato: z.enum(['9:16', '16:9', '1:1', '4:5']),
        },
        async (args) => {
          const e = salvarEstilo(args);
          onEvento({ tipo: 'estilo', nome: e.nome });
          return { content: [{ type: 'text', text: `Estilo "${e.nome}" salvo.` }] };
        },
      ),
    ],
  });

  const env = {
    ...process.env,
    // Tarefa em segundo plano acorda o Claude depois que a sessão encerrou, e aí as ferramentas do app são
    // interrompidas em 0 s; foi isso que fez o render ser repetido várias vezes seguidas.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    // Um render passa bem de minutos, e o padrão não pode cortá-lo no meio.
    MCP_TOOL_TIMEOUT: String(3 * 60 * 60 * 1000),
    // Resume a conversa antes: cada turno reenvia tudo, inclusive as imagens já vistas.
    CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '45',
  };
  if (s.apiKey) env.ANTHROPIC_API_KEY = s.apiKey;

  // O render pelo CLI passa por fora da fila, do cache e da lista do app.
  const negar = (motivo) => ({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo },
  });
  const barrarRenderPorFora = async (entrada) => {
    const comando = String(entrada.tool_input?.command ?? '');
    if (/remotion[^\n]*\brender\b|hyperframes[^\n]*\brender\b/i.test(comando)) {
      return negar('Use mcp__studio__renderizar: render por Bash não entra na fila nem na lista do app. Para conferir, use mcp__studio__ver_quadros.');
    }
    // A conversão de materiais é do conversor do app (ffmpeg direto, sem gastar tokens): o Claude não converte por conta própria.
    if (/(^|[\s;&|"'\\/])ffmpeg(\.exe)?(\s|"|'|$)|\bHandBrakeCLI\b/i.test(comando)) {
      return negar('Não converta nem processe vídeos com ffmpeg: o app cuida dos materiais (cópia leve da prévia, HDR) e tem o conversor próprio. Se um material não abre, diga isso ao usuário em vez de convertê-lo.');
    }
    return {};
  };

  try {
    garantirSkills((l) => onEvento({ tipo: 'log', texto: l }));
    const pastaSkills = path.join(dirs().ws, '.claude', 'skills');
    const basicas = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill', 'WebSearch', 'WebFetch'];
    const precisaBash = (chat ? timelinesDoProjeto(id) : [projeto]).some((x) => !x.timeline);
    const q = query({
      prompt: mensagem,
      options: {
        cwd: dirs().ws,
        model: modeloDaTarefa(s, tarefa),
        effort: ['low', 'medium', 'high', 'xhigh'].includes(s.esforcoClaude) ? s.esforcoClaude : 'high',
        resume: (chat ? sessaoChat(projeto.projetoId) : projeto.sessionId) ?? undefined,
        abortController: controle,
        pathToClaudeCodeExecutable: claudeExe(),
        env,
        // Só o workspace: as configurações do usuário (plugins, hooks, ~45 skills, MCPs) iam em toda chamada e
        // pesavam na base. As skills que o app usa ficam em <workspace>/.claude/skills (garantirSkills).
        settingSources: ['project'],
        systemPrompt: cabecalho() + String.fromCharCode(10, 10) + promptSistema(projeto, chat ? timelinesDoProjeto(id) : null),
        // Só as ferramentas embutidas que o editor usa; Bash só quando há timeline em código (HyperFrames/Remotion antigo).
        tools: [...basicas, ...(precisaBash ? ['Bash'] : [])],
        // As do workspace; sem a lista, as embutidas do Claude Code (revisão de código, gráficos, rotinas…) vão em toda chamada.
        skills: fs.existsSync(pastaSkills) ? fs.readdirSync(pastaSkills) : [],
        // Sem isto os conectores da conta claude.ai (Nuvemshop, Docs…) entram no meio da conversa: ~80 mil tokens por chamada.
        strictMcpConfig: true,
        mcpServers: { studio },
        hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [barrarRenderPorFora] }] },
        permissionMode: 'dontAsk',
        allowedTools: [
          ...basicas, ...(precisaBash ? ['Bash'] : []),
          'mcp__studio__renderizar', 'mcp__studio__ver_quadros', 'mcp__studio__ver_materiais', 'mcp__studio__listar_pack', 'mcp__studio__usar_do_pack', 'mcp__studio__ver_referencia', 'mcp__studio__resumo_timeline', 'mcp__studio__editar_timeline', 'mcp__studio__gerar_legendas', 'mcp__studio__salvar_estilo',
          'mcp__studio__transcrever', 'mcp__studio__nova_timeline', 'mcp__studio__duplicar_timeline', 'mcp__studio__buscar_midia', 'mcp__studio__baixar_midia', 'mcp__studio__importar_arquivos',
        ],
        stderr: (d) => onEvento({ tipo: 'log', texto: d }),
      },
    });

    for await (const msg of q) {
      if (msg.type === 'system' && msg.subtype === 'init') {
        guardarSessao(id, msg.session_id, chat);
      } else if (msg.type === 'assistant') {
        for (const bloco of msg.message.content) {
          if (bloco.type === 'text' && bloco.text.trim()) onEvento({ tipo: 'texto', texto: bloco.text });
          else if (bloco.type === 'tool_use') onEvento({ tipo: 'acao', texto: resumoFerramenta(bloco.name, bloco.input) });
        }
      } else if (msg.type === 'result') {
        guardarSessao(id, msg.session_id, chat);
        if (msg.subtype === 'success') onEvento({ tipo: 'fim', custo: msg.total_cost_usd });
        else onEvento({ tipo: 'erro', texto: `O Claude parou: ${msg.subtype}` });
      }
    }
  } catch (e) {
    if (controle.signal.aborted) onEvento({ tipo: 'erro', texto: 'Cancelado.' });
    else onEvento({ tipo: 'erro', texto: e.message });
  } finally {
    emExecucao.delete(id);
    if (chat) emExecucao.delete(chaveChat(id));
  }
}

function guardarSessao(id, sessionId, chat = false) {
  if (!sessionId) return;
  if (chat) return guardarSessaoChat(projetoDe(id), sessionId);
  const p = lerProjeto(id);
  if (p.sessionId !== sessionId) {
    p.sessionId = sessionId;
    gravarProjeto(p);
  }
}

export function primeiraMensagem(p, salvarEstilo, referencia, preMontagem = null) {
  let m = preMontagem
    ? `Leia ${relTimeline(p.id)}/BRIEFING.md. O app já pré-montou a V1 sem você (${preMontagem} A pasta de cada material diz o que ele mostra.) Não leia timeline.json: veja com mcp__studio__resumo_timeline, troque com mcp__studio__editar_timeline só as cenas que não combinarem com a fala, e complete o acabamento no estilo pedido, só o que o app ainda não fez (legendas com mcp__studio__gerar_legendas, logo, selos, efeitos, transições, música), em poucas chamadas de editar_timeline. Mantenha os cortes de 1 a 2 s. Não confira com mcp__studio__ver_quadros nem renderize: eu faço isso. Me diga em poucas linhas o que fez.`
    : `Leia ${relTimeline(p.id)}/BRIEFING.md e monte o vídeo completo no estilo pedido, com cenas de 1 a 2 segundos cada. Não confira com mcp__studio__ver_quadros nem renderize: eu faço isso. Me diga em poucas linhas o que montou.`;
  if (p.lote) m += ` Este é o vídeo ${p.lote.indice} de ${p.lote.total} de um lote: mesmos materiais, cada vídeo com sua narração.`;
  if (referencia && !/aprendido de \d+ vídeos/.test(preMontagem ?? '')) m += ` Para o lote ter a mesma identidade, leia antes (só leitura) ${relTimeline(referencia)}/src/blocos.tsx e o estilo de alguns itens de ${relTimeline(referencia)}/timeline.json com Grep, e siga o mesmo visual, adaptando os cortes e a escolha das cenas a esta narração.`;
  if (salvarEstilo) m += ' No final, salve o estilo com mcp__studio__salvar_estilo, com um nome curto que o descreva.';
  return m;
}
