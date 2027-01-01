// Everything that touches Web Audio: microphone, demo string, reference notes.

const RING = 1 << 16;

/** What may spoil the readings of this microphone, in words for the player, or "". */
function problemWith(track) {
  const now = track.getSettings?.() ?? {};
  if ((now.sampleRate && now.sampleRate <= 16000) || /bluetooth|airpods|hands-?free|buds/i.test(track.label)) {
    return "A Bluetooth microphone cuts off much of the sound. The built-in one reads better: choose it in Settings.";
  }
  if (now.noiseSuppression === true || now.echoCancellation === true) {
    return "Your device filters the microphone for speech, which can cut off ringing notes. Play a little louder and closer.";
  }
  return "";
}

export class Engine {
  constructor() {
    this.ctx = null;
    this.source = null; // "mic" | "demo" | null
    this.ring = new Float32Array(RING);
    this.written = 0;
    this.quietUntil = 0;
    this.onEnded = () => {};
  }

  /** Quick taps may ask again while the audio is still starting: it starts once. */
  async open() {
    this.opening ??= this.build().catch((error) => {
      this.opening = null;
      throw error;
    });
    await this.opening;
    await this.ctx.resume();
  }

  async build() {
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

  get sampleRate() {
    return this.ctx.sampleRate;
  }

  /** `wanted` is asked after every wait: the player may have pressed Stop meanwhile. */
  async startMic(deviceId = "", wanted = () => true) {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No microphone access", "NotSupportedError");
    // Phone "voice" processing bends and gates sustained notes, so ask for none of it.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    try {
      if (wanted()) await this.open();
      if (!wanted()) throw new DOMException("Stopped", "AbortError");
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
    this.micProblem = problemWith(stream.getAudioTracks()[0]);
  }

  /**
   * Silent synthetic strings that go through the same analysis as the microphone.
   * `score(k)` returns the notes of the k-th pluck as [{ freq, cents }].
   */
  async startDemo(score, wanted = () => true) {
    await this.open();
    if (!wanted()) throw new DOMException("Stopped", "AbortError");
    this.stop();
    const n = 16;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) {
      imag[h] = Math.sin(h * 0.6) / h ** 1.25;
      real[h] = (0.3 * Math.cos(h * 1.9)) / h ** 1.6;
    }
    this.wave = new PeriodicWave(this.ctx, { real, imag });
    this.node = new GainNode(this.ctx, { gain: 1 });
    this.node.connect(this.input);
    this.voices = [];
    this.source = "demo";
    let k = 0;
    const next = () => this.pluck(score(k++));
    next();
    this.pluckTimer = setInterval(next, 4000);
  }

  pluck(notes) {
    const t = this.ctx.currentTime;
    this.damp(t);
    this.voices = notes.map(({ freq, cents = 0 }, i) => {
      const at = t + 0.03 + i * 0.015;
      const osc = new OscillatorNode(this.ctx, { frequency: freq, detune: cents, periodicWave: this.wave });
      const gain = new GainNode(this.ctx, { gain: 0 });
      gain.gain.setTargetAtTime(0.28 / Math.sqrt(notes.length), at, 0.004);
      gain.gain.setTargetAtTime(0.05 / Math.sqrt(notes.length), at + 0.05, 1.5);
      osc.connect(gain).connect(this.node);
      osc.start(at);
      return { osc, gain };
    });
  }

  damp(t) {
    for (const { osc, gain } of this.voices ?? []) {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, 0.006);
      osc.stop(t + 0.05);
    }
    this.voices = [];
  }

  /** Changes the single string of the tuning demo while it sounds. */
  setDemo(freq, cents) {
    if (this.source !== "demo" || this.voices.length !== 1) return;
    const { osc } = this.voices[0];
    osc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.01);
    osc.detune.setTargetAtTime(cents, this.ctx.currentTime, 0.05);
  }

  stop() {
    clearInterval(this.pluckTimer);
    if (this.voices?.length) this.damp(this.ctx.currentTime);
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node = this.stream = null;
    this.source = null;
  }

  /** Cuts hammer and room noise well below a chosen high note. */
  focus(freq) {
    if (this.input) this.input.frequency.value = freq ? Math.max(22, freq * 0.6) : 22;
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

  /** Strummed notes as a buffer. */
  render(freqs, seconds) {
    const rate = this.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = this.ctx.createBuffer(1, length, rate);
    const out = buffer.getChannelData(0);
    freqs.forEach((freq, k) => {
      const from = Math.floor(k * 0.03 * rate);
      for (let h = 1; h <= 16 && h * freq < rate / 2.2; h++) {
        const w = (2 * Math.PI * freq * h) / rate;
        // A decaying sine from its two last values: far quicker than Math.sin.
        const fade = Math.exp(-(0.7 + 0.28 * h) / rate);
        const turn = 2 * fade * Math.cos(w);
        // Small speakers cannot play deep fundamentals; the overtones carry the pitch.
        let b = 0;
        let a = (fade * Math.sin(w)) / h ** (freq < 130 ? 0.8 : 1.3);
        for (let i = from + 1; i < length; i++) {
          out[i] += a;
          const next = turn * a - fade * fade * b;
          b = a;
          a = next;
        }
      }
    });
    let peak = 1e-9;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < length; i++) {
      out[i] *= (0.6 / peak) * Math.min(1, i / (rate * 0.004)) * Math.min(1, (length - i) / (rate * 0.15));
    }
    return buffer;
  }

  /** Plays a buffer at a time of the audio clock; the one before it fades out. */
  playAt(buffer, when, gain = 1) {
    this.fadeReference(when);
    const node = new AudioBufferSourceNode(this.ctx, { buffer });
    const volume = new GainNode(this.ctx, { gain });
    node.connect(volume).connect(this.ctx.destination);
    node.start(when);
    this.sounding = [...(this.sounding ?? []), { node, volume }];
    node.addEventListener("ended", () => (this.sounding = this.sounding.filter((s) => s.node !== node)));
    return node;
  }

  fadeReference(when) {
    for (const s of this.sounding ?? []) {
      if (s.fading) continue;
      s.fading = true;
      s.volume.gain.setTargetAtTime(0, when, 0.02);
      s.node.stop(when + 0.15);
    }
  }

  /** Plays reference notes, strummed. The tuner should not listen until they end. */
  async playReference(freqs, seconds = 3) {
    await this.open();
    this.stopReference();
    const node = this.playAt(this.render(freqs, seconds), this.ctx.currentTime);
    this.quietUntil = performance.now() + seconds * 1000 + 200;
    return new Promise((done) => node.addEventListener("ended", done));
  }

  stopReference() {
    const now = this.ctx?.currentTime ?? 0;
    for (const s of this.sounding ?? []) {
      s.volume.gain.cancelScheduledValues(now);
      s.volume.gain.setTargetAtTime(0, now, 0.02);
      s.node.stop(now + 0.15);
      s.fading = true;
    }
    this.quietUntil = Math.min(this.quietUntil, performance.now() + 400);
  }
}
