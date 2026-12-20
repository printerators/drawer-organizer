#!/usr/bin/env bash
# Puts our planner page into ./Site, on top of the customizer that generate-customizer wrote there.
# Scripts/build-site.sh runs this; the GitHub workflow runs it after Cadova's action has built the customizer.
set -euo pipefail
cd "$(dirname "$0")/.."

# Cadova marks its files with a version so browsers never mix two builds. Our page needs it too.
version=$(grep -o '?v=[0-9a-f]*' Site/customizer.js | head -1 | cut -c4-)
[ -n "$version" ] || { echo "Could not find the Cadova file version" >&2; exit 1; }

# Our page replaces Cadova's own one. Cadova's worker and model files stay: our page uses them.
# Cadova writes its own page read-only, so remove it first (and any page left from an older build)
rm -f Site/index.html Site/customizer.html
sed "s/__CADOVA_VERSION__/$version/g" Web/index.html > Site/index.html
cp Web/layout.js Web/plan.js Web/glyph.js Web/playground.js Web/units.js Web/apps.js Site/
# The connector models as one file: the page links to it, and the playground link carries it
Scripts/playground-source.sh > Site/cadova-model.swift
