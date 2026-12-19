export type TurnSettings = {
  enabled: boolean;
  url: string;
  username: string;
  credential: string;
};

const STORAGE_KEY = 'bunker-turn-settings';

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.nextcloud.com:443' },
];

export const DEFAULT_TURN_SETTINGS: TurnSettings = {
  enabled: false,
  url: '',
  username: '',
  credential: '',
};

export function loadTurnSettings(): TurnSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TURN_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<TurnSettings>;
    return {
      enabled: Boolean(parsed.enabled),
      url: typeof parsed.url === 'string' ? parsed.url : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
      credential: typeof parsed.credential === 'string' ? parsed.credential : '',
    };
  } catch {
    return { ...DEFAULT_TURN_SETTINGS };
  }
}

export function saveTurnSettings(settings: TurnSettings): void {
  const normalized: TurnSettings = {
    enabled: settings.enabled,
    url: settings.url.trim(),
    username: settings.username.trim(),
    credential: settings.credential,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
}

export function validateTurnSettings(settings: TurnSettings): string | null {
  if (!settings.enabled) return null;
  const url = settings.url.trim();
  if (!url) {
    return 'Укажите URL TURN-сервера (например, turn:host:3478).';
  }
  if (!/^turns?:/i.test(url)) {
    return 'URL TURN-сервера должен начинаться с turn: или turns:.';
  }
  return null;
}

export function buildRtcConfiguration(settings: TurnSettings = loadTurnSettings()): RTCConfiguration {
  const iceServers: RTCIceServer[] = [...DEFAULT_STUN_SERVERS];
  const url = settings.url.trim();
  if (settings.enabled && url && /^turns?:/i.test(url)) {
    const turnServer: RTCIceServer = { urls: url };
    if (settings.username.trim()) {
      turnServer.username = settings.username.trim();
    }
    if (settings.credential) {
      turnServer.credential = settings.credential;
    }
    iceServers.push(turnServer);
  }
  return {
    iceServers,
    iceCandidatePoolSize: 6,
  };
}
