// Runs on the audio thread: averages the mixed call to mono and posts one block every 0.1 s.
// Audio threads are not throttled in background tabs, which is where a call is usually recorded.
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class Tap extends AudioWorkletProcessor {
  private block = new Float32Array(Math.round(sampleRate / 10));
  private at = 0;

  process(inputs: Float32Array[][]): boolean {
    const channels = inputs[0];
    const frames = channels?.[0]?.length ?? 128;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (const c of channels) sum += c[i];
      this.block[this.at++] = channels.length ? sum / channels.length : 0;
      if (this.at === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(Math.round(sampleRate / 10));
        this.at = 0;
      }
    }
    return true;
  }
}

registerProcessor('deskmind-tap', Tap);
