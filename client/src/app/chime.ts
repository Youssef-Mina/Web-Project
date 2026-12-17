import { Injectable } from '@angular/core';

// Two short beeps made with Web Audio, so there is no sound file to load.
@Injectable({ providedIn: 'root' })
export class Chime {
  private context: AudioContext | null = null;

  /** Call from a tap: browsers block sound until then. False if sound isn't available. */
  async enable(): Promise<boolean> {
    try {
      this.context ??= new AudioContext();
      await this.context.resume();
      this.play();
      return true;
    } catch {
      return false;
    }
  }

  /** Does nothing until enable() has succeeded. */
  play(): void {
    const context = this.context;
    if (!context) return;
    context.resume().catch(() => {}); // tablets suspend audio after sleeping
    [880, 1320].forEach((frequency, i) => {
      const start = context.currentTime + i * 0.22;
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = 'square';
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.3, start);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.2);
    });
  }
}
