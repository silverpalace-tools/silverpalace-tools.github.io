import os
import re
import json
import base64
import shutil

SP_DIR = r"C:\Users\joshu\Desktop\scripts\SP"
TABLES_DIR = os.path.join(SP_DIR, "tables")
ATLAS_GEM_DIR = r"C:\Users\joshu\AppData\Local\Temp\80a69ce8-c059-4ff9-bba2-eb0287fdf853_afd159eb031447c6c6125c1bc208c5508b4a5b00.zip.853\Output\Exports\SilverPalace\Content\UI\Common\Atlas\Icon\Gem"

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DATA_DIR = os.path.join(ROOT_DIR, "src", "data")
OUT_CATALYST_ASSETS = os.path.join(ROOT_DIR, "public", "assets", "catalysts")

os.makedirs(OUT_DATA_DIR, exist_ok=True)
os.makedirs(OUT_CATALYST_ASSETS, exist_ok=True)


def load_table(name: str):
    with open(os.path.join(TABLES_DIR, name), "r", encoding="utf-8") as f:
        return json.load(f)


def decode_b64_if_needed(val: str) -> str:
    if (
        isinstance(val, str)
        and len(val) >= 12
        and " " not in val
        and all(c.isalnum() or c in "+/=" for c in val)
    ):
        try:
            raw = base64.b64decode(val, validate=True)
            txt = raw.decode("utf-8")
            if any(ch.isalpha() for ch in txt) and (" " in txt or "\n" in txt or "<" in txt):
                return txt
        except Exception:
            pass
    return val


en_map = {r["ID"]: decode_b64_if_needed(r.get("TransInfo", "")) for r in load_table("c_en.json")}
text_mask_map = {r["ID"]: r for r in load_table("c_textmasktable.json")}


def clean_rich_text(s: str) -> str:
    if not s:
        return ""
    s = decode_b64_if_needed(s)

    def repl_mask(m):
        mid = int(m.group(1))
        row = text_mask_map.get(mid)
        if row and row.get("AfterUnmaskIndex"):
            return en_map.get(row["AfterUnmaskIndex"], "")
        return ""

    s = re.sub(r'<TextMask\s+MaskID="(\d+)"\s*/?>', repl_mask, s)
    s = re.sub(r"<img[^>]*/>", "", s)
    s = re.sub(r"</?[a-zA-Z0-9_=\"#\-\s\.]*>", "", s)
    s = s.replace("\\n", "\n").replace("%%", "%")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in s.splitlines()]
    return "\n".join(ln for ln in lines if ln).strip()


def tr(tid) -> str:
    if tid is None:
        return ""
    if isinstance(tid, int):
        return clean_rich_text(en_map.get(tid, ""))
    if isinstance(tid, str) and tid.isdigit():
        return clean_rich_text(en_map.get(int(tid), tid))
    return clean_rich_text(str(tid))


def format_desc(template_id, params=None) -> str:
    txt = tr(template_id)
    if not txt:
        return ""
    flat_params = [str(p) for p in (params or [])]

    def repl_plural(m):
        idx = int(m.group(1))
        one_word = m.group(2)
        other_word = m.group(3)
        raw = flat_params[idx] if idx < len(flat_params) else "1"
        try:
            num = float(raw.replace("%", ""))
            return one_word if abs(num - 1.0) < 1e-6 else other_word
        except ValueError:
            return other_word

    txt = re.sub(r"\{(\d+)\}\|plural\(one=([^,)]+),other=([^)]+)\)", repl_plural, txt)
    for i, val in enumerate(flat_params):
        clean_val = val.strip()
        if clean_val.endswith("%"):
            txt = txt.replace("{" + str(i) + "}%", clean_val)
        txt = txt.replace("{" + str(i) + "}", clean_val)
    return txt.replace("%%", "%")


