import { applySinkIdToElement } from './audioSettings';
import { blobToBase64, openMediaDb } from './stickerLibrary';

export type StarterSoundId = 'clap' | 'quack' | 'train' | 'drumroll' | 'horn';

export type SoundboardItem = {
  id: string;
  name: string;
  emoji: string;
  isStarter: boolean;
  mimeType?: string;
  dataBase64?: string;
};

export const STARTER_SOUNDS: SoundboardItem[] = [
  { id: 'clap', name: 'Хлопки', emoji: '👏', isStarter: true },
  { id: 'quack', name: 'Кряк', emoji: '🦆', isStarter: true },
  { id: 'train', name: 'Поезд', emoji: '🚂', isStarter: true },
  { id: 'drumroll', name: 'Барабанная дробь', emoji: '🥁', isStarter: true },
  { id: 'horn', name: 'Горн', emoji: '📯', isStarter: true },
];

const VOLUME_KEY = 'bunker-soundboard-volume';
const HOTKEYS_KEY = 'bunker-soundboard-hotkeys-v1';
const SOUNDS_STORE = 'sounds';

export type SoundboardHotkeyMap = Record<string, string>;

export function loadSoundboardHotkeys(): SoundboardHotkeyMap {
  try {
    const raw = localStorage.getItem(HOTKEYS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SoundboardHotkeyMap) : {};
  } catch {
    return {};
  }
}

