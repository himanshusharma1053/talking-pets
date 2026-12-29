// Runs on the audio thread: collects microphone samples into ~20ms chunks
// and posts them to the page. Audio never leaves the device; chunks go to
// the page's memory only, where they are repeated back and then dropped.

// ~20ms at whatever rate this device runs at (44.1kHz, 48kHz, ...), so
// voice detection timing and latency feel the same everywhere.
const CHUNK = Math.min(2048, Math.max(256, Math.round(sampleRate * 0.02)));

class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(CHUNK);
    this.filled = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels?.length || !channels[0]?.length) return true;

    // Microphones are normally mono, but downmix if a device offers more
    // channels rather than silently ignoring everything but the first.
    const frames = channels[0].length;
    let read = 0;
    while (read < frames) {
      const count = Math.min(CHUNK - this.filled, frames - read);
      if (channels.length === 1) {
        this.buffer.set(channels[0].subarray(read, read + count), this.filled);
      } else {
        for (let i = 0; i < count; i++) {
          let sum = 0;
          for (const channel of channels) sum += channel[read + i] ?? 0;
          this.buffer[this.filled + i] = sum / channels.length;
        }
      }
      this.filled += count;
      read += count;
      if (this.filled === CHUNK) {
        // Hand the filled buffer over and start a fresh one; transferring
        // avoids copying samples on the audio thread.
        const chunk = this.buffer;
        this.buffer = new Float32Array(CHUNK);
        this.filled = 0;
        this.port.postMessage(chunk, [chunk.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('recorder', RecorderProcessor);
