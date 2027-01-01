import test from "node:test";
import assert from "node:assert/strict";
import { PitchTracker, PitchSmoother, centsBetween } from "../docs/js/dsp.js";
import { Spectrum, ChordListener, scoreChords, checkStrum, fingerings, CHORD_TYPES, variations, BROWSE_TYPES, CHORD_TYPES as TYPES } from "../docs/js/chords.js";
import { chordsIn, PROGRESSIONS } from "../docs/js/book.js";
import { INSTRUMENTS, parseNote, parseTuning, formatTuning, noteName, midiToFreq, findTarget, listeningRange, retuning } from "../docs/js/music.js";

// Repeatable noise.
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  };
}

/** A plucked string: decaying overtones, optional stiffness, noise and weak fundamental. */
function pluck(f0, sampleRate, length, { stiffness = 0, noise = 0, fundamental = 1, level = 0.2 } = {}) {
  const out = new Float32Array(length);
  const rnd = random(7);
  for (let h = 1; h <= 14; h++) {
    const f = f0 * h * Math.sqrt((1 + stiffness * h * h) / (1 + stiffness));
    if (f > sampleRate / 2.2) break;
    const a = (h === 1 ? fundamental : 1) / h;
    for (let n = 0; n < length; n++) {
      out[n] += level * a * Math.exp((-n / sampleRate) * (0.8 + 0.5 * h)) * Math.sin((2 * Math.PI * f * n) / sampleRate + h * 1.3);
    }
  }
  for (let n = 0; n < length; n++) out[n] += noise * level * rnd();
  return out;
}

const read = (f, sampleRate, options) => {
  const t = new PitchTracker(sampleRate);
  return t.analyse(pluck(f, sampleRate, t.length, options));
};

for (const sampleRate of [44100, 48000, 96000]) {
  test(`every semitone B0 to C8 reads within 0.5 cents at ${sampleRate} Hz`, () => {
    let worst = 0;
    for (let midi = 23; midi <= 108; midi++) {
      for (const off of [-31, 0, 17]) {
        const f = midiToFreq(midi + off / 100);
        const r = read(f, sampleRate);
        const err = r.freq ? Math.abs(centsBetween(r.freq, f)) : Infinity;
        assert.ok(err < 0.5, `midi ${midi} ${off}: ${f.toFixed(2)} read as ${r.freq.toFixed(2)}`);
        worst = Math.max(worst, err);
      }
    }
    console.log(`  worst error ${worst.toFixed(3)} cents`);
  });
}

test("noise, stiff strings and a missing fundamental keep the right octave and 2 cents", () => {
  for (const inst of INSTRUMENTS.filter((i) => i.id !== "piano")) {
    for (const tuning of inst.tunings) {
      for (const midi of tuning.notes ?? []) {
        const f = midiToFreq(midi + 0.12);
        for (const o of [{ noise: 0.15 }, { stiffness: 0.00008 }, { fundamental: 0.05 }]) {
          const r = read(f, 48000, o);
          assert.ok(r.freq && Math.abs(centsBetween(r.freq, f)) < 2, `${inst.id} ${midi} ${JSON.stringify(o)}: ${f} read as ${r.freq}`);
        }
      }
    }
  }
});

test("silence and plain noise give no note", () => {
  const t = new PitchTracker(48000);
  assert.equal(t.analyse(new Float32Array(t.length)).freq, 0);
  const rnd = random(3);
  let hits = 0;
  for (let i = 0; i < 50; i++) hits += t.analyse(Float32Array.from({ length: t.length }, () => 0.2 * rnd())).freq > 0;
  assert.equal(hits, 0);
});

test("the smoother ignores one bad frame and follows a new note", () => {
  const s = new PitchSmoother();
  for (let i = 0; i < 10; i++) s.push(110);
  assert.ok(Math.abs(centsBetween(s.push(220), 110)) < 1);
  for (let i = 0; i < 6; i++) s.push(110);
  s.push(146.83);
  assert.ok(Math.abs(centsBetween(s.push(146.83), 110)) < 1);
  assert.ok(Math.abs(centsBetween(s.push(146.83), 146.83)) < 1);
});

