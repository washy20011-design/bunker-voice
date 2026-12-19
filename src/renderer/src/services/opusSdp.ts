export type VoiceBitrateKbps = 64 | 96 | 128;

export const VOICE_BITRATE_OPTIONS: Array<{ kbps: VoiceBitrateKbps; label: string; note: string }> = [
  { kbps: 64, label: '64 кбит/с', note: 'Оптимум для игр (низкая задержка)' },
  { kbps: 96, label: '96 кбит/с', note: 'Повышенная чёткость голоса' },
  { kbps: 128, label: '128 кбит/с', note: 'Максимальное качество Opus' },
];

const VOICE_BITRATE_KEY = 'bunker-voice-bitrate';

export function loadVoiceBitrate(): VoiceBitrateKbps {
  const raw = Number(localStorage.getItem(VOICE_BITRATE_KEY));
  if (raw === 96 || raw === 128) return raw;
  return 64;
}

export function saveVoiceBitrate(kbps: VoiceBitrateKbps): void {
  localStorage.setItem(VOICE_BITRATE_KEY, String(kbps));
}

function mergeOpusFmtp(existingParams: string, bitrateBps: number): string {
  const entries = new Map<string, string>();
  for (const part of existingParams.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) {
      entries.set(trimmed, '');
    } else {
      entries.set(trimmed.slice(0, eqIdx).trim(), trimmed.slice(eqIdx + 1).trim());
    }
  }

  entries.set('minptime', '10');
  entries.set('ptime', '10');
  entries.set('stereo', '0');
  entries.set('useinbandfec', '1');
  entries.set('maxaveragebitrate', String(bitrateBps));
  entries.set('usedtx', '0');

  return Array.from(entries.entries())
    .map(([k, v]) => (v === '' ? k : `${k}=${v}`))
    .join(';');
}

export function tuneOpusSdp(sdp: string, bitrateKbps: VoiceBitrateKbps = 64): string {
  if (!sdp) return sdp;
  const lineEnding = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);
  const bitrateBps = bitrateKbps * 1000;

  const opusPayloadTypes: string[] = [];
  for (const line of lines) {
    const match = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?/i.exec(line);
    if (match) {
      opusPayloadTypes.push(match[1]);
    }
  }

  if (opusPayloadTypes.length === 0) return sdp;

  const updatedFmtp = new Set<string>();
  const output: string[] = [];

  for (const line of lines) {
    let handled = false;
    for (const pt of opusPayloadTypes) {
      const fmtpMatch = new RegExp(`^a=fmtp:${pt}\\s+(.*)$`).exec(line);
      if (fmtpMatch) {
        output.push(`a=fmtp:${pt} ${mergeOpusFmtp(fmtpMatch[1], bitrateBps)}`);
        updatedFmtp.add(pt);
        handled = true;
        break;
      }
    }
    if (!handled) {
      output.push(line);
    }
  }

  // Insert missing a=fmtp lines right after the corresponding a=rtpmap line
  const missing = opusPayloadTypes.filter((pt) => !updatedFmtp.has(pt));
  if (missing.length > 0) {
    const withInserted: string[] = [];
    for (const line of output) {
      withInserted.push(line);
      for (const pt of missing) {
        if (new RegExp(`^a=rtpmap:${pt}\\s+opus\\/48000`, 'i').test(line)) {
          withInserted.push(`a=fmtp:${pt} ${mergeOpusFmtp('', bitrateBps)}`);
        }
      }
    }
    return withInserted.join(lineEnding);
  }

  return output.join(lineEnding);
}
