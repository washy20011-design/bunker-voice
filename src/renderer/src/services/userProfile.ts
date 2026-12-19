import type React from 'react';

export type ProfileMediaKind = 'none' | 'image' | 'video';
export type AvatarFrameId = 'none' | 'blurple' | 'emerald' | 'fire' | 'cyber' | 'gold' | 'cosmos';
export type ProfileThemeId = 'default' | 'summer' | 'midnight' | 'steel' | 'cosmos' | 'shadow';

export type UserProfileCustomization = {
  avatarDataUrl: string;
  avatarMediaKind: ProfileMediaKind;
  avatarFrame: AvatarFrameId;
  bannerDataUrl: string;
  bannerMediaKind: ProfileMediaKind;
  bannerColor: string;
  miniBgDataUrl: string;
  miniBgMediaKind: ProfileMediaKind;
  accentColor: string;
  themeId: ProfileThemeId;
  customStatus: string;
  bio: string;
};

const PROFILE_STORAGE_KEY = 'bunker-user-profile-v2';
const PROFILE_MEDIA_DB = 'bunker-profile-media-db';
const PROFILE_MEDIA_STORE = 'media';

export const MAX_PROFILE_VIDEO_SECONDS = 5;
export const MAX_PROFILE_VIDEO_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_PROFILE_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

export const DEFAULT_USER_PROFILE: UserProfileCustomization = {
  avatarDataUrl: '',
  avatarMediaKind: 'none',
  avatarFrame: 'none',
  bannerDataUrl: '',
  bannerMediaKind: 'none',
  bannerColor: '#5865f2',
  miniBgDataUrl: '',
  miniBgMediaKind: 'none',
  accentColor: '#5865f2',
  themeId: 'default',
  customStatus: '',
  bio: '',
};

export const PROFILE_COLOR_PRESETS: Array<{ label: string; color: string }> = [
  { label: 'Blurple', color: '#5865f2' },
  { label: 'Изумруд', color: '#23a55a' },
  { label: 'Океан', color: '#0ea5e9' },
  { label: 'Индиго', color: '#6366f1' },
  { label: 'Аметист', color: '#9333ea' },
  { label: 'Малина', color: '#ec4899' },
  { label: 'Коралл', color: '#ef4444' },
  { label: 'Янтарь', color: '#f59e0b' },
  { label: 'Графит', color: '#2b2d31' },
];

export const AVATAR_FRAMES: Array<{ id: AvatarFrameId; label: string; cssClass: string }> = [
  { id: 'none', label: 'Без рамки', cssClass: 'frame-none' },
  { id: 'blurple', label: 'Blurple Neon', cssClass: 'frame-blurple' },
  { id: 'emerald', label: 'Изумруд', cssClass: 'frame-emerald' },
  { id: 'fire', label: 'Огонь', cssClass: 'frame-fire' },
  { id: 'cyber', label: 'Кибер', cssClass: 'frame-cyber' },
  { id: 'gold', label: 'Золото', cssClass: 'frame-gold' },
  { id: 'cosmos', label: 'Космос', cssClass: 'frame-cosmos' },
];

export const PROFILE_THEMES: Array<{
  id: ProfileThemeId;
  label: string;
  bg: string;
  accent: string;
  banner: string;
}> = [
  {
    id: 'default',
    label: 'По умолчанию',
    bg: 'linear-gradient(180deg, #1b1c22 0%, #14151a 100%)',
    accent: '#5865f2',
    banner: '#5865f2',
  },
  {
    id: 'summer',
    label: 'Лето',
    bg: 'linear-gradient(180deg, #2b2416 0%, #17140d 100%)',
    accent: '#f59e0b',
    banner: '#d97706',
  },
  {
    id: 'midnight',
    label: 'Полночь',
    bg: 'linear-gradient(180deg, #0d1326 0%, #090c18 100%)',
    accent: '#3b82f6',
    banner: '#1d4ed8',
  },
  {
    id: 'steel',
    label: 'Сталь',
    bg: 'linear-gradient(180deg, #22262e 0%, #14171c 100%)',
    accent: '#64748b',
    banner: '#475569',
  },
  {
    id: 'cosmos',
    label: 'Космос',
    bg: 'linear-gradient(180deg, #251335 0%, #120c1c 100%)',
    accent: '#a855f7',
    banner: '#9333ea',
  },
  {
    id: 'shadow',
    label: 'Тень',
    bg: 'linear-gradient(180deg, #141416 0%, #09090b 100%)',
    accent: '#71717a',
    banner: '#27272a',
  },
];

