# Contributing to Pink

Thanks for helping. English and Portuguese are both welcome.

## Before you write code

- Bugs: open an [issue](https://github.com/ricardopiresqa/pink/issues) with the Pink version (`pink --version`), your system and terminal, and the steps.
- Ideas: open a [Discussion](https://github.com/ricardopiresqa/pink/discussions/categories/ideas) first, so we agree on the shape before you spend time.
- Security problems: do not open a public issue; see [SECURITY.md](SECURITY.md).
- Never paste API keys, tokens or private code in issues, logs or screenshots.

## How the project is built

Pink does not copy the code of [Pi](https://github.com/earendil-works/pi). `upstream.json` pins the upstream package, `rebrand.json` holds the patches and the package version, and `build_pink.py` applies them. Pink's own code lives in `extensions/`, `mux/` (parallel sessions) and `theme/`.

```bash
python -X utf8 build_pink.py --out out   # builds out/thothdev-pink-<version>.tgz
```

## Tests

You need Python, Node.js 22.19 or newer, `pytest` and `pyte`. The real-terminal tests use `pywinpty` and run on Windows only.

```bash
python -I -X utf8 -m pytest tests/test_pink_mux.py -q -p no:cacheprovider --rootdir .
```

Run the test files that cover your change, one pytest process at a time: they share the `out/` folder.

## Pull requests

- Keep each pull request to one change, with a test for new behaviour.
- Interface texts come in Portuguese, Spanish and English: `t("pt", "es", "en")`.
- Add a line to `CHANGELOG.md`.
- Keep the upstream credits and license files intact.
