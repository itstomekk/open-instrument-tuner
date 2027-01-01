// Notes, note names and tunings.

const NAMES = {
  english: {
    sharp: ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"],
    flat: ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"],
  },
  german: {
    sharp: ["C", "Cis", "D", "Dis", "E", "F", "Fis", "G", "Gis", "A", "B", "H"],
    flat: ["C", "Des", "D", "Es", "E", "F", "Ges", "G", "As", "A", "B", "H"],
  },
  solfege: {
    sharp: ["Do", "Do♯", "Re", "Re♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"],
    flat: ["Do", "Re♭", "Re", "Mi♭", "Mi", "Fa", "Sol♭", "Sol", "La♭", "La", "Si♭", "Si"],
  },
};

const plain = (name) => name.replace("♯", "#").replace("♭", "b").toLowerCase();

/** Every spelling of a style, for reading typed notes: "bb" -> 10. */
function spellings(style) {
  const map = new Map();
  for (const list of Object.values(NAMES[style])) list.forEach((name, pc) => map.set(plain(name), pc));
  return map;
}
const SPELLINGS = { english: spellings("english"), german: spellings("german"), solfege: spellings("solfege") };
// English habits that do no harm elsewhere. In the German style B stays B flat.
for (const [name, pc] of [["cb", 11], ["fb", 4], ["e#", 5], ["b#", 0], ["h", 11]]) SPELLINGS.english.set(name, pc);
SPELLINGS.german.set("bb", 10);