# Exact game-verified combat definitions (from c_affixatomtable.json & c_buffdata.json)
CATALYST_SPECS = {
    21501018: {
        "scope": "self",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+0.72% Charged Attack CRIT DMG / Predation stack (max +14.4%)",
        "stackConfig": {
            "label": "Predation",
            "min": 0,
            "max": 20,
            "defaultStacks": 20,
            "perStackAttr": "ATK_CriticalDamage",
            "perStackValue": 72,
            "attackTypes": ["ChargeAttack"],
        },
        "stats": {},
    },
    21501019: {
        "scope": "self",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+7.2% Resonance CRIT DMG on Basic / Charged / Skill",
        "stats": {"ATK_Abn_CriticalDamage": 720},
        "attackTypes": ["BasicAttack", "ChargeAttack", "SelfSkill", "AbnAttack"],
    },
    21501020: {
        "scope": "self",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "-10% ATK, +17.2% Skill DMG (or +17.2% Ultimate DMG)",
        "modes": [
            {
                "id": "primary",
                "label": "Compression (-10% ATK, +17.2% Skill DMG)",
                "shortLabel": "Compression (Skill)",
                "stats": {"ATK_Multi": -1000, "ATK_SelfSkillDamage_Add_Rate": 1720},
            },
            {
                "id": "alt",
                "label": "Internal Combustion (-10% ATK, +17.2% Ult DMG)",
                "shortLabel": "Combustion (Ult)",
                "stats": {"ATK_Multi": -1000, "ATK_UltimateDamage_Add_Rate": 1720},
            },
        ],
        "stats": {},
    },
    21501021: {
        "scope": "self",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+7.2% CRIT Rate (HP ≥ 80%) or -15% DEF (Misfire)",
        "modes": [
            {
                "id": "primary",
                "label": "Detonator (HP ≥ 80%: +7.2% CRIT Rate)",
                "shortLabel": "Detonator (+7.2% CR)",
                "stats": {"ATK_CriticalChance": 720},
            },
            {
                "id": "alt",
                "label": "Misfire (HP < 80%: -15% DEF)",
                "shortLabel": "Misfire (-15% DEF)",
                "stats": {"DEF_Multi": -1500},
            },
        ],
        "stats": {},
    },
    21501022: {
        "scope": "team",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+14.4% Team CRIT DMG (50s, after 6 Parry Anticipation)",
        "stats": {"ATK_CriticalDamage": 1440},
    },
    21501023: {
        "scope": "self",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+7.2% Resonance CRIT Rate (HP ≥ 80%) or -15% DEF",
        "modes": [
            {
                "id": "primary",
                "label": "Nitric Acid (HP ≥ 80%: +7.2% Res. CRIT)",
                "shortLabel": "Nitric (+7.2% Res CR)",
                "stats": {"ATK_Abn_CriticalChance": 720},
            },
            {
                "id": "alt",
                "label": "Volatilisation (HP < 80%: -15% DEF)",
                "shortLabel": "Volatil. (-15% DEF)",
                "stats": {"DEF_Multi": -1500},
            },
        ],
        "stats": {},
    },
    21501024: {
        "scope": "team",
        "synergyGroup": None,
        "elementKey": None,
        "summary": "+14.4% Team Resonance CRIT DMG (50s, after 6 Dodge Anticipation)",
        "stats": {"ATK_Abn_CriticalDamage": 1440},
    },
    21501025: {
        "scope": "team",
        "synergyGroup": "bleed",
        "elementKey": None,
        "summary": "+0.3% Team ATK / Devotion stack (10 base, 20 w/ Green Vitriol, 30 w/ Lotus Agate)",
        "stackConfig": {
            "label": "Devotion",
            "min": 0,
            "max": 40,
            "defaultStacks": 10,
            "perStackAttr": "ATK_Multi",
            "perStackValue": 30,
            "synergyBonusStacks": {"21501026": 10, "21501027": 10},
        },
        "stats": {},
    },
    21501026: {
        "scope": "synergy",
        "synergyGroup": "bleed",
        "elementKey": None,
        "summary": "Synergy (Bleed): +1 Devotion/s (doubles Wolframite to 20 stacks = +6% Team ATK)",
        "synergyWith": [21501025],
        "synergyNote": "+10 Devotion stacks on Wolframite (+3% extra Team ATK)",
        "stats": {},
    },
    21501027: {
        "scope": "synergy",
        "synergyGroup": "bleed",
        "elementKey": None,
        "summary": "Synergy (Bleed): Converts HP loss to heal & +1 Devotion/s (+3% extra Team ATK)",
        "synergyWith": [21501025],
        "synergyNote": "Heals Bleed & +10 Devotion stacks on Wolframite",
        "stats": {},
    },
    21501028: {
        "scope": "self",
        "synergyGroup": "jovian",
        "elementKey": "Gravity",
        "summary": "+1% Gravitas DMG / Stardust stack (max +12% Gravitas DMG)",
        "stackConfig": {
            "label": "Stardust",
            "min": 0,
            "max": 12,
            "defaultStacks": 12,
            "perStackAttr": "ATK_GravityDamage_Add_Rate",
            "perStackValue": 100,
        },
        "stats": {},
    },
    21501029: {
        "scope": "synergy",
        "synergyGroup": "jovian",
        "elementKey": "Gravity",
        "summary": "Synergy (Jovian): 2x Stardust/s & regains Jupiter at 12 stacks",
        "synergyWith": [21501028],
        "synergyNote": "2x Stardust gain & Jupiter refresh on Golden Topaz",
        "stats": {},
    },
    21501030: {
        "scope": "team",
        "synergyGroup": "jovian",
        "elementKey": "Gravity",
        "summary": "+3% Team DMG Bonus (50s, when ally triggers 12-stack Comet Impact)",
        "synergyWith": [21501028],
        "stats": {"ATK_Damage_Add_Rate": 300},
    },
    21501031: {
        "scope": "self",
        "synergyGroup": "thundercall",
        "elementKey": "Thunder",
        "summary": "+12% Fulmen DMG Bonus (10s, on Lightning Strike)",
        "stats": {"ATK_ThunderDamage_Add_Rate": 1200},
    },
    21501032: {
        "scope": "synergy",
        "synergyGroup": "thundercall",
        "elementKey": "Thunder",
        "summary": "Synergy (Thundercall): Halves Conductivity needed (16 → 8) & resets duration",
        "synergyWith": [21501031],
        "synergyNote": "8 stacks for Lightning Strike & resets Tourmaline duration",
        "stats": {},
    },
    21501033: {
        "scope": "team",
        "synergyGroup": "thundercall",
        "elementKey": "Thunder",
        "summary": "+3% Team DMG Bonus (50s, when ally triggers Lightning Strike)",
        "synergyWith": [21501031],
        "stats": {"ATK_Damage_Add_Rate": 300},
    },
    21501034: {
        "scope": "self",
        "synergyGroup": "scorch",
        "elementKey": "Fire",
        "summary": "+12% Ignis DMG Bonus (10s, on Flame Burst)",
        "stats": {"ATK_FireDamage_Add_Rate": 1200},
    },
    21501035: {
        "scope": "synergy",
        "synergyGroup": "scorch",
        "elementKey": "Fire",
        "summary": "Synergy (Scorch): 2x Anticipation gain & resets Scorch duration",
        "synergyWith": [21501034],
        "synergyNote": "2x Anticipation & resets Blaze Salts Scorch duration",
        "stats": {},
    },
    21501036: {
        "scope": "team",
        "synergyGroup": "scorch",
        "elementKey": "Fire",
        "summary": "+3% Team DMG Bonus (50s, when ally triggers Flame Burst)",
        "synergyWith": [21501034],
        "stats": {"ATK_Damage_Add_Rate": 300},
    },
    21501037: {
        "scope": "enemy",
        "synergyGroup": "trauma",
        "elementKey": None,
        "summary": "Trauma Debuff: Enemy takes +3% DMG (20s; 50s w/ Fluorescent Uranium)",
        "enemyDmgTakenPct": 3,
        "stats": {},
    },
    21501038: {
        "scope": "synergy",
        "synergyGroup": "trauma",
        "elementKey": None,
        "summary": "Synergy (Trauma): Extends Asphaltnium Trauma duration from 20s to 50s",
        "synergyWith": [21501037],
        "synergyNote": "Extends Asphaltnium Trauma (+3% DMG Taken) to 50s",
        "stats": {},
    },
}


