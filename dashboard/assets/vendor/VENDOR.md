# Vendored third-party files

Nothing here loads from the internet; the page and server stay local-first.

| What | Version | Source | Licence | Files |
|---|---|---|---|---|
| Geist (variable, 100 to 900), for the whole page | 1.10.0 (font version 1.900) | `npm pack geist@1.10.0`, `dist/fonts/geist-sans/Geist-Variable.woff2` | SIL OFL 1.1 | `fonts/geist-variable.woff2` |
| three.js | see `THREE-LICENSE` | earlier vendor drop | MIT | `three.module.js`, `three.core.js`, `OrbitControls.js` |

Font licences are next to the fonts (`fonts/LICENSE-*.txt`).

## Pinned hashes

`HASHES.json` holds the sha256 of every file in this folder (except `HASHES.json` and `VENDOR.md`). `python3 bin/vendor-verify.py` fails and lists any file that was changed, added or removed since, so a vendored file cannot be altered silently (a bad merge, an editor, a tampered dependency drop). It also refuses symlinks. `python3 bin/selftest.py` runs the same check.

To update a vendored file on purpose:

1. Replace the file with the new upstream copy.
2. Run `python3 bin/vendor-verify.py --write`.
3. Review the diff of `HASHES.json`; only the files you meant to change should differ.
4. Record the source version and URL in the table above.

three.js: the exact revision of `three.module.js` and `three.core.js` is not recorded. Look it up (compare against upstream releases) and write it down here the next time they are updated.
