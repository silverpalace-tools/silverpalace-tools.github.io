# AGENTS.md — Silver Palace Damage Calculator

## Project Overview
This workspace (`c:\Users\joshu\Desktop\scripts\SP\damage_calculator`) contains a static, GitHub Pages-hostable **Silver Palace Damage Calculator** web application, along with Python data-extraction scripts and reverse-engineered combat documentation.

## Key Reference Files
- **[GAME_MECHANICS_AND_DATA.md](./GAME_MECHANICS_AND_DATA.md)**: Complete documentation of Silver Palace game tables, stat calculation formulas (`OutsideAttributeData.lua`), combat damage pipeline, elemental resistance/armor profiles, character progression, skills, weapons (Motives), Epiphanies (Main Equipment), Sub-Equipment sets, and enemy scaling.
- **[missing_assets_fmodel.txt](./missing_assets_fmodel.txt)**: Missing textures and optional UE data/blueprint assets with exact `/Game/...` paths and FModel search hints so the user can extract and drop them in.

## External Source Directories (Read-Only Game Dumps)
> **Rule**: Never read thousands of Lua/JSON files directly into context! Always use Python scripts in `scripts/` to index, parse, and extract data.

- **Decoded Game Tables (87,414 JSONs)**: `C:\Users\joshu\Desktop\scripts\SP\tables\`
  - Core gameplay tables (~1,137 files); ignore per-ID cutscene/dialogue tables (`c_c_*`, `c_d_*`, `c_f_*`, `c_g_*`, `c_e1_*`, `c_a_*`, `c_b_*`, `c_ci_*`).
  - English localization: `tables\c_en.json` (`ID -> TransInfo`).
- **Decompiled Lua Scripts (7,300 files)**: `C:\Users\joshu\Desktop\scripts\SP\output_lua\`
  - Key stat/UI logic: `OutsideAttributeData.lua`, `OutsideAttributeContainer.lua`, `CharacterData.lua`, `MotiveData.lua`, `EquipmentData.lua`.
- **Exported UI Texture Atlas (1,405 PNGs)**: `C:\Users\joshu\AppData\Local\Temp\80a69ce8-c059-4ff9-bba2-eb0287fdf853_afd159eb031447c6c6125c1bc208c5508b4a5b00.zip.853\Output\Exports\SilverPalace\Content\UI\Common\Atlas\`

## Data Pipeline & App Architecture
- **`scripts/build_dataset.py`**: Reads the raw tables from `SP\tables\` and copies used PNGs from `Atlas\` into `public/assets/`, emitting clean JSON datasets into `src/data/` (characters, skills, engine hits, motives/weapons, epiphanies, sub-equipment sets, enemies, level curves, and asset manifest).
- **Web App (Vite + React + TypeScript)**:
  - Configured with `base: './'` in `vite.config.ts` so `dist/` deploys directly to GitHub Pages (with `.github/workflows/deploy.yml` included).
  - Pure calculation engine lives in `src/engine/damageCalculator.ts` (unit-tested and strictly typed).
  - On Windows PowerShell with restricted ExecutionPolicy, run `npm.cmd` / `npx.cmd` instead of `npm` / `npx`.

## Commands
- Regenerate game data & copy textures: `python scripts\build_dataset.py`
- Install dependencies: `npm.cmd install`
- Development server: `npm.cmd run dev`
- Production build (GitHub Pages): `npm.cmd run build`
- Run math/engine tests: `npm.cmd run test`

## FModel MCP (`fmodel`) Notes for Silver Palace
- `plu1337/fmodel-mcp` is installed at `%LOCALAPPDATA%\FModelMcp` and registered globally in `~/.gemini/config/mcp_config.json`.
- **Important**: Global Silver Palace uses **standard UE 5.4 (`game: "GAME_UE5_4"`)**, NOT the older `GAME_SilverPalace` profile.
- Always open the **root install directory** (`C:\Program Files\SilverPalaceLauncherGlobal\Silver Palace`) with `fmodel_open_game` and supply the main key from `https://formagginoo.github.io/silverpalace-keys/global/keys.json` (key GUID `00000000000000000000000000000000`) so `global.utoc` (in `Content\Paks`) and `PersistentDownloadDir\Paks` mount together (242,054+ files, `hasIoStoreGlobalData: true`).
