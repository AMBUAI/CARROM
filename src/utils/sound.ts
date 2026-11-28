import type { GameSettings } from '../../shared/carromTypes.ts';

class SoundManager {
  private ctx: AudioContext | null = null;
  private lastClackAt = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public vibrate(settings: GameSettings, pattern: number | number[]): void {
    if (!settings.vibrationEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  public playStrike(settings: GameSettings, powerRatio: number): void {
    if (!settings.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + powerRatio * 120, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.08);

    const amp = 0.14 + powerRatio * 0.18;
    gain.gain.setValueAtTime(amp, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playCollision(settings: GameSettings, type: 'piece' | 'wall', intensity: number): void {
    if (!settings.soundEnabled) return;
    const nowMs = performance.now();
    if (nowMs - this.lastClackAt < 18) return;
    this.lastClackAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const clamped = Math.max(0.08, Math.min(1, intensity));
    if (type === 'piece') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(920 + clamped * 440, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.045);
      gain.gain.setValueAtTime(0.06 + clamped * 0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340 + clamped * 140, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
      gain.gain.setValueAtTime(0.05 + clamped * 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playPocket(settings: GameSettings, isQueen: boolean, isFoul: boolean): void {
    if (settings.vibrationEnabled) {
      this.vibrate(settings, isFoul ? [30, 40, 30] : 18);
    }
    if (!settings.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (isFoul) {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.linearRampToValueAtTime(115, now + 0.22);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    } else {
      osc.type = 'sine';
      const base = isQueen ? 520 : 390;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.11);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }

  public playVictory(settings: GameSettings, won: boolean): void {
    if (settings.vibrationEnabled) {
      this.vibrate(settings, won ? [25, 45, 45] : [40, 50, 40]);
    }
    if (!settings.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const notes = won ? [523.25, 659.25, 783.99] : [349.23, 293.66, 246.94];
    notes.forEach((freq, i) => {
      const start = ctx.currentTime + i * 0.1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }
}

export const soundManager = new SoundManager();