test("notes and tunings parse", () => {
  assert.equal(parseNote("A4"), 69);
  assert.equal(parseNote("eb2"), 39);
  assert.equal(parseNote("F#4"), 66);
  assert.equal(parseNote("H2"), 47);
  assert.equal(parseNote("X2"), null);
  assert.equal(parseTuning("D2 nope"), null);
  assert.deepEqual(parseTuning("G4, C4 E4  A4"), [67, 60, 64, 69]);
  assert.deepEqual(noteName(59, { style: "german" }), { name: "H", octave: 3 });
  for (const i of INSTRUMENTS) for (const t of i.tunings) if (i.id !== "chromatic") assert.ok(t.notes, `${i.id} ${t.id}`);
});

test("targets: nearest string, locked string, harmonics, chromatic", () => {
  const guitar = INSTRUMENTS[0].tunings[0].notes;
  assert.equal(findTarget(108, guitar, 440).index, 1);
  assert.equal(findTarget(108, guitar, 440, 0).index, 0);
  const harmonic = findTarget(220.5, guitar, 440, 1);
  assert.ok(Math.abs(harmonic.freq - 110.25) < 1e-9);
  assert.equal(findTarget(441, null, 440).midi, 69);
  const { min, max } = listeningRange(guitar, 440);
  assert.ok(min > 50 && min < 60 && max > 659);
});

test("typed notes follow the chosen note names", () => {
  assert.equal(parseNote("B2", "german"), 46);
  assert.equal(parseNote("H2", "german"), 47);
  assert.equal(parseNote("B2"), 47);
  assert.equal(parseNote("Fis3", "german"), 54);
  assert.equal(parseNote("La4", "solfege"), 69);
  assert.equal(parseNote("Cb4"), 59);
  const all = Array.from({ length: 60 }, (_, i) => 30 + i);
  for (const style of ["english", "german", "solfege"]) {
    for (const n of all) assert.deepEqual(parseTuning(formatTuning([n], style), style), [n], `${style} ${n}`);
  }
});

test("a string between two others is not guessed", () => {
  const guitar = INSTRUMENTS[0].tunings[0].notes;
  assert.deepEqual(findTarget(midiToFreq(42), guitar, 440).either, [0, 1]); // A2 slack at F sharp
  assert.equal(findTarget(midiToFreq(42), guitar, 440, 1).either, undefined);
  assert.equal(findTarget(midiToFreq(37), guitar, 440).either, undefined); // below the lowest: no doubt
  assert.equal(findTarget(midiToFreq(44.5), guitar, 440).either, undefined);
  assert.ok(listeningRange(guitar, 440, 5).max > 3 * midiToFreq(64));
});

const strum = (notes, cents = []) => {
  const out = new Float32Array(60000);
  notes.forEach((m, i) => {
    const one = pluck(midiToFreq(m + (cents[i] ?? 0) / 100), 48000, 60000, { stiffness: 0.00003, noise: 0.01, level: 0.05 });
    const from = i * 700;
    for (let n = from; n < out.length; n++) out[n] += one[n - from];
  });
  return out;
};
const nameOf = (samples) => {
  const spectrum = new Spectrum(48000, 16384);
  const listener = new ChordListener();
  let answer = null;
  for (let at = 4500; at + spectrum.size <= samples.length; at += 2900) answer = listener.push(scoreChords(spectrum.measure(samples.subarray(at)))) ?? answer;
  return typeof answer === "object" && answer ? `${answer.root}${answer.type}` : answer;
};

test("generated guitar chords are named", () => {
  const guitar = INSTRUMENTS[0].tunings[0].notes;
  let right = 0, n = 0;
  const missed = [];
  for (const root of [0, 2, 4, 7, 9]) {
    for (const type of ["", "m", "7", "m7", "maj7"]) {
      const { frets } = fingerings(guitar, root, type)[0];
      const got = nameOf(strum(frets.map((f, i) => (f === null ? null : guitar[i] + f)).filter((m) => m !== null)));
      n++;
      if (got === `${root}${type}`) right++;
      else missed.push(`${root}${type}>${got}`);
    }
  }
  console.log(`  ${right} of ${n}. ${missed.join(" ")}`);
  assert.ok(right / n >= 0.9);
});

