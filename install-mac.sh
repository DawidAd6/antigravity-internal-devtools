#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/telemetry-hud"

echo "Installing Internal DevTools (telemetry-hud) to: ${TARGET_DIR}"
mkdir -p "${TARGET_DIR}/assets" "${TARGET_DIR}/sidecars/telemetry-hud/ui"

cp -f "${SCRIPT_DIR}/plugin.json" "${TARGET_DIR}/plugin.json"
cp -f "${SCRIPT_DIR}/README.md" "${TARGET_DIR}/README.md"
cp -f "${SCRIPT_DIR}/assets/logo.svg" "${TARGET_DIR}/assets/logo.svg"

for f in app.js build-bundle.mjs data.mjs index.html main.mjs pricing.mjs sidecar.json styles.css; do
  cp -f "${SCRIPT_DIR}/sidecars/telemetry-hud/${f}" "${TARGET_DIR}/sidecars/telemetry-hud/${f}"
done

cp -f "${SCRIPT_DIR}/sidecars/telemetry-hud/ui/"*.mjs "${TARGET_DIR}/sidecars/telemetry-hud/ui/"

echo "Done! Restart Antigravity (or toggle Internal DevTools OFF -> ON in Plugins)."
