#!/usr/bin/env bash
# Writes the connector models as ONE Swift file, for the Cadova Playground, which runs a single file at a time.
# It is made from the real sources, so it can never differ from what the site builds.
# Usage: Scripts/playground-source.sh > cadova-model.swift
set -euo pipefail
cd "$(dirname "$0")/.."

echo "// Drawer organizer connectors, as one file for the Cadova Playground (https://playground.cadova.org)."
echo "// Generated from Sources/ by Scripts/playground-source.sh. Change the settings with the Parameters button."
echo "import Cadova"
for file in Sources/Connectors/ConnectorType.swift Sources/Connectors/Connector.swift Sources/Connectors/FitTest.swift; do
    echo
    grep -v '^import ' "$file"
done
# The top-level code goes last
echo
# The site builds STL files for the page to hand out, but the playground's viewer reads Cadova's default 3MF,
# so the STL option is left out of this copy
grep -v '^import ' Sources/Customizer/main.swift | sed 's/Project(options: \.format3D(\.stl))/Project/'
