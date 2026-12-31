// Hands raw samples to the page in blocks of 512. Runs on the audio thread, so no
// sample is skipped and the string picture can be locked to an exact clock.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(512);
    this.fill = 0;
  }
  process(inputs) {
    const channel = inputs[0][0];
    for (let i = 0; i < 128; i++) {
      this.block[this.fill++] = channel ? channel[i] : 0;
      if (this.fill === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(512);
        this.fill = 0;
      }
    }
    return true;
  }
}
registerProcessor("tap", Tap);
