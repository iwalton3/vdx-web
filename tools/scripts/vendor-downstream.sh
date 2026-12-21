#!/bin/sh
# Vendor a vdx-web tree into a downstream worktree (the 1.3 canary, plan 2026-11-29-v1x-path G2).
#   tools/scripts/vendor-downstream.sh mrepo   <vdx-tree> <mrepo-worktree>
#   tools/scripts/vendor-downstream.sh codemap <vdx-tree> <codemap-worktree>
# <vdx-tree> must already hold a fresh dist/ (node tools/bundler-esm.js). Prints a sha256 per
# vendored file next to its dist/ source, so the run report proves which bundle was tested.
# Does not commit and does not run any suite.
set -eu
kind=$1; src=$(cd "$2" && pwd); dst=$(cd "$3" && pwd)
sum() { sha256sum "$1" | cut -c1-16; }
case "$kind" in
mrepo)
    L="$dst/frontend/lib"
    for f in framework router utils windowing gestures overlay; do
        cp "$src/dist/$f.js" "$src/dist/$f.js.map" "$L/"
        echo "$(sum "$L/$f.js") frontend/lib/$f.js  (dist $(sum "$src/dist/$f.js"))"
    done
    for f in framework router utils windowing gestures componentlib; do
        [ -e "$src/lib/$f.d.ts" ] && cp "$src/lib/$f.d.ts" "$L/"
    done
    cp "$src/FRAMEWORK.md" "$L/"
    # componentlib: every file mrepo already carries (a used subset), from ui/
    (cd "$dst/frontend/componentlib" && find . -name '*.js') | while read -r f; do
        if [ -e "$src/ui/$f" ]; then cp "$src/ui/$f" "$dst/frontend/componentlib/$f"
        else echo "WARN no ui/$f in the vdx tree"; fi
    done
    # files those copies import that mrepo did not carry yet (1.3: the shared scroll lock)
    if [ -d "$dst/frontend/componentlib/overlay" ]; then
        cp "$src/ui/overlay/scroll-lock.js" "$dst/frontend/componentlib/overlay/"
    fi
    # tools: mrepo keeps html-parser.js and constants.js beside them (one-line import divergences)
    cp "$src/tools/optimize.js" "$src/tools/bundler-esm.js" "$src/tools/parse-check.js" "$src/tools/internal-names.js" "$dst/tools/"
    for f in template-lint js-tokens; do
        sed -e 's#\.\./lib/core/html-parser\.js#./html-parser.js#' -e 's#\.\./lib/core/constants\.js#./constants.js#' "$src/tools/$f.js" > "$dst/tools/$f.js"
    done
    cp "$src/lib/core/html-parser.js" "$dst/tools/html-parser.js"
    cp "$src/lib/core/constants.js" "$dst/tools/constants.js"
    (cd "$dst/frontend" && node spider-deps.js > /dev/null)
    ;;
codemap)
    V="$dst/web/vendor/vdx"
    for f in framework router; do
        cp "$src/dist/$f.js" "$V/"; cp "$src/lib/$f.d.ts" "$V/"
        echo "$(sum "$V/$f.js") web/vendor/vdx/$f.js  (dist $(sum "$src/dist/$f.js"))"
    done
    ;;
*) echo "usage: $0 mrepo|codemap <vdx-tree> <worktree>" >&2; exit 2 ;;
esac
