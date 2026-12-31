// Notes, note names and tunings.

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

/** "E2", "Bb1", "F#4" -> MIDI number, or null. */
export function parseNote(text) {
  const m = /^([A-Ha-h])([#♯b♭]?)(-?\d)$/.exec(text.trim());
  if (!m) return null;
  const shift = m[2] === "" ? 0 : m[2] === "#" || m[2] === "♯" ? 1 : -1;
  const midi = 12 * (Number(m[3]) + 1) + LETTER[m[1].toUpperCase()] + shift;
  return midi >= 21 && midi <= 108 ? midi : null;
}

/** "D2 A2 D3" -> [38, 45, 50], or null when any note is not understood. */
export function parseTuning(text) {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean);
  const notes = parts.map(parseNote);
  return notes.length >= 1 && notes.length <= 12 && notes.every((n) => n !== null) ? notes : null;
}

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

export function noteName(midi, { style = "english", accidental = "sharp" } = {}) {
  return {
    name: NAMES[style][accidental][((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
  };
}

export const midiToFreq = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const freqToMidi = (freq, a4 = 440) => 69 + 12 * Math.log2(freq / a4);

const T = (id, label, notes, accidental = "sharp") => ({ id, label, notes: parseTuning(notes), accidental });

export const INSTRUMENTS = [
  { id: "guitar", label: "Guitar", tunings: [
    T("standard", "Standard", "E2 A2 D3 G3 B3 E4"),
    T("half-down", "Half step down", "Eb2 Ab2 Db3 Gb3 Bb3 Eb4", "flat"),
    T("whole-down", "Whole step down", "D2 G2 C3 F3 A3 D4"),
    T("drop-d", "Drop D", "D2 A2 D3 G3 B3 E4"),
    T("drop-c", "Drop C", "C2 G2 C3 F3 A3 D4"),
    T("dadgad", "DADGAD", "D2 A2 D3 G3 A3 D4"),
    T("open-g", "Open G", "D2 G2 D3 G3 B3 D4"),
    T("open-d", "Open D", "D2 A2 D3 F#3 A3 D4"),
    T("open-e", "Open E", "E2 B2 E3 G#3 B3 E4"),
    T("seven", "7-string", "B1 E2 A2 D3 G3 B3 E4"),
  ] },
  { id: "bass", label: "Bass guitar", tunings: [
    T("standard", "Standard", "E1 A1 D2 G2"),
    T("drop-d", "Drop D", "D1 A1 D2 G2"),
    T("half-down", "Half step down", "Eb1 Ab1 Db2 Gb2", "flat"),
    T("five", "5-string", "B0 E1 A1 D2 G2"),
    T("six", "6-string", "B0 E1 A1 D2 G2 C3"),
  ] },
  { id: "ukulele", label: "Ukulele", tunings: [
    T("standard", "Standard, high G", "G4 C4 E4 A4"),
    T("low-g", "Low G", "G3 C4 E4 A4"),
    T("d", "D tuning", "A4 D4 F#4 B4"),
    T("baritone", "Baritone", "D3 G3 B3 E4"),
  ] },
  { id: "violin", label: "Violin", tunings: [T("standard", "Standard", "G3 D4 A4 E5")] },
  { id: "viola", label: "Viola", tunings: [T("standard", "Standard", "C3 G3 D4 A4")] },
  { id: "cello", label: "Cello", tunings: [T("standard", "Standard", "C2 G2 D3 A3")] },
  { id: "double-bass", label: "Double bass", tunings: [
    T("standard", "Orchestral", "E1 A1 D2 G2"),
    T("solo", "Solo", "F#1 B1 E2 A2"),
  ] },
  { id: "mandolin", label: "Mandolin", tunings: [T("standard", "Standard", "G3 D4 A4 E5")] },
  { id: "banjo", label: "Banjo", tunings: [
    T("open-g", "5-string, open G", "G4 D3 G3 B3 D4"),
    T("tenor", "Tenor", "C3 G3 D4 A4"),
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
  notes.forEach((midi, i) => {
    const d = Math.abs(freqToMidi(freq, a4) - midi);
    if (d < best) [best, index] = [d, i];
  });
  return { index, midi: notes[index], freq, target: midiToFreq(notes[index], a4) };
}

/** Frequencies worth listening to for a tuning: a fifth below to an octave above. */
export function listeningRange(notes, a4) {
  if (!notes || notes.length === 0) return { min: 27, max: 4500 };
  return {
    min: Math.max(24, midiToFreq(Math.min(...notes) - 7, a4)),
    max: midiToFreq(Math.max(...notes) + 13, a4),
  };
}
