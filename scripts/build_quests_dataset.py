#!/usr/bin/env python3
"""
Silver Palace Quest & Reward Dataset Builder
--------------------------------------------
Extracts every player-facing quest from Silver Palace's decoded game tables:
- Main / Side / Character / Business / Advancement / Deduction / Rendezvous quests
  from c_tasktaskuitable.json + p_taskslist_questmain.json
- Open-World POI Exploration Quests (Perilous Personage, Casual Commissions,
  Borough Blitz, Mini Enigmas, Crisis Resolved, Collective Nightmares, Safes)
  from c_tasktaskuitable_poi.json + p_taskslist_poiquest.json + p_regionsequencetable_*.json
- Exact quest rewards from p_droptable_system.json / p_droptable_mono.json
  (matching UIFunctionLibrary:GetDropRewardShow in Lua)
- Trimmed 64x64 WebP reward item icons in public/assets/items/
Emits src/data/quests.json.
"""

from __future__ import annotations

import base64
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TABLES_DIR = Path(r"C:\Users\joshu\Desktop\scripts\SP\tables")
ATLAS_DIR = Path(
    r"C:\Users\joshu\AppData\Local\Temp\80a69ce8-c059-4ff9-bba2-eb0287fdf853_afd159eb031447c6c6125c1bc208c5508b4a5b00.zip.853\Output\Exports\SilverPalace\Content\UI\Common\Atlas"
)
EXPORT_ROOT = Path(r"C:\Users\joshu\AppData\Local\FModelMcp\Exports")

ITEMS_OUT = ROOT / "public" / "assets" / "items"
DATA_OUT = ROOT / "src" / "data" / "quests.json"


def load_table(name: str) -> Any:
    p = TABLES_DIR / name
    if not p.exists():
        return []
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f)


def to_map(rows: list[dict[str, Any]], key: str = "ID") -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    for r in rows or []:
        if isinstance(r, dict) and key in r:
            try:
                out[int(r[key])] = r
            except (ValueError, TypeError):
                pass
    return out


def decode_sp_text(raw: str) -> str:
    if not raw:
        return ""
    s = raw.strip()
    if len(s) >= 20 and " " not in s and re.fullmatch(r"[A-Za-z0-9+/=]+", s):
        try:
            decoded = base64.b64decode(s, validate=True).decode("utf-8")
            if sum(1 for ch in decoded if 32 <= ord(ch) <= 126 or ch in "\n\r\t") / max(1, len(decoded)) > 0.85:
                s = decoded
        except Exception:
            pass
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"[ \t]+", " ", s)
    lines = [l.strip() for l in s.splitlines()]
    return "\n".join(l for l in lines if l).strip()


def index_source_pngs() -> dict[str, Path]:
    stems: dict[str, Path] = {}
    # 1. Static Atlas dump first
    if ATLAS_DIR.exists():
        for p in ATLAS_DIR.rglob("*.png"):
            stems[p.stem] = p
    # 2. Newer FModel exports override older ones
    if EXPORT_ROOT.exists():
        dirs = sorted([d for d in EXPORT_ROOT.glob("export-*") if d.is_dir()], key=lambda d: d.stat().st_mtime)
        for d in dirs:
            for p in d.rglob("*.png"):
                stems[p.stem] = p
    return stems


