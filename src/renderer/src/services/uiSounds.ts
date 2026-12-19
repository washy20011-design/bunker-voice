const UI_SOUNDS_KEY = 'bunker-ui-sounds';

let sharedCtx: AudioContext | null = null;

export function loadUiSoundsEnabled(): boolean {
  const raw = localStorage.getItem(UI_SOUNDS_KEY);
  return raw === null ? true : raw === 'true';
}

export function saveUiSoundsEnabled(enabled: boolean): void {
  localStorage.setItem(UI_SOUNDS_KEY, enabled ? 'true' : 'false');
}

function getContext(): AudioContext | null {
  if (!loadUiSoundsEnabled()) return null;
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioContext();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => undefined);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playToneSequence(notes: Array<{ freq: number; start: number; dur: number; gain?: number }>): void {
  const ctx = getContext();
  if (!ctx) return;
  const baseTime = ctx.currentTime;

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.freq, baseTime + n.start);

    const peak = n.gain ?? 0.055;
    amp.gain.setValueAtTime(0.0001, baseTime + n.start);
    amp.gain.exponentialRampToValueAtTime(peak, baseTime + n.start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, baseTime + n.start + n.dur);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(baseTime + n.start);
    osc.stop(baseTime + n.start + n.dur + 0.01);
  }
}

export function playMuteSound(): void {
  playToneSequence([
    { freq: 440, start: 0, dur: 0.06 },
    { freq: 311, start: 0.05, dur: 0.08 },
  ]);
}

export function playUnmuteSound(): void {
  playToneSequence([
    { freq: 349, start: 0, dur: 0.06 },
    { freq: 523, start: 0.05, dur: 0.09 },
  ]);
}

export function playDeafenSound(): void {
  playToneSequence([
    { freq: 392, start: 0, dur: 0.07 },
    { freq: 262, start: 0.06, dur: 0.1 },
  ]);
}

export function playUndeafenSound(): void {
  playToneSequence([
    { freq: 294, start: 0, dur: 0.06 },
    { freq: 494, start: 0.055, dur: 0.1 },
  ]);
}

export function playJoinSound(): void {
  playToneSequence([
    { freq: 440, start: 0, dur: 0.08 },
    { freq: 587, start: 0.07, dur: 0.09 },
    { freq: 659, start: 0.14, dur: 0.13 },
  ]);
}

export function playLeaveSound(): void {
  playToneSequence([
    { freq: 523, start: 0, dur: 0.08 },
    { freq: 349, start: 0.07, dur: 0.12 },
  ]);
}

export function playMessageSound(): void {
  playToneSequence([{ freq: 660, start: 0, dur: 0.07, gain: 0.035 }]);
}
