import test from 'node:test';
import assert from 'node:assert/strict';
import { otioDoFcpXml, seguirCortes } from '../src/main/fcpxml.mjs';
import { deOtio } from '../src/main/otio.mjs';

// O que foi ao Premiere: um vídeo e a narração de 10 s, um título e uma legenda.
const original = {
  largura: 1080, altura: 1920, fps: 30,
  trilhas: [
    { id: 'video', tipo: 'video', itens: [{ id: 'v1', tipo: 'video', arquivo: 'a.mov', inicio: 0, duracao: 10, corteInicio: 0, volume: 0, zoom: { de: 1, para: 1.06 } }] },
    { id: 'graficos', tipo: 'video', itens: [
      { id: 't1', tipo: 'texto', texto: 'Oi', inicio: 1, duracao: 1 },
      { id: 't2', tipo: 'texto', texto: 'some', inicio: 3.5, duracao: 1 },
    ] },
    { id: 'legendas', tipo: 'video', itens: [{ id: 'l1', tipo: 'legenda', inicio: 6, duracao: 1, texto: 'Olá, mundo', palavras: [{ texto: 'Olá,', inicio: 0, fim: 0.4 }, { texto: 'mundo', inicio: 0.5, fim: 1 }] }] },
    { id: 'narracao', tipo: 'audio', itens: [{ id: 'n1', tipo: 'audio', arquivo: 'narra.mp3', inicio: 0, duracao: 10, corteInicio: 0, volume: 0.8 }] },
  ],
};

// Como o Premiere exporta depois de cortar o silêncio de 3 s a 5 s (com uma dissolução no corte do vídeo).
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="sequence-1"><name>Teste (cópia)</name><rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate>
<media><video><format><samplecharacteristics><width>1080</width><height>1920</height></samplecharacteristics></format>
<track>
 <clipitem id="c1"><name>a.mov ⟦v1⟧</name><enabled>TRUE</enabled><start>0</start><end>-1</end><in>0</in><out>90</out>
  <file id="file-1"><name>a.mov</name><pathurl>file://localhost/D%3a/proj/assets/a.mov</pathurl></file></clipitem>
 <transitionitem><start>80</start><end>100</end><alignment>center</alignment><effect><name>Cross Dissolve</name></effect></transitionitem>
 <clipitem id="c2"><name>a.mov ⟦v1⟧</name><enabled>TRUE</enabled><start>-1</start><end>240</end><in>150</in><out>300</out><file id="file-1"/></clipitem>
</track>
<track><clipitem id="c3"><name>Camada Remotion ⟦camada⟧</name><start>0</start><end>240</end><in>0</in><out>240</out>
  <file id="file-2"><pathurl>file://localhost/D%3a/proj/camada.mov</pathurl></file></clipitem>
 <generatoritem id="g1"><name>Legenda FS</name><start>0</start><end>30</end></generatoritem></track>
</video><audio>
<track>
 <clipitem id="c4"><name>narra.mp3 ⟦n1⟧</name><start>0</start><end>90</end><in>0</in><out>90</out><file id="file-3"><pathurl>file://localhost/D%3a/proj/assets/narra.mp3</pathurl></file></clipitem>
 <clipitem id="c5"><name>narra.mp3</name><start>90</start><end>240</end><in>150</in><out>300</out><file id="file-3"/></clipitem>
</track>
<track><clipitem id="c6"><name>a.mov ⟦v1⟧</name><start>0</start><end>90</end><in>0</in><out>90</out><file id="file-1"/></clipitem></track>
</audio></media></sequence></xmeml>`;

const novoId = (() => {
  let n = 0;
  return (p) => `${p}${++n}`;
})();

test('FCP XML do Premiere volta com os cortes, sem a camada e com os textos seguindo', () => {
  const { otio, largura, altura, fps, avisos, trechos } = otioDoFcpXml(xml, original);
  assert.deepEqual([largura, altura, fps], [1080, 1920, 30]);
  assert.deepEqual(otio.tracks.children.map((t) => t.name), ['video', 'narracao', 'Áudio dos vídeos']);
  assert.match(avisos.join(' '), /sem arquivo/);

  const { timeline } = deOtio(otio, original, { materiais: [] }, { novoId, base: 'D:/proj' });
  const [v1, v2] = timeline.trilhas[0].itens;
  assert.deepEqual([v1.id, v1.inicio, v1.duracao, v1.corteInicio], ['v1', 0, 3, 0]);
  assert.deepEqual([v2.inicio, v2.duracao, v2.corteInicio], [3, 5, 5]);
  assert.notEqual(v2.id, 'v1');
  assert.deepEqual(v2.zoom, { de: 1, para: 1.06 }, 'o visual do app continua');
  assert.equal(v1.volume, 0);
  assert.equal(timeline.trilhas[0].transicoes[0].tipo, 'cross_dissolve');
  const narr = timeline.trilhas.find((t) => t.id === 'narracao').itens;
  assert.deepEqual(narr.map((i) => [i.inicio, i.duracao, i.corteInicio, i.volume]), [[0, 3, 0, 0.8], [3, 5, 5, 0.8]]);

  const { removidos } = seguirCortes(timeline, trechos);
  assert.equal(removidos, 1);
  const graf = timeline.trilhas.find((t) => t.id === 'graficos').itens;
  assert.deepEqual(graf.map((i) => [i.id, i.inicio]), [['t1', 1]]);
  const [l1] = timeline.trilhas.find((t) => t.id === 'legendas').itens;
  assert.deepEqual([l1.inicio, l1.duracao, l1.texto], [4, 1, 'Olá, mundo']);
});