export function saveSoundboardHotkeys(map: SoundboardHotkeyMap): void {
  try {
    localStorage.setItem(HOTKEYS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export function getEffectiveSoundHotkey(
  itemId: string,
  index: number,
  customMap: SoundboardHotkeyMap,
): string {
  const custom = customMap[itemId];
  if (custom) return custom;
  if (index >= 0 && index < 9) return `Alt+${index + 1}`;
  return '';
}

export function matchesSoundHotkey(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  const parts = binding.split('+').map((p) => p.trim().toLowerCase());
  const keyPart = parts[parts.length - 1];
  const needAlt = parts.includes('alt');
  const needCtrl = parts.includes('ctrl') || parts.includes('control');
  const needShift = parts.includes('shift');
  if (e.altKey !== needAlt || e.ctrlKey !== needCtrl || e.shiftKey !== needShift) return false;
  const pressedKey = e.key.toLowerCase();
  const codeDigit = e.code.startsWith('Digit') ? e.code.slice(5) : '';
  return pressedKey === keyPart || codeDigit === keyPart;
}

export function loadSoundboardVolume(): number {
  const raw = Number(localStorage.getItem(VOLUME_KEY));
  if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  return 0.7;
}

export function saveSoundboardVolume(vol: number): void {
  localStorage.setItem(VOLUME_KEY, String(Math.max(0, Math.min(1, vol))));
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function loadSoundboardCatalog(): Promise<{
  items: SoundboardItem[];
  userDir: string;
  bundledDir: string;
}> {
  const starters = STARTER_SOUNDS.map((s) => ({ ...s }));
  const customItems: SoundboardItem[] = [];
  let userDir = '';
  let bundledDir = '';

  if (window.bunker?.listSoundboardAssets) {
    const res = await window.bunker.listSoundboardAssets();
    userDir = res.userDir;
    bundledDir = res.bundledDir;
    for (const asset of res.sounds) {
      const starterMatch = starters.find((s) => s.id === asset.id.toLowerCase());
      if (starterMatch && asset.source === 'builtin-file') {
        starterMatch.mimeType = asset.mimeType;
        starterMatch.dataBase64 = asset.dataBase64;
      } else {
        customItems.push({
          id: asset.id,
          name: asset.name,
          emoji: '🔊',
          isStarter: false,
          mimeType: asset.mimeType,
          dataBase64: asset.dataBase64,
        });
      }
    }
    return { items: [...starters, ...customItems], userDir, bundledDir };
  }

  // IndexedDB custom sounds for Android / Web
  try {
    const db = await openMediaDb();
    const stored = await new Promise<SoundboardItem[]>((resolve, reject) => {
      const tx = db.transaction(SOUNDS_STORE, 'readonly');
      const req = tx.objectStore(SOUNDS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as SoundboardItem[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    customItems.push(...stored);
  } catch {
    // Ignore IndexedDB failure
  }

  return { items: [...starters, ...customItems], userDir, bundledDir };
}

export async function addWebCustomSound(file: File): Promise<SoundboardItem> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Размер звука не должен превышать 10 МБ.');
  }
  const base64 = await blobToBase64(file);
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Звук';
  const item: SoundboardItem = {
    id: `user:${crypto.randomUUID()}`,
    name,
    emoji: '🔊',
    isStarter: false,
    mimeType: file.type || 'audio/mpeg',
    dataBase64: base64,
  };
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SOUNDS_STORE, 'readwrite');
    tx.objectStore(SOUNDS_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return item;
}

class SoundboardEngine {
  private ctx: AudioContext | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private activeUrl: string | null = null;
  private activeOscNodes: AudioNode[] = [];
  private stopTimer: number | undefined;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  stopAll(): void {
    window.clearTimeout(this.stopTimer);
    if (this.activeAudioEl) {
      this.activeAudioEl.pause();
      this.activeAudioEl.src = '';
      this.activeAudioEl = null;
    }
    if (this.activeUrl) {
      URL.revokeObjectURL(this.activeUrl);
      this.activeUrl = null;
    }
    for (const node of this.activeOscNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeOscNodes = [];
  }

  async playEncodedBytes(bytes: Uint8Array, mimeType: string, volume: number, sinkId: string, deaf: boolean): Promise<void> {
    if (deaf) return;
    this.stopAll();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, volume));
    await applySinkIdToElement(audio, sinkId);
    this.activeAudioEl = audio;
    this.activeUrl = url;
    audio.onended = () => {
      if (this.activeAudioEl === audio) {
        this.stopAll();
      }
    };
    await audio.play().catch(() => undefined);
  }

  playSynth(soundId: string, volume: number, deaf: boolean): void {
    if (deaf) return;
    this.stopAll();
    const ctx = this.ensureContext();
    const master = ctx.createGain();
    master.gain.value = Math.max(0, Math.min(1, volume)) * 0.55;
    master.connect(ctx.destination);
    this.activeOscNodes.push(master);

    const now = ctx.currentTime;

    switch (soundId) {
      case 'clap': {
        // Multi-burst applause noise
        const bufferSize = Math.floor(ctx.sampleRate * 1.4);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i += 1) {
          data[i] = (Math.random() * 2 - 1) * 0.6;
        }
        for (let k = 0; k < 10; k += 1) {
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1100 + (k % 3) * 350;
          bp.Q.value = 1.4;
          const g = ctx.createGain();
          const t = now + k * 0.095 + (k % 2) * 0.02;
          g.gain.setValueAtTime(0.001, t);
          g.gain.exponentialRampToValueAtTime(0.9 - k * 0.05, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          src.connect(bp).connect(g).connect(master);
          src.start(t);
          src.stop(t + 0.16);
          this.activeOscNodes.push(src);
        }
        break;
      }
      case 'quack': {
        // Duck quack formant sweep
        for (let q = 0; q < 2; q += 1) {
          const t = now + q * 0.24;
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(420, t);
          osc.frequency.exponentialRampToValueAtTime(290, t + 0.16);
          const filter = ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.Q.value = 4.5;
          filter.frequency.setValueAtTime(1450, t);
          filter.frequency.exponentialRampToValueAtTime(820, t + 0.16);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.exponentialRampToValueAtTime(0.9, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
          osc.connect(filter).connect(g).connect(master);
          osc.start(t);
          osc.stop(t + 0.19);
          this.activeOscNodes.push(osc);
        }
        break;
      }
      case 'train': {
        // Train whistle chord (chug + steam horn)
        const freqs = [277.18, 349.23, 440];
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now);
          osc.frequency.setValueAtTime(f * 0.98, now + 0.45);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.exponentialRampToValueAtTime(0.35, now + 0.06);
          g.gain.setValueAtTime(0.32, now + 0.35);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
          osc.connect(g).connect(master);
          osc.start(now);
          osc.stop(now + 1.0);
          this.activeOscNodes.push(osc);
        }
        break;
      }
      case 'drumroll': {
        // Rapid snare drumroll + crash accent
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.15), ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i += 1) ch[i] = Math.random() * 2 - 1;
        for (let i = 0; i < 16; i += 1) {
          const t = now + i * 0.065;
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 600;
          const g = ctx.createGain();
          const amp = 0.25 + (i / 16) * 0.65;
          g.gain.setValueAtTime(amp, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
          src.connect(hp).connect(g).connect(master);
          src.start(t);
          src.stop(t + 0.065);
          this.activeOscNodes.push(src);
        }
        break;
      }
      case 'horn':
      default: {
        // Stadium airhorn
        const freqs = [392, 493.88, 587.33];
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, now);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 2400;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.exponentialRampToValueAtTime(0.32, now + 0.025);
          g.gain.setValueAtTime(0.3, now + 0.55);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
          osc.connect(lp).connect(g).connect(master);
          osc.start(now);
          osc.stop(now + 0.88);
          this.activeOscNodes.push(osc);
        }
        break;
      }
    }
  }
}

export const soundboardEngine = new SoundboardEngine();
