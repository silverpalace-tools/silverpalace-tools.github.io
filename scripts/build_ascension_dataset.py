"""Build Silver Palace Ascension & Material Farming Planner dataset + WebP material icons.

Reads official game tables from C:\\Users\\joshu\\Desktop\\scripts\\SP\\tables\\
and FModel-exported material PNGs, outputting:
  - public/assets/materials/*.webp (96x96 crisp material icons)
  - src/data/ascensionData.json (items, recipes, EXP curves, character & motive upgrade costs, map targets)
"""

from __future__ import annotations

import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
TABLES = Path(r"C:\Users\joshu\Desktop\scripts\SP\tables")
EXPORT_ROOT = Path(r"C:\Users\joshu\AppData\Local\FModelMcp\Exports")
MAT_ICONS_OUT = ROOT / "public" / "assets" / "materials"
OUT_JSON = ROOT / "src" / "data" / "ascensionData.json"


def load_table(name: str) -> list[dict[str, Any]]:
    with open(TABLES / name, "r", encoding="utf-8") as f:
        return json.load(f)


def build_tr() -> dict[str, str]:
    return {str(r["ID"]): str(r.get("TransInfo") or "") for r in load_table("c_en.json")}


STAT_LABELS: dict[str, str] = {
    "ATK_Multi": "ATK%",
    "MAXHP_Multi": "HP%",
    "DEF_Multi": "DEF%",
    "ATK_CriticalChance": "CRIT Rate",
    "ATK_CriticalDamage": "CRIT DMG",
    "ATK_FireDamage_Add_Rate": "Ignis DMG",
    "ATK_IceDamage_Add_Rate": "Glacies DMG",
    "ATK_ThunderDamage_Add_Rate": "Fulmen DMG",
    "ATK_DarkDamage_Add_Rate": "Gravitas DMG",
    "ATK_PoisonDamage_Add_Rate": "Radiatio DMG",
    "ATK_LightDamage_Add_Rate": "Alba DMG",
    "ATK_PhysicalDamage_Add_Rate": "Ferrugo DMG",
    "EnergyRecover_Rate": "Energy Regen",
    "HealBonus_Rate": "Healing Bonus",
    "BreakDamage_Add_Rate": "Break DMG",
}

SKILL_SLOT_NAMES: dict[int, str] = {
    1: "Standard Attack",
    2: "Skill",
    3: "Ultimate",
    4: "Tactical Assault",
    5: "Passive",
}


def find_exported_icon_pngs() -> dict[str, Path]:
    found: dict[str, Path] = {}
    if not EXPORT_ROOT.exists():
        return found
    for p in EXPORT_ROOT.rglob("*.png"):
        stem = p.stem.lower()
        # Prefer newest export
        if stem not in found or p.stat().st_mtime > found[stem].stat().st_mtime:
            found[stem] = p
    return found


