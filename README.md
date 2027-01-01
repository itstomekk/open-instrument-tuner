# 🎸 Open Instrument Tuner

**A tuner in your browser that shows you the string. When the picture stands still, you are in tune.**

[▶️ Open the tuner](https://itstomekk.github.io/open-instrument-tuner/) · [🛠️ How it works](DEVELOPMENT.md) · [🐞 Report a problem](https://github.com/itstomekk/open-instrument-tuner/issues)

![The tuner on a blue screen: note A2, "Tune up, 6 cents too low. Tighten the string."](.github/readme/tune-up.jpg)

## 🎯 What it does

Play a string. The page tells you which note it is, whether to **tune up** or **tune down**, and how far. The whole screen changes colour, so you can read it with the instrument in your hands:

- 🔵 blue: too low, tighten the string
- 🔴 red: too high, loosen the string
- 🟢 green: in tune

The answer **stays on the screen** after the note fades, until you play the next one.

You do not choose the string. The page finds the closest one, marks it on a **picture of your instrument** and shows which peg to turn. If a string is so slack that it could be either of two, the page asks instead of guessing. A sliding strip of note names shows which of all twelve notes you are nearest to.

The large white line is your own sound, cut to the length of the target note and drawn over itself. It drifts left when the string is too low and right when it is too high. The slower it moves, the closer you are. The dotted line is your previous pluck, so you can see whether turning the peg helped.

![The same screen in green: "In tune"](.github/readme/in-tune.jpg)

## 🎶 Four things it can do

**Tune.** One string at a time. Turn on **Step by step** and it leads you from the first string to the last.

**Chords.** Strum and it names the chord and shows a way to play it. Major, minor, 7, major 7, minor 7 and power chords.

Below it is a **chord browser**: popular chords first, then 16 chord types on every root, each with up to 12 ways to play it along the neck. Tap one to hear it. It works for every fretted instrument and tuning on the page; the piano shows inversions.

**Progressions.** Twelve of the best known ones, from the pop loop and the 12-bar blues to flamenco and Pachelbel, in any key. **Play it** plays them for you. **Play along with me** listens to your instrument, moves on when it hears the right chord, and times each round.

![Progressions with a chord box for each step](.github/readme/progressions.jpg)

![Chord mode: a strummed chord is named, with a chord box showing where the fingers go](.github/readme/chords.jpg)

**All strings.** Strum every open string once and see which ones to fix.

![All strings mode: six boxes, four green, one marked up and one marked down](.github/readme/all-strings.jpg)

**12th fret.** Play a string open, then at fret 12. The page tells you whether the instrument stays in tune higher up the neck, and which way to move the saddle if it does not.

## 🎻 Instruments

| Instrument | Tunings |
|---|---|
| Guitar | 28 tunings: standard, lower ones down to B, drop D to drop A, open G, D, E, A, C, C6, F, D minor and G minor, DADGAD, all fourths, New Standard, Nashville, lute, 7-string and more |
| Bass guitar | standard, drop D, half step down, whole step down, drop C, BEAD, tenor, 5-string, 6-string |
| Ukulele | high G, low G, slack key, D tuning, baritone |
| Violin, mandolin | standard, GDAD, sawmill, high bass, cross A; calico on the violin |
| Viola | standard |
| Cello | standard, 5-string with high E, 5-string with low F, Bach Suite No. 5, Kodály Sonata |
| Double bass | orchestral, solo |
| Banjo | 5-string: open G, double C, sawmill, drop C, open D. Tenor, Irish tenor, plectrum, Chicago, 6-string, cello banjo with 4 or 5 strings |
| Puerto Rican cuatro | 10 strings in 5 pairs: B3 B2, E4 E3, A3 A3, D4 D4, G4 G4. Each string of the two octave pairs has its own target |
| Piano | all 88 keys, with normal, more or no stretch |
| Bouzouki | Irish, Greek |
| Any instrument | every note from about 27 to 4500 Hz: voice, piano, flute, shown on a keyboard. Also written pitch for B♭, E♭ and F instruments |
| My own tuning | type the notes, for example `D2 A2 D3 G3 B3 E4`, and save them under a name |

## 🎹 Tuning a piano

You need a tuning lever and a few rubber or felt wedges. Most keys have two or three strings.

1. Choose **Piano**. Pianos are tuned slightly wide, low keys a little flat and high keys a little sharp, and the targets already include that. Use **More stretch** for a small piano and **No stretch** for a digital one.
2. Turn on **Step by step**. It starts at C3, goes up to the top, then down to the lowest key. **Next key** moves on, and your ticks are kept for next time.
3. Mute all strings of the key but one with a wedge, and tune that one.
4. Free the next string and match it to the first by ear, until the wobble between them stops.

Turn the lever in very small steps. Piano strings are under high tension and can snap. If the whole piano is far too low, call a piano tuner, because it needs more than one pass.

The stretch is an average for pianos, not measured on yours. A professional still does this better.

![Piano mode: a keyboard with the current key marked and one octave of buttons](.github/readme/piano.jpg)

## 👀 Also on the page

- **Signal**: four bars show whether the microphone hears you well enough. The page also says when a Bluetooth microphone or a speech filter is in the way.
- **Retuning**: for another tuning, how far each string turns from standard, with a warning when strings get tighter.
- **Capo**: choose the fret and the targets move with it.
- **Copy link**: sends a tuning to someone else. It does not change their own settings.
- **Hear**: plays the right note for each string.
- **Last 10 seconds**: a graph of your pitch, so you can see a string slip.
- **Spectrum**: the live frequencies, with the note's overtones marked.
- **Settings**: A4 from 400 to 480 Hz, how strict "in tune" is, A B C / A H C / La Si Do names, choice of microphone.
- **Demo string**: try it without a microphone.
- Works offline after the first visit, and can be added to a phone's home screen.
- Keys: space starts and stops, 1 to 9 stay on one string.

![History graph and spectrum](.github/readme/panels.png)

<img src=".github/readme/phone.jpg" width="280" alt="The tuner on a phone, tuning a ukulele">

Links can open a tuning or a mode directly: [`?instrument=ukulele`](https://itstomekk.github.io/open-instrument-tuner/?instrument=ukulele), [`?instrument=guitar&tuning=drop-d`](https://itstomekk.github.io/open-instrument-tuner/?instrument=guitar&tuning=drop-d), [`?instrument=violin&a4=442`](https://itstomekk.github.io/open-instrument-tuner/?instrument=violin&a4=442), [`?capo=2`](https://itstomekk.github.io/open-instrument-tuner/?capo=2), [`?mode=chords`](https://itstomekk.github.io/open-instrument-tuner/?mode=chords) (also `strum` and `fret`), [`?notes=C2-G2-D3-G3-C4-D4&name=My+tuning`](https://itstomekk.github.io/open-instrument-tuner/?notes=C2-G2-D3-G3-C4-D4&name=My+tuning).

## 📏 How accurate is it?

- On generated tones, every semitone from B0 to C8 was within 0.2 cents. A cent is 1/100 of a semitone.
- On 38 recordings of real guitars, basses, violin and cello, it found the right note in the right octave in all 4126 readings.

- Noise: 50 recorded notes of six instruments were mixed with hiss, mains hum and echo. With loud hiss, 16% of the moments gave no reading (52% before version 1.4). A wrong note showed up only with echo and hiss together, in 2% of the moments. Half of the readings of plucked strings were within about 1.5 cents of the clean recording in every case.
- Chords: 367 of 396 test strums were named exactly right. They were mixed from recorded single notes of three guitars, 33 chords in four conditions each. Most mistakes were a major 7 or a power chord named as the plain major chord. The method was adjusted on the same recordings, so expect less in a real room.
- All strings: in 40 mixed strums the error was at most 5 cents. Use it as a quick check, then tune the marked strings one at a time.

- Piano: with the key chosen, 84 of 85 recorded keys of one real piano were read correctly, C1 to C8. B7 gave no reading. The three lowest keys were not in the recordings.

Your microphone and room matter more than these numbers. Play one string at a time and mute the others.

## 🔒 Privacy

The sound is analysed on your device. Nothing is recorded or sent. There is no account, tracking or advertising.

## ⚠️ Limits

- You choose the instrument from the list. The page does not guess it from the sound.
- The arrow at the peg means tighten or loosen. Which way that turns depends on how the string is wound.
- Tune and 12th fret listen to one note at a time.
- Chord mode hears notes, not fingers. The fingering it shows is a suggestion, and it does not know other chord types such as sus4 or 9.
- In All strings, a muted string can seem to sound, because another string has an overtone at the same pitch.
- Equal temperament only.
- Very quiet unplugged electric guitars need the microphone close to the strings.
- Some Bluetooth headsets cut low notes. Use the built-in microphone for bass.

## 🙏 Built on open source

- [pitchy](https://github.com/ianprime0509/pitchy) by Ian Johnson: the McLeod pitch method. Included, MIT.
- [fft.js](https://github.com/indutny/fft.js) by Fedor Indutny. Included, MIT.
- [Instrument Sans](https://github.com/Instrument/instrument-sans): the typeface. Included, SIL Open Font License.

Other open tuners worth a look, whose features helped decide what belongs here (no code was copied): [Google's guitar-tuner](https://github.com/googlearchive/guitar-tuner), [jbergknoff/guitar-tuner](https://github.com/jbergknoff/guitar-tuner), [StringTune](https://github.com/w1ne/stringtune), [FretTune](https://github.com/MiguelRM90/fret-tune), [String-Tuner](https://github.com/AndrianLeah/String-Tuner).

The recordings used for testing are from [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) (CC BY 3.0) and are not included.

## 📄 License

[MIT](LICENSE)
