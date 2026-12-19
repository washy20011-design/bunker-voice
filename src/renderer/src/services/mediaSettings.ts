export type VideoResolutionId = '720p' | '1080p' | '1440p' | '2160p';
export type VideoFps = 30 | 60 | 90 | 120;
export type QualityTier = 'stable' | 'experimental';

export type VideoQualitySettings = {
  resolution: VideoResolutionId;
  fps: VideoFps;
};

export type ScreenSharePreferences = VideoQualitySettings & {
  shareAudio: boolean;
};

export type CameraPreferences = VideoQualitySettings & {
  deviceId: string;
};

export type ActualVideoSettings = {
  width?: number;
  height?: number;
  frameRate?: number;
};

export type ResolutionOption = {
  id: VideoResolutionId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  tier: QualityTier;
};

export type FpsOption = {
  fps: VideoFps;
  label: string;
  tier: QualityTier;
};

export type QualityPreset = {
  id: string;
  label: string;
  resolution: VideoResolutionId;
  fps: VideoFps;
  tier: QualityTier;
};

export const RESOLUTION_OPTIONS: ResolutionOption[] = [
  { id: '720p', label: '720p (HD)', shortLabel: '720p', width: 1280, height: 720, tier: 'stable' },
  { id: '1080p', label: '1080p (Full HD)', shortLabel: '1080p', width: 1920, height: 1080, tier: 'stable' },
  { id: '1440p', label: '2K (1440p · эксп.)', shortLabel: '2K', width: 2560, height: 1440, tier: 'experimental' },
  { id: '2160p', label: '4K (2160p · эксп.)', shortLabel: '4K', width: 3840, height: 2160, tier: 'experimental' },
];

export const FPS_OPTIONS: FpsOption[] = [
  { fps: 30, label: '30 FPS', tier: 'stable' },
  { fps: 60, label: '60 FPS', tier: 'stable' },
  { fps: 90, label: '90 FPS (эксп.)', tier: 'experimental' },
  { fps: 120, label: '120 FPS (эксп.)', tier: 'experimental' },
];

export const QUALITY_PRESETS: QualityPreset[] = [
  { id: '720p30', label: '720p · 30 FPS', resolution: '720p', fps: 30, tier: 'stable' },
  { id: '1080p60', label: '1080p · 60 FPS', resolution: '1080p', fps: 60, tier: 'stable' },
  { id: '1440p90', label: '2K · 90 FPS', resolution: '1440p', fps: 90, tier: 'experimental' },
  { id: '2160p120', label: '4K · 120 FPS', resolution: '2160p', fps: 120, tier: 'experimental' },
];

const SCREEN_PREFS_KEY = 'bunker-screen-prefs';
const CAMERA_PREFS_KEY = 'bunker-camera-prefs';

export const DEFAULT_SCREEN_PREFS: ScreenSharePreferences = {
  resolution: '1080p',
  fps: 60,
  shareAudio: true,
};

export const DEFAULT_CAMERA_PREFS: CameraPreferences = {
  deviceId: '',
  resolution: '720p',
  fps: 30,
};

function isValidResolution(val: unknown): val is VideoResolutionId {
  return val === '720p' || val === '1080p' || val === '1440p' || val === '2160p';
}

function isValidFps(val: unknown): val is VideoFps {
  return val === 30 || val === 60 || val === 90 || val === 120;
}

export function getResolutionSpec(id: VideoResolutionId): ResolutionOption {
  return RESOLUTION_OPTIONS.find((item) => item.id === id) ?? RESOLUTION_OPTIONS[1];
}

export function isExperimentalQuality(quality: VideoQualitySettings): boolean {
  return getResolutionSpec(quality.resolution).tier === 'experimental' || quality.fps > 60;
}

export function loadScreenPreferences(): ScreenSharePreferences {
  try {
    const raw = localStorage.getItem(SCREEN_PREFS_KEY);
    if (!raw) return { ...DEFAULT_SCREEN_PREFS };
    const parsed = JSON.parse(raw) as Partial<ScreenSharePreferences>;
    return {
      resolution: isValidResolution(parsed.resolution) ? parsed.resolution : DEFAULT_SCREEN_PREFS.resolution,
      fps: isValidFps(parsed.fps) ? parsed.fps : DEFAULT_SCREEN_PREFS.fps,
      shareAudio: typeof parsed.shareAudio === 'boolean' ? parsed.shareAudio : DEFAULT_SCREEN_PREFS.shareAudio,
    };
  } catch {
    return { ...DEFAULT_SCREEN_PREFS };
  }
}

