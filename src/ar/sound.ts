/**
 * Lightweight Web Audio synthesizer for festive chimes when AR gestures trigger.
 * Respects user mute toggle and browser autoplay policies gracefully.
 */
export class FestiveAudio {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playSparkle(notes: number[]): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.55);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.6);
    });
  }

  playPopBurst(): void {
    this.playSparkle([587.33, 880, 1174.66, 1567.98]);
  }

  playGather(): void {
    this.playSparkle([440, 554.37, 659.25]);
  }

  playScatter(): void {
    this.playSparkle([783.99, 587.33, 440, 329.63]);
  }

  playChimeForGesture(gesture: string): void {
    switch (gesture) {
      case 'OPEN_PALM_UP':
        this.playGather();
        break;
      case 'PALM_DOWN':
        this.playScatter();
        break;
      case 'THUMBS_UP':
        this.playSparkle([523.25, 659.25, 783.99]);
        break;
      case 'ROCK_HORNS':
        this.playSparkle([587.33, 739.99, 880]);
        break;
      case 'OK_SIGN':
        this.playSparkle([493.88, 659.25, 987.77]);
        break;
      case 'POINTING_UP':
        this.playSparkle([659.25, 783.99, 1046.5, 1318.51]);
        break;
      case 'VICTORY':
        this.playSparkle([587.33, 783.99, 987.77, 1174.66]);
        break;
      default:
        break;
    }
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
