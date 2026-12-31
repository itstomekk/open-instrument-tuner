// Everything that touches Web Audio: microphone, demo string, reference notes.

const RING = 1 << 16;

export class Engine {
  constructor() {
    this.ctx = null;
    this.source = null; // "mic" | "demo" | null
    this.ring = new Float32Array(RING);
    this.written = 0;
    this.quietUntil = 0;
    this.onEnded = () => {};
  }

  async open() {
    if (!this.ctx) {
      const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
      await ctx.audioWorklet.addModule(new URL("./worklet.js", import.meta.url));
      this.ctx = ctx;
      this.tap = new AudioWorkletNode(ctx, "tap", { channelCount: 1, channelCountMode: "explicit" });
      this.tap.port.onmessage = ({ data }) => {
        for (let i = 0; i < data.length; i++) this.ring[(this.written + i) & (RING - 1)] = data[i];
        this.written += data.length;
      };
      this.tap.connect(ctx.destination); // silent, keeps the node running
      this.input = new BiquadFilterNode(ctx, { type: "highpass", frequency: 22, Q: 0.7 });
      this.analyser = new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.75, minDecibels: -110, maxDecibels: -20 });
      this.input.connect(this.tap);
      this.input.connect(this.analyser);
    }
    await this.ctx.resume();
  }

  get sampleRate() {
    return this.ctx.sampleRate;
  }

  async startMic(deviceId = "") {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No microphone access", "NotSupportedError");
    // Phone "voice" processing bends and gates sustained notes, so ask for none of it.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    try {
      await this.open();
    } catch (error) {
      stream.getTracks().forEach((t) => t.stop());
      throw error;
    }
    this.stop();
    this.stream = stream;
    this.node = this.ctx.createMediaStreamSource(stream);
    this.node.connect(this.input);
    stream.getAudioTracks()[0].addEventListener("ended", () => {
      if (this.stream === stream) this.onEnded();
    });
    this.source = "mic";
  }

  /** A silent synthetic string that goes through the same analysis as the microphone. */
  async startDemo(freq, cents) {
    await this.open();
    this.stop();
    const n = 16;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) {
      imag[h] = Math.sin(h * 0.6) / h ** 1.25;
      real[h] = (0.3 * Math.cos(h * 1.9)) / h ** 1.6;
    }
    this.osc = new OscillatorNode(this.ctx, { frequency: freq, detune: cents, periodicWave: new PeriodicWave(this.ctx, { real, imag }) });
    this.node = new GainNode(this.ctx, { gain: 0 });
    this.osc.connect(this.node).connect(this.input);
    this.osc.start();
    this.source = "demo";
    this.pluck();
    this.pluckTimer = setInterval(() => this.pluck(), 4000);
  }

  pluck() {
    const g = this.node.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.28, t, 0.004);
    g.setTargetAtTime(0.05, t + 0.05, 1.5);
  }

  setDemo(freq, cents) {
    if (this.source !== "demo") return;
    this.osc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.01);
    this.osc.detune.setTargetAtTime(cents, this.ctx.currentTime, 0.05);
  }

  stop() {
    clearInterval(this.pluckTimer);
    this.node?.disconnect();
    this.osc?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node = this.osc = this.stream = null;
    this.source = null;
  }

  /** Copies the newest samples into `out`. False when not enough has arrived. */
  latest(out) {
    if (this.written < out.length) return false;
    const from = this.written - out.length;
    for (let i = 0; i < out.length; i++) out[i] = this.ring[(from + i) & (RING - 1)];
    return true;
  }

  /** Sample at an absolute, fractional position. */
  sampleAt(position) {
    const i = Math.floor(position);
    const f = position - i;
    return this.ring[i & (RING - 1)] * (1 - f) + this.ring[(i + 1) & (RING - 1)] * f;
  }

  /** Plays a plucked reference note. The tuner should not listen until it ends. */
  async playReference(freq, seconds = 3) {
    await this.open();
    this.stopReference();
    const rate = this.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = this.ctx.createBuffer(1, length, rate);
    const out = buffer.getChannelData(0);
    let peak = 0;
    for (let h = 1; h <= 16 && h * freq < rate / 2.2; h++) {
      const w = (2 * Math.PI * freq * h) / rate;
      const decay = (0.7 + 0.28 * h) / rate;
      // Small speakers cannot play deep fundamentals; the overtones carry the pitch.
      const a = 1 / h ** (freq < 130 ? 0.8 : 1.3);
      for (let i = 0; i < length; i++) out[i] += a * Math.exp(-i * decay) * Math.sin(w * i);
    }
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < length; i++) {
      out[i] *= (0.6 / peak) * Math.min(1, i / (rate * 0.004)) * Math.min(1, (length - i) / (rate * 0.15));
    }
    const node = new AudioBufferSourceNode(this.ctx, { buffer });
    node.connect(this.ctx.destination);
    node.start();
    this.reference = node;
    this.quietUntil = performance.now() + seconds * 1000 + 200;
    return new Promise((done) => (node.onended = done));
  }

  stopReference() {
    this.reference?.stop();
    this.reference = null;
    this.quietUntil = Math.min(this.quietUntil, performance.now() + 250);
  }
}