def main():
    gems = load_table("p_gemtable.json")
    item_ui = {r["ID"]: r for r in load_table("c_itemuitable.json")}
    gem_types = {r["GemType"]: r for r in load_table("c_gemtypeconfig.json")}

    catalysts = []
    copied_icons = set()

    for g in sorted(gems, key=lambda x: x["ID"]):
        gid = g["ID"]
        spec = CATALYST_SPECS.get(gid)
        if not spec:
            print(f"WARNING: Unmapped catalyst ID {gid}")
            continue

        ui = item_ui.get(gid) or {}
        raw_icon = ui.get("Icon") or ""
        icon_base = raw_icon.split(".")[-1] if "." in raw_icon else os.path.basename(raw_icon)
        icon_rel = ""
        if icon_base:
            src_png = os.path.join(ATLAS_GEM_DIR, f"{icon_base}.png")
            dst_png = os.path.join(OUT_CATALYST_ASSETS, f"{icon_base}.png")
            if os.path.exists(src_png):
                if icon_base not in copied_icons:
                    shutil.copy2(src_png, dst_png)
                    copied_icons.add(icon_base)
                icon_rel = f"assets/catalysts/{icon_base}.png"
            else:
                print(f"WARNING: Missing icon {src_png}")

        gtype = g.get("GemType", 1)
        color_hex = (gem_types.get(gtype) or {}).get("GemTypeColor") or "B8A8D8"
        effect_tags = [tr(t) for t in (g.get("GemEffectTag") or []) if tr(t)]
        name = tr(g.get("GemName")) or tr(ui.get("Name"))
        desc = format_desc(g.get("GemDesc"), g.get("GemDescParams"))

        entry = {
            "id": gid,
            "name": name,
            "gemType": gtype,
            "color": f"#{color_hex}",
            "effectTag": effect_tags[0] if effect_tags else "General",
            "synergyGroup": spec.get("synergyGroup"),
            "scope": spec["scope"],
            "elementKey": spec.get("elementKey"),
            "icon": icon_rel,
            "summary": spec["summary"],
            "desc": desc,
            "stats": spec.get("stats", {}),
        }
        if spec.get("modes"):
            entry["modes"] = spec["modes"]
        if spec.get("stackConfig"):
            entry["stackConfig"] = spec["stackConfig"]
        if spec.get("attackTypes"):
            entry["attackTypes"] = spec["attackTypes"]
        if spec.get("enemyDmgTakenPct"):
            entry["enemyDmgTakenPct"] = spec["enemyDmgTakenPct"]
        if spec.get("synergyWith"):
            entry["synergyWith"] = spec["synergyWith"]
        if spec.get("synergyNote"):
            entry["synergyNote"] = spec["synergyNote"]

        catalysts.append(entry)

    out_path = os.path.join(OUT_DATA_DIR, "catalysts.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(catalysts, f, ensure_ascii=False, indent=2)
    print(f"Wrote {len(catalysts)} catalysts to {out_path}, copied {len(copied_icons)} orb icons.")

    # Also sync team-wide catalysts into teamBuffs.json (idempotently replacing cat_* entries)
    tb_path = os.path.join(OUT_DATA_DIR, "teamBuffs.json")
    with open(tb_path, "r", encoding="utf-8") as f:
        team_buffs = json.load(f)

    team_buffs = [tb for tb in team_buffs if not str(tb.get("id", "")).startswith("cat_")]

    cat_by_id = {c["id"]: c for c in catalysts}
    catalyst_team_buffs = [
        {
            "id": "cat_heavy_black_lead",
            "category": "Catalyst",
            "name": "Heavy Black Lead (Catalyst)",
            "source": "Reactor Catalyst · Parry",
            "desc": cat_by_id[21501022]["desc"],
            "icon": cat_by_id[21501022]["icon"],
            "catalystId": 21501022,
            "effects": {"critDmg": 14.4},
        },
        {
            "id": "cat_galena",
            "category": "Catalyst",
            "name": "Galena (Catalyst)",
            "source": "Reactor Catalyst · Dodge",
            "desc": cat_by_id[21501024]["desc"],
            "icon": cat_by_id[21501024]["icon"],
            "catalystId": 21501024,
            "effects": {"abnCritDmg": 14.4},
        },
        {
            "id": "cat_wolframite",
            "category": "Catalyst",
            "name": "Wolframite (10 Devotion)",
            "source": "Reactor Catalyst · Bleed",
            "desc": cat_by_id[21501025]["desc"],
            "icon": cat_by_id[21501025]["icon"],
            "catalystId": 21501025,
            "effects": {"atkPct": 3},
        },
        {
            "id": "cat_starbrite",
            "category": "Catalyst",
            "name": "Starbrite (Catalyst)",
            "source": "Reactor Catalyst · Jovian",
            "desc": cat_by_id[21501030]["desc"],
            "icon": cat_by_id[21501030]["icon"],
            "catalystId": 21501030,
            "effects": {"allDmg": 3},
        },
        {
            "id": "cat_aurum_sand",
            "category": "Catalyst",
            "name": "Aurum Sand (Catalyst)",
            "source": "Reactor Catalyst · Thundercall",
            "desc": cat_by_id[21501033]["desc"],
            "icon": cat_by_id[21501033]["icon"],
            "catalystId": 21501033,
            "effects": {"allDmg": 3},
        },
        {
            "id": "cat_rhodonite",
            "category": "Catalyst",
            "name": "Rhodonite (Catalyst)",
            "source": "Reactor Catalyst · Scorch",
            "desc": cat_by_id[21501036]["desc"],
            "icon": cat_by_id[21501036]["icon"],
            "catalystId": 21501036,
            "effects": {"allDmg": 3},
        },
        {
            "id": "cat_asphaltnium",
            "category": "Catalyst",
            "name": "Asphaltnium · Trauma (+3% DMG Taken)",
            "source": "Reactor Catalyst · Trauma Debuff",
            "desc": cat_by_id[21501037]["desc"],
            "icon": cat_by_id[21501037]["icon"],
            "catalystId": 21501037,
            "effects": {"enemyDmgTaken": 3},
        },
    ]

    team_buffs.extend(catalyst_team_buffs)
    with open(tb_path, "w", encoding="utf-8") as f:
        json.dump(team_buffs, f, ensure_ascii=False)
    print(f"Updated {tb_path} with {len(catalyst_team_buffs)} team-wide Catalyst buffs (total {len(team_buffs)}).")


if __name__ == "__main__":
    main()
