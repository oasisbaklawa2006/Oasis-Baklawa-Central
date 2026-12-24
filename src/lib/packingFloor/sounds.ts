import type { FloorSound } from "./packingFloor";

/** [frequency in Hz, start in s, length in s]. Generated tones, so the buzzer needs no audio files. */
const TONES: Record<FloorSound, [number, number, number][]> = {
  alarm: [[880, 0, 0.22], [660, 0.25, 0.22], [880, 0.5, 0.22], [660, 0.75, 0.22], [880, 1, 0.22], [660, 1.25, 0.3]],
  ready: [[660, 0, 0.16], [880, 0.18, 0.16], [1175, 0.36, 0.4]],
  order: [[784, 0, 0.18], [784, 0.26, 0.18], [1047, 0.52, 0.35]],
  cancelled: [[440, 0, 0.3], [330, 0.34, 0.5]],
};

export class FloorBuzzer {
  private context: AudioContext | null = null;

  /** Browsers allow sound only after a tap; the Android TV app allows it at once. */
  async enable(): Promise<boolean> {
    try {
      this.context ??= new AudioContext();
      if (this.context.state !== "running") {
        // resume() can stay pending for ever when the browser is waiting for a tap.
        await Promise.race([this.context.resume(), new Promise((done) => setTimeout(done, 400))]);
      }
      return this.context.state === "running";
    } catch {
      return false;
    }
  }

  play(sound: FloorSound) {
    const context = this.context;
    if (!context || context.state !== "running") return;
    for (const [frequency, start, length] of TONES[sound]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = context.currentTime + start;
      oscillator.type = sound === "alarm" ? "square" : "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + length + 0.05);
    }
  }

  close() {
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }
}