test("a single note is not called a chord", () => {
  for (let m = 40; m <= 76; m += 3) assert.ok(["one", "unsure", null].includes(nameOf(strum([m]))), `${m} ${nameOf(strum([m]))}`);
});

test("one strum shows which strings are off", () => {
  const guitar = INSTRUMENTS[0].tunings[0].notes;
  const spectrum = new Spectrum(48000, 32768);
  const off = [0, -16, 2, 13, 0, -20];
  const { one, strings } = checkStrum(spectrum.measure(strum(guitar, off).subarray(6000)), guitar);
  assert.equal(one, false);
  strings.forEach((s, i) => assert.ok(s && Math.abs(s.cents - off[i]) < 6, `${i}: ${s?.cents} for ${off[i]}`));
  assert.equal(checkStrum(spectrum.measure(strum([45]).subarray(6000)), guitar).one, true);
});

test("fingerings exist, contain the chord and need four fingers at most", () => {
  for (const [id, t] of [["guitar", 0], ["guitar", 5], ["guitar", 9], ["ukulele", 0], ["mandolin", 0], ["bouzouki", 0]]) {
    const { notes } = INSTRUMENTS.find((i) => i.id === id).tunings[t];
    for (let root = 0; root < 12; root++) {
      for (const [type, { steps }] of Object.entries(CHORD_TYPES)) {
        const list = fingerings(notes, root, type);
        assert.ok(list.length, `${id} ${root}${type}`);
        for (const { frets } of list) {
          const heard = frets.flatMap((f, i) => (f === null ? [] : [(notes[i] + f - root + 120) % 12]));
          assert.ok(heard.every((s) => steps.includes(s)));
          assert.ok(heard.includes(0));
        }
      }
    }
  }
  assert.deepEqual(fingerings([67, 60, 64, 69], 0, "")[0].frets, [0, 0, 0, 3]);
});

test("piano: 88 keys with their stretch, each read and matched to itself", () => {
  const { tunings } = INSTRUMENTS.find((i) => i.id === "piano");
  for (const { id, notes } of tunings) {
    assert.equal(notes.length, 88);
    assert.deepEqual(noteName(notes[0]), { name: "A", octave: 0 });
    assert.deepEqual(noteName(notes[87]), { name: "C", octave: 8 });
    assert.equal(notes[48], 69, `${id}: A4 stays on the reference`);
    for (let i = 1; i < 88; i++) assert.ok(notes[i] > notes[i - 1] + 0.98);
  }
  const { notes } = tunings[0];
  for (let i = 0; i < 88; i += 3) {
    const f = midiToFreq(notes[i] - 0.1);
    const hit = findTarget(read(f, 48000).freq, notes, 440);
    assert.equal(hit.index, i);
    assert.ok(Math.abs(centsBetween(hit.freq, hit.target) + 10) < 0.6, `key ${i}`);
  }
});

test("cuatro: the octave strings have their own targets", () => {
  const [{ notes, chordStrings }] = INSTRUMENTS.find((i) => i.id === "cuatro").tunings;
  assert.deepEqual(notes, parseTuning("B3 B2 E4 E3 A3 D4 G4"));
  assert.equal(findTarget(midiToFreq(47.1), notes, 440).index, 1);
  assert.equal(findTarget(midiToFreq(58.9), notes, 440).index, 0);
  const five = chordStrings.map((i) => notes[i]);
  assert.deepEqual(five.map((m, i) => (i ? m - five[i - 1] : 5)), [5, 5, 5, 5, 5]);
  assert.ok(fingerings(five, 7, "").length && fingerings(five, 2, "m").length);
});

