const GAME_MODE_KEY = 'bunker-game-mode';
const MINIMIZE_TO_TRAY_KEY = 'bunker-minimize-to-tray';

export function loadGameMode(): boolean {
  return localStorage.getItem(GAME_MODE_KEY) === 'true';
}

export function saveGameMode(enabled: boolean): void {
  localStorage.setItem(GAME_MODE_KEY, enabled ? 'true' : 'false');
}

export function loadMinimizeToTray(): boolean {
  const raw = localStorage.getItem(MINIMIZE_TO_TRAY_KEY);
  return raw === null ? true : raw === 'true';
}

export function saveMinimizeToTray(enabled: boolean): void {
  localStorage.setItem(MINIMIZE_TO_TRAY_KEY, enabled ? 'true' : 'false');
}
