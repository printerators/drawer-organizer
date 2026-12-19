#!/usr/bin/env bash
# Builds the static site into ./Site: our planner page plus Cadova's WebAssembly model.
# Needs the Swift 6.4.0 toolchain from swift.org (Xcode's Swift can't build for WebAssembly).
set -euo pipefail
cd "$(dirname "$0")/.."

swift package --allow-network-connections all:443 --allow-writing-to-package-directory \
    generate-customizer --product Customizer --output Site

Scripts/finish-site.sh

echo "Site ready in ./Site. Preview with: python3 -m http.server --directory Site 8000"
