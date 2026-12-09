# Probes behind docs/upgrade-edge-cases.md

Run from this directory (`docs/upgrade-edge-cases-probes/`).

Each probe runs one tree in headless Chrome (puppeteer from `tests/e2e/`; run `npm ci` there
first). A tree is any checkout of this repository. To build the 1.2 tree:

```sh
mkdir v120 && git archive v1.2.0 | tar -x -C v120
```

- `lib/`: framework probes, written for the test runner. `node lib/run.mjs <tree> <file>.test.js`.
  `ALL=1` prints every console line, including the `DBG` lines the edge-case entries cite.
- `ui/`: `cl-*` probes. `node ui/run.mjs <tree> <file>.js`. `ui/dts/use.ts`: copy
  `lib/componentlib.d.ts` and `lib/framework.d.ts` from the tree beside it, then
  `tsc --strict --noEmit --target es2020 --lib es2020,dom use.ts` (tsc 5.9.3); expect use.ts's
  three errors.
  `checkbox-doc-check.mjs` and `methods-diff.mjs` read saved output: redirect
  `checkbox-matrix.js` (one tree) or `methods.js` (1.2, then 1.3) to files and pass their paths.
- `s1/`: the mount-order spike (`s1/s1.md`). `node s1/<probe>.mjs <tree>`.

`VDX_BROWSER=/usr/bin/google-chrome` (Chrome 133+) runs the `moveBefore` path; the bundled Chrome
121 has none.
