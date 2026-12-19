export type AudioDeviceItem = {
  deviceId: string;
  label: string;
  groupId: string;
  kind: 'audioinput' | 'audiooutput';
  connectionType: 'wireless' | 'wired' | 'system';
};

export type AudioPreferences = {
  primaryInputId: string;
  fallbackInputId: string;
  primaryOutputId: string;
  fallbackOutputId: string;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  muteShortcut: string;
};

export type EqPresetId = 'flat' | 'voice' | 'bass' | 'bright' | 'custom';

export type EqualizerSettings = {
  enabled: boolean;
  preset: EqPresetId;
  bands: [number, number, number, number, number];
  preampDb: number;
  highPassFilter?: boolean;
  noiseGateEnabled?: boolean;
  noiseGateThresholdDb?: number;
};

export type EqBandMeta = {
  index: 0 | 1 | 2 | 3 | 4;
  frequency: number;
  label: string;
  type: BiquadFilterType;
};

export const EQ_BANDS: EqBandMeta[] = [
  { index: 0, frequency: 60, label: '60 Гц', type: 'lowshelf' },
  { index: 1, frequency: 250, label: '250 Гц', type: 'peaking' },
  { index: 2, frequency: 1000, label: '1 кГц', type: 'peaking' },
  { index: 3, frequency: 4000, label: '4 кГц', type: 'peaking' },
  { index: 4, frequency: 10000, label: '10 кГц', type: 'highshelf' },
];

export const EQ_PRESETS: Record<
  Exclude<EqPresetId, 'custom'>,
  { label: string; description: string; bands: [number, number, number, number, number]; preampDb: number }
> = {
  flat: {
    label: 'Плоский',
    description: 'Без коррекции АЧХ',
    bands: [0, 0, 0, 0, 0],
    preampDb: 0,
  },
  voice: {
    label: 'Голос / Игры',
    description: 'Срезает гул, выделяет речь в играх',
    bands: [-3, -2, 2, 4, 2],
    preampDb: 1,
  },
  bass: {
    label: 'Бас',
    description: 'Глубокий и тёплый тембр голоса',
    bands: [5, 3, 0, 1, -1],
    preampDb: 0,
  },
  bright: {
    label: 'Чёткий',
    description: 'Максимальная разборчивость и детали',
    bands: [-2, 0, 2, 3, 4],
    preampDb: 0,
  },
};

const AUDIO_PREFS_KEY = 'bunker-audio-prefs';
const EQ_PREFS_KEY = 'bunker-eq-prefs';

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = {
  primaryInputId: '',
  fallbackInputId: '',
  primaryOutputId: '',
  fallbackOutputId: '',
  echoCancellation: true,
  noiseSuppression: false,
  autoGainControl: true,
  muteShortcut: 'CommandOrControl+Shift+M',
};

export const DEFAULT_EQUALIZER_SETTINGS: EqualizerSettings = {
  enabled: false,
  preset: 'voice',
  bands: [...EQ_PRESETS.voice.bands],
  preampDb: EQ_PRESETS.voice.preampDb,
  highPassFilter: false,
  noiseGateEnabled: false,
  noiseGateThresholdDb: -50,
};

function detectConnectionType(deviceId: string, label: string): 'wireless' | 'wired' | 'system' {
  if (deviceId === 'default' || deviceId === 'communications') return 'system';
  if (/bluetooth|hands-free|airpods|buds|wireless|tws|bt\b|беспровод/i.test(label)) {
    return 'wireless';
  }
  return 'wired';
}

function formatDeviceLabel(device: MediaDeviceInfo, index: number): string {
  const raw = device.label.trim();
  if (!raw) {
    return device.kind === 'audioinput' ? `Микрофон ${index + 1}` : `Устройство вывода ${index + 1}`;
  }
  if (device.deviceId === 'default') {
    return `По умолчанию (${raw.replace(/^Default\s*-\s*/i, '')})`;
  }
  if (device.deviceId === 'communications') {
    return `Связь Windows (${raw.replace(/^Communications\s*-\s*/i, '')})`;
  }
  return raw;
}