def convert_item_icon(stem: str, src: Path, out_name: str) -> tuple[str, str]:
    dst = ITEMS_OUT / out_name
    im = Image.open(src).convert("RGBA")
    bbox = im.getbbox()
    if bbox:
        cropped = im.crop(bbox)
        side = max(cropped.width, cropped.height)
        pad = max(2, round(side * 0.06))
        canvas = side + pad * 2
        sq = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
        sq.paste(cropped, ((canvas - cropped.width) // 2, (canvas - cropped.height) // 2))
        im = sq
    if im.width != 80 or im.height != 80:
        im = im.resize((80, 80), Image.Resampling.LANCZOS)
    im.save(dst, "WEBP", quality=90, method=4)
    return (stem, f"assets/items/{out_name}")


def build_quests() -> None:
    ITEMS_OUT.mkdir(parents=True, exist_ok=True)

    en_raw = load_table("c_en.json")
    ten_raw = load_table("c_task_en.json")
    en: dict[str, str] = {str(r["ID"]): str(r.get("TransInfo", "")) for r in en_raw if isinstance(r, dict) and "ID" in r}
    ten: dict[str, str] = {str(r["ID"]): str(r.get("TransInfo", "")) for r in ten_raw if isinstance(r, dict) and "ID" in r}

    def tr(val: Any) -> str:
        if not val:
            return ""
        s = str(val)
        raw = ten.get(s) or en.get(s) or ""
        return decode_sp_text(raw)

    # Support tables
    ttype_ui = to_map(load_table("c_tasktypeuitable.json"))
    tset_ui = to_map(load_table("c_tasksetuitable.json"))
    drop_sys = to_map(load_table("p_droptable_system.json"))
    drop_mono = to_map(load_table("p_droptable_mono.json"))
    drop_base = to_map(load_table("p_droptable.json"))
    item_ui = to_map(load_table("c_itemuitable.json"))
    item_p = to_map(load_table("p_itemtable.json"))
    subregions = to_map(load_table("c_subregiondata.json"))
    safe_ids = {int(r["ID"]) for r in load_table("c_safetable.json") if isinstance(r, dict) and "ID" in r}

    # Region sequence categorization for POI quests (exact in-game Exploration categories!)
    poi_seq_cat: dict[int, tuple[str, str]] = {}
    POI_TYPE_MAP = {
        4: ("poi_catalyst", "Perilous Personage"),
        5: ("poi_enigma", "Mini Enigma"),
        9: ("poi_enigma", "Mini Enigma"),
        8: ("poi_blitz", "Borough Blitz"),
        13: ("poi_stronghold", "Crisis Resolved"),
        14: ("poi_nightmare", "Collective Nightmares"),
        1: ("poi_commission", "Casual Commissions"),
    }
    for fn in ("p_regionsequencetable_morgue.json", "p_regionsequencetable_four.json", "p_regionsequencetable_dayfair.json"):
        for seq in load_table(fn):
            st = seq.get("Type")
            if st not in POI_TYPE_MAP:
                continue
            cid, clabel = POI_TYPE_MAP[st]
            dist_name = tr(seq.get("SubRegionName"))
            for tid in seq.get("ParamID") or []:
                poi_seq_cat[int(tid)] = (cid, dist_name or "")

    def resolve_drop(drop_id: int) -> list[tuple[int, int]]:
        if not drop_id:
            return []
        # Exact Lua priority from UIFunctionLibrary:GetDropRewardShow
        row = drop_sys.get(drop_id) or drop_mono.get(drop_id) or drop_base.get(drop_id)
        if not row:
            return []
        show_type = row.get("ShowType", 1)
        raw_list = row.get("FixedDrop") if show_type == 1 else (row.get("RewardShow") or row.get("FixedDrop"))
        if not raw_list:
            raw_list = row.get("FixedDrop") or row.get("RewardShow") or []
        out: list[tuple[int, int]] = []
        for entry in raw_list:
            parts = str(entry).split("=")
            if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
                out.append((int(parts[0]), int(parts[1])))
        return out

    # Step descriptions lookup (for optional quest objective preview)
    act_ui_main = to_map(load_table("c_taskactionsuitable.json"))
    act_ui_poi = to_map(load_table("c_taskactionuitable_poi.json"))
    steps_main = to_map(load_table("p_tasksteps_questmain.json"))
    steps_poi = to_map(load_table("p_tasksteps_poiquest.json"))

    def extract_objectives(step_ids: list[int], steps_tbl: dict[int, Any], act_tbl: dict[int, Any], limit: int = 8) -> list[str]:
        objs: list[str] = []
        seen: set[str] = set()
        for sid in step_ids or []:
            st = steps_tbl.get(int(sid)) or {}
            for aid in st.get("actions") or []:
                au = act_tbl.get(int(aid)) or {}
                txt = tr(au.get("action_description"))
                if txt and txt not in seen and len(txt) <= 140:
                    seen.add(txt)
                    objs.append(txt)
                    if len(objs) >= limit:
                        return objs
        return objs

    # Collect all quests
    quests: list[dict[str, Any]] = []
    used_item_ids: set[int] = set()

    # Category palette aligned with DESIGN.md & c_tasktypeuitable.json
    QUEST_CATEGORIES = [
        {"id": "major", "name": "Major Cases", "group": "Story & Quests", "color": "#f3d99d", "desc": "Main story investigation chapters across Silvernia."},
        {"id": "anecdote", "name": "Anecdote Quests", "group": "Story & Quests", "color": "#38bdf8", "desc": "Side stories and district mysteries unlocked across the city."},
        {"id": "private", "name": "Private Requests", "group": "Story & Quests", "color": "#c084fc", "desc": "Character-focused personal story quests."},
        {"id": "deduction", "name": "Curious Deduction", "group": "Story & Quests", "color": "#93c5fd", "desc": "Multi-stage detective mysteries and case files."},
        {"id": "business", "name": "Business Expansion", "group": "Story & Quests", "color": "#4ade80", "desc": "Commercial district, bounty, and progression quests."},
        {"id": "advancement", "name": "Advancement Tests", "group": "Story & Quests", "color": "#facc15", "desc": "Mental Breakthrough rank-up trials (I–VI)."},
        {"id": "rendezvous", "name": "Rendezvous Invitations", "group": "Story & Quests", "color": "#e879f9", "desc": "Companion hangout invitations and character moments."},
        {"id": "poi_catalyst", "name": "Perilous Personage", "group": "World Exploration", "color": "#f59e0b", "desc": "Powerful Adversary boss encounters that drop Reactor Catalysts."},
        {"id": "poi_stronghold", "name": "Crisis Resolved", "group": "World Exploration", "color": "#f43f5e", "desc": "Stronghold liberation encounters."},
        {"id": "poi_nightmare", "name": "Collective Nightmares", "group": "World Exploration", "color": "#a855f7", "desc": "Collective Nightmare domain anomalies."},
        {"id": "poi_commission", "name": "Casual Commissions", "group": "World Exploration", "color": "#60a5fa", "desc": "Local citizens' open-world requests."},
        {"id": "poi_blitz", "name": "Borough Blitz", "group": "World Exploration", "color": "#fb923c", "desc": "Timed combat challenges across districts."},
        {"id": "poi_enigma", "name": "Mini Enigmas & Vaults", "group": "World Exploration", "color": "#22d3ee", "desc": "Open-world puzzles and combination safes."},
        {"id": "poi_other", "name": "Other World Encounters", "group": "World Exploration", "color": "#94a3b8", "desc": "Additional open-world POI activities."},
    ]

    TYPE_ID_TO_CAT = {
        1: "major",
        2: "anecdote",
        3: "private",
        4: "business",
        5: "advancement",
        7: "deduction",
        8: "rendezvous",
    }

    # 1. QuestMain quests (c_tasktaskuitable.json + p_taskslist_questmain.json)
    qm_map = to_map(load_table("p_taskslist_questmain.json"))
    tui_rows = load_table("c_tasktaskuitable.json")

    seen_quest_keys: set[tuple[str, str, str, tuple[tuple[int, int], ...]]] = set()
    for u in tui_rows:
        tid = int(u["ID"])
        tt = int(u.get("task_type") or 0)
        cat_id = TYPE_ID_TO_CAT.get(tt)
        if not cat_id:
            continue
        name = tr(u.get("task_name"))
        if not name or "test" in name.lower():
            continue

        qm = qm_map.get(tid) or {}
        # Prefer ui_reward_id (exact game UI display), fallback to quest reward_id
        rid = int(u.get("ui_reward_id") or qm.get("reward_id") or 0)
        rewards = resolve_drop(rid)

        # Skip internal hidden sub-tasks unless they carry an explicit unique reward
        if u.get("hide_inpanel") and not rewards:
            continue

        subhead = tr(u.get("task_subhead"))
        desc = tr(u.get("task_desc"))
        area = tr(u.get("TaskAreaName"))
        set_id = u.get("task_setid")
        chapter = tr(tset_ui.get(int(set_id), {}).get("task_set_name")) if set_id else ""
        if chapter.lower().startswith("test"):
            chapter = ""

        # Deduplicate split internal scenes that have identical (cat, name, subhead, rewards)
        dedup_key = (cat_id, name, subhead, tuple(rewards))
        if dedup_key in seen_quest_keys:
            continue
        seen_quest_keys.add(dedup_key)

        for iid, _ in rewards:
            used_item_ids.add(iid)

        objs = extract_objectives(qm.get("steps") or [], steps_main, act_ui_main, limit=6)
        quests.append({
            "id": tid,
            "source": "main",
            "cat": cat_id,
            "name": name,
            "subhead": subhead,
            "chapter": chapter,
            "area": area,
            "desc": desc,
            "objectives": objs,
            "rewards": [{"id": iid, "qty": qty} for iid, qty in rewards],
        })

    # 2. World POI Exploration Quests (c_tasktaskuitable_poi.json + p_taskslist_poiquest.json)
    poi_qm_map = to_map(load_table("p_taskslist_poiquest.json"))
    poi_ui_rows = load_table("c_tasktaskuitable_poi.json")

    for u in poi_ui_rows:
        tid = int(u["ID"])
        name = tr(u.get("task_name"))
        if not name or name.isdigit():
            continue
        qm = poi_qm_map.get(tid) or {}
        rid = int(u.get("ui_reward_id") or qm.get("reward_id") or 0)
        rewards = resolve_drop(rid)

        # Keep all POI quests that either have rewards or belong to a tracked region sequence
        seq_info = poi_seq_cat.get(tid)
        if not rewards and not seq_info:
            continue

        cat_id = seq_info[0] if seq_info else ("poi_enigma" if tid in safe_ids else "poi_other")
        sub_id = int(u.get("SubregionID") or 0)
        area = (seq_info[1] if seq_info and seq_info[1] else "") or (
            tr(subregions.get(sub_id, {}).get("NameID")) if sub_id in subregions else ""
        )
        desc = tr(u.get("task_desc")) or tr(u.get("tasktarget_desc"))
        objs = extract_objectives(qm.get("steps") or [], steps_poi, act_ui_poi, limit=4)

        for iid, _ in rewards:
            used_item_ids.add(iid)

        quests.append({
            "id": tid,
            "source": "poi",
            "cat": cat_id,
            "name": name,
            "subhead": "Combination Vault / Safe" if tid in safe_ids else "",
            "chapter": "",
            "area": area,
            "desc": desc,
            "objectives": objs,
            "rewards": [{"id": iid, "qty": qty} for iid, qty in rewards],
        })

    # Build Items dictionary & convert all referenced icons to trimmed WebP in parallel
    src_pngs = index_source_pngs()
    items_dict: dict[str, dict[str, Any]] = {}
    to_convert: list[tuple[str, Path, str]] = []
    queued_stems: set[str] = set()

    for iid in sorted(used_item_ids):
        ui_row = item_ui.get(iid) or {}
        p_row = item_p.get(iid) or {}
        name = tr(ui_row.get("Name") or ui_row.get("NameID")) or f"Item #{iid}"
        rare = int(ui_row.get("Rare") or p_row.get("Rare") or 1)
        ic_path = str(ui_row.get("Icon") or "")
        stem = ic_path.split("/")[-1].split(".")[0] if ic_path else ""

        rel_icon = ""
        if iid == 1 and (ROOT / "public" / "assets" / "map" / "icons" / "icon_ounce.webp").exists():
            rel_icon = "assets/map/icons/icon_ounce.webp"
        elif iid == 770002 and (ROOT / "public" / "assets" / "map" / "icons" / "icon_reactor_crystal.webp").exists():
            rel_icon = "assets/map/icons/icon_reactor_crystal.webp"
        elif stem and stem in src_pngs:
            out_name = f"{stem}.webp"
            rel_icon = f"assets/items/{out_name}"
            if stem not in queued_stems:
                queued_stems.add(stem)
                to_convert.append((stem, src_pngs[stem], out_name))

        items_dict[str(iid)] = {
            "id": iid,
            "name": name,
            "rarity": max(1, min(5, rare)),
            "icon": rel_icon,
        }

    if to_convert:
        max_workers = min(32, (os.cpu_count() or 8) * 2)
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            list(pool.map(lambda args: convert_item_icon(*args), to_convert))
        print(f"Converted {len(to_convert)} quest reward item icons -> {ITEMS_OUT}")

    # Attach counts to categories & compute grand totals
    cat_counts: dict[str, int] = {}
    total_rc = 0
    total_ounce = 0
    total_exp = 0
    for q in quests:
        cat_counts[q["cat"]] = cat_counts.get(q["cat"], 0) + 1
        for rw in q["rewards"]:
            if rw["id"] == 770002:
                total_rc += rw["qty"]
            elif rw["id"] == 1:
                total_ounce += rw["qty"]
            elif rw["id"] == 770004:
                total_exp += rw["qty"]

    categories = [
        {**c, "count": cat_counts.get(c["id"], 0)}
        for c in QUEST_CATEGORIES
        if cat_counts.get(c["id"], 0) > 0
    ]

    output = {
        "summary": {
            "totalQuests": len(quests),
            "questsWithRewards": sum(1 for q in quests if q["rewards"]),
            "totalReactorCrystals": total_rc,
            "totalOunce": total_ounce,
            "totalExp": total_exp,
        },
        "categories": categories,
        "items": items_dict,
        "quests": quests,
    }

    DATA_OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_OUT, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, separators=(",", ":"))

    missing_icons = [it["name"] for it in items_dict.values() if not it["icon"]]
    print(f"Wrote {DATA_OUT} ({DATA_OUT.stat().st_size / 1024:.1f} KB)")
    print(f"Total quests: {len(quests)} (with rewards: {output['summary']['questsWithRewards']})")
    print(f"Grand totals -> Reactor Crystals: {total_rc:,} | Ounce: {total_ounce:,} | EXP: {total_exp:,}")
    print(f"Reward items: {len(items_dict)} (missing icons: {len(missing_icons)})")
    if missing_icons:
        print("  Missing icons:", missing_icons)
    for c in categories:
        print(f"  [{c['group']:17s}] {c['name']:26s}: {c['count']:4d}")


if __name__ == "__main__":
    build_quests()
