// Pitch analysis. Pure functions and classes, no browser APIs, so Node can test them.
//
// Stage 1: the spectrum is cleaned of the room's own sound and of hiss, and its
//          autocorrelation gives the note. The McLeod Pitch Method (pitchy) steps in
//          for notes too short for that.
// Stage 2: phase refinement. The same partials are measured in two windows a known
//          number of samples apart. How far their phase moved gives the frequency
//          far more precisely than the position of an autocorrelation peak.

import { PitchDetector } from "./vendor/pitchy.js";
import FFT from "./vendor/fft.js";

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

/**
 * Sharpen a rough estimate `f0`, using the newest samples in `buf`.
 * `trust(f)` says how far a line stands above the noise, as a power ratio.
 */
export function refinePitch(buf, sampleRate, f0, trust = null) {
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
    let w = (br * br + bi * bi) / (h * h);
    if (trust) {
      const r = trust(f);
      if (r < 6) continue; // buried: its phase says nothing
      w *= Math.min(1, r / 60);
    }
    sum += w * measured;
    weights += w;
  }
  if (weights > 0) return sum / weights;
  return trust ? refinePitch(buf, sampleRate, f0) : f0;
}

/**
 * Finds the note in a noisy room. It learns what the room sounds like while nobody
 * plays, takes that away from the spectrum together with the even hiss between the
 * lines, and looks for a repeating pattern in what is left.
 */
class Listener {
  constructor(sampleRate, length) {
    this.sampleRate = sampleRate;
    this.length = length;
    this.size = length * 2; // room for the autocorrelation not to wrap around
    this.width = sampleRate / this.size;
    this.fft = new FFT(this.size);
    this.input = new Float64Array(this.size);
    this.output = this.fft.createComplexArray();
    this.top = Math.min(this.size / 2 - 1, Math.round(6000 / this.width));
    this.power = new Float64Array(this.top + 1);
    this.noise = new Float64Array(this.top + 1);
    this.hiss = new Float64Array(this.top + 1);
    this.window = Float64Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
    // How much the window alone weakens the autocorrelation at each lag.
    this.maxLag = Math.min(length >> 1, Math.ceil(sampleRate / 23));
    this.fade = Float64Array.from({ length: this.maxLag + 2 }, (_, lag) => {
      const x = lag / length;
      return ((1 - x) * (2 / 3 + Math.cos(2 * Math.PI * x) / 3) + Math.sin(2 * Math.PI * x) / (2 * Math.PI));
    });
    this.room = null; // power spectrum of the room
    this.roomLevel = Infinity;
    this.heard = 0; // moments of room; a few could be the start of a note
    this.above = false; // something has been clearly louder than the room
  }

  transform() {
    this.fft.realTransform(this.output, this.input);
  }

  /** The quietest moments so far are the room, unless a note is still ringing in them. */
  learn(rms) {
    if (rms > this.roomLevel * 1.25) {
      this.roomLevel *= 1.0004; // forget slowly: about 1.5 dB in ten seconds
      return;
    }
    this.heard++;
    this.room ??= Float64Array.from(this.power);
    for (let i = 0; i <= this.top; i++) this.room[i] += 0.12 * (this.power[i] - this.room[i]);
    this.roomLevel = Math.min(this.roomLevel, rms) * 0.9 + rms * 0.1;
  }

  /** How loud the sound is compared with the room. */
  ratio(rms) {
    return rms / (this.heard >= 8 ? this.roomLevel : 0.0008);
  }

  /** @returns {{freq: number, clarity: number, quiet: boolean}} */
  find(buf, rms) {
    const n = this.length;
    this.input.fill(0);
    for (let i = 0; i < n; i++) this.input[i] = buf[i] * this.window[i];
    this.transform();
    for (let i = 0; i <= this.top; i++) this.power[i] = this.output[2 * i] ** 2 + this.output[2 * i + 1] ** 2;
    const ratio = this.ratio(rms);
    if (this.heard >= 8 && ratio > 2) this.above = true;
    const useRoom = ratio > 1.3 && this.above;
    this.useRoom = useRoom;
    // After a note has faded into the room, what is left is the room, not a note.
    if (this.above && !useRoom) {
      this.learn(rms);
      return { freq: 0, clarity: 0, quiet: true };
    }
    const found = this.repeating(useRoom);
    // Before anyone has played, a steady tone exactly at mains frequency is hum.
    const { freq } = found;
    const hum = !this.above && freq > 0 && freq < 200 && [50, 60].some((m) => Math.abs(freq - m * Math.round(freq / m)) < 0.4);
    if (hum || found.clarity < 0.8) this.learn(rms);
    return { ...found, quiet: hum };
  }

