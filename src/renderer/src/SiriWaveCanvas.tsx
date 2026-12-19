import { useEffect, useRef } from 'react';

export type SiriWaveTone = 'idle' | 'good' | 'warn' | 'bad';

export type VoiceTelemetry = {
  energy: number;
  bass: number;
  treble: number;
};

declare global {
  interface Window {
    __bunkerVoice?: VoiceTelemetry;
  }
}

// Soft ambient fog colors: calm green when connected, soft blue when idle, amber warn, red error
const TONE_COLORS: Record<SiriWaveTone, [number, number, number]> = {
  good: [35, 197, 105],  // soft emerald green fog
  idle: [88, 132, 255],  // calm blue glow
  warn: [245, 178, 50],  // amber warning fog
  bad: [242, 63, 66],    // red error fog
};

/**
 * Restored soft ambient fog/glow (no hard orb, no wavy outlines).
 * Calmly breathes when silent and smoothly pulses its glow radius & opacity when someone speaks.
 */
export function SiriWaveCanvas({
  tone,
  paused,
}: {
  tone: SiriWaveTone;
  paused: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const toneRef = useRef<SiriWaveTone>(tone);
  toneRef.current = tone;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (paused) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId = 0;
    let breathPhase = 0;
    let glow = 0;
    let lastTs = performance.now();

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = parent.clientWidth || window.innerWidth;
      const h = parent.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const draw = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const cx = w / 2;
      const cy = h * 0.48;

      const tel = window.__bunkerVoice ?? { energy: 0, bass: 0, treble: 0 };
      const rawEnergy = Math.min(1, Math.max(0, tel.energy));
      // Smooth attack / very silky release so only the glow gently pulses when speaking
      const targetGlow = rawEnergy > 0.04 ? Math.min(1, Math.pow(rawEnergy, 0.85) * 1.15) : 0;
      const speed = targetGlow > glow ? 7.5 : 3.2;
      glow += (targetGlow - glow) * Math.min(1, dt * speed);

      breathPhase += dt * (0.9 + glow * 1.1);
      const breath = 0.5 + 0.5 * Math.sin(breathPhase);

      ctx.clearRect(0, 0, w, h);

      const [r, g, b] = TONE_COLORS[toneRef.current] ?? TONE_COLORS.good;
      const isLight = document.documentElement.dataset.shellTheme === 'light';
      const baseDim = Math.max(w, h);

      // Layer 1: Wide soft ambient room fog
      const outerR = baseDim * (0.42 + breath * 0.04 + glow * 0.14);
      const outerA = (isLight ? 0.14 : 0.22) + breath * 0.03 + glow * (isLight ? 0.18 : 0.24);
      const outerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR);
      outerGrad.addColorStop(0, `rgba(${r},${g},${b},${outerA})`);
      outerGrad.addColorStop(0.45, `rgba(${r},${g},${b},${outerA * 0.42})`);
      outerGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = outerGrad;
      ctx.fillRect(0, 0, w, h);

      // Layer 2: Soft inner pulsing core mist (no hard circle edge!)
      const innerR = Math.min(w, h) * (0.28 + breath * 0.025 + glow * 0.11);
      const innerA = (isLight ? 0.12 : 0.16) + breath * 0.04 + glow * (isLight ? 0.22 : 0.28);
      const innerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerR);
      innerGrad.addColorStop(0, `rgba(${r},${g},${b},${innerA})`);
      innerGrad.addColorStop(0.55, `rgba(${r},${g},${b},${innerA * 0.35})`);
      innerGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = innerGrad;
      ctx.fillRect(0, 0, w, h);

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [paused]);

  return <canvas ref={canvasRef} className="siri-wave-canvas-full" aria-hidden="true" />;
}