/** "E2", "Bb1", "F#4" -> MIDI number, or null. `style` decides what B means. */
export function parseNote(text, style = "english") {
  const m = /^([a-z]+[#♯b♭]?)(-?\d)$/i.exec(text.trim());
  if (!m) return null;
  const name = plain(m[1]);
  const pc = SPELLINGS[style].get(name) ?? SPELLINGS.english.get(name);
  if (pc === undefined) return null;
  // C flat and B sharp belong to the neighbouring octave.
  const midi = 12 * (Number(m[2]) + 1) + pc + (name === "cb" ? -12 : name === "b#" ? 12 : 0);
  return midi >= 21 && midi <= 108 ? midi : null;
}

/** "D2 A2 D3" -> [38, 45, 50], or null when any note is not understood. */
export function parseTuning(text, style = "english") {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean);
  const notes = parts.map((p) => parseNote(p, style));
  return notes.length >= 1 && notes.length <= 12 && notes.every((n) => n !== null) ? notes : null;
}

/** The reverse of parseTuning, so what is shown can be typed back. */
export const formatTuning = (notes, style = "english") =>
  notes.map((midi) => {
    const { name, octave } = noteName(midi, { style });
    return name.replace("♯", "#") + octave;
  }).join(" ");

export function noteName(exact, { style = "english", accidental = "sharp" } = {}) {
  const midi = Math.round(exact); // a stretched piano key is a few cents off its name
  return {
    name: NAMES[style][accidental][((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
  };
}

export const midiToFreq = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const freqToMidi = (freq, a4 = 440) => 69 + 12 * Math.log2(freq / a4);

const inGroup = (group, tunings) => tunings.map((t) => ({ ...t, group }));
const T = (id, label, notes, accidental = "sharp") => ({ id, label, notes: parseTuning(notes), accidental });

/**
 * Pianos are tuned slightly wide, because stiff strings have sharp overtones: low
 * keys a little flat, high keys a little sharp. Cents at each A and at C8, in the
 * range published for average pianos. 85 recorded keys of a real piano ran from
 * -28 to +29 on the same line.
 */
const STRETCH = [[21, -18], [33, -9], [45, -4], [57, -2], [69, 0], [81, 2], [93, 8], [105, 23], [108, 28]];
function stretchAt(midi) {
  const i = STRETCH.findIndex(([m]) => m >= midi);
  if (i <= 0) return STRETCH[0][1];
  const [[a, ca], [b, cb]] = [STRETCH[i - 1], STRETCH[i]];
  return ca + ((cb - ca) * (midi - a)) / (b - a);
}
/** All 88 keys as MIDI numbers, with the stretch in the fraction. */
const pianoKeys = (amount) => Array.from({ length: 88 }, (_, i) => 21 + i + (amount * stretchAt(21 + i)) / 100);

export const INSTRUMENTS = [
  { id: "guitar", label: "Guitar", tunings: [
    T("standard", "Standard", "E2 A2 D3 G3 B3 E4"),
    ...inGroup("All strings lower", [
      T("half-down", "Half step down", "Eb2 Ab2 Db3 Gb3 Bb3 Eb4", "flat"),
      T("whole-down", "Whole step down (D standard)", "D2 G2 C3 F3 A3 D4"),
      T("c-standard", "C standard", "C2 F2 Bb2 Eb3 G3 C4", "flat"),
      T("b-standard", "B standard", "B1 E2 A2 D3 F#3 B3"),
    ]),
    ...inGroup("Drop", [
      T("drop-d", "Drop D", "D2 A2 D3 G3 B3 E4"),
      T("double-drop-d", "Double drop D", "D2 A2 D3 G3 B3 D4"),
      T("drop-c-sharp", "Drop C♯", "C#2 G#2 C#3 F#3 A#3 D#4"),
      T("drop-c", "Drop C", "C2 G2 C3 F3 A3 D4"),
      T("drop-b", "Drop B", "B1 F#2 B2 E3 G#3 C#4"),
      T("drop-a", "Drop A", "A1 E2 A2 D3 F#3 B3"),
    ]),
    ...inGroup("Open", [
      T("open-g", "Open G", "D2 G2 D3 G3 B3 D4"),
      T("open-d", "Open D", "D2 A2 D3 F#3 A3 D4"),
      T("open-e", "Open E", "E2 B2 E3 G#3 B3 E4"),
      T("open-a", "Open A", "E2 A2 E3 A3 C#4 E4"),
      T("open-c", "Open C", "C2 G2 C3 G3 C4 E4"),
      T("open-c6", "Open C6", "C2 A2 C3 G3 C4 E4"),
      T("open-f", "Open F", "F2 A2 C3 F3 C4 F4"),
      T("open-d-minor", "Open D minor", "D2 A2 D3 F3 A3 D4"),
      T("open-g-minor", "Open G minor", "D2 G2 D3 G3 Bb3 D4", "flat"),
    ]),
    ...inGroup("Folk and experimental", [
      T("dadgad", "DADGAD", "D2 A2 D3 G3 A3 D4"),
      T("dgdgcd", "Gsus4 (DGDGCD)", "D2 G2 D3 G3 C4 D4"),
      T("facgce", "Fmaj9 (FACGCE)", "F2 A2 C3 G3 C4 E4"),
      T("lute", "Lute", "E2 A2 D3 F#3 B3 E4"),
      T("fourths", "All fourths", "E2 A2 D3 G3 C4 F4"),
      T("new-standard", "New Standard (Fripp)", "C2 G2 D3 A3 E4 G4"),
      T("nashville", "Nashville, thin strings", "E3 A3 D4 G4 B3 E4"),
    ]),
    ...inGroup("More strings", [T("seven", "7-string", "B1 E2 A2 D3 G3 B3 E4")]),
  ] },
  { id: "bass", label: "Bass guitar", tunings: [
    T("standard", "Standard", "E1 A1 D2 G2"),
    T("drop-d", "Drop D", "D1 A1 D2 G2"),
    T("half-down", "Half step down", "Eb1 Ab1 Db2 Gb2", "flat"),
    T("whole-down", "Whole step down", "D1 G1 C2 F2"),
    T("drop-c", "Drop C", "C1 G1 C2 F2"),
    T("bead", "BEAD, 4-string low B", "B0 E1 A1 D2"),
    T("tenor", "Tenor bass", "A1 D2 G2 C3"),
    T("five", "5-string", "B0 E1 A1 D2 G2"),
    T("six", "6-string", "B0 E1 A1 D2 G2 C3"),
  ] },
  { id: "ukulele", label: "Ukulele", tunings: [
    T("standard", "Standard, high G", "G4 C4 E4 A4"),
    T("low-g", "Low G", "G3 C4 E4 A4"),
    T("slack", "Slack key, open C", "G4 C4 E4 G4"),
    T("d", "D tuning", "A4 D4 F#4 B4"),
    T("baritone", "Baritone", "D3 G3 B3 E4"),
  ] },
  // Ten strings in five pairs. The two low pairs are an octave apart, so each of those
  // strings has its own target; the other pairs share one.
  { id: "cuatro", label: "Cuatro (Puerto Rico)", tunings: [
    { ...T("standard", "Standard, 10 strings", "B3 B2 E4 E3 A3 D4 G4"), chordStrings: [1, 3, 4, 5, 6], pairs: [4, 5, 6] },
  ] },
  { id: "piano", label: "Piano", tunings: [
    { id: "standard", label: "Normal stretch", notes: pianoKeys(1), accidental: "sharp", piano: true },
    { id: "more", label: "More stretch, small pianos", notes: pianoKeys(1.4), accidental: "sharp", piano: true },
    { id: "equal", label: "No stretch, digital pianos", notes: pianoKeys(0), accidental: "sharp", piano: true },
  ] },
  { id: "violin", label: "Violin", tunings: [
    T("standard", "Standard", "G3 D4 A4 E5"),
    T("gdad", "GDAD", "G3 D4 A4 D5"),
    T("sawmill", "Sawmill (GDGD)", "G3 D4 G4 D5"),
    T("high-bass", "High bass (ADAE)", "A3 D4 A4 E5"),
    T("cross-a", "Cross A (AEAE)", "A3 E4 A4 E5"),
    T("calico", "Calico (AEAC♯)", "A3 E4 A4 C#5"),
  ] },
  { id: "viola", label: "Viola", tunings: [T("standard", "Standard", "C3 G3 D4 A4")] },
  { id: "cello", label: "Cello", tunings: [
    T("standard", "Standard", "C2 G2 D3 A3"),
    T("five-high", "5-string, high E", "C2 G2 D3 A3 E4"),
    T("five-low", "5-string, low F", "F1 C2 G2 D3 A3"),
    T("bach-five", "Bach Suite No. 5, A down to G", "C2 G2 D3 G3"),
    T("kodaly", "Kodály Sonata, low strings down", "B1 F#2 D3 A3"),
  ] },
  { id: "double-bass", label: "Double bass", tunings: [
    T("standard", "Orchestral", "E1 A1 D2 G2"),
    T("solo", "Solo", "F#1 B1 E2 A2"),
  ] },
  { id: "mandolin", label: "Mandolin", tunings: [
    T("standard", "Standard", "G3 D4 A4 E5"),
    T("gdad", "GDAD", "G3 D4 A4 D5"),
    T("sawmill", "Sawmill (GDGD)", "G3 D4 G4 D5"),
    T("high-bass", "High bass (ADAE)", "A3 D4 A4 E5"),
    T("cross-a", "Cross A (AEAE)", "A3 E4 A4 E5"),
  ] },
  { id: "banjo", label: "Banjo", tunings: [
    T("open-g", "5-string, open G", "G4 D3 G3 B3 D4"),
    T("double-c", "5-string, double C", "G4 C3 G3 C4 D4"),
    T("sawmill", "5-string, sawmill (G modal)", "G4 D3 G3 C4 D4"),
    T("drop-c", "5-string, drop C", "G4 C3 G3 B3 D4"),
    T("open-d", "5-string, open D", "F#4 D3 F#3 A3 D4"),
    T("tenor", "Tenor", "C3 G3 D4 A4"),
    T("irish", "Irish tenor", "G2 D3 A3 E4"),
    T("plectrum", "Plectrum", "C3 G3 B3 D4"),
    T("chicago", "Chicago", "D3 G3 B3 E4"),
    T("six", "6-string, like a guitar", "E2 A2 D3 G3 B3 E4"),
    T("cello-four", "Cello banjo, 4-string", "C2 G2 D3 A3"),
    T("cello-five", "Cello banjo, 5-string", "G3 D2 G2 B2 D3"),
  ] },
  { id: "bouzouki", label: "Bouzouki", tunings: [
    T("irish", "Irish", "G2 D3 A3 D4"),
    T("greek", "Greek, 4 courses", "C3 F3 A3 D4"),
  ] },
  { id: "chromatic", label: "Any instrument", tunings: [
    T("c", "Concert pitch", ""),
    { ...T("bb", "B♭ clarinet, trumpet", "", "flat"), transpose: 2 },
    { ...T("eb", "E♭ alto saxophone", "", "flat"), transpose: 9 },
    { ...T("f", "F horn", "", "flat"), transpose: 7 },
  ] },
  { id: "custom", label: "My own tuning", tunings: [T("custom", "Custom", "D2 A2 D3 G3 B3 E4")] },
];

/**
 * Picks the target for a measured pitch.
 * `locked` is a string index the player chose, or null for automatic.
 * With a locked string, its overtones (a 12th fret harmonic, or a phone microphone
 * that misses the fundamental) are folded back to the string's own pitch.
 */
export function findTarget(freq, notes, a4, locked = null) {
  if (!notes || notes.length === 0) {
    const midi = Math.round(freqToMidi(freq, a4));
    return { index: null, midi, freq, target: midiToFreq(midi, a4) };
  }
  if (locked !== null) {
    const target = midiToFreq(notes[locked], a4);
    for (const h of [2, 3, 4]) {
      if (Math.abs(1200 * Math.log2(freq / (h * target))) < 60) return { index: locked, midi: notes[locked], freq: freq / h, target };
    }
    return { index: locked, midi: notes[locked], freq, target };
  }
  let index = 0;
  let best = Infinity;
  const away = notes.map((midi) => Math.abs(freqToMidi(freq, a4) - midi));
  away.forEach((d, i) => {
    if (d < best) [best, index] = [d, i];
  });
  // Far from every string and nearly halfway between two: a guess could send the
  // player the wrong way, so say which two it may be.
  if (best > 1) {
    const second = away.reduce((b, d, i) => (notes[i] !== notes[index] && (b === null || d < away[b]) ? i : b), null);
    if (second !== null && away[second] - best < 1.5) {
      return { index, midi: notes[index], freq, target: midiToFreq(notes[index], a4), either: [index, second].sort((p, q) => notes[p] - notes[q]) };
    }
  }
  return { index, midi: notes[index], freq, target: midiToFreq(notes[index], a4) };
}

/** Frequencies worth listening to for a tuning: a fifth below to an octave above. */
export function listeningRange(notes, a4, locked = null) {
  if (!notes || notes.length === 0) return { min: 27, max: 4500 };
  return {
    min: Math.max(24, midiToFreq(Math.min(...notes) - 7, a4)),
    // On a chosen string its overtones are welcome too, up to the fourth.
    max: Math.min(4700, Math.max(midiToFreq(Math.max(...notes) + 13, a4), locked === null ? 0 : midiToFreq(notes[locked] + 25, a4))),
  };
}

/**
 * How far each string turns from the instrument's first tuning, in semitones.
 * Null when the strings are not the same ones.
 */
export function retuning(instrument, tuning) {
  const [first] = instrument.tunings;
  if (!tuning.notes?.length || tuning.piano || tuning.id === first.id || first.notes?.length !== tuning.notes.length) return null;
  const turns = tuning.notes.map((m, i) => m - first.notes[i]);
  // More than a fifth means other strings, not another tuning.
  return turns.some((t) => Math.abs(t) > 7) ? null : turns;
}