export function getThemeMeta(themeId: ProfileThemeId) {
  return PROFILE_THEMES.find((t) => t.id === themeId) ?? PROFILE_THEMES[0];
}

export function loadUserProfile(): UserProfileCustomization {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY) ?? localStorage.getItem('bunker-user-profile-v1');
    if (!raw) return { ...DEFAULT_USER_PROFILE };
    const parsed = JSON.parse(raw) as Partial<UserProfileCustomization>;
    return {
      ...DEFAULT_USER_PROFILE,
      avatarDataUrl: typeof parsed.avatarDataUrl === 'string' ? parsed.avatarDataUrl : '',
      avatarMediaKind:
        parsed.avatarMediaKind === 'video' || parsed.avatarMediaKind === 'image'
          ? parsed.avatarMediaKind
          : parsed.avatarDataUrl
            ? 'image'
            : 'none',
      avatarFrame: AVATAR_FRAMES.some((f) => f.id === parsed.avatarFrame) ? parsed.avatarFrame! : 'none',
      bannerDataUrl: typeof parsed.bannerDataUrl === 'string' ? parsed.bannerDataUrl : '',
      bannerMediaKind:
        parsed.bannerMediaKind === 'video' || parsed.bannerMediaKind === 'image'
          ? parsed.bannerMediaKind
          : parsed.bannerDataUrl
            ? 'image'
            : 'none',
      bannerColor:
        typeof parsed.bannerColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(parsed.bannerColor)
          ? parsed.bannerColor
          : DEFAULT_USER_PROFILE.bannerColor,
      miniBgDataUrl: typeof parsed.miniBgDataUrl === 'string' ? parsed.miniBgDataUrl : '',
      miniBgMediaKind:
        parsed.miniBgMediaKind === 'video' || parsed.miniBgMediaKind === 'image'
          ? parsed.miniBgMediaKind
          : parsed.miniBgDataUrl
            ? 'image'
            : 'none',
      accentColor:
        typeof parsed.accentColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(parsed.accentColor)
          ? parsed.accentColor
          : DEFAULT_USER_PROFILE.accentColor,
      themeId: PROFILE_THEMES.some((t) => t.id === parsed.themeId) ? parsed.themeId! : 'default',
      customStatus: typeof parsed.customStatus === 'string' ? parsed.customStatus.slice(0, 60) : '',
      bio: typeof parsed.bio === 'string' ? parsed.bio.slice(0, 190) : '',
    };
  } catch {
    return { ...DEFAULT_USER_PROFILE };
  }
}

function openProfileMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PROFILE_MEDIA_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(PROFILE_MEDIA_STORE)) {
        req.result.createObjectStore(PROFILE_MEDIA_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutMedia(key: string, dataUrl: string): Promise<void> {
  const db = await openProfileMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROFILE_MEDIA_STORE, 'readwrite');
    if (dataUrl) tx.objectStore(PROFILE_MEDIA_STORE).put(dataUrl, key);
    else tx.objectStore(PROFILE_MEDIA_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetMedia(key: string): Promise<string> {
  const db = await openProfileMediaDb();
  return new Promise<string>((resolve, reject) => {
    const tx = db.transaction(PROFILE_MEDIA_STORE, 'readonly');
    const req = tx.objectStore(PROFILE_MEDIA_STORE).get(key);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : '');
    req.onerror = () => reject(req.error);
  });
}

export function saveUserProfile(profile: UserProfileCustomization): void {
  // Store lightweight metadata in localStorage and heavy media in IndexedDB
  const meta: UserProfileCustomization = {
    ...profile,
    avatarDataUrl: profile.avatarDataUrl.startsWith('data:video/') || profile.avatarDataUrl.length > 200_000 ? '' : profile.avatarDataUrl,
    bannerDataUrl: profile.bannerDataUrl.startsWith('data:video/') || profile.bannerDataUrl.length > 200_000 ? '' : profile.bannerDataUrl,
    miniBgDataUrl: profile.miniBgDataUrl.startsWith('data:video/') || profile.miniBgDataUrl.length > 200_000 ? '' : profile.miniBgDataUrl,
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota errors; IndexedDB holds full media
  }
  void idbPutMedia('avatar', profile.avatarDataUrl).catch(() => undefined);
  void idbPutMedia('banner', profile.bannerDataUrl).catch(() => undefined);
  void idbPutMedia('mini-bg', profile.miniBgDataUrl).catch(() => undefined);
}

export async function hydrateUserProfileMedia(
  base: UserProfileCustomization,
): Promise<UserProfileCustomization> {
  try {
    const [avatar, banner, miniBg] = await Promise.all([
      base.avatarDataUrl ? Promise.resolve(base.avatarDataUrl) : idbGetMedia('avatar'),
      base.bannerDataUrl ? Promise.resolve(base.bannerDataUrl) : idbGetMedia('banner'),
      base.miniBgDataUrl ? Promise.resolve(base.miniBgDataUrl) : idbGetMedia('mini-bg'),
    ]);
    return {
      ...base,
      avatarDataUrl: avatar || '',
      avatarMediaKind: avatar
        ? avatar.startsWith('data:video/')
          ? 'video'
          : 'image'
        : base.avatarDataUrl
          ? base.avatarMediaKind
          : 'none',
      bannerDataUrl: banner || '',
      bannerMediaKind: banner
        ? banner.startsWith('data:video/')
          ? 'video'
          : 'image'
        : base.bannerDataUrl
          ? base.bannerMediaKind
          : 'none',
      miniBgDataUrl: miniBg || '',
      miniBgMediaKind: miniBg
        ? miniBg.startsWith('data:video/')
          ? 'video'
          : 'image'
        : base.miniBgDataUrl
          ? base.miniBgMediaKind
          : 'none',
    };
  } catch {
    return base;
  }
}

export function getBannerBackgroundStyle(profile: UserProfileCustomization): React.CSSProperties {
  if (profile.bannerDataUrl && profile.bannerMediaKind !== 'video') {
    return {
      backgroundImage: `url(${profile.bannerDataUrl})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundColor: profile.bannerColor || DEFAULT_USER_PROFILE.bannerColor,
    };
  }
  const base = profile.bannerColor || DEFAULT_USER_PROFILE.bannerColor;
  return {
    background: `linear-gradient(135deg, ${base} 0%, ${adjustHexBrightness(base, -28)} 100%)`,
  };
}

export function adjustHexBrightness(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '#1e1f22';
  const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

function getVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    video.onloadedmetadata = () => {
      const dur = video.duration;
      cleanup();
      resolve(Number.isFinite(dur) ? dur : 0);
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('Не удалось прочитать видеофайл. Поддерживаются MP4 и WebM.'));
    };
    video.src = url;
  });
}

export async function processProfileMediaUpload(
  file: File,
  targetWidth: number,
  targetHeight: number,
): Promise<{ dataUrl: string; kind: 'image' | 'video' }> {
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);

  if (isVideo) {
    if (file.size > MAX_PROFILE_VIDEO_BYTES) {
      throw new Error(`Видео слишком большое (максимум ${Math.round(MAX_PROFILE_VIDEO_BYTES / 1024 / 1024)} МБ).`);
    }
    const dur = await getVideoDurationSec(file);
    if (dur > MAX_PROFILE_VIDEO_SECONDS + 0.25) {
      throw new Error(
        `Видео должно быть не длиннее ${MAX_PROFILE_VIDEO_SECONDS} секунд (сейчас ${dur.toFixed(1)} сек).`,
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, kind: 'video' };
  }

  if (isGif) {
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      throw new Error(`GIF слишком большой (максимум ${Math.round(MAX_PROFILE_IMAGE_BYTES / 1024 / 1024)} МБ).`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, kind: 'image' };
  }

  const dataUrl = await cropImageFileToDataUrl(file, targetWidth, targetHeight);
  return { dataUrl, kind: 'image' };
}

export function cropImageFileToDataUrl(
  file: File,
  targetWidth: number,
  targetHeight: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas 2D недоступен');
        }
        const targetRatio = targetWidth / targetHeight;
        const srcRatio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;

        if (srcRatio > targetRatio) {
          sw = img.naturalHeight * targetRatio;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / targetRatio;
          sy = (img.naturalHeight - sh) / 2;
        }

        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
        resolve(canvas.toDataURL('image/webp', 0.88));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Не удалось загрузить изображение'));
    };
    img.src = objectUrl;
  });
}