export async function enumerateAudioDevices(): Promise<{
  inputs: AudioDeviceItem[];
  outputs: AudioDeviceItem[];
}> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs: AudioDeviceItem[] = [];
  const outputs: AudioDeviceItem[] = [];

  for (const device of devices) {
    if (device.kind === 'audioinput') {
      inputs.push({
        deviceId: device.deviceId,
        groupId: device.groupId,
        kind: 'audioinput',
        label: formatDeviceLabel(device, inputs.length),
        connectionType: detectConnectionType(device.deviceId, device.label),
      });
    } else if (device.kind === 'audiooutput') {
      outputs.push({
        deviceId: device.deviceId,
        groupId: device.groupId,
        kind: 'audiooutput',
        label: formatDeviceLabel(device, outputs.length),
        connectionType: detectConnectionType(device.deviceId, device.label),
      });
    }
  }

  return { inputs, outputs };
}

export function loadAudioPreferences(): AudioPreferences {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AudioPreferences>;
    const migratedOff = localStorage.getItem('bunker-ns-off-092') === '1';
    const next: AudioPreferences = {
      primaryInputId: typeof parsed.primaryInputId === 'string' ? parsed.primaryInputId : '',
      fallbackInputId: typeof parsed.fallbackInputId === 'string' ? parsed.fallbackInputId : '',
      primaryOutputId: typeof parsed.primaryOutputId === 'string' ? parsed.primaryOutputId : '',
      fallbackOutputId: typeof parsed.fallbackOutputId === 'string' ? parsed.fallbackOutputId : '',
      echoCancellation:
        typeof parsed.echoCancellation === 'boolean'
          ? parsed.echoCancellation
          : DEFAULT_AUDIO_PREFERENCES.echoCancellation,
      noiseSuppression: !migratedOff
        ? false
        : typeof parsed.noiseSuppression === 'boolean'
          ? parsed.noiseSuppression
          : DEFAULT_AUDIO_PREFERENCES.noiseSuppression,
      autoGainControl:
        typeof parsed.autoGainControl === 'boolean'
          ? parsed.autoGainControl
          : DEFAULT_AUDIO_PREFERENCES.autoGainControl,
      muteShortcut:
        typeof parsed.muteShortcut === 'string'
          ? parsed.muteShortcut
          : DEFAULT_AUDIO_PREFERENCES.muteShortcut,
    };
    if (!migratedOff) {
      localStorage.setItem('bunker-ns-off-092', '1');
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(next));
    }
    return next;
  } catch {
    return { ...DEFAULT_AUDIO_PREFERENCES };
  }
}

export function saveAudioPreferences(prefs: AudioPreferences): void {
  localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
}

function clampDb(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.max(-12, Math.min(12, Math.round(value * 10) / 10));
}

export function loadEqualizerSettings(): EqualizerSettings {
  try {
    const raw = localStorage.getItem(EQ_PREFS_KEY);
    if (!raw) return { ...DEFAULT_EQUALIZER_SETTINGS, bands: [...DEFAULT_EQUALIZER_SETTINGS.bands] };
    const parsed = JSON.parse(raw) as Partial<EqualizerSettings>;
    const preset: EqPresetId =
      parsed.preset === 'flat' ||
      parsed.preset === 'voice' ||
      parsed.preset === 'bass' ||
      parsed.preset === 'bright' ||
      parsed.preset === 'custom'
        ? parsed.preset
        : 'voice';
    const bandsRaw = Array.isArray(parsed.bands) ? parsed.bands : DEFAULT_EQUALIZER_SETTINGS.bands;
    const bands: [number, number, number, number, number] = [
      clampDb(bandsRaw[0]),
      clampDb(bandsRaw[1]),
      clampDb(bandsRaw[2]),
      clampDb(bandsRaw[3]),
      clampDb(bandsRaw[4]),
    ];
    const eqMigratedOff = localStorage.getItem('bunker-eq-ns-off-092') === '1';
    const nextEq: EqualizerSettings = {
      enabled: Boolean(parsed.enabled),
      preset,
      bands,
      preampDb: Math.max(-6, Math.min(6, clampDb(parsed.preampDb))),
      highPassFilter: !eqMigratedOff ? false : Boolean(parsed.highPassFilter),
      noiseGateEnabled: !eqMigratedOff ? false : Boolean(parsed.noiseGateEnabled),
      noiseGateThresholdDb:
        typeof parsed.noiseGateThresholdDb === 'number'
          ? Math.max(-75, Math.min(-25, parsed.noiseGateThresholdDb))
          : -50,
    };
    if (!eqMigratedOff) {
      localStorage.setItem('bunker-eq-ns-off-092', '1');
      localStorage.setItem(EQ_PREFS_KEY, JSON.stringify(nextEq));
    }
    return nextEq;
  } catch {
    return { ...DEFAULT_EQUALIZER_SETTINGS, bands: [...DEFAULT_EQUALIZER_SETTINGS.bands] };
  }
}

