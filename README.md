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

You do not choose the string. The page finds the closest one, marks it on a **picture of your instrument** and shows which peg to turn. A sliding strip of note names shows which of all twelve notes you are nearest to.

The large white line is your own sound, cut to the length of the target note and drawn over itself. It drifts left when the string is too low and right when it is too high. The slower it moves, the closer you are.

![The same screen in green: "In tune"](.github/readme/in-tune.jpg)

## 🎻 Instruments

| Instrument | Tunings |
|---|---|
| Guitar | standard, half step down, whole step down, drop D, drop C, DADGAD, open G, open D, open E, 7-string |
| Bass guitar | standard, drop D, half step down, 5-string, 6-string |
| Ukulele | high G, low G, D tuning, baritone |
| Violin, viola, cello, mandolin | standard |
| Double bass | orchestral, solo |
| Banjo | 5-string open G, tenor |
| Bouzouki | Irish, Greek |
| Any instrument | every note from about 27 to 4500 Hz: voice, piano, flute, shown on a keyboard. Also written pitch for B♭, E♭ and F instruments |
| My own tuning | type the notes, for example `D2 A2 D3 G3 B3 E4` |

## 👀 Also on the page

- **Hear**: plays the right note for each string.
- **Last 10 seconds**: a graph of your pitch, so you can see a string slip.
- **Spectrum**: the live frequencies, with the note's overtones marked.
- **Settings**: A4 from 400 to 480 Hz, how strict "in tune" is, A B C / A H C / La Si Do names, choice of microphone.
- **Demo string**: try it without a microphone.
- Works offline after the first visit, and can be added to a phone's home screen.
- Keys: space starts and stops, 1 to 9 stay on one string.

![History graph and spectrum](.github/readme/panels.png)

<img src=".github/readme/phone.jpg" width="280" alt="The tuner on a phone, tuning a ukulele">

Links can open a tuning directly: [`?instrument=ukulele`](https://itstomekk.github.io/open-instrument-tuner/?instrument=ukulele), [`?instrument=guitar&tuning=drop-d`](https://itstomekk.github.io/open-instrument-tuner/?instrument=guitar&tuning=drop-d), [`?instrument=violin&a4=442`](https://itstomekk.github.io/open-instrument-tuner/?instrument=violin&a4=442).

## 📏 How accurate is it?

- On generated tones, every semitone from B0 to C8 was within 0.2 cents. A cent is 1/100 of a semitone.
- On 38 recordings of real guitars, basses, violin and cello, it found the right note in the right octave in all 4126 readings.

Your microphone and room matter more than these numbers. Play one string at a time and mute the others.

## 🔒 Privacy

The sound is analysed on your device. Nothing is recorded or sent. There is no account, tracking or advertising.

## ⚠️ Limits

- You choose the instrument from the list. The page does not guess it from the sound.
- The arrow at the peg means tighten or loosen. Which way that turns depends on how the string is wound.
- One note at a time. It does not read chords.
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
