export function isElectron(): boolean {
  return typeof window !== 'undefined' && Boolean(window.bunker);
}

export function isAndroidHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function getPlatformLabel(): string {
  if (typeof window !== 'undefined' && window.bunker?.platform) {
    return window.bunker.platform;
  }
  return isAndroidHost() ? 'android' : 'web';
}

export function getAppVersion(): string {
  if (typeof window !== 'undefined' && window.bunker?.version) {
    return window.bunker.version;
  }
  return '0.11.3';
}