test("a noisy room: the note is kept, and the room alone is not a note", () => {
  const rate = 48000;
  let seed = 3;
  const hiss = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff - 1) * 0.02;
  const hum = (i) => 0.02 * Math.sin((2 * Math.PI * 50 * i) / rate) + 0.014 * Math.sin((2 * Math.PI * 100 * i) / rate + 1) + 0.01 * Math.sin((2 * Math.PI * 150 * i) / rate + 2);
  for (const midi of [40, 45, 50, 55, 59, 64]) {
    const f = midiToFreq(midi) * 2 ** (-12 / 1200);
    const x = Float32Array.from({ length: rate * 3 }, (_, i) => {
      const t = i / rate - 1;
      let v = hiss() + hum(i);
      if (t > 0) for (let h = 1; h <= 8; h++) v += (0.16 / h) * Math.exp(-t * (0.6 + 0.3 * h)) * Math.sin(2 * Math.PI * f * h * t);
      return v;
    });
    const tracker = new PitchTracker(rate);
    let wrong = 0, right = 0;
    for (let end = 8192; end < x.length; end += 1024) {
      if (end > rate - 1024 && end < rate + 9000) {
        tracker.last = null;
        tracker.analyse(x.subarray(end - 8192, end));
        continue;
      }
      const { freq } = tracker.analyse(x.subarray(end - 8192, end));
      if (end < rate) assert.equal(freq, 0, "the room alone");
      else if (freq) Math.abs(centsBetween(freq, f)) < 15 ? right++ : wrong++;
    }
    assert.ok(right > 60, `midi ${midi}: ${right} good readings`);
    assert.equal(wrong, 0, `midi ${midi}`);
  }
});

test("the chord browser: every shape on every instrument holds the right notes", () => {
  const ways = [];
  for (const inst of INSTRUMENTS.filter((i) => ["guitar", "ukulele", "mandolin"].includes(i.id))) {
    const { notes } = inst.tunings[0];
    for (let root = 0; root < 12; root++) for (const type of BROWSE_TYPES) {
      const pcs = new Set(TYPES[type].steps.map((s) => (root + s) % 12));
      const list = variations(notes, root, type);
      if (inst.id === "guitar") ways.push(list.length);
      assert.ok(list.length >= 1, `${inst.id} ${root}${type}`);
      assert.equal(new Set(list.map((l) => l.frets.join())).size, list.length);
      for (const { frets } of list) {
        const heard = frets.map((f, i) => (f === null ? null : (notes[i] + f) % 12)).filter((v) => v !== null);
        assert.ok(heard.every((pc) => pcs.has(pc)) && heard.includes(root), `${inst.id} ${root}${type} ${frets}`);
      }
    }
  }
  assert.ok(Math.min(...ways) >= 2, `fewest ways on a guitar: ${Math.min(...ways)}`);
});

test("progressions are spelled for their key", () => {
  const names = (id, key) => chordsIn(PROGRESSIONS.find((p) => p.id === id), key).map((c) => noteName(60 + c.root, { accidental: c.accidental }).name + c.type).join(" ");
  assert.equal(names("pop", 0), "C G Am F");
  assert.equal(names("rock", 0), "C B♭ F C");
  assert.equal(names("canon", 2), "D A Bm F♯m G D G A");
  assert.equal(names("jazz", 10), "Cm7 F7 B♭maj7 B♭maj7");
  assert.equal(names("andalusian", 9), "Am G F E");
  assert.equal(names("minor", 4), "Em C G D");
  assert.equal(names("folia", 2), "Dm A Dm C F C Dm A");
});

test("retuning says how far each string turns", () => {
  const guitar = INSTRUMENTS[0];
  const turns = (id) => retuning(guitar, guitar.tunings.find((t) => t.id === id));
  assert.deepEqual(turns("open-c"), [-4, -2, -2, 0, 1, 0]);
  assert.deepEqual(turns("dadgad"), [-2, 0, 0, 0, -2, -2]);
  assert.equal(turns("standard"), null);
  assert.equal(turns("seven"), null);
  assert.equal(turns("nashville"), null);
});

test("a note that already sounds when the microphone starts is read exactly", () => {
  for (const midi of [47, 59, 76]) for (const quiet of [300, 1500, 4000, 7000]) {
    const f = midiToFreq(midi);
    const x = Float32Array.from({ length: 48000 * 2 }, (_, i) => {
      if (i < 8192 - quiet) return 0;
      let v = 0;
      for (let h = 1; h <= 8; h++) v += (0.1 / h) * Math.sin((2 * Math.PI * f * h * i) / 48000 + h);
      return v;
    });
    const tracker = new PitchTracker(48000);
    let freq = 0;
    for (let end = 8192; end < x.length; end += 1024) ({ freq } = tracker.analyse(x.subarray(end - 8192, end)));
    assert.ok(Math.abs(centsBetween(freq, f)) < 0.3, `midi ${midi}, ${quiet} samples: ${freq}`);
  }
});
