// Pitch analysis. Pure functions and classes, no browser APIs, so Node can test them.
//
// Stage 1: McLeod Pitch Method (pitchy) finds the note and avoids octave errors.
// Stage 2: phase refinement. The same partials are measured in two windows a known
//          number of samples apart. How far their phase moved gives the frequency
//          far more precisely than the position of an autocorrelation peak.

import { PitchDetector } from "./vendor/pitchy.js";

export const centsBetween = (f, ref) => 1200 * Math.log2(f / ref);

/** Blackman-windowed DFT of `buf` at one frequency. Returns [re, im]. */
function partial(buf, start, length, omega) {
  const c = Math.cos(omega);
  const s = Math.sin(omega);
  const wStep = (2 * Math.PI) / length;
  const wc = Math.cos(wStep);
  const ws = Math.sin(wStep);
  let pr = 1, pi = 0; // e^{-i omega n}
  let hr = 1, hi = 0; // cos/sin of the window
  let re = 0, im = 0;
  for (let n = 0; n < length; n++) {
    const v = buf[start + n] * (0.34 - 0.5 * hr + 0.16 * hr * hr);
    re += v * pr;
    im += v * pi;
    const npr = pr * c + pi * s;
    pi = pi * c - pr * s;
    pr = npr;
    const nhr = hr * wc - hi * ws;
    hi = hi * wc + hr * ws;
    hr = nhr;
  }
  return [re, im];
}

/** Sharpen a rough estimate `f0`, using the newest samples in `buf`. */
export function refinePitch(buf, sampleRate, f0) {
  const scale = sampleRate / 48000;
  const wanted = Math.round((f0 < 70 ? 6144 : 4096) * scale);
  let sum = 0;
  let weights = 0;
  for (let h = 1; h <= 5; h++) {
    const f = f0 * h;
    if (h > 1 && f > 2600) break;
    // A shorter hop for high partials keeps the phase difference unambiguous
    // for errors up to about 3 %.
    const hop = Math.max(16, Math.min(Math.round(2048 * scale), Math.floor(sampleRate / (0.06 * f))));
    const length = Math.min(wanted, buf.length - hop);
    const start = buf.length - hop - length;
    const omega = (2 * Math.PI * f) / sampleRate;
    const [ar, ai] = partial(buf, start, length, omega);
    const [br, bi] = partial(buf, start + hop, length, omega);
    let d = Math.atan2(bi * ar - br * ai, br * ar + bi * ai) - omega * hop;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    const measured = (f + (d * sampleRate) / (2 * Math.PI * hop)) / h;
    if (Math.abs(centsBetween(measured, f0)) > 25) continue;
    // Real strings have slightly sharp overtones, so low partials count for more.
    const w = (br * br + bi * bi) / (h * h);
    sum += w * measured;
    weights += w;
  }
  return weights > 0 ? sum / weights : f0;
}

export class PitchTracker {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    const k = 2 ** Math.max(0, Math.round(Math.log2(sampleRate / 48000)));
    this.shortLength = 4096 * k;
    this.length = 8192 * k;
    this.short = PitchDetector.forFloat32Array(this.shortLength);
    this.long = PitchDetector.forFloat32Array(this.length);
    this.short.clarityThreshold = this.long.clarityThreshold = 0.9;
    this.minRms = 0.0012;
    this.minClarity = 0.88;
    this.last = null;
  }

  /**
   * As a plucked string fades, its second overtone can outlast the fundamental and
   * the reading jumps up an octave. Lines at 1/2 and 3/2 of the reading give that
   * away: a real note has nothing there. The limits come from 38 recorded notes.
   */
  isOctaveTooHigh(buf, freq, rms) {
    const level = (h) => Math.hypot(...partial(buf, 0, buf.length, (2 * Math.PI * freq * h) / this.sampleRate));
    const top = Math.max(level(1), level(2), level(3));
    const a = level(0.5) / top;
    const b = level(1.5) / top;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    if (low > 0.01 && high > 0.1) return true;
    // Weaker evidence is enough when the same note was sounding an octave lower
    // and nobody has plucked again since.
    const ringing = this.last && rms < this.last.rms * 1.3 && Math.abs(centsBetween(freq, 2 * this.last.freq)) < 40;
    return Boolean(ringing) && low > 0.006 && high > 0.03;
  }

  /**
   * @param {Float32Array} buf exactly `this.length` samples, newest last
   * @returns {{freq:number, clarity:number, rms:number}} freq is 0 when there is no note
   */
  analyse(buf, { min = 27, max = 4500 } = {}) {
    const recent = buf.subarray(this.length - this.shortLength);
    let mean = 0;
    for (const v of recent) mean += v;
    mean /= recent.length;
    let power = 0;
    for (const v of recent) power += (v - mean) ** 2;
    const rms = Math.sqrt(power / recent.length);
    const none = { freq: 0, clarity: 0, rms };
    if (rms < this.minRms) {
      this.last = null;
      return none;
    }

    let [freq, clarity] = this.short.findPitch(recent, this.sampleRate);
    // Low strings need more periods than the short window holds.
    if (freq < 75 || clarity < this.minClarity) {
      [freq, clarity] = this.long.findPitch(buf, this.sampleRate);
    }
    if (!(freq > 0) || clarity < this.minClarity) return { ...none, clarity };
    freq = refinePitch(buf, this.sampleRate, freq);
    if (freq > 50 && this.isOctaveTooHigh(buf, freq, rms)) freq = refinePitch(buf, this.sampleRate, freq / 2);
    this.last = { freq, rms };
    if (freq < min || freq > max) return { ...none, clarity };
    return { freq, clarity, rms };
  }
}

/**
 * Steadies the reading: a median removes single bad frames, then an average that
 * moves quickly for big changes (turning the peg) and slowly for small ones.
 */
export class PitchSmoother {
  constructor() {
    this.reset();
  }
  reset() {
    this.recent = [];
    this.value = null;
  }
  /** @returns {number|null} smoothed frequency, null until two frames agree */
  push(freq) {
    const x = 1200 * Math.log2(freq);
    this.recent.push(x);
    if (this.recent.length > 5) this.recent.shift();
    const n = this.recent.length;
    if (n < 2) return this.value === null ? null : 2 ** (this.value / 1200);
    const [a, b] = this.recent.slice(-2);
    if (this.value === null || Math.abs(x - this.value) > 80) {
      if (Math.abs(a - b) > 40) return this.value === null ? null : 2 ** (this.value / 1200);
      // Leaving a note that was being read takes three frames that agree.
      if (this.value !== null && (n < 3 || Math.abs(this.recent[n - 3] - b) > 40)) return 2 ** (this.value / 1200);
      this.recent = [a, b];
      this.value = (a + b) / 2;
    } else {
      const median = [...this.recent].sort((p, q) => p - q)[n >> 1];
      const d = median - this.value;
      this.value += d * (0.14 + 0.5 * Math.min(1, Math.abs(d) / 14));
    }
    return 2 ** (this.value / 1200);
  }
}