export function saveEqualizerSettings(settings: EqualizerSettings): void {
  localStorage.setItem(EQ_PREFS_KEY, JSON.stringify(settings));
}

export function deviceExists(devices: AudioDeviceItem[], deviceId: string): boolean {
  if (!deviceId) return devices.length > 0;
  return devices.some((d) => d.deviceId === deviceId);
}

export function resolveActiveOutputDevice(
  outputs: AudioDeviceItem[],
  prefs: AudioPreferences,
): { sinkId: string; usedFallback: boolean; label: string } {
  if (prefs.primaryOutputId) {
    const primary = outputs.find((d) => d.deviceId === prefs.primaryOutputId);
    if (primary) {
      return { sinkId: primary.deviceId, usedFallback: false, label: primary.label };
    }
    if (prefs.fallbackOutputId) {
      const fallback = outputs.find((d) => d.deviceId === prefs.fallbackOutputId);
      if (fallback) {
        return { sinkId: fallback.deviceId, usedFallback: true, label: fallback.label };
      }
    }
    const def = outputs.find((d) => d.deviceId === 'default') ?? outputs[0];
    return { sinkId: '', usedFallback: true, label: def?.label ?? 'Системное устройство по умолчанию' };
  }

  const def = outputs.find((d) => d.deviceId === 'default') ?? outputs[0];
  return { sinkId: '', usedFallback: false, label: def?.label ?? 'По умолчанию' };
}

export async function applySinkIdToElement(audio: HTMLAudioElement, sinkId: string): Promise<boolean> {
  if (typeof audio.setSinkId !== 'function') return false;
  try {
    await audio.setSinkId(sinkId || '');
    return true;
  } catch {
    if (sinkId) {
      try {
        await audio.setSinkId('');
      } catch {
        return false;
      }
    }
    return false;
  }
}

const CODE_TO_ACCELERATOR: Record<string, string> = {
  Space: 'Space',
  Enter: 'Return',
  Backspace: 'Backspace',
  Tab: 'Tab',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Pause: 'Pause',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

export function keyEventToAccelerator(event: KeyboardEvent): string | null {
  const ignoredKeys = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);
  if (ignoredKeys.has(event.key)) return null;

  let mainKey = '';
  if (/^Key[A-Z]$/.test(event.code)) {
    mainKey = event.code.slice(3);
  } else if (/^Digit[0-9]$/.test(event.code)) {
    mainKey = event.code.slice(5);
  } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
    mainKey = event.code;
  } else if (/^Numpad[0-9]$/.test(event.code)) {
    mainKey = `num${event.code.slice(6)}`;
  } else if (CODE_TO_ACCELERATOR[event.code]) {
    mainKey = CODE_TO_ACCELERATOR[event.code];
  } else {
    return null;
  }

  const modifiers: string[] = [];
  if (event.ctrlKey || event.metaKey) modifiers.push('CommandOrControl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');

  // Require a modifier for standard printable keys so single letters don't block typing
  const isFunctionOrNav =
    /^F([1-9]|1[0-9]|2[0-4])$/.test(mainKey) ||
    ['Insert', 'Pause', 'Delete', 'Home', 'End', 'PageUp', 'PageDown'].includes(mainKey);
  if (!isFunctionOrNav && modifiers.length === 0) {
    return null;
  }

  return [...modifiers, mainKey].join('+');
}

export function formatAcceleratorLabel(accelerator: string): string {
  if (!accelerator.trim()) return 'Отключён';
  return accelerator
    .replace(/CommandOrControl/g, 'Ctrl')
    .split('+')
    .join(' + ');
}
