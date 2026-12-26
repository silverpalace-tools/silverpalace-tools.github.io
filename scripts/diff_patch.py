#!/usr/bin/env python3
"""
Silver Palace Patch Diff Checker
--------------------------------
Compares the current local game tables, archives, and built app datasets
against `patch_snapshot.json` (created by `python scripts/snapshot_patch.py`)
to show every newly added, modified, or removed file/entity in a new patch!
"""

from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from snapshot_patch import (
    IGNORE_TABLE_RE,
    SNAPSHOT_OUT,
    TABLES_DIR,
    hash_table_entry,
    load_app_entities,
    scan_game_archives,
)


def diff_dict_keys(old_map: dict, new_map: dict) -> tuple[list[str], list[str], list[str]]:
    old_k = set(old_map.keys())
    new_k = set(new_map.keys())
    added = sorted(new_k - old_k)
    removed = sorted(old_k - new_k)
    changed = sorted(k for k in (old_k & new_k) if old_map[k] != new_map[k])
    return added, removed, changed


def main() -> None:
    if not SNAPSHOT_OUT.exists():
        print(f"ERROR: {SNAPSHOT_OUT} not found. Run `python scripts/snapshot_patch.py` first.")
        sys.exit(1)

    baseline = json.loads(SNAPSHOT_OUT.read_text(encoding="utf-8"))
    print(f"Comparing against snapshot from: {baseline.get('generatedAt')}")

    # 1. Diff core tables
    table_paths = [
        p
        for p in sorted(TABLES_DIR.glob("*.json"))
        if not IGNORE_TABLE_RE.match(p.name)
    ] if TABLES_DIR.exists() else []
    max_workers = min(32, (os.cpu_count() or 8) * 2)
    cur_tables = {}
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        for name, meta in pool.map(hash_table_entry, table_paths):
            cur_tables[name] = meta

    t_add, t_rem, t_chg = diff_dict_keys(baseline.get("tables", {}), cur_tables)
    print(f"\n=== GAME TABLES ({len(cur_tables)} core tables) ===")
    print(f"  Added: {len(t_add)} | Changed: {len(t_chg)} | Removed: {len(t_rem)}")
    for k in t_add[:30]:
        print(f"  + TABLE: {k} ({cur_tables[k].get('rows')} rows)")
    for k in t_chg[:30]:
        old_r = baseline["tables"][k].get("rows")
        new_r = cur_tables[k].get("rows")
        print(f"  ~ TABLE: {k} (rows: {old_r} -> {new_r})")
    for k in t_rem[:20]:
        print(f"  - TABLE: {k}")

    # 2. Diff PAK/UTOC archives
    cur_arch = scan_game_archives()
    a_add, a_rem, a_chg = diff_dict_keys(baseline.get("archives", {}), cur_arch)
    print(f"\n=== GAME ARCHIVES ({len(cur_arch)} pak/utoc/ucas files) ===")
    print(f"  Added: {len(a_add)} | Changed: {len(a_chg)} | Removed: {len(a_rem)}")
    for k in a_add[:25]:
        print(f"  + ARCHIVE: {k} ({cur_arch[k]['size']:,} B)")
    for k in a_chg[:25]:
        print(f"  ~ ARCHIVE: {k} ({baseline['archives'][k]['size']:,} -> {cur_arch[k]['size']:,} B)")
    for k in a_rem[:15]:
        print(f"  - ARCHIVE: {k}")

    # 3. Diff extracted app entities (run build_dataset.py & build_map_dataset.py first after updating tables)
    old_ent = baseline.get("entities", {})
    cur_ent = load_app_entities()
    print("\n=== EXTRACTED APP ENTITIES (src/data/*.json) ===")
    for key in ("characters", "motives", "epiphanies", "suits", "enemies", "gachaBanners"):
        add, rem, chg = diff_dict_keys(old_ent.get(key, {}), cur_ent.get(key, {}))
        if add or rem or chg:
            print(f"  [{key}] +{len(add)} / ~{len(chg)} / -{len(rem)}")
            for x in add[:15]:
                print(f"    + {x}: {cur_ent[key][x]}")
            for x in rem[:10]:
                print(f"    - {x}: {old_ent[key][x]}")
        else:
            print(f"  [{key}] unchanged ({len(cur_ent.get(key, {}))})")

    old_pins = set(old_ent.get("map", {}).get("pinIds", []))
    cur_pins = set(cur_ent.get("map", {}).get("pinIds", []))
    p_add = sorted(cur_pins - old_pins)
    p_rem = sorted(old_pins - cur_pins)
    print(f"  [mapPins] total={len(cur_pins)} (+{len(p_add)} / -{len(p_rem)})")
    if p_add:
        print("    New pin IDs sample:", p_add[:20])
    if p_rem:
        print("    Removed pin IDs sample:", p_rem[:20])


if __name__ == "__main__":
    main()