  /** The repeating pattern in the spectrum just measured. */
  repeating(useRoom) {
    // Hiss: a low percentile of each stretch of the spectrum lies between the lines.
    const step = 48;
    const floors = [];
    for (let at = 0; at <= this.top + step; at += step) {
      const part = this.power.slice(Math.max(1, at - step), Math.min(this.top + 1, at + step)).sort();
      floors.push(part.length ? part[Math.floor(part.length * 0.3)] / 0.36 : floors.at(-1) ?? 0);
    }
    this.input.fill(0);
    for (let i = 1; i <= this.top; i++) {
      const k = Math.floor(i / step);
      const t = i / step - k;
      const hiss = floors[k] * (1 - t) + floors[k + 1] * t;
      this.hiss[i] = hiss;
      this.noise[i] = Math.max(hiss, useRoom ? this.room[i] : 0);
      const clean = this.power[i] - Math.max(3 * hiss, useRoom ? 2 * this.room[i] : 0);
      if (clean > 0) this.input[i] = this.input[this.size - i] = clean;
    }
    this.transform();
    const r0 = this.output[0];
    if (!(r0 > 0)) return { freq: 0, clarity: 0 };
    const r = (lag) => this.output[2 * lag] / (r0 * this.fade[lag]);

    // The first peak nearly as high as the highest one is one period (McLeod's rule).
    const peaks = [];
    let lag = 1;
    while (lag < this.maxLag && r(lag) > 0) lag++;
    let best = 0;
    for (; lag < this.maxLag; lag++) {
      const v = r(lag);
      if (v > 0 && (!best || v > r(best))) best = lag;
      if (v <= 0 && best) {
        peaks.push(best);
        best = 0;
      }
    }
    if (best && best < this.maxLag - 1) peaks.push(best);
    if (!peaks.length) return { freq: 0, clarity: 0 };
    const highest = Math.max(...peaks.map(r));
    const p = peaks.find((q) => r(q) >= 0.9 * highest);
    const [a, b, c] = [r(p - 1), r(p), r(p + 1)];
    const at = p + (a - c) / (2 * (a - 2 * b + c) || 1);
    const freq = this.sampleRate / at;
    return { freq, clarity: Math.min(1, b) };
  }

  /** Power of the line near `f` compared with the noise around it. */
  trust(f) {
    const i = Math.round(f / this.width);
    if (i < 2 || i >= this.top) return 0;
    const near = (list) => Math.max(list[i - 1], list[i], list[i + 1]);
    let noise = near(this.noise);
    if (this.useRoom) {
      // The phase is measured with a wide window, so a line of hum 35 Hz away still
      // disturbs it, and far more than hiss of the same height.
      const reach = Math.ceil(35 / this.width);
      for (let k = Math.max(1, i - reach); k <= Math.min(this.top, i + reach); k++) {
        if (this.room[k] > 12 * this.hiss[k]) noise = Math.max(noise, 12 * this.room[k]);
      }
    }
    return near(this.power) / (noise + 1e-30);
  }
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
    this.minRms = 0.00025; // the room, learned as we go, is the real limit
    this.minClarity = 0.88;
    this.listener = new Listener(sampleRate, this.length);
    this.quality = 0; // loudness compared with the room
    this.last = null;
  }

  /**
   * As a plucked string fades, its second overtone can outlast the fundamental and
   * the reading jumps up an octave. Lines at 1/2 and 3/2 of the reading give that
   * away: a real note has nothing there. The limits come from 38 recorded notes.
   */
  isOctaveTooHigh(buf, freq, rms) {
    const level = (h) => {
      // Noise between the lines is not a line.
      if (h % 1 && this.listener.trust(freq * h) < 12) return 0;
      return Math.hypot(...partial(buf, 0, buf.length, (2 * Math.PI * freq * h) / this.sampleRate));
    };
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
   * A string that fades does not change its note. When only an overtone is left
   * above the noise, or a deeper rumble wins, go back to the note that was ringing.
   * `last` is cleared when a string is struck, so a new note is never held back.
   */
  keepNote(buf, freq, rms, trust) {
    const { last } = this;
    const steady = last && Math.abs(centsBetween(freq, last.freq)) < 60;
    if (last && !steady && last.count >= 6 && rms < last.peak * 0.5) {
      const related = [2, 3, 4, 3 / 2, 1 / 2, 1 / 3, 1 / 4].find((k) => Math.abs(centsBetween(freq, k * last.freq)) < 45);
      if (related) {
        last.rms = rms;
        last.freq = refinePitch(buf, this.sampleRate, last.freq, trust);
        return last.freq;
      }
    }
    this.last = { freq, rms, count: steady ? last.count + 1 : 1, peak: Math.max(rms, steady ? last.peak : 0) };
    return freq;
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

    const found = this.listener.find(buf, rms);
    this.quality = this.listener.ratio(rms);
    if (found.quiet) return none;
    let { freq, clarity } = found;
    if (clarity < this.minClarity) {
      [freq, clarity] = this.short.findPitch(recent, this.sampleRate);
    }
    if (!(freq > 0) || clarity < this.minClarity) return { ...none, clarity };
    const trust = (f) => this.listener.trust(f);
    freq = refinePitch(buf, this.sampleRate, freq, trust);
    if (freq > 50 && this.isOctaveTooHigh(buf, freq, rms)) freq = refinePitch(buf, this.sampleRate, freq / 2, trust);
    freq = this.keepNote(buf, freq, rms, trust);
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
