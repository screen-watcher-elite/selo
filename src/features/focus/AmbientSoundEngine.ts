export type AmbientChannelId = 'rain' | 'brown' | 'fireplace' | 'hum';

export interface AmbientChannelMeta {
  id: AmbientChannelId;
  label: string;
  description: string;
}

export const AMBIENT_CHANNELS: AmbientChannelMeta[] = [
  {
    id: 'rain',
    label: 'Soft Rain',
    description: 'Gentle filtered rainfall & distant mist',
  },
  {
    id: 'brown',
    label: 'Brown Noise',
    description: 'Warm, deep low-frequency masking',
  },
  {
    id: 'fireplace',
    label: 'Fireplace Crackle',
    description: 'Cozy hearth warmth with soft timber pops',
  },
  {
    id: 'hum',
    label: 'Calm Hum',
    description: 'Soft harmonic fifth drone with slow breathing',
  },
];

export interface AmbientChannelSnapshot {
  enabled: boolean;
  volume: number; // 0..1
}

export interface AmbientEngineState {
  channels: Record<AmbientChannelId, AmbientChannelSnapshot>;
  masterVolume: number; // 0..1
  masterMuted: boolean;
  audioSupported: boolean;
}

interface ChannelGraph {
  gain: GainNode;
  cleanup: () => void;
}

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

/**
 * Pure Web Audio API procedural soundscape synthesizer with zero external audio assets.
 * AudioContext is lazily created and resumed only on explicit user interaction.
 */
