import { EQ_BANDS, type EqualizerSettings } from './audioSettings';

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export class MicAudioPipeline {
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private highPass: BiquadFilterNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private preamp: GainNode | null = null;
  private gateGain: GainNode | null = null;
  private gateAnalyser: AnalyserNode | null = null;
  private gateTimer: number | undefined;
  private gateThresholdDb = -50;
  private gateEnabled = false;
  private compressor: DynamicsCompressorNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private rawStream: MediaStream | null = null;

  async configure(rawStream: MediaStream, eq: EqualizerSettings): Promise<MediaStreamTrack> {
    const rawTrack = rawStream.getAudioTracks()[0];
    if (!rawTrack) {
      throw new Error('Микрофон не предоставил аудиопоток.');
    }

    const needsGraph = eq.enabled || Boolean(eq.highPassFilter) || Boolean(eq.noiseGateEnabled);
    if (!needsGraph) {
      this.dispose();
      return rawTrack;
    }

    const canReuseGraph =
      this.context &&
      this.context.state !== 'closed' &&
      this.rawStream === rawStream &&
      this.destination &&
      this.filters.length === EQ_BANDS.length;

    if (canReuseGraph && this.destination) {
      this.updateParameters(eq);
      if (this.context?.state === 'suspended') {
        await this.context.resume().catch(() => undefined);
      }
      return this.destination.stream.getAudioTracks()[0] ?? rawTrack;
    }

    this.dispose();
    this.rawStream = rawStream;

    const context = new AudioContext({ latencyHint: 'interactive' });
    this.context = context;
    if (context.state === 'suspended') {
      await context.resume().catch(() => undefined);
    }

    const source = context.createMediaStreamSource(rawStream);
    this.source = source;

    let currentNode: AudioNode = source;

    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = eq.highPassFilter ? 85 : 10;
    highPass.Q.value = 0.7;
    currentNode.connect(highPass);
    currentNode = highPass;
    this.highPass = highPass;

    this.filters = EQ_BANDS.map((meta, index) => {
      const filter = context.createBiquadFilter();
      filter.type = meta.type;
      filter.frequency.value = meta.frequency;
      filter.Q.value = 1.0;
      filter.gain.value = eq.enabled ? (eq.bands[index] ?? 0) : 0;
      currentNode.connect(filter);
      currentNode = filter;
      return filter;
    });

    const preamp = context.createGain();
    preamp.gain.value = eq.enabled ? dbToGain(eq.preampDb) : 1;
    currentNode.connect(preamp);
    this.preamp = preamp;

    const gateAnalyser = context.createAnalyser();
    gateAnalyser.fftSize = 256;
    preamp.connect(gateAnalyser);
    this.gateAnalyser = gateAnalyser;

    const gateGain = context.createGain();
    gateGain.gain.value = 1;
    preamp.connect(gateGain);
    this.gateGain = gateGain;

    this.gateEnabled = Boolean(eq.noiseGateEnabled);
    this.gateThresholdDb = eq.noiseGateThresholdDb ?? -50;
    this.startGateLoop();

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -3;
    compressor.knee.value = 6;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;
    gateGain.connect(compressor);
    this.compressor = compressor;

    const destination = context.createMediaStreamDestination();
    compressor.connect(destination);
    this.destination = destination;

    const processedTrack = destination.stream.getAudioTracks()[0];
    if (!processedTrack) {
      this.dispose();
      return rawTrack;
    }
    processedTrack.enabled = rawTrack.enabled;
    processedTrack.contentHint = 'speech';
    return processedTrack;
  }

  private startGateLoop(): void {
    window.clearInterval(this.gateTimer);
    const data = new Uint8Array(128);
    this.gateTimer = window.setInterval(() => {
      if (!this.context || !this.gateAnalyser || !this.gateGain || this.context.state === 'closed') {
        return;
      }
      const now = this.context.currentTime;
      if (!this.gateEnabled) {
        this.gateGain.gain.setTargetAtTime(1, now, 0.02);
        return;
      }
      this.gateAnalyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i += 1) {
        const norm = (data[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
      const target = db >= this.gateThresholdDb ? 1 : 0.04;
      this.gateGain.gain.setTargetAtTime(target, now, db >= this.gateThresholdDb ? 0.008 : 0.09);
    }, 30);
  }

  updateParameters(eq: EqualizerSettings): void {
    if (!this.context || this.context.state === 'closed') return;
    const now = this.context.currentTime;
    if (this.highPass) {
      this.highPass.frequency.setTargetAtTime(eq.highPassFilter ? 85 : 10, now, 0.015);
    }
    this.filters.forEach((filter, index) => {
      filter.gain.setTargetAtTime(eq.enabled ? (eq.bands[index] ?? 0) : 0, now, 0.015);
    });
    if (this.preamp) {
      this.preamp.gain.setTargetAtTime(eq.enabled ? dbToGain(eq.preampDb) : 1, now, 0.015);
    }
    this.gateEnabled = Boolean(eq.noiseGateEnabled);
    this.gateThresholdDb = eq.noiseGateThresholdDb ?? -50;
  }

  dispose(): void {
    window.clearInterval(this.gateTimer);
    this.gateTimer = undefined;
    try {
      this.source?.disconnect();
      this.highPass?.disconnect();
      this.gateAnalyser?.disconnect();
      this.gateGain?.disconnect();
    } catch {
      // Ignore disconnect errors during teardown
    }
    for (const filter of this.filters) {
      try {
        filter.disconnect();
      } catch {}
    }
    try {
      this.preamp?.disconnect();
      this.compressor?.disconnect();
      this.destination?.disconnect();
      this.destination?.stream.getTracks().forEach((track) => track.stop());
    } catch {}

    const ctx = this.context;
    this.context = null;
    this.source = null;
    this.highPass = null;
    this.gateAnalyser = null;
    this.gateGain = null;
    this.filters = [];
    this.preamp = null;
    this.compressor = null;
    this.destination = null;
    this.rawStream = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }
}
