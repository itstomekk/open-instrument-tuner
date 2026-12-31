# Updating

1. Change files in `docs/`.
2. Run `npm test` and `python test/browser_test.py`.
3. If a file was added to `docs/`, add it to `FILES` in `docs/sw.js`. If one was removed or renamed, also raise the number in `CACHE`.
4. If the look changed, take the pictures in `.github/readme/` and `docs/icons/share.png` again, using the demo string.
5. Commit and push to `main`. GitHub Pages publishes `docs/`.
6. Run `python test/browser_test.py https://itstomekk.github.io/open-instrument-tuner/`.