export class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private graphs = new Map<AmbientChannelId, ChannelGraph>();
  private listeners = new Set<() => void>();
  private disposed = false;

  private state: AmbientEngineState = {
    channels: {
      rain: { enabled: false, volume: 0.55 },
      brown: { enabled: false, volume: 0.45 },
      fireplace: { enabled: false, volume: 0.5 },
      hum: { enabled: false, volume: 0.35 },
    },
    masterVolume: 0.85,
    masterMuted: false,
    audioSupported: getAudioContextClass() !== null,
  };

  getState(): AmbientEngineState {
    return {
      ...this.state,
      channels: {
        rain: { ...this.state.channels.rain },
        brown: { ...this.state.channels.brown },
        fireplace: { ...this.state.channels.fireplace },
        hum: { ...this.state.channels.hum },
      },
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private async ensureContext(): Promise<AudioContext | null> {
    if (this.disposed) return null;
    const AudioCtx = getAudioContextClass();
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.01, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.25, this.ctx.currentTime);

      const targetMaster = this.state.masterMuted ? 0 : this.state.masterVolume;
      this.masterGain.gain.setValueAtTime(targetMaster, this.ctx.currentTime);

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore if browser blocks resume outside direct gesture
      }
    }

    return this.ctx;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const output = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const output = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        output[i] = Math.max(-0.9, Math.min(0.9, lastOut * 2.8));
      }
    }
    return buffer;
  }

  private createCrackleBuffer(ctx: AudioContext, seconds = 5): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const output = buffer.getChannelData(ch);
      let idx = Math.floor(Math.random() * 1200);
      while (idx < length) {
        const amp = 0.25 + Math.random() * 0.55;
        const burstLen = 25 + Math.floor(Math.random() * 65);
        for (let j = 0; j < burstLen && idx + j < length; j++) {
          const env = Math.exp(-j / (6 + Math.random() * 10));
          output[idx + j] += (Math.random() * 2 - 1) * amp * env;
        }
        // Sparse natural spacing between ember crackles
        idx += 900 + Math.floor(Math.random() * 11000);
      }
    }
    return buffer;
  }

  private startChannelGraph(id: AmbientChannelId, ctx: AudioContext): ChannelGraph {
    const channelGain = ctx.createGain();
    const vol = this.state.channels[id].volume;
    channelGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    channelGain.gain.setTargetAtTime(vol * this.channelScale(id), ctx.currentTime, 0.08);
    if (this.masterGain) {
      channelGain.connect(this.masterGain);
    }

    if (id === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createPinkNoiseBuffer(ctx, 4);
      src.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(220, ctx.currentTime);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, ctx.currentTime);

      // Gentle breeze swell on rain filter frequency
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      lfoGain.gain.setValueAtTime(420, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);

      src.connect(hp);
      hp.connect(lp);
      lp.connect(channelGain);

      src.start();
      lfo.start();

      return {
        gain: channelGain,
        cleanup: () => {
          try {
            src.stop();
            lfo.stop();
          } catch {
            // ignore already stopped
          }
          src.disconnect();
          lfo.disconnect();
          lfoGain.disconnect();
          hp.disconnect();
          lp.disconnect();
          channelGain.disconnect();
        },
      };
    }

    if (id === 'brown') {
      const src = ctx.createBufferSource();
      src.buffer = this.createBrownNoiseBuffer(ctx, 4);
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(460, ctx.currentTime);

      src.connect(lp);
      lp.connect(channelGain);
      src.start();

      return {
        gain: channelGain,
        cleanup: () => {
          try {
            src.stop();
          } catch {
            // ignore
          }
          src.disconnect();
          lp.disconnect();
          channelGain.disconnect();
        },
      };
    }

    if (id === 'fireplace') {
      // Warm low-frequency ember rumble
      const baseSrc = ctx.createBufferSource();
      baseSrc.buffer = this.createBrownNoiseBuffer(ctx, 4);
      baseSrc.loop = true;

      const baseLp = ctx.createBiquadFilter();
      baseLp.type = 'lowpass';
      baseLp.frequency.setValueAtTime(260, ctx.currentTime);

      const baseSubGain = ctx.createGain();
      baseSubGain.gain.setValueAtTime(0.55, ctx.currentTime);

      // Sparse crisp timber crackles
      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = this.createCrackleBuffer(ctx, 5);
      crackleSrc.loop = true;

      const crackleBp = ctx.createBiquadFilter();
      crackleBp.type = 'bandpass';
      crackleBp.frequency.setValueAtTime(1750, ctx.currentTime);
      crackleBp.Q.setValueAtTime(1.2, ctx.currentTime);

      const crackleSubGain = ctx.createGain();
      crackleSubGain.gain.setValueAtTime(0.65, ctx.currentTime);

      baseSrc.connect(baseLp);
      baseLp.connect(baseSubGain);
      baseSubGain.connect(channelGain);

      crackleSrc.connect(crackleBp);
      crackleBp.connect(crackleSubGain);
      crackleSubGain.connect(channelGain);

      baseSrc.start();
      crackleSrc.start();

      return {
        gain: channelGain,
        cleanup: () => {
          try {
            baseSrc.stop();
            crackleSrc.stop();
          } catch {
            // ignore
          }
          baseSrc.disconnect();
          baseLp.disconnect();
          baseSubGain.disconnect();
          crackleSrc.disconnect();
          crackleBp.disconnect();
          crackleSubGain.disconnect();
          channelGain.disconnect();
        },
      };
    }

    // 'hum': soft harmonic A2 + E3 + A3 pad with slow LFO filter breathing
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc3.type = 'triangle';
    osc1.frequency.setValueAtTime(110, ctx.currentTime);
    osc2.frequency.setValueAtTime(164.81, ctx.currentTime);
    osc3.frequency.setValueAtTime(220.4, ctx.currentTime);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const g3 = ctx.createGain();
    g1.gain.setValueAtTime(0.55, ctx.currentTime);
    g2.gain.setValueAtTime(0.32, ctx.currentTime);
    g3.gain.setValueAtTime(0.12, ctx.currentTime);

    const warmFilter = ctx.createBiquadFilter();
    warmFilter.type = 'lowpass';
    warmFilter.frequency.setValueAtTime(340, ctx.currentTime);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.07, ctx.currentTime);
    lfoGain.gain.setValueAtTime(85, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(warmFilter.frequency);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(warmFilter);
    g2.connect(warmFilter);
    g3.connect(warmFilter);
    warmFilter.connect(channelGain);

    osc1.start();
    osc2.start();
    osc3.start();
    lfo.start();

    return {
      gain: channelGain,
      cleanup: () => {
        try {
          osc1.stop();
          osc2.stop();
          osc3.stop();
          lfo.stop();
        } catch {
          // ignore
        }
        osc1.disconnect();
        osc2.disconnect();
        osc3.disconnect();
        lfo.disconnect();
        lfoGain.disconnect();
        g1.disconnect();
        g2.disconnect();
        g3.disconnect();
        warmFilter.disconnect();
        channelGain.disconnect();
      },
    };
  }

  private channelScale(id: AmbientChannelId): number {
    switch (id) {
      case 'rain':
        return 0.75;
      case 'brown':
        return 0.55;
      case 'fireplace':
        return 0.7;
      case 'hum':
        return 0.24;
    }
  }

  async setChannelEnabled(id: AmbientChannelId, enabled: boolean): Promise<void> {
    if (this.disposed) return;

    this.state.channels[id].enabled = enabled;
    this.emit();

    if (enabled) {
      const ctx = await this.ensureContext();
      if (!ctx || this.disposed) return;
      if (!this.state.channels[id].enabled) return;

      if (!this.graphs.has(id)) {
        const graph = this.startChannelGraph(id, ctx);
        this.graphs.set(id, graph);
      }
    } else {
      const existing = this.graphs.get(id);
      if (existing && this.ctx) {
        const ctx = this.ctx;
        existing.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
        this.graphs.delete(id);
        setTimeout(() => {
          existing.cleanup();
        }, 160);
      } else if (existing) {
        this.graphs.delete(id);
        existing.cleanup();
      }
    }
  }

  async toggleChannel(id: AmbientChannelId): Promise<void> {
    await this.setChannelEnabled(id, !this.state.channels[id].enabled);
  }

  setChannelVolume(id: AmbientChannelId, volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.state.channels[id].volume = clamped;
    const graph = this.graphs.get(id);
    if (graph && this.ctx) {
      graph.gain.gain.setTargetAtTime(
        clamped * this.channelScale(id),
        this.ctx.currentTime,
        0.04,
      );
    }
    this.emit();
  }

  setMasterMuted(muted: boolean): void {
    this.state.masterMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.state.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
    this.emit();
  }

  setMasterVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.state.masterVolume = clamped;
    if (this.masterGain && this.ctx && !this.state.masterMuted) {
      this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.04);
    }
    this.emit();
  }

  stopAll(): void {
    (Object.keys(this.state.channels) as AmbientChannelId[]).forEach((id) => {
      this.state.channels[id].enabled = false;
    });
    for (const [, graph] of this.graphs) {
      graph.cleanup();
    }
    this.graphs.clear();
    this.emit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopAll();
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    if (this.compressor) {
      this.compressor.disconnect();
      this.compressor = null;
    }
    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      if (closing.state !== 'closed') {
        void closing.close().catch(() => {});
      }
    }
    this.listeners.clear();
  }
}
