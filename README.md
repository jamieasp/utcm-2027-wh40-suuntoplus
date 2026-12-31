# UTCM 2027 WH40 — SuuntoPlus Sports App

Custom **SuuntoPlus Sports App** built for the **original Suunto Vertical** (280×280 MIP display, UI2) for **Ultra-Trail Chiang Mai (UTCM 2027) — WH40** (`40.7 km`, Sunday 10 Jan 2027, `03:00` ICT start).

## Features

- **PLAN (5:44:09) & FAST (5:15:00) Pacing Modes**
  - Switchable **on-watch** anytime via a **long-press of the bottom button (`down`)** (locked to prevent accidental taps, and avoids the upper button so it never interferes with Suunto route navigation).
  - Default mode can also be pre-set in `data.json` (`0` = `PLAN 5:44`, `1` = `FAST 5:15`).
- **Next Checkpoint + GPS Distance Remaining** (`SP01` → `FINISH`)
  - Checkpoints trigger strictly by **GPS distance** (with a `50 m` arrival buffer) rather than barometric elevation gain.
  - Triggers a full-screen green banner (`SP20 REACHED`, split delta, next phase cue) + watch beep/vibration (`Confirm`).
- **Hero Ahead/Behind Delta (`+/- MM:SS`)**
  - Large high-contrast center figure: **Green** when ahead (`< -00:15`), **White** when on pace (`±00:15`), **Red** when behind (`> +00:15`).
- **Terrain-Aware Finish ETA (Elapsed + Clock Time)**
  - Displays **both** projected total elapsed time and ICT finish clock time on one line, e.g. `ETA 5:12 (08:12)`.
  - Scales remaining terrain-adjusted segment target times (including *The Wall*) by your current pace ratio (clamped `0.65×–1.60×` after `0.5 km`) rather than extrapolating flat pace.
- **Distance-Triggered Phase Cues**
  - `SAVE LEGS` (`0.0–10.9 km`) → `THE WALL` (`10.9–18.4 km`) → `SUNRISE` (`18.4–24.6 km`) → `QUADS` (`24.6–29.0 km`) → `KEEP EATING` (`29.0–35.6 km`) → `HOME` (`35.6–40.7 km`).
- **Built-in 25-Minute Fuel Timer**
  - Live countdown at the bottom (`FUEL 25m`, switching to `FUEL 1:45` in yellow under 2 min).
  - Every `25 min`, triggers a full-screen yellow `FUEL NOW!` banner (`GEL #N` · `25m · EAT + DRINK`) + watch beep/vibration (`Interval`). Auto-dismisses after `12 s` (or short-press the bottom button to dismiss immediately).

## Watch Controls

| Button | Screen | Action |
| --- | --- | --- |
| **Bottom (`down`) — Long Press** | Main screen (`t.html`) | Toggle `PLAN 5:44` ↔ `FAST 5:15` (chimes to confirm) |
| **Bottom (`down`) — Short Press** | Alert banner (`p.html`) | Dismiss `FUEL NOW!` / `SPxx REACHED` banner early |
| **Middle (`next`)** | Any | Standard Suunto sport screen cycling (untouched) |
| **Top (`up`)** | Any | Standard Suunto behaviour (untouched for route navigation) |

## Race Card v20 Splits (`03:00` ICT Start)

| Checkpoint | Elapsed Dist | PLAN (`5:44:09`) | FAST (`5:15:00`) | Phase Cue |
| --- | ---: | --- | --- | --- |
| **SP01** | `10.9 km` | `1:22:00` (`04:22`) | `1:14:44` (`04:15`) | `SAVE LEGS` |
| **SP20** | `18.4 km` | `2:42:28` (`05:42`) | `2:28:21` (`05:28`) | `THE WALL` |
| **SP21** | `24.6 km` | `3:44:11` (`06:44`) | `3:24:52` (`06:25`) | `SUNRISE` |
| **SP22** | `29.0 km` | `4:18:42` (`07:18`) | `3:56:35` (`06:57`) | `QUADS` |
| **SP19** | `35.6 km` | `5:06:10` (`08:06`) | `4:40:07` (`07:40`) | `KEEP EATING` |
| **FINISH** | `40.7 km` | `5:44:09` (`08:44`) | `5:15:00` (`08:15`) | `HOME` |

## Testing & Sideloading to Suunto Vertical

### 1. Run Automated Logic & Contract Tests (Node.js)
```bash
node tests/simulate_race.js
```

### 2. Build & Test in VS Code SuuntoPlus Editor
1. Install the **SuuntoPlus Editor** extension (`Suunto.suuntoplus-editor`) in VS Code.
2. Open this repository folder in VS Code. The extension detects `manifest.json` automatically under **SuuntoPlus Apps**.
3. Click **Open in Simulator** and select the **Vertical (`o` — 280×280)** display to test sliders or replay a FIT/Suunto JSON workout file.
4. Click **Build Sports App** to generate the `.fea` package.

### 3. Sideload to Your Suunto Vertical
> **Important:** Close **SuuntoLink** and **pause/disable Suunto mobile app syncing** (or temporarily unpair the mobile app) while sideloaded — otherwise the Suunto mobile app will overwrite custom sideloaded `.fea` apps on the next sync.

1. Connect your Suunto Vertical via USB (or Bluetooth per SuuntoPlus Editor docs).
2. In VS Code under **SuuntoPlus Apps**, click **Deploy to Watch** (watch icon).
3. On your watch, select **Trail Running** → **Exercise options** → **SuuntoPlus** → enable **UTCM WH40**.
