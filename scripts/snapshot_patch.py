#!/usr/bin/env python3
"""
Silver Palace Local Patch Snapshot Builder
------------------------------------------
Writes `patch_snapshot.json` (local-only, gitignored) recording:
  1. All core game JSON tables in SP/tables/ (SHA-256, byte size, row count)
  2. All PAK/UTOC/UCAS archive files in the Silver Palace install directory
  3. All extracted entities in src/data/*.json (characters, motives, epiphanies,
     suits, enemies, gacha banners, map pins, safes, catalysts, sewers, chest totals)

When a future Silver Palace patch drops, run:
    python scripts/diff_patch.py
to instantly see every added, changed, or removed table, archive, character,
weapon, enemy, chest, vault, or map pin!
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TABLES_DIR = Path(r"C:\Users\joshu\Desktop\scripts\SP\tables")
GAME_DIR = Path(r"C:\Program Files\SilverPalaceLauncherGlobal\Silver Palace")
DATA_DIR = ROOT / "src" / "data"
SNAPSHOT_OUT = ROOT / "patch_snapshot.json"

IGNORE_TABLE_RE = re.compile(r"^c_(c|d|f|g|e1|a|b|ci)_", re.IGNORECASE)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def hash_table_entry(path: Path) -> tuple[str, dict[str, Any]]:
    st = path.stat()
    digest = sha256_file(path)
    rows = None
    if st.st_size <= 30_000_000:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, (list, dict)):
                rows = len(data)
        except Exception:
            rows = None
    return (
        path.name,
        {
            "size": st.st_size,
            "sha256": digest,
            "rows": rows,
        },
    )


def scan_game_archives() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    if not GAME_DIR.exists():
        return out
    for ext in ("*.pak", "*.utoc", "*.ucas"):
        for p in GAME_DIR.rglob(ext):
            rel = str(p.relative_to(GAME_DIR)).replace("\\", "/")
            st = p.stat()
            out[rel] = {
                "size": st.st_size,
                "mtime": int(st.st_mtime),
            }
    return dict(sorted(out.items()))


def load_app_entities() -> dict[str, Any]:
    def load_d(name: str) -> Any:
        p = DATA_DIR / name
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None

    chars = load_d("characters.json") or []
    motives = load_d("motives.json") or []
    epiphanies = load_d("epiphanies.json") or []
    suits = load_d("suits.json") or []
    enemies = load_d("enemies.json") or []
    gacha = load_d("gacha.json") or {}
    map_data = load_d("mapData.json") or {}

    pins = map_data.get("pins") or []
    cat_counts: dict[str, int] = {}
    for p in pins:
        cat_counts[p["cat"]] = cat_counts.get(p["cat"], 0) + 1

    return {
        "characters": {str(c["id"]): c.get("name", "") for c in chars},
        "motives": {str(m["id"]): m.get("name", "") for m in motives},
        "epiphanies": {str(e["id"]): e.get("name", "") for e in epiphanies},
        "suits": {str(s["id"]): s.get("name", "") for s in suits},
        "enemies": {str(e["id"]): e.get("name", "") for e in enemies},
        "gachaBanners": {str(b["id"]): b.get("name", "") for b in (gacha.get("banners") or [])},
        "map": {
            "totalPins": len(pins),
            "categoryCounts": cat_counts,
            "tileFiles": sorted(t["file"] for t in (map_data.get("map", {}).get("tiles") or [])),
            "sewerIds": [s["id"] for s in (map_data.get("sewers") or [])],
            "pinIds": sorted(p["id"] for p in pins),
            "vaultCodes": {p["id"]: p.get("code", "") for p in pins if p.get("cat") == "vault_safe"},
            "catalysts": {p["id"]: p.get("name", "") for p in pins if p.get("cat") == "catalyst_boss"},
        },
    }


def main() -> None:
    print("Building local patch snapshot (multithreaded)...")
    table_paths = [
        p
        for p in sorted(TABLES_DIR.glob("*.json"))
        if not IGNORE_TABLE_RE.match(p.name)
    ] if TABLES_DIR.exists() else []

    max_workers = min(32, (os.cpu_count() or 8) * 2)
    tables_index: dict[str, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        for name, meta in pool.map(hash_table_entry, table_paths):
            tables_index[name] = meta

    archives_index = scan_game_archives()
    entities = load_app_entities()

    snapshot = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "tablesDir": str(TABLES_DIR),
        "gameDir": str(GAME_DIR),
        "summary": {
            "coreTablesCount": len(tables_index),
            "gameArchivesCount": len(archives_index),
            "characters": len(entities["characters"]),
            "motives": len(entities["motives"]),
            "epiphanies": len(entities["epiphanies"]),
            "suits": len(entities["suits"]),
            "enemies": len(entities["enemies"]),
            "mapPins": entities["map"]["totalPins"],
        },
        "entities": entities,
        "tables": tables_index,
        "archives": archives_index,
    }

    SNAPSHOT_OUT.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote local-only snapshot: {SNAPSHOT_OUT} ({SNAPSHOT_OUT.stat().st_size / 1024:.1f} KB)")
    print("Summary:", json.dumps(snapshot["summary"], indent=2))


if __name__ == "__main__":
    main()
