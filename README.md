# Internal DevTools (`telemetry-hud`) for Antigravity

> **Real-time, 100% local telemetry HUD & multi-agent inspector for Google Antigravity — zero external dependencies, zero extra tokens consumed.**

Internal DevTools runs as a lightweight native Antigravity UI sidecar (`AUX_PANE` + full-width `SIDEBAR`) that automatically inherits Antigravity's active Dark/Light theme and typography.

---

## Highlights

- **Dual-Mode Interface (`Basic` / `Pro`)**
  - **Basic (`Podstawowy` — `AGY Asystent`)**: Jargon-free overview designed for everyday clarity — explains memory usage in plain language (`≈ X pages of text`), response pace, active helpers, and remaining quota limits.
  - **Pro (`Rozbudowany` — `AGY Internal`)**: Full runtime cockpit featuring exact token breakdowns, expandable **Token Inspector** (`Donut` / `Bar` / `10×10` grid), **TPS/TTFT smooth spline** with `/compact` markers, **Prompt Cache** hit rate & USD savings, **API-equivalent cost** analytics, and 1-click **Markdown session export** (`Kopiuj MD`).
- **Circuit Tree-Rail Subagent Topology & Parallel Gantt Timeline**
  - Reads real subagent roles, types (`Research`, `Browser`, `Agent`, custom builders), models, task summaries, and live activities directly from local runtime metadata & transcripts.
  - **Zero-overlap Circuit Tree-Rail**: A vertical power bus with individual curved SVG branches and glowing terminal ports — energized dashed cyan flow leads directly into currently `LIVE` subagents while finished agents settle into quiet green static branches.
  - Dedicated **Agents / Team** tab with live counter badge (`active/total`), wave filters (`Latest wave | Active | All`), and a **parallel execution Gantt timeline**.
- **Searchable Popover Conversation Picker**
  - Native `popover="auto"` glass dropdown with live search (by title, role, model, or agent type), keyboard navigation (`↑`/`↓`/`Enter`/`Esc`), mini context bars, `LIVE` status indicators, and a **collapsed-by-default `Subagents` section** that auto-expands on matching search queries.
- **Structured Glass Hovercards**
  - Frosted glass tooltips (`backdrop-filter: blur(12px)`) with auto-matched accent dots, aligned 2-column `Key → Value` grids, viewport edge clamping with directional arrows, and WCAG 1.4.13 `Esc` dismissal.
- **Live 5-Hour & Weekly Quota Gauges**
  - Direct local RPC polling with `forceRefresh` support, countdown timers, and circular donut gauges across model groups.
- **Auto-Detected Live Localization (`EN` / `PL`)**
  - Automatically detects your system/Electron locale via `navigator.language` (`pl*` → Polish, everything else → English) and provides a 1-click header toggle (`EN` / `PL`, shortcut `L`) that translates 100% of the UI, subagent live steps, tooltips, and Markdown reports instantly with zero reloads.
- **100% Local & Privacy-First**
  - Zero npm dependencies, zero telemetry, zero outbound network calls. Talks exclusively to Antigravity's local Language Server and reads your local `~/.gemini/antigravity/brain` transcripts.

---

## Screenshots

<p align="center">
  <img src="docs/images/topology-circuit.png" alt="Circuit Tree-Rail Subagent Topology" width="380" />
  <img src="docs/images/picker-dark.png" alt="Searchable Popover Conversation Picker" width="380" />
</p>

<p align="center">
  <img src="docs/images/agents-panel.png" alt="Parallel Subagent Gantt Timeline & Cards" width="768" />
</p>

---

## Installation

### Option 1: Direct `git clone` (Recommended — easiest updates)

**macOS / Linux:**
```bash
git clone https://github.com/DawidAd6/antigravity-internal-devtools.git ~/.gemini/config/plugins/telemetry-hud
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/DawidAd6/antigravity-internal-devtools.git "$env:USERPROFILE\.gemini\config\plugins\telemetry-hud"
```

Then restart Antigravity (or toggle **Internal DevTools** ON in **Plugins / Customizations**).

**Updating later:**
```bash
# macOS / Linux
git -C ~/.gemini/config/plugins/telemetry-hud pull
```
```powershell
# Windows (PowerShell)
git -C "$env:USERPROFILE\.gemini\config\plugins\telemetry-hud" pull
```

### Option 2: Installer Scripts (from a local clone or ZIP)

**macOS / Linux:**
```bash
chmod +x ./install-mac.sh && ./install-mac.sh
```

**Windows (PowerShell):**
```powershell
.\install-win.ps1
```

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `1` – `4` | Switch tabs (`Context` / `Agents` / `Analytics` / `Quota`) |
| `M` | Toggle **Basic** ↔ **Pro** mode |
| `L` | Switch interface language (**EN** ↔ **PL**) |
| `R` | Force refresh live data & quota |
| `↑` / `↓` / `Enter` / `Esc` | Navigate and close the Conversation Picker |
| `Esc` | Dismiss active hovercard tooltip |

---

## Architecture & Development

The UI is authored as clean, zero-dependency ES modules under `sidecars/telemetry-hud/ui/` and compiled by `build-bundle.mjs` into a single classic, CORS-free IIFE script (`app.js`) for full compatibility with Antigravity's `plugin://` / `SafeContentFrame` sidecar webview.

```text
sidecars/telemetry-hud/
├── main.mjs              # Antigravity SidecarApp SDK entrypoint & HTTP routes
├── data.mjs              # Local Language Server RPC client + transcript & /compact analyzer
├── pricing.mjs           # API-equivalent reference pricing ($ / 1M tokens)
├── index.html            # Sidecar webview shell
├── styles.css            # Native Antigravity design tokens, Container Queries, Dark/Light themes
├── build-bundle.mjs      # Zero-dependency bundler -> app.js
├── app.js                # Generated classic webview bundle
└── ui/
    ├── i18n.mjs          # Auto-detected EN/PL dictionaries & pluralization
    ├── formatters.mjs    # Numeric/duration formatters, localized copy, Markdown report generator
    ├── charts.mjs        # Arc Gauge, Donut, 10x10 Waffle, Smooth Spline, Stacked Bars, Gantt & Circuit Topology
    ├── conv-picker.mjs   # Searchable Popover Conversation Picker
    ├── tooltip.mjs       # Structured Glass Hovercard Tooltip
    ├── views-basic.mjs   # Non-technical Assistant views
    ├── views-pro.mjs     # Pro DevTools cockpit views
    ├── views-agents.mjs  # Dedicated Subagents / Team view
    └── controller.mjs    # State management, View Transitions, live subagent diff & toasts
```

After editing any file under `sidecars/telemetry-hud/ui/`, rebuild the classic webview bundle:

```bash
node sidecars/telemetry-hud/build-bundle.mjs
```

---

## Requirements

- **Google Antigravity** (macOS, Windows, or Linux) with Sidecar Plugins enabled
- **Node.js 18+** (bundled/available for Antigravity sidecars)

---

## License

[MIT](LICENSE)
