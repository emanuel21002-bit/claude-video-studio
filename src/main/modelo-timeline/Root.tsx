import React from 'react';
import { Composition, Sequence, useCurrentFrame } from 'remotion';
import timeline from '../timeline.json';
import { TimelineVideo, duracaoTimeline } from './TimelineVideo';

const t: any = timeline;

// Camada de textos com "quadros" (lista de quadros da timeline): o quadro k do render mostra o quadro quadros[k]. O app
// renderiza assim só os quadros que mudam e repete os iguais (ver quadrosDaCamada em filmcraft.mjs).
const Principal: React.FC<any> = (props) => {
  const f = useCurrentFrame();
  if (!Array.isArray(props.quadros)) return <TimelineVideo {...props} />;
  // Uma Sequence que começa em f - alvo: dentro dela o quadro atual é o alvo, e tudo abaixo (faixas, blocos, legendas)
  // conta o tempo a partir dele, como num render normal. (O Freeze do Remotion confundia as Sequences de dentro.)
  const alvo = props.quadros[Math.min(f, props.quadros.length - 1)] ?? 0;
  return (
    <Sequence from={f - alvo} name="quadro">
      <TimelineVideo {...props} />
    </Sequence>
  );
};

// Tamanho, fps e duração vêm da timeline recebida (props), não da empacotada: o app guarda o pacote entre renders
// (ver pacote-remotion.mjs) e sempre passa a timeline atual com --props. Sem props, vale a timeline.json do pacote.
export const RemotionRoot = () => (
  <Composition
    id="Main"
    component={Principal}
    width={t.largura}
    height={t.altura}
    fps={t.fps}
    durationInFrames={Math.ceil(duracaoTimeline(t) * t.fps)}
    defaultProps={{ timeline: t }}
    calculateMetadata={({ props }: { props: any }) => {
      const x = props.timeline ?? t;
      const durationInFrames = Array.isArray(props.quadros) ? Math.max(1, props.quadros.length) : Math.max(1, Math.ceil(duracaoTimeline(x) * x.fps));
      return { width: x.largura, height: x.altura, fps: x.fps, durationInFrames };
    }}
  />
);
