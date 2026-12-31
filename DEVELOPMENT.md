# Development

Plain HTML, CSS and ES modules. No build step. `docs/` is the site, served by GitHub Pages from `main`.

```
npm start                       # http://localhost:8173 (localhost may use the microphone without HTTPS)
npm test                        # pitch analysis, in Node
python test/browser_test.py     # the page, in Chromium with sound files as the microphone
python test/browser_test.py https://itstomekk.github.io/open-instrument-tuner/
```

The browser test needs `pip install playwright` and `playwright install chromium`.

## Files

| File | Job |
|---|---|
| `docs/js/worklet.js` | passes raw samples from the audio thread to the page |
| `docs/js/engine.js` | microphone, demo string, reference notes, sample buffer |
| `docs/js/dsp.js` | pitch analysis and smoothing, no browser APIs |
| `docs/js/music.js` | note names, tunings, choice of target string |
| `docs/js/draw.js` | string picture, note strip, history graph, spectrum |
| `docs/js/instrument.js` | drawings of the instruments, built from a few numbers each in `SHAPES` |
| `docs/js/app.js` | state, settings, controls |
| `docs/js/vendor/` | pitchy 4.1.0 and fft.js 4.0.4, only import/export lines changed |

## From sound to answer

1. **Input.** `getUserMedia` with echo cancellation, noise suppression and automatic gain off, because they distort held notes. A 22 Hz high-pass removes rumble.
2. **Note.** The McLeod pitch method runs on the newest 4096 samples (at 48 kHz), or 8192 for notes under 75 Hz and unclear ones. Readings with clarity under 0.88 are dropped.
3. **Refinement.** Each of the first five overtones is measured in two windows up to 2048 samples apart. The change in phase gives its frequency. The results are averaged, with low overtones counting more because real strings have slightly sharp high ones.
4. **Octave check.** When a plucked string fades, the second overtone can outlast the fundamental, and the note seems to jump up an octave. Energy at 1/2 and 3/2 of the reading reveals it. Before this check, 103 of 4127 readings on real recordings were an octave too high. After it, none were.
5. **Smoothing.** Median of five, then an average that follows large changes quickly and small ones slowly.
6. **Target.** The nearest string, or the one the player chose. On a chosen string, 2nd to 4th harmonics are folded down, so a 12th fret harmonic works too.

## The string picture

`StringView` starts each trace at a whole multiple of the target period, counted in samples since the start. A tone at the target frequency therefore always has the same phase, and the picture stands still. At 110 Hz, 5 cents of error moves it by one period in about 3 seconds. This needs an unbroken sample count, which is why the samples come from an AudioWorklet and not from an AnalyserNode.

## Adding a tuning

Add a line to `INSTRUMENTS` in `docs/js/music.js`: id, label, notes from the first string to the last, and `"flat"` if the names should use flats. The tests pick it up. A new instrument also needs an entry in `SHAPES` in `docs/js/instrument.js`, or it is drawn as a guitar.
