# Silver Palace Tools — Damage Calculator & Pull Tracker

A static, GitHub Pages-hosted web toolkit for **Silver Palace**, featuring a game-table-calibrated **Damage Calculator** and a **Revelation Pull Tracker** with optional **Firebase Global Community Stats**.

## Tools Included
1. **Damage Calculator (`#calculator`)**:
   - All 21 playable characters (Lv.1–80, Break 0–6, interactive 12-node Character Methods tree, C0–C6 Constellations).
   - 72 Motives, 29 live Epiphanies (1★–5★, refinement-scaling flower substats, 4 Ending Effect slots), 16 Sub-Equipment 4-slot Suits (64 pieces).
   - Stateful Rotation Simulator with dynamic stack/buff triggers, per-sub-hit floating damage breakdown, auto-calculated Vulnerability / Execution multiplier (`×100%`–`×150%`), and automatic Elemental Resonance (`BloodDamageElement`) gauge buildup & explosions.
   - 4-Character Team Builder + 87 Enemy & Boss profiles + Casual Mode Assist toggles + JSON/Markdown Export & Import.
2. **Pull Tracker (`#pulls`)**:
   - Imports `sp_pulls_<uid>.json` exported by `sp_pull_tracker.exe` (with direct Windows download from GitHub Releases).
   - Tracks exact Silver Palace guarantee counters (`100` Limited Character, `80` Limited Motive & Standard, `50` Debut Performance, `10` 4★ pity, off-rate 5★ non-reset rule, and Standard `200`-pull Opening Act Curation selector).
   - Smart duplicate-free merge across repeat exports, multi-UID switcher, searchable Pull History, and Character/Motive Collection showcase.
   - Optional **Firebase Firestore Global Community Stats** (anonymized SHA-256 UID hashes, global 5★ pity curve, per-banner drop rates, and most-pulled 5★ leaderboards).

## Local Development
```powershell
npm.cmd install
npm.cmd run dev
```

## Test & Build
```powershell
npm.cmd run test
npm.cmd run build
```

## GitHub Pages + Firebase Global Stats Setup
1. **Enable GitHub Pages**: Go to repo **Settings → Pages → Source → GitHub Actions**. Every push to `main` builds and deploys via `.github/workflows/deploy.yml`.
2. **Create Firebase Project**: Open [Firebase Console](https://console.firebase.google.com/), create a free Spark-plan project, and enable **Cloud Firestore** (Production mode).
3. **Publish Security Rules**: Copy the contents of [`firestore.rules`](./firestore.rules) into **Firestore Database → Rules** and click **Publish**.
4. **Connect to GitHub Actions**: In your GitHub repo go to **Settings → Secrets and variables → Actions → Variables** and add:
   - `VITE_FIREBASE_PROJECT_ID` = your Firebase Project ID
   - `VITE_FIREBASE_API_KEY` = your Firebase Web App API Key (optional, recommended)
5. **Re-run Deploy**: Go to **Actions → Deploy to GitHub Pages → Run workflow**.
