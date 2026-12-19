export type ShellThemeId = 'obsidian' | 'graphite' | 'deepspace' | 'amber' | 'light';

export type ShellThemeMeta = {
  id: ShellThemeId;
  label: string;
  description: string;
  bgPreview: string;
  panelPreview: string;
  accentHint: string;
};

export const SHELL_THEMES: ShellThemeMeta[] = [
  {
    id: 'graphite',
    label: 'Graphite',
    description: 'Сбалансированный тёмный стиль Discord',
    bgPreview: '#1e1f24',
    panelPreview: '#262830',
    accentHint: '#5865f2',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Глубокий угольно-чёрный OLED',
    bgPreview: '#0d0e11',
    panelPreview: '#15171c',
    accentHint: '#8b9dff',
  },
  {
    id: 'deepspace',
    label: 'Deep Space',
    description: 'Ночной сине-фиолетовый оттенок',
    bgPreview: '#0f1224',
    panelPreview: '#171c36',
    accentHint: '#7c5cff',
  },
  {
    id: 'amber',
    label: 'Amber Tactical',
    description: 'Тёплый графит в духе «Бункера»',
    bgPreview: '#161412',
    panelPreview: '#221e1a',
    accentHint: '#f59e0b',
  },
  {
    id: 'light',
    label: 'Светлая',
    description: 'Чистый светлый интерфейс (Day Mode)',
    bgPreview: '#f2f3f7',
    panelPreview: '#ffffff',
    accentHint: '#5865f2',
  },
];

const SHELL_THEME_KEY = 'bunker-shell-theme-v1';
const PEER_VOLUMES_KEY = 'bunker-peer-volumes-v1';

export function loadShellTheme(): ShellThemeId {
  try {
    const raw = localStorage.getItem(SHELL_THEME_KEY);
    if (
      raw === 'obsidian' ||
      raw === 'graphite' ||
      raw === 'deepspace' ||
      raw === 'amber' ||
      raw === 'light'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage error
  }
  return 'graphite';
}

export function saveShellTheme(themeId: ShellThemeId): void {
  try {
    localStorage.setItem(SHELL_THEME_KEY, themeId);
  } catch {
    // Ignore storage error
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function applyShellThemeAndAccent(themeId: ShellThemeId, accentColor?: string): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.shellTheme = themeId;
  const accent = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#5865f2';
  root.style.setProperty('--app-accent', accent);
  const rgb = hexToRgb(accent);
  if (rgb) {
    root.style.setProperty('--app-accent-soft', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.18)`);
    root.style.setProperty('--app-accent-border', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.45)`);
    root.style.setProperty('--app-accent-glow', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.32)`);
  }
}

export function loadPeerVolumes(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PEER_VOLUMES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function savePeerVolumes(volumes: Record<string, number>): void {
  try {
    localStorage.setItem(PEER_VOLUMES_KEY, JSON.stringify(volumes));
  } catch {
    // Ignore storage error
  }
}