export function saveScreenPreferences(prefs: ScreenSharePreferences): void {
  localStorage.setItem(SCREEN_PREFS_KEY, JSON.stringify(prefs));
}

export function loadCameraPreferences(): CameraPreferences {
  try {
    const raw = localStorage.getItem(CAMERA_PREFS_KEY);
    if (!raw) return { ...DEFAULT_CAMERA_PREFS };
    const parsed = JSON.parse(raw) as Partial<CameraPreferences>;
    return {
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : '',
      resolution: isValidResolution(parsed.resolution) ? parsed.resolution : DEFAULT_CAMERA_PREFS.resolution,
      fps: isValidFps(parsed.fps) ? parsed.fps : DEFAULT_CAMERA_PREFS.fps,
    };
  } catch {
    return { ...DEFAULT_CAMERA_PREFS };
  }
}

export function saveCameraPreferences(prefs: CameraPreferences): void {
  localStorage.setItem(CAMERA_PREFS_KEY, JSON.stringify(prefs));
}

export function getTargetBitrate(resolution: VideoResolutionId, fps: VideoFps): number {
  const baseByRes: Record<VideoResolutionId, number> = {
    '720p': 2_800_000,
    '1080p': 5_500_000,
    '1440p': 10_000_000,
    '2160p': 15_000_000,
  };
  const fpsFactor = fps === 30 ? 1 : fps === 60 ? 1.65 : fps === 90 ? 2.15 : 2.55;
  return Math.round(baseByRes[resolution] * fpsFactor);
}

export function readActualVideoSettings(track: MediaStreamTrack | null | undefined): ActualVideoSettings {
  if (!track) return {};
  const settings = track.getSettings();
  return {
    width: typeof settings.width === 'number' ? settings.width : undefined,
    height: typeof settings.height === 'number' ? settings.height : undefined,
    frameRate: typeof settings.frameRate === 'number' ? Math.round(settings.frameRate) : undefined,
  };
}

export function formatActualVideoSettings(settings: ActualVideoSettings): string {
  if (!settings.width || !settings.height) {
    return settings.frameRate ? `${settings.frameRate} FPS` : 'Определяется...';
  }
  const fpsPart = settings.frameRate ? ` @ ${settings.frameRate} FPS` : '';
  return `${settings.width}×${settings.height}${fpsPart}`;
}

export async function applyVideoTrackQuality(
  track: MediaStreamTrack,
  quality: VideoQualitySettings,
  _kind: 'camera' | 'screen',
): Promise<ActualVideoSettings> {
  const spec = getResolutionSpec(quality.resolution);
  track.contentHint = quality.fps >= 60 ? 'motion' : 'detail';

  const strictConstraints: MediaTrackConstraints = {
    width: { ideal: spec.width, max: spec.width },
    height: { ideal: spec.height, max: spec.height },
    frameRate: { ideal: quality.fps, max: quality.fps },
  };

  try {
    await track.applyConstraints(strictConstraints);
  } catch {
    try {
      await track.applyConstraints({
        width: { ideal: spec.width },
        height: { ideal: spec.height },
        frameRate: { ideal: quality.fps },
      });
    } catch {
      // Keep native capture constraints if device/driver rejects custom constraints
    }
  }

  return readActualVideoSettings(track);
}

export async function applySenderQuality(
  sender: RTCRtpSender | undefined,
  quality: VideoQualitySettings,
  kind: 'camera' | 'screen',
): Promise<void> {
  if (!sender) return;
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxFramerate = quality.fps;
    params.encodings[0].maxBitrate = getTargetBitrate(quality.resolution, quality.fps);
    params.encodings[0].scaleResolutionDownBy = 1;
    if (kind === 'screen') {
      params.degradationPreference = 'maintain-framerate';
      params.encodings[0].priority = 'high';
      params.encodings[0].networkPriority = 'high';
    }
    await sender.setParameters(params);
  } catch {
    // Some browsers/drivers ignore specific sender parameters
  }
}

export async function enumerateVideoDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}
