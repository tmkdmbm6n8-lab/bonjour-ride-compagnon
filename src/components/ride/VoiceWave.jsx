import { useEffect, useRef } from 'react';

const STEP = 5, BAR = 3, EVERY = 55; // un trait tous les 55 ms, 3 px de large
/** Ondes du micro : un trait par instant, haut quand on parle fort, qui défile vers la gauche. */
export default function VoiceWave({ stream }) {
  const canvas = useRef(null);
  useEffect(() => {
    const node = canvas.current, ctx = node?.getContext?.('2d');
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!ctx || !stream) return undefined;
    let audio, source, meter, frame, level = 0, last = performance.now();
    try {
      audio = new Audio(); source = audio.createMediaStreamSource(stream); meter = audio.createAnalyser();
      meter.fftSize = 1024; source.connect(meter); audio.resume?.();
    } catch { meter = null; }
    const data = new Uint8Array(1024), bars = [];
    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      const width = node.clientWidth, height = node.clientHeight, ratio = window.devicePixelRatio || 1;
      if (node.width !== Math.round(width * ratio) || node.height !== Math.round(height * ratio)) { node.width = Math.round(width * ratio); node.height = Math.round(height * ratio); }
      if (meter) {
        meter.getByteTimeDomainData(data);
        let sum = 0; for (const v of data) sum += (v - 128) ** 2;
        const loud = Math.min(1, Math.max(0, (20 * Math.log10(Math.sqrt(sum / data.length) / 128 + 1e-5) + 50) / 38));
        level = Math.max(loud, level * 0.86);
      }
      while (now - last >= EVERY) { last += EVERY; bars.push(level); }
      const max = Math.ceil(width / STEP) + 2;
      if (bars.length > max) bars.splice(0, bars.length - max);
      const slide = ((now - last) / EVERY) * STEP;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height); ctx.fillStyle = '#fff';
      for (let i = 0; i < max; i++) {
        const x = width - i * STEP - slide, value = bars[bars.length - 1 - i];
        const tall = Math.max(BAR, (value || 0) * height * (i === 0 ? Math.min(1, slide / STEP) : 1));
        // Le bord gauche s’efface ; avant le premier mot, de simples points.
        ctx.globalAlpha = Math.max(0, Math.min(1, x / 28)) * (value === undefined ? 0.3 : 1);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, (height - tall) / 2, BAR, tall, BAR / 2); else ctx.rect(x, (height - tall) / 2, BAR, tall);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); try { source?.disconnect(); audio?.close(); } catch { /* déjà fermé */ } };
  }, [stream]);
  return <canvas ref={canvas} className="chat-wave" aria-hidden="true" />;
}