def convert_icon(src: Path, dst: Path) -> None:
    im = Image.open(src).convert("RGBA")
    bbox = im.getbbox()
    if bbox:
        cropped = im.crop(bbox)
        side = max(cropped.width, cropped.height)
        pad = max(2, round(side * 0.06))
        sq = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
        sq.paste(cropped, ((sq.width - cropped.width) // 2, (sq.height - cropped.height) // 2))
        im = sq
    if im.width != 96 or im.height != 96:
        im = im.resize((96, 96), Image.Resampling.LANCZOS)
    im.save(dst, "WEBP", quality=90, method=4)


def get_item_meta_and_map(
    iid: int,
    name: str,
    rare: int,
) -> tuple[str, str, dict[str, str] | None, int]:
    """Return (group, sourceLabel, mapTarget, expValue)."""
    if iid == 1:
        return (
            "currency",
            "Daily Routine · Funds Gathering",
            {"category": "daily_routine", "pinId": "npc_12030001"},
            0,
        )

    char_exp_vals = {11201001: 2000, 11201002: 5000, 11201003: 10000, 11201004: 20000}
    if iid in char_exp_vals:
        return (
            "exp_char",
            "Daily Routine · Combat Training",
            {"category": "daily_routine", "pinId": "npc_104115"},
            char_exp_vals[iid],
        )

    motive_exp_vals = {12220001: 1600, 12230001: 4000, 12240001: 8000, 12250001: 16000}
    if iid in motive_exp_vals:
        return (
            "exp_motive",
            "Daily Routine · Motive Analysis",
            {"category": "daily_routine", "pinId": "npc_104114"},
            motive_exp_vals[iid],
        )

    pe_map = {
        11740001: ("Potential Exploration · Experimentum Ignis", "pe_20601"),
        11740002: ("Potential Exploration · Experimentum Glaciei", "pe_20602"),
        11740003: ("Potential Exploration · Experimentum Fulminis", "pe_20603"),
        11740004: ("Potential Exploration · Experimentum Gravitatis", "pe_20604"),
        11740005: ("Potential Exploration · Experimentum Radiationis", "pe_20605"),
        11740006: ("Potential Exploration · Experimentum Albi", "pe_20606"),
        11740007: ("Potential Exploration · Experimentum Ferruginis", "pe_20607"),
    }
    if iid in pe_map:
        src_lbl, pid = pe_map[iid]
        return ("boss", src_lbl, {"category": "potential_exploration", "pinId": pid}, 0)

    spec_map = {
        41030001: ("Open-World Gathering · Golden Bough Mistletoe", "mat_mistletoe"),
        41030002: ("Open-World Gathering · Recyclable Whitesand", "mat_whitesand"),
        41030003: ("Open-World Gathering · Ephemeral Electrified Core", "mat_core"),
        41030004: ("Open-World Gathering · Can Conch", "mat_conch"),
    }
    if iid in spec_map:
        src_lbl, cat = spec_map[iid]
        return ("specialty", src_lbl, {"category": cat}, 0)

    # Method Mastery materials: 1140{1..6}00{1..4}
    if 11401000 <= iid <= 11406999:
        family = (iid // 1000) % 10
        mm_map = {
            1: ("Method Mastery · Hero's Path", "npc_104103"),
            2: ("Method Mastery · Guardian's Resilience", "npc_104104"),
            3: ("Method Mastery · Outlaw's Determination", "npc_104105"),
            4: ("Method Mastery · Victim's Decree", "npc_104107"),
            5: ("Method Mastery · Saviour's Aid", "npc_104108"),
            6: ("Method Mastery · Witness's Verdict", "npc_104106"),
        }
        src_lbl, pid = mm_map.get(family, ("Method Mastery", "npc_104103"))
        return ("method", src_lbl, {"category": "method_mastery", "pinId": pid}, 0)

    # Enemy Drop families: 140{2..5}000{1..5}
    if 14020000 <= iid <= 14059999:
        fam = iid % 10
        enemy_map = {
            1: ("Enemy Drops · Werewolves", "farm_werewolf"),
            2: ("Enemy Drops · MISS Members", "farm_miss"),
            3: ("Enemy Drops · UMI Security Personnel", "farm_umi"),
            4: ("Enemy Drops · Street Punksters", "farm_punkster"),
            5: ("Enemy Drops · Automata", "farm_automaton"),
        }
        src_lbl, cat = enemy_map.get(fam, ("Enemy Drops", "farm_werewolf"))
        return ("enemy", src_lbl, {"category": cat}, 0)

    if iid == 11300001:
        return (
            "weekly",
            "Case Review · Farewells and Cinders (Weekly Boss)",
            None,
            0,
        )
    if iid == 11300002:
        return (
            "weekly",
            "Case Review · The Eternal and the Ephemeral (Weekly Boss)",
            None,
            0,
        )
    if iid == 11300000:
        return ("weekly", "Events / Shop / Battle Pass (Rare Crown)", None, 0)

    if 11500000 <= iid <= 11509999:
        return ("key", "Motive Max-Break Key · In-Game Exchange / Shop", None, 0)

    return ("other", "Game Rewards / Synthesis", None, 0)


def main() -> None:
    en = build_tr()
    items_p = {r["ID"]: r for r in load_table("p_itemtable.json")}
    items_c = {r["ID"]: r for r in load_table("c_itemuitable.json")}
    compose_cost = {r["ID"]: r for r in load_table("p_itemcomposecosttable.json")}

    # Build direct 3->1 upgrade synthesis map (same-family tier-up only, ignoring cross-family conversion)
    craft_from: dict[int, dict[str, int]] = {}
    for rec in load_table("p_itemcomposerecipetable.json"):
        res_id = int(rec.get("ResultItemID") or 0)
        cids = rec.get("ComposeCostID") or []
        if len(cids) != 1:
            continue
        c = compose_cost.get(cids[0])
        if not c:
            continue
        src_ids = c.get("CostItemID") or []
        cnt = int(c.get("CostItemCount") or 0)
        if len(src_ids) == 1 and cnt > 1:
            craft_from[res_id] = {"itemId": int(src_ids[0]), "count": cnt}

    # Load playable characters & motives from our existing built datasets
    chars_json = json.loads((ROOT / "src" / "data" / "characters.json").read_text(encoding="utf-8"))
    motives_json = json.loads((ROOT / "src" / "data" / "motives.json").read_text(encoding="utf-8"))
    playable_char_ids = {int(c["id"]) for c in chars_json}
    playable_motive_ids = {int(m["id"]) for m in motives_json}
    char_by_id = {int(c["id"]): c for c in chars_json}

    p_chars = {int(r["ID"]): r for r in load_table("p_charactertable.json")}
    p_breaks = load_table("p_breaktemplatetable.json")
    p_tskills = load_table("p_talentskillcontenttable.json")
    p_tattrs = load_table("p_talentattributecontenttable.json")
    p_motives = {int(r["ID"]): r for r in load_table("p_motivetable.json")}
    p_mbreaks = load_table("p_motivebreaktemplatetable.json")

    used_item_ids: set[int] = {
        1,
        11201001, 11201002, 11201003, 11201004,
        12220001, 12230001, 12240001, 12250001,
    }

    # Character Break caps: break 0..6 -> [20, 30, 40, 50, 60, 70, 80]
    char_level_caps = [20, 30, 40, 50, 60, 70, 80]
    motive_level_caps = [20, 30, 40, 50, 60, 70, 80, 80]

    # Index breaks by template
    cbreaks_by_tpl: dict[int, list[dict[str, Any]]] = {}
    for r in p_breaks:
        cbreaks_by_tpl.setdefault(int(r["Template_Id"]), []).append(r)
    for rows in cbreaks_by_tpl.values():
        rows.sort(key=lambda x: int(x["BreakLevel"]))

    mbreaks_by_tpl: dict[int, list[dict[str, Any]]] = {}
    for r in p_mbreaks:
        mbreaks_by_tpl.setdefault(int(r["TemplateID"]), []).append(r)
    for rows in mbreaks_by_tpl.values():
        rows.sort(key=lambda x: int(x["BreakLevel"]))

    tskills_by_char: dict[int, dict[int, list[dict[str, Any]]]] = {}
    for r in p_tskills:
        cid = int(r["CharacterID"])
        nid = int(r["NodeID"])
        tskills_by_char.setdefault(cid, {}).setdefault(nid, []).append(r)

    tattrs_by_char: dict[int, list[dict[str, Any]]] = {}
    for r in p_tattrs:
        tattrs_by_char.setdefault(int(r["CharacterID"]), []).append(r)

    characters_out: dict[str, Any] = {}
    for cid in sorted(playable_char_ids):
        pc = p_chars.get(cid)
        if not pc:
            continue
        tpl_id = int(pc["Break_Up_TemplateID"])
        rare = int(pc.get("Rare_Type") or char_by_id[cid].get("rarity") or 5)

        breaks_list = []
        for r in cbreaks_by_tpl.get(tpl_id, []):
            blv = int(r["BreakLevel"])
            iids = r.get("CostItemID") or []
            icnts = r.get("CostItemCount") or []
            ounce = int(r.get("CostCurrency") or 0)
            if not iids and ounce == 0:
                continue
            pairs = []
            for iid, cnt in zip(iids, icnts):
                iid_i, cnt_i = int(iid), int(cnt)
                used_item_ids.add(iid_i)
                pairs.append([iid_i, cnt_i])
            breaks_list.append({
                "fromBreak": blv,
                "toBreak": blv + 1,
                "atLevel": char_level_caps[blv] if blv < len(char_level_caps) else 80,
                "ounce": ounce,
                "items": pairs,
            })

        # Skills (NodeID 1..5)
        skills_list = []
        char_skill_names = {}
        for sk in char_by_id[cid].get("skills") or []:
            # Map skill types/names if available
            st = int(sk.get("type") or 0)
            if st and st not in char_skill_names:
                char_skill_names[st] = sk.get("name") or SKILL_SLOT_NAMES.get(st, f"Skill {st}")
        for nid in sorted(tskills_by_char.get(cid, {}).keys()):
            rows = sorted(tskills_by_char[cid][nid], key=lambda x: int(x["Level"]))
            steps = []
            for r in rows:
                iids = r.get("ItemIDList") or []
                icnts = r.get("ItemCountList") or []
                ounce = int(r.get("MoneyCount") or 0)
                pairs = []
                for iid, cnt in zip(iids, icnts):
                    iid_i, cnt_i = int(iid), int(cnt)
                    used_item_ids.add(iid_i)
                    pairs.append([iid_i, cnt_i])
                steps.append({
                    "step": int(r["Level"]),  # 1 = Lv1->Lv2, ..., 9 = Lv9->Lv10 (or 1 = unlock passive)
                    "reqBreak": int(r.get("BreakLevel") or 0),
                    "ounce": ounce,
                    "items": pairs,
                })
            is_passive = nid == 5 or len(steps) == 1
            skills_list.append({
                "nodeId": nid,
                "label": SKILL_SLOT_NAMES.get(nid, f"Skill {nid}"),
                "skillName": char_skill_names.get(nid, SKILL_SLOT_NAMES.get(nid, f"Skill {nid}")),
                "isPassive": is_passive,
                "maxLevel": 1 if is_passive else len(steps) + 1,
                "steps": steps,
            })

        # Stat Method Nodes (NodeID 6..17)
        attr_list = []
        for r in sorted(tattrs_by_char.get(cid, []), key=lambda x: int(x["NodeID"])):
            iids = r.get("ItemIDList") or []
            icnts = r.get("ItemCountList") or []
            ounce = int(r.get("MoneyCount") or 0)
            pairs = []
            for iid, cnt in zip(iids, icnts):
                iid_i, cnt_i = int(iid), int(cnt)
                used_item_ids.add(iid_i)
                pairs.append([iid_i, cnt_i])
            atype = str(r.get("AttributeType") or "")
            aval = float(r.get("AttributeValue") or 0) / 100.0
            stat_lbl = f"{STAT_LABELS.get(atype, atype)} +{aval:.2f}".rstrip("0").rstrip(".") + "%"
            attr_list.append({
                "nodeId": int(r["NodeID"]),
                "label": stat_lbl,
                "ounce": ounce,
                "items": pairs,
            })

        characters_out[str(cid)] = {
            "rarity": rare,
            "breaks": breaks_list,
            "skills": skills_list,
            "attrNodes": attr_list,
        }

    # Motives
    motives_out: dict[str, Any] = {}
    for mid in sorted(playable_motive_ids):
        pm = p_motives.get(mid)
        if not pm:
            continue
        tpl_id = int(pm["BreakTemplateID"])
        rare = int(pm.get("Rare") or 5)
        breaks_list = []
        for r in mbreaks_by_tpl.get(tpl_id, []):
            blv = int(r["BreakLevel"])
            iids = r.get("CostItemID") or []
            icnts = r.get("CostItemCount") or []
            ounce = int(r.get("CostCurrency") or 0)
            if not iids and ounce == 0:
                continue
            pairs = []
            for iid, cnt in zip(iids, icnts):
                iid_i, cnt_i = int(iid), int(cnt)
                used_item_ids.add(iid_i)
                pairs.append([iid_i, cnt_i])
            breaks_list.append({
                "fromBreak": blv,
                "toBreak": blv + 1,
                "atLevel": motive_level_caps[blv] if blv < len(motive_level_caps) else 80,
                "ounce": ounce,
                "items": pairs,
            })
        motives_out[str(mid)] = {
            "rarity": rare,
            "breaks": breaks_list,
        }

    # EXP curves (level L -> L+1 cost stored at index L-1; levels 1..79)
    char_exp_curve: dict[str, dict[str, list[int]]] = {}
    for r in sorted(load_table("p_levelupcosttable.json"), key=lambda x: (int(x["Rare"]), int(x["Level"]))):
        rk = str(int(r["Rare"]))
        char_exp_curve.setdefault(rk, {"exp": [], "ounce": []})
        char_exp_curve[rk]["exp"].append(int(r.get("MaxExp") or 0))
        char_exp_curve[rk]["ounce"].append(int(r.get("Money") or 0))

    motive_exp_curve: dict[str, dict[str, list[int]]] = {}
    for r in sorted(load_table("p_motivelevelcosttable.json"), key=lambda x: (int(x["Rare"]), int(x["Level"]))):
        rk = str(int(r["Rare"]))
        motive_exp_curve.setdefault(rk, {"exp": [], "ounce": []})
        motive_exp_curve[rk]["exp"].append(int(r.get("MaxExp") or 0))
        motive_exp_curve[rk]["ounce"].append(int(r.get("Money") or 0))

    # Convert all material icons to WebP
    MAT_ICONS_OUT.mkdir(parents=True, exist_ok=True)
    exported_pngs = find_exported_icon_pngs()
    items_out: dict[str, Any] = {}
    icon_tasks: list[tuple[Path, Path]] = []

    for iid in sorted(used_item_ids):
        p = items_p.get(iid) or {}
        c = items_c.get(iid) or {}
        name = en.get(str(c.get("Name")), f"Item #{iid}")
        rare = int(p.get("Rare") or c.get("Rare") or 1)
        group, source_label, map_target, exp_val = get_item_meta_and_map(iid, name, rare)

        raw_ic = str(c.get("Icon") or "")
        stem = raw_ic.split(".")[-1].lower() if raw_ic else ""
        icon_rel = ""
        if stem in exported_pngs:
            dst = MAT_ICONS_OUT / f"{iid}.webp"
            icon_tasks.append((exported_pngs[stem], dst))
            icon_rel = f"assets/materials/{iid}.webp"

        entry: dict[str, Any] = {
            "id": iid,
            "name": name,
            "rarity": rare,
            "group": group,
            "icon": icon_rel,
            "sourceLabel": source_label,
        }
        if map_target:
            entry["mapTarget"] = map_target
        else:
            menu_hints = {
                11300001: "Not on the overworld map — open ESC-Menu → Detective's Gauntlets → Case Review → Farewells and Cinders (Weekly Boss).",
                11300002: "Not on the overworld map — open ESC-Menu → Detective's Gauntlets → Case Review → The Eternal and the Ephemeral (Weekly Boss).",
                11300000: "Not a map drop — obtained from limited-time Events, Battle Pass milestones, and the in-game Exchange Shop.",
                11500003: "Not a map drop — obtained from the in-game Exchange Shop / Motive breakthrough rewards (used for 3★ Motive Lv.80 final break).",
                11500004: "Not a map drop — obtained from the in-game Exchange Shop / Motive breakthrough rewards (used for 4★ Motive Lv.80 final break).",
                11500005: "Not a map drop — obtained from the in-game Exchange Shop / Events (used for 5★ Motive Lv.80 final break).",
            }
            if iid in menu_hints:
                entry["menuHint"] = menu_hints[iid]
        if exp_val > 0:
            entry["expValue"] = exp_val
        if iid in craft_from and craft_from[iid]["itemId"] in used_item_ids:
            entry["craftFrom"] = craft_from[iid]
        items_out[str(iid)] = entry

    with ThreadPoolExecutor(max_workers=16) as pool:
        futs = [pool.submit(convert_icon, s, d) for s, d in icon_tasks]
        for f in futs:
            f.result()

    payload = {
        "charLevelCaps": char_level_caps,
        "motiveLevelCaps": motive_level_caps,
        "charExpCurve": char_exp_curve,
        "motiveExpCurve": motive_exp_curve,
        "items": items_out,
        "characters": characters_out,
        "motives": motives_out,
    }
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Built {OUT_JSON.name} ({OUT_JSON.stat().st_size / 1024:.1f} KB): "
        f"{len(items_out)} items ({len(icon_tasks)} WebP icons), "
        f"{len(characters_out)} characters, {len(motives_out)} motives"
    )


if __name__ == "__main__":
    main()
