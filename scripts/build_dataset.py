import os
import re
import base64
import json
import shutil
from collections import defaultdict

SP_DIR = r"C:\Users\joshu\Desktop\scripts\SP"
TABLES_DIR = os.path.join(SP_DIR, "tables")
ATLAS_DIR = r"C:\Users\joshu\AppData\Local\Temp\80a69ce8-c059-4ff9-bba2-eb0287fdf853_afd159eb031447c6c6125c1bc208c5508b4a5b00.zip.853\Output\Exports\SilverPalace\Content\UI\Common\Atlas"

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DATA_DIR = os.path.join(ROOT_DIR, "src", "data")
OUT_ASSETS_DIR = os.path.join(ROOT_DIR, "public", "assets")

os.makedirs(OUT_DATA_DIR, exist_ok=True)
os.makedirs(OUT_ASSETS_DIR, exist_ok=True)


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


# Load localization (automatically decoding any Base64-encoded TransInfo entries)
en_map = {r["ID"]: decode_b64_if_needed(r.get("TransInfo", "")) for r in load_table("c_en.json")}
text_mask_map = {r["ID"]: r for r in load_table("c_textmasktable.json")}


def clean_rich_text(s: str) -> str:
    if not s:
        return ""
    s = decode_b64_if_needed(s)
    # Replace <TextMask MaskID="X"> with unmasked English text
    def repl_mask(m):
        mid = int(m.group(1))
        row = text_mask_map.get(mid)
        if row and row.get("AfterUnmaskIndex"):
            return en_map.get(row["AfterUnmaskIndex"], "")
        return ""
    s = re.sub(r'<TextMask\s+MaskID="(\d+)"\s*/?>', repl_mask, s)
    # Strip UE rich text tags like <color=...>, </>, <span ...>, <S_White22_0.3>, <img .../>
    s = re.sub(r"<img[^>]*/>", "", s)
    s = re.sub(r"</?[a-zA-Z0-9_=\"#\-\s\.]*>", "", s)
    s = s.replace("\\n", "\n").replace("%%", "%")
    # Preserve paragraph line breaks while collapsing excess horizontal whitespace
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
    flat_params = []
    if params:
        if len(params) == 1 and isinstance(params[0], str) and "$" in params[0]:
            flat_params = params[0].split("$")
        else:
            flat_params = [str(p) for p in params]

    # Resolve UE plural syntax like {0}|plural(one=stack,other=stacks)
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
        # Avoid double %% when param already ends with % and template has {i}%
        if clean_val.endswith("%"):
            txt = txt.replace("{" + str(i) + "}%", clean_val)
            txt = txt.replace("{" + str(i) + "}s", clean_val.rstrip("%") + "s")
        txt = txt.replace("{" + str(i) + "}", clean_val)
        txt = txt.replace("%" + str(i + 1) + "$s", clean_val)
    return txt.replace("%%", "%")


# Index Atlas PNGs
atlas_by_rel = {}
atlas_by_base = defaultdict(list)
for root, _, files in os.walk(ATLAS_DIR):
    for fn in files:
        if fn.lower().endswith(".png"):
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, ATLAS_DIR).replace("\\", "/")
            atlas_by_rel[rel.lower()] = (rel, full)
            atlas_by_base[os.path.splitext(fn)[0].lower()].append((rel, full))

copied_assets = {}


def stage_asset(ue_path: str, category: str) -> str:
    """Resolve an Unreal path or asset basename from Atlas and copy to public/assets/<category>/."""
    if not ue_path:
        return ""
    s = str(ue_path).strip()
    if "." in s.split("/")[-1]:
        s = s.rsplit(".", 1)[0]
    found = None
    prefix = "/Game/UI/Common/Atlas/"
    if s.startswith(prefix):
        rel = (s[len(prefix):] + ".png").lower()
        if rel in atlas_by_rel:
            found = atlas_by_rel[rel]
    if not found:
        base = s.split("/")[-1].lower()
        if base in atlas_by_base:
            found = atlas_by_base[base][0]
    if not found:
        # Check if already staged/exported into public/assets/<category>/ (e.g. via FModel MCP)
        base = s.split("/")[-1].lower()
        pre_staged = os.path.join(OUT_ASSETS_DIR, category, f"{base}.png")
        if os.path.exists(pre_staged):
            return f"assets/{category}/{base}.png"
        return ""
    rel, src_full = found
    fname = os.path.basename(rel)
    dest_rel = f"{category}/{fname}"
    dest_full = os.path.join(OUT_ASSETS_DIR, category, fname)
    if dest_rel not in copied_assets:
        os.makedirs(os.path.dirname(dest_full), exist_ok=True)
        shutil.copy2(src_full, dest_full)
        copied_assets[dest_rel] = src_full
    return f"assets/{dest_rel}"


# Parse tuple strings like "(0.1992,0.2151,...)"
def parse_float_tuple(s) -> list:
    if not s or not isinstance(s, str):
        return []
    inner = s.strip().strip("()")
    if not inner:
        return []
    out = []
    for part in inner.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            out.append(float(part))
        except ValueError:
            out.append(0.0)
    return out


# Parse menu formula like "18.11%*2 +7.24% +9.66%*3" or "342.27%$30"
def parse_menu_formula(raw: str):
    """Returns list of (pct_decimal, count), plus optional flat add."""
    if not raw:
        return [], 0.0
    s = str(raw).strip()
    flat_add = 0.0
    # Handle $ flat value suffix like "342.27%$30"
    if "$" in s:
        parts = s.split("$", 1)
        s = parts[0]
        m_flat = re.search(r"([0-9]+(?:\.[0-9]+)?)", parts[1])
        if m_flat:
            flat_add = float(m_flat.group(1))
    terms = []
    for m in re.finditer(r"([0-9]+(?:\.[0-9]+)?)%(?:\s*\*\s*(\d+))?", s):
        val = float(m.group(1)) / 100.0
        cnt = int(m.group(2)) if m.group(2) else 1
        terms.append((val, cnt))
    return terms, flat_add


def normalize_element(raw: str) -> str:
    s = (raw or "").strip().replace(" ", "")
    mapping = {
        "Fire": "Fire",
        "Ice": "Ice",
        "Thunder": "Thunder",
        "Gravity": "Gravity",
        "Radiation": "Radiation",
        "Silver": "Silver",
        "Burst": "Silver",
        "BlackIron": "BlackIron",
        "Corrosion": "BlackIron",
    }
    return mapping.get(s, s or "Silver")


# ---------------------------------------------------------------------------
# 0. AFFIX & BUFF DECODER (for automatic passive stat extraction)
# ---------------------------------------------------------------------------
affix_table = {r["ID"]: r.get("AffixAtoms", []) for r in load_table("c_affixtable.json")}
affix_atoms = {r["ID"]: r for r in load_table("c_affixatomtable.json")}
buff_rows = load_table("c_buffdata.json")
buff_by_buffid = {}
buff_by_rowid = {}
for r in buff_rows:
    bid = r.get("BuffID")
    if bid is not None and (bid not in buff_by_buffid or r.get("Buff_Level") == 1):
        buff_by_buffid[bid] = r
    buff_by_rowid[r["ID"]] = r

STAT_KEY_ALIASES = {
    "ATK_CriticalChance_Add": "ATK_CriticalChance",
    "ATK_CriticalDamage_Add": "ATK_CriticalDamage",
    "ATK_Abn_CriticalChance_Add": "ATK_Abn_CriticalChance",
    "ATK_Abn_CriticalDamage_Add": "ATK_Abn_CriticalDamage",
    "ATK_IgnoreTargetDefence_Add": "ATK_IgnoreTargetDefence",
    "ATK_NonBreakDamage_Add": "ATK_NonBreakDamage",
    "ATK_Pursue_BreakDEF_Add": "ATK_Pursue_BreakDEF",
    "Liquid_AbsorbRate_Add": "Liquid_AbsorbRate",
}

KNOWN_STAT_KEYS = {
    "ATK_Add", "ATK_Multi", "MAXHP_Add", "MAXHP_Multi", "DEF_Add", "DEF_Multi",
    "ATK_CriticalChance", "ATK_CriticalDamage", "ATK_Abn_CriticalChance", "ATK_Abn_CriticalDamage",
    "ATK_Damage_Add_Rate", "ATK_ElementDamage_Add_Rate", "ATK_PhysicalDamage_Add_Rate",
    "ATK_FireDamage_Add_Rate", "ATK_IceDamage_Add_Rate", "ATK_ThunderDamage_Add_Rate",
    "ATK_GravityDamage_Add_Rate", "ATK_RadiationDamage_Add_Rate",
    "ATK_SilverDamage_Add_Rate", "ATK_BlackIronDamage_Add_Rate",
    "ATK_BasicAttackDamage_Add_Rate", "ATK_ChargedAttackDamage_Add_Rate",
    "ATK_SelfSkillDamage_Add_Rate", "ATK_ChainSkillDamage_Add_Rate",
    "ATK_ExecutionDamage_Add_Rate", "ATK_UltimateDamage_Add_Rate", "ATK_StrafeDamage_Add_Rate",
    "ATK_BasicAttack_Add_Rate", "ATK_ChargedAttack_Add_Rate",
    "ATK_Execution_Add_Rate", "ATK_Ultimate_Add_Rate",
    "ATK_FinalDamage_Add_Rate", "ATK_FinalDamage_Add_Value",
    "ATK_IgnoreTargetDefence", "ATK_NonBreakDamage", "ATK_Pursue_BreakDEF", "ATK_Pursue_Catalyst",
    "ATK_Heal_Add_Rate", "Liquid_AbsorbRate", "ATK_AbnElem_Master",
    "DEF_Fire_Res", "DEF_Ice_Res", "DEF_Thunder_Res", "DEF_Gravity_Res",
    "DEF_Radiation_Res", "DEF_Silver_Res", "DEF_BlackIron_Res",
}


def canonical_stat_key(raw: str):
    if not raw:
        return None
    k = STAT_KEY_ALIASES.get(raw, raw)
    return k if k in KNOWN_STAT_KEYS else None


def decode_affix_stats(affix_ids) -> dict:
    """Extract direct & full-stack conditional stat bonuses from AffixIDs -> Atoms -> Buffs."""
    stats = defaultdict(float)
    if not affix_ids:
        return {}
    if isinstance(affix_ids, int):
        affix_ids = [affix_ids]
    visited_buffs = set()
    for aid in affix_ids:
        for atom_id in affix_table.get(aid, []):
            atom = affix_atoms.get(atom_id)
            if not atom:
                continue
            beh = str(atom.get("Behavior", ""))
            # Direct stat modifiers: 30001[@1,Stat,Val,...], 30002[...], or 31036[0,Stat,Val]
            for m in re.finditer(r"(?:3000[12]|31036)\[[^,\]]+,\s*([A-Za-z0-9_]+),\s*(-?[0-9]+(?:\.[0-9]+)?)", beh):
                st = canonical_stat_key(m.group(1))
                val = float(m.group(2))
                if st:
                    stats[st] += val
            # Buff application: 30005[@1,BuffID,...]
            for m in re.finditer(r"30005\[[^,\]]+,\s*(\d+)", beh):
                bid = int(m.group(1))
                if bid in visited_buffs:
                    continue
                visited_buffs.add(bid)
                # Prefer BuffID lookup (avoids collision with unrelated row IDs like 150101)
                b = buff_by_buffid.get(bid) or buff_by_rowid.get(bid)
                if not b:
                    continue
                # Respect stack limit (Source_Limit_Any) for stacking combat buffs (e.g. 10 stacks)
                max_stacks = b.get("Source_Limit_Any") or 1
                if not isinstance(max_stacks, (int, float)) or max_stacks < 1 or max_stacks > 20:
                    max_stacks = 1
                for idx in range(1, 6):
                    t_key = f"ChangeAttribute_{idx}_Type"
                    v_key = f"ChangeAttribute_{idx}_Value"
                    st = canonical_stat_key(b.get(t_key))
                    val = b.get(v_key)
                    if st and val is not None:
                        try:
                            stats[st] += float(val) * max_stacks
                        except (TypeError, ValueError):
                            pass
    return {k: round(v, 4) for k, v in stats.items() if abs(v) > 1e-6}


# ---------------------------------------------------------------------------
# 1. ELEMENTS & IDENTITIES
# ---------------------------------------------------------------------------
ELEMENT_KEY_BY_ID = {
    1: "Fire",
    2: "Ice",
    3: "Thunder",
    4: "Gravity",
    5: "Radiation",
    6: "Silver",
    7: "BlackIron",
}

elements = []
elements_by_id = {}
for r in load_table("c_characterelementtable.json"):
    eid = r["ID"]
    item = {
        "id": eid,
        "key": ELEMENT_KEY_BY_ID.get(eid, "Silver"),
        "name": tr(r.get("ElementName")),
        "color": r.get("Color", "#888888"),
        "icon": stage_asset(r.get("ElementIconColor") or r.get("ElementIcon"), "elements"),
        "iconMono": stage_asset(r.get("ElementIcon"), "elements"),
    }
    elements.append(item)
    elements_by_id[eid] = item

identities = []
identities_by_id = {}
for r in load_table("c_identitytable.json"):
    iid = r["ID"]
    item = {
        "id": iid,
        "name": tr(r.get("Name")),
        "desc": tr(r.get("Desc")),
        "icon": stage_asset(r.get("IconPath"), "identities"),
        "whiteIcon": stage_asset(r.get("WhiteIconPath"), "identities"),
    }
    identities.append(item)
    identities_by_id[iid] = item


# ---------------------------------------------------------------------------
# 2. CHARACTERS, TALENTS, CONSTELLATIONS, SKILLS & ENGINE DAMAGE HITS
# ---------------------------------------------------------------------------
p_chars = {r["ID"]: r for r in load_table("p_charactertable.json")}
c_chars = {r["ID"]: r for r in load_table("c_characterclienttable.json")}
dev_attrs = {r["ID"]: r for r in load_table("p_developattributetable.json")}
fixed_attrs = {r["ID"]: r for r in load_table("c_fixedattributetable.json")}

p_skill_growth = {r["ID"]: r for r in load_table("p_skillgrowthtable.json")}
c_skill_ui = {r["ID"]: r for r in load_table("c_skillgrowthuitable.json")}
c_skill_details = {r["ID"]: r for r in load_table("c_skilldetailstable.json")}
c_skill_fmt = {r["ID"]: r for r in load_table("c_skilldetailsformattable.json")}
c_damage_info = {r["ID"]: r for r in load_table("c_damageinfo.json")}

# Group talent attribute nodes by character (with exact 5-branch Character Methods topology)
TALENT_NODE_META = {
    6:  {"branch": 1, "tier": 1, "unlockLevel": 1},
    7:  {"branch": 2, "tier": 1, "unlockLevel": 10},
    8:  {"branch": 3, "tier": 1, "unlockLevel": 20},
    9:  {"branch": 4, "tier": 1, "unlockLevel": 30},
    10: {"branch": 5, "tier": 1, "unlockLevel": 40},
    11: {"branch": 1, "tier": 2, "unlockLevel": 50},
    12: {"branch": 2, "tier": 2, "unlockLevel": 55},
    13: {"branch": 3, "tier": 2, "unlockLevel": 60},
    14: {"branch": 4, "tier": 2, "unlockLevel": 65},
    15: {"branch": 5, "tier": 2, "unlockLevel": 70},
    16: {"branch": 2, "tier": 3, "unlockLevel": 75},
    17: {"branch": 4, "tier": 3, "unlockLevel": 80},
}
for tn in load_table("p_talentnodetable.json"):
    nid = tn.get("NodeID")
    if nid in TALENT_NODE_META:
        TALENT_NODE_META[nid]["unlockLevel"] = tn.get("UnlockLevel", TALENT_NODE_META[nid]["unlockLevel"])

talent_attrs_by_char = defaultdict(list)
for r in load_table("p_talentattributecontenttable.json"):
    nid = r["NodeID"]
    meta_n = TALENT_NODE_META.get(nid, {"branch": 1, "tier": 1, "unlockLevel": 1})
    talent_attrs_by_char[r["CharacterID"]].append({
        "nodeId": nid,
        "branch": meta_n["branch"],
        "tier": meta_n["tier"],
        "unlockLevel": meta_n["unlockLevel"],
        "attr": r["AttributeType"],
        "value": r["AttributeValue"],
    })
for cid_k in talent_attrs_by_char:
    talent_attrs_by_char[cid_k].sort(key=lambda x: x["nodeId"])

# Group constellations by character
p_const_by_char = defaultdict(list)
c_const_map = {r["ID"]: r for r in load_table("c_constellationtable.json")}
for r in load_table("p_constellationtable.json"):
    cid = r["CharacterID"]
    cc = c_const_map.get(r["ID"], {})
    affix_ids = r.get("AffixID") or []
    p_const_by_char[cid].append({
        "id": r["ID"],
        "point": r["Point"],
        "name": tr(cc.get("Name")),
        "desc": format_desc(cc.get("EffectDescription"), cc.get("EffectDescriptionParams")),
        "affixIds": affix_ids,
        "parsedStats": decode_affix_stats(affix_ids),
    })

# Stage constellation number badges (1..6)
const_num_icons = {}
for pt in range(1, 7):
    const_num_icons[pt] = stage_asset(f"T_Constellation_Activated_Num_{pt}", "ui")

SKILL_TYPE_LABELS = {
    1: "Standard Attack",
    2: "Skill",
    3: "Ultimate",
    4: "Tactical Assault",
    5: "Passive",
    6: "Passive",
}


def build_skill_entry(skill_id: int, char_elem_key: str):
    pg = p_skill_growth.get(skill_id, {})
    ui = c_skill_ui.get(skill_id, {})
    stype = pg.get("Type", 1)
    damage_ids = pg.get("DamageIDs") or []

    # Build raw engine hits
    hits = []
    for did in damage_ids:
        d = c_damage_info.get(did)
        if not d:
            continue
        scales = parse_float_tuple(d.get("Lev_DamageScales"))
        adds = parse_float_tuple(d.get("Lev_DamageAdds"))
        res_buildup = parse_float_tuple(d.get("BloodDamageElement"))
        if not scales:
            scales = [0.0] * 20
        elif len(scales) < 20:
            scales = scales + [scales[-1]] * (20 - len(scales))
        if not adds:
            adds = [0.0] * 20
        elif len(adds) < 20:
            adds = adds + [adds[-1]] * (20 - len(adds))
        if not res_buildup:
            res_buildup = [0.0] * 20
        elif len(res_buildup) < 20:
            res_buildup = res_buildup + [res_buildup[-1]] * (20 - len(res_buildup))

        hits.append({
            "id": did,
            "calType": d.get("DamageCalType", "Normal"),
            "attackType": d.get("AttackSkillType", "BasicAttack"),
            "element": normalize_element(d.get("BloodDamageType") or char_elem_key),
            "subType": d.get("DamageSubType", "Default"),
            "sourceAttr": d.get("SourceAttribute", "Causer_ATK"),
            "scales": [round(x, 6) for x in scales[:20]],
            "adds": [round(x, 4) for x in adds[:20]],
            "resBuildup": [round(x, 2) for x in res_buildup[:20]],
            "purseRate": float(d.get("Purse_Rate") or 0.0),
            "stunHit": float(d.get("Stun_Hit") or 0.0),
            "stagger": float(d.get("Stagger_Value") or 0.0),
            "energy": float(d.get("LightBleed_EnergyAmount") or 0.0),
        })

    # Reconcile named menu lines (DetailsID) with engine hits for full 20-level scaling!
    methods = []
    used_hit_indices = set()
    detail_ids = ui.get("DetailsID") or []
    for det_id in detail_ids:
        det = c_skill_details.get(det_id)
        if not det:
            continue
        fmt = c_skill_fmt.get(det.get("FormatID"), {})
        move_name = tr(fmt.get("Name")) or f"Move #{det_id}"
        vals = det.get("Values") or []
        if not vals:
            continue
        lv1_str = str(vals[0])
        terms, flat1 = parse_menu_formula(lv1_str)
        if not terms:
            continue

        # Try to match each term's Lv.1 value against hits from c_damageinfo to get true 20-level curve,
        # exact AttackSkillType, SourceAttribute, Element, FlatAdd, Stun, Stagger!
        matched_hits = []
        total_scales = [0.0] * 20
        total_adds = [0.0] * 20
        total_res_buildup = [0.0] * 20
        total_stun = 0.0
        total_purse = 0.0
        total_stagger = 0.0
        total_hits_count = sum(cnt for _, cnt in terms)
        primary_hit = None
        is_execute_move = "execute" in move_name.lower()

        for val, cnt in terms:
            # Find best matching hit in `hits` (prefer unused hit within 0.0025 tolerance)
            best_idx = None
            best_diff = 999.0
            for idx, h in enumerate(hits):
                if h["calType"] == "Heal":
                    continue
                if is_execute_move and h["attackType"] != "Execution" and h["calType"] != "Pursue_Damage":
                    continue
                diff = abs(h["scales"][0] - val)
                # Prefer unused hits on ties
                score = diff + (0.0005 if idx in used_hit_indices else 0.0)
                if diff < 0.003 and score < best_diff:
                    best_diff = score
                    best_idx = idx
            if best_idx is not None:
                used_hit_indices.add(best_idx)
                h = hits[best_idx]
                if primary_hit is None:
                    primary_hit = h
                matched_hits.append({"damageId": h["id"], "count": cnt})
                for lv_i in range(20):
                    total_scales[lv_i] += h["scales"][lv_i] * cnt
                    total_adds[lv_i] += h["adds"][lv_i] * cnt
                    total_res_buildup[lv_i] += h["resBuildup"][lv_i] * cnt
                total_stun += h["stunHit"] * cnt
                total_purse += h["purseRate"] * cnt
                total_stagger += h["stagger"] * cnt
            else:
                # Fallback: check if this is an Execute multi-hit sum or scale by 1.08^lv from menu vals
                # First check if a group of Execution hits matches the sum
                exec_hits = [h for h in hits if h["attackType"] == "Execution" or h["calType"] == "Pursue_Damage"]
                if is_execute_move and exec_hits:
                    if primary_hit is None:
                        primary_hit = exec_hits[0]
                    # Scale all 20 levels using exec_hits ratio (lv_i / lv_0)
                    base_ratio_hit = exec_hits[0]
                    for lv_i in range(20):
                        ratio = (base_ratio_hit["scales"][lv_i] / base_ratio_hit["scales"][0]) if base_ratio_hit["scales"][0] > 0 else (1.08 ** lv_i)
                        total_scales[lv_i] += val * cnt * ratio
                        total_adds[lv_i] += flat1 * ratio
                        total_res_buildup[lv_i] += sum(eh["resBuildup"][lv_i] for eh in exec_hits)
                else:
                    # Infer growth ratio from menu values (typically 1.08 per level in Silver Palace)
                    growth = 1.08
                    if len(vals) >= 2:
                        t2, _ = parse_menu_formula(str(vals[1]))
                        if t2 and val > 0:
                            s1 = sum(v * c for v, c in terms)
                            s2 = sum(v * c for v, c in t2)
                            if s1 > 0 and 1.01 <= s2 / s1 <= 1.25:
                                growth = s2 / s1
                    for lv_i in range(20):
                        total_scales[lv_i] += val * cnt * (growth ** lv_i)
                        total_adds[lv_i] += flat1 * (growth ** lv_i)

        # Infer attackType / element / sourceAttr from primary_hit or skill type
        default_atk_type = {1: "BasicAttack", 2: "SelfSkill", 3: "Ultimate", 4: "ChainSkill"}.get(stype, "SelfSkill")
        if "charged" in move_name.lower() or "charge" in move_name.lower():
            default_atk_type = "ChargeAttack"
        elif is_execute_move:
            default_atk_type = "Execution"

        # Check if this is actually a heal move
        is_heal = "heal" in move_name.lower() or "hp restore" in move_name.lower() or "recovery" in move_name.lower() or (primary_hit and primary_hit["calType"] == "Heal")
        if is_heal and not primary_hit:
            heal_hits = [h for h in hits if h["calType"] == "Heal"]
            if heal_hits:
                primary_hit = heal_hits[0]

        resolved_cal = "Heal" if is_heal else ("Pursue_Damage" if is_execute_move else (primary_hit["calType"] if primary_hit else "Normal"))
        resolved_atk = "Execution" if is_execute_move else (primary_hit["attackType"] if primary_hit else default_atk_type)

        methods.append({
            "id": det_id,
            "name": move_name,
            "formulaLv1": lv1_str,
            "hitCount": total_hits_count,
            "calType": resolved_cal,
            "attackType": resolved_atk,
            "element": primary_hit["element"] if primary_hit else char_elem_key,
            "sourceAttr": primary_hit["sourceAttr"] if primary_hit else "Causer_ATK",
            "scales": [round(x, 6) for x in total_scales],
            "adds": [round(x, 4) for x in total_adds],
            "resBuildup": [round(x, 2) for x in total_res_buildup],
            "stunHit": round(total_stun, 2),
            "purseRate": round(total_purse, 2),
            "stagger": round(total_stagger, 2),
            "matchedDamageIds": matched_hits,
        })

    affix_ids = pg.get("AffixIDs") or []
    return {
        "id": skill_id,
        "type": stype,
        "typeLabel": SKILL_TYPE_LABELS.get(stype, f"Skill {stype}"),
        "name": tr(ui.get("Name")) or f"Skill {skill_id}",
        "desc": format_desc(ui.get("Intro"), ui.get("IntroValues")),
        "brief": tr(ui.get("BriefIntro")),
        "icon": stage_asset(ui.get("IconPath"), "skills"),
        "affixIds": affix_ids,
        "parsedStats": decode_affix_stats(affix_ids),
        "methods": methods,
        "hits": hits,
    }


characters = []
for cid in sorted(p_chars.keys()):
    pc = p_chars[cid]
    cc = c_chars.get(cid, {})
    if cid < 1000 or cid == 15011 or cc.get("DisplayType") != 2:
        continue

    elem_id = pc.get("Element_Type", 1)
    elem = elements_by_id.get(elem_id, elements[0])
    ident_id = pc.get("Identity_Type", 1)
    ident = identities_by_id.get(ident_id, identities[0])
    da = dev_attrs.get(pc.get("Develop_Attribute_Id"), {})
    fa = fixed_attrs.get(pc.get("Fixed_Attribute_Id"), {})

    # Character skills (1..5: Standard Attack, Skill, Ultimate, Tactical Assault, Passive)
    # Note: slot 6 (Type 5) in p_skillgrowthtable is a legacy duplicate passive with no hits/affixes.
    skills = []
    for s_idx in range(1, 7):
        sid = cid * 10 + s_idx
        if sid in p_skill_growth or sid in c_skill_ui:
            entry = build_skill_entry(sid, elem["key"])
            if s_idx == 6 and entry["type"] == 5 and not entry["hits"] and not entry["methods"]:
                continue
            skills.append(entry)

    # Aggregate talent stats
    t_nodes = talent_attrs_by_char.get(cid, [])
    t_totals = defaultdict(float)
    for n in t_nodes:
        t_totals[n["attr"]] += n["value"]

    char_name = tr(cc.get("Name")) or cc.get("NameIcon") or f"Char {cid}"
    # Clean Ashley display name if needed
    if cid == 1501 and not char_name:
        char_name = "Ashley"

    # Stage character art
    head_icon = stage_asset(cc.get("HeadIcon"), "characters/head")
    bust_icon = stage_asset(cc.get("CardIcon"), "characters/bust")
    illus_icon = stage_asset(f"T_TransparentIllustration_{cid}", "characters/illus")
    if not illus_icon:
        illus_icon = stage_asset(cc.get("CharacterImg"), "characters/illus")

    characters.append({
        "id": cid,
        "name": char_name,
        "code": cc.get("NameIcon", ""),
        "title": tr(cc.get("Title")),
        "rarity": pc.get("Rare_Type", 4),
        "elementId": elem_id,
        "elementKey": elem["key"],
        "elementName": elem["name"],
        "elementColor": elem["color"],
        "elementIcon": elem["icon"],
        "identityId": ident_id,
        "identityName": ident["name"],
        "identityIcon": ident.get("whiteIcon") or ident.get("icon", ""),
        "headIcon": head_icon,
        "bustIcon": bust_icon,
        "illustration": illus_icon,
        "baseStats": {
            "MAXHP": da.get("MAXHP", 5000),
            "ATK": da.get("ATK", 300),
            "DEF": da.get("DEF", 300),
            "ATK_CriticalChance": da.get("ATK_CriticalChance", 500),
            "ATK_CriticalDamage": da.get("ATK_CriticalDamage", 5000),
            "ATK_Abn_CriticalChance": da.get("ATK_Abn_CriticalChance", 500),
            "ATK_Abn_CriticalDamage": da.get("ATK_Abn_CriticalDamage", 5000),
            "ATK_IgnoreTargetDefence": da.get("ATK_IgnoreTargetDefence", 0),
            "ATK_NonBreakDamage": da.get("ATK_NonBreakDamage", 0),
            "ATK_Pursue_BreakDEF": da.get("ATK_Pursue_BreakDEF", 0),
            "ATK_AbnElem_Master": da.get("ATK_AbnElem_Master", 0),
            "Liquid_AbsorbRate": da.get("Liquid_AbsorbRate", 10000),
            "NonBreakCoefficient": fa.get("NonBreakCoefficient", 0),
        },
        "talentNodes": t_nodes,
        "talentTotals": dict(t_totals),
        "talentNodeCount": len(t_nodes),
        "constellations": sorted(p_const_by_char.get(cid, []), key=lambda x: x["point"]),
        "skills": skills,
    })

print(f"Extracted {len(characters)} playable characters.")


# ---------------------------------------------------------------------------
# 3. MOTIVES (WEAPONS)
# ---------------------------------------------------------------------------
item_ui = {r["ID"]: r for r in load_table("c_itemuitable.json")}
p_motive_eff = {r["ID"]: r for r in load_table("p_motiveeffecttable.json")}
c_motive_eff = {r["ID"]: r for r in load_table("c_motiveeffecttable.json")}

motives = []
for m in sorted(load_table("p_motivetable.json"), key=lambda x: (-x.get("Rare", 3), x["ID"])):
    mid = m["ID"]
    ui = item_ui.get(mid, {})
    ident_id = m.get("Identity", 1)
    ident = identities_by_id.get(ident_id, {"name": f"Class {ident_id}"})
    sub_types = m.get("SubAttributeType") or []
    sub_vals = m.get("SubAttributeValue") or []

    refines = []
    for rlv in range(1, 6):
        eid = mid * 10 + rlv
        pe = p_motive_eff.get(eid, {})
        ce = c_motive_eff.get(eid, {})
        affix_ids = pe.get("AffixID") or []
        refines.append({
            "level": rlv,
            "name": tr(ce.get("Name")),
            "desc": format_desc(ce.get("Desc"), ce.get("DescParams")),
            "affixIds": affix_ids,
            "parsedStats": decode_affix_stats(affix_ids),
        })

    motives.append({
        "id": mid,
        "name": tr(ui.get("Name")) or f"Motive {mid}",
        "rarity": m.get("Rare", 3),
        "identityId": ident_id,
        "identityName": ident["name"],
        "rawHP": m.get("MAXHP", 0),
        "rawATK": m.get("ATK", 0),
        "subStatType": sub_types[0] if sub_types else "",
        "subStatValue": sub_vals[0] if sub_vals else 0,
        "icon": stage_asset(ui.get("Icon"), "motives"),
        "refines": refines,
    })

print(f"Extracted {len(motives)} Motives (weapons).")


# ---------------------------------------------------------------------------
# 4. EPIPHANIES (MAIN EQUIPMENT) & ENCHANTS & SUB-EQUIPMENT SUITS
# ---------------------------------------------------------------------------
c_main_eq = {r["ID"]: r for r in load_table("c_mainequipmenttable.json")}
p_main_refine = defaultdict(dict)
for r in load_table("p_mainequipmentrefinetable.json"):
    p_main_refine[r["RefineID"]][r["SubAttributeLevel"]] = r["SubAttributeScale"]

p_item_table = load_table("p_itemtable.json")
eq_rarity_map = {}
for row in p_item_table:
    params = row.get("Param") or []
    if params:
        eq_rarity_map[params[0]] = row.get("Rare", 4)

# Live Epiphanies follow ID pattern 72{rare}000{01..29} (EquipmentLevel == 1, 29 unique x 5 rarities)
# Legacy beta rows (72205015..72805295, EquipmentLevel >= 20) are excluded.
all_me = load_table("p_mainequipmenttable.json")
live_groups = defaultdict(list)
for r in all_me:
    if r.get("EquipmentLevel", 1) != 1:
        continue
    eid = r["ID"]
    base_num = eid % 10000  # 1..29
    live_groups[base_num].append(r)

epiphanies = []
for base_num in sorted(live_groups.keys()):
    rows = sorted(live_groups[base_num], key=lambda x: eq_rarity_map.get(x["ID"], 1))
    # Use 5-star row as canonical metadata
    canon = rows[-1]
    cid = canon["ID"]
    ui = item_ui.get(cid, {})
    cm = c_main_eq.get(cid, {})
    name = tr(ui.get("Name")) or f"Epiphany #{base_num}"

    # Fallback icon from legacy row with same name if live row icon missing
    icon_path = stage_asset(ui.get("Icon"), "epiphanies")
    if not icon_path:
        for alt in all_me:
            au = item_ui.get(alt["ID"], {})
            if tr(au.get("Name")) == name and au.get("Icon"):
                icon_path = stage_asset(au.get("Icon"), "epiphanies")
                if icon_path:
                    break

    rarities = {}
    for r in rows:
        rid_item = r["ID"]
        rare = eq_rarity_map.get(rid_item, (rid_item // 100000) % 10)
        ref_ids = r.get("SubAttributeRefineID") or [11010]
        ref_id = ref_ids[0] if ref_ids else 11010
        rarities[str(rare)] = {
            "id": rid_item,
            "rarity": rare,
            "mainStat": {
                "attr": r.get("MainAttributeType1", ""),
                "value": r.get("MainAttributeValue1", 0),
            },
            "subStat": {
                "attr": r.get("SubAttributeType1", ""),
                "baseValue": r.get("SubAttributeBaseValue1", 0),
                "refineScales": {str(k): v for k, v in p_main_refine.get(ref_id, {0: 10000}).items()},
            },
        }

    affix_id = canon.get("AffixID")
    r5 = rarities.get("5") or list(rarities.values())[-1]
    epiphanies.append({
        "id": base_num,
        "itemId5": cid,
        "name": name,
        "icon": icon_path,
        "mainStat": r5["mainStat"],
        "subStat": r5["subStat"],
        "rarities": rarities,
        "affixId": affix_id,
        "desc": format_desc(cm.get("AffixDesc"), cm.get("AffixDescParams")),
        "parsedStats": decode_affix_stats([affix_id] if affix_id else []),
    })

epiphanies.sort(key=lambda x: x["name"].lower())
print(f"Extracted {len(epiphanies)} live Epiphanies (with rarities 1*-5*).")

# Enchants (Ending Effects — up to 4 slots per Epiphany, 1..5 pips each)
ench_lv_map = defaultdict(dict)
for r in load_table("p_mainequipmentenchantlvtable.json"):
    ench_lv_map[r["UpgradeID"]][r["Level"]] = r["Factor"]
enchants = []
SKILL_TYPE_ENCH_LABELS = {
    1: "Standard Attack Lv",
    2: "Skill Lv",
    3: "Ultimate Lv",
    4: "Tactical Assault Lv",
}
for r in load_table("p_mainequipmentenchanttable.json"):
    atts = r.get("AttributeType") or []
    vals = r.get("AttributeValue") or []
    stypes = r.get("SkillType") or []
    slevels = r.get("SkillLevel") or []
    upg_id = r.get("UpgradeID", 1)
    factors = {str(k): v for k, v in ench_lv_map.get(upg_id, {0: 10000}).items()}

    if atts:
        enchants.append({
            "id": r["ID"],
            "kind": "stat",
            "rarity": r.get("Rare", 4),
            "attr": atts[0],
            "baseValue": vals[0] if vals else 0,
            "skillTypes": [],
            "factors": factors,
        })
    elif stypes:
        label = (
            "All Skills Lv"
            if len(stypes) >= 4
            else SKILL_TYPE_ENCH_LABELS.get(stypes[0], f"Skill Type {stypes[0]} Lv")
        )
        enchants.append({
            "id": r["ID"],
            "kind": "skillLevel",
            "rarity": r.get("Rare", 4),
            "attr": label,
            "baseValue": slevels[0] if slevels else 1,
            "skillTypes": stypes,
            "factors": factors,
        })

# Sub-Equipment Suits (16 suits x 4 slots: Head, Neck, Secondary Weapon, Accessory)
c_suits = {r["ID"]: r for r in load_table("c_equipmentsuittable.json")}
p_sub_attr_groups = {r["ID"]: r for r in load_table("p_subequipmentattrgrouptable.json")}
p_sub_scales_raw = load_table("p_subequipmentattrscaletable.json")
sub_equipment_main_scales = defaultdict(dict)
for row in p_sub_scales_raw:
    if row.get("ScaleID") == 10101:
        sub_equipment_main_scales[str(row["Rare"])][str(row["EquipmentLevel"])] = row["AttributeScale"]
sub_equipment_refine_scales = {
    str(k): v for k, v in p_main_refine.get(12010, {0: 10000}).items()
}

c_eq_slots = load_table("c_equipmentslottable.json")
SLOT_MAIN_ATTRS = {1: "MAXHP_Add", 2: "ATK_Add", 3: "MAXHP_Add", 4: "DEF_Add"}
sub_equipment_slots = []
for row in sorted(c_eq_slots, key=lambda x: x.get("Order", x["ID"])):
    slot_id = row["ID"]
    if slot_id not in SLOT_MAIN_ATTRS:
        continue
    sub_equipment_slots.append({
        "id": slot_id,
        "name": tr(row.get("Name")) or f"Slot {slot_id}",
        "icon": stage_asset(row.get("Icon"), "ui"),
        "mainAttr": SLOT_MAIN_ATTRS[slot_id],
    })

sub_suits = []
for r in load_table("p_subequipmentsuittable.json"):
    sid = r["ID"]
    cs = c_suits.get(sid, {})
    descs = cs.get("Desc") or []
    desc_id = descs[0] if isinstance(descs, list) and descs else descs
    affix_ids = r.get("AffixID") or []

    pieces = []
    for slot in (1, 2, 3, 4):
        item_id_ref = 71605000 + sid * 10 + slot
        p_ui = item_ui.get(item_id_ref, {})
        ag5 = p_sub_attr_groups.get(10000 + slot * 1000 + 500 + sid, {})
        sub_by_rare = {}
        for rare in (1, 2, 3, 4, 5):
            ag_r = p_sub_attr_groups.get(10000 + slot * 1000 + rare * 100 + sid, {})
            sub_by_rare[str(rare)] = ag_r.get("SubAttributeBaseValue1", 0)
        pieces.append({
            "slot": slot,
            "suitId": sid,
            "name": tr(p_ui.get("Name")) or f"Suit {sid} Slot {slot}",
            "icon": stage_asset(p_ui.get("Icon"), "subequip"),
            "mainAttr": ag5.get("MainAttributeType1", SLOT_MAIN_ATTRS[slot]),
            "mainBaseValue": ag5.get("MainAttributeValue1", 0),
            "subAttr": ag5.get("SubAttributeType1", ""),
            "subBaseByRarity": sub_by_rare,
        })

    sub_suits.append({
        "id": sid,
        "name": tr(cs.get("Name")) or f"Suit {sid}",
        "icon": stage_asset(cs.get("Icon"), "suits"),
        "pieceCount": (r.get("PieceCount") or [4])[0],
        "desc": format_desc(desc_id, cs.get("DescParams")),
        "affixIds": affix_ids,
        "parsedStats": decode_affix_stats(affix_ids),
        "pieces": pieces,
    })
print(f"Extracted {len(sub_suits)} Sub-Equipment Suits ({sum(len(s['pieces']) for s in sub_suits)} pieces).")

print(f"Extracted {len(sub_suits)} Sub-Equipment Suits.")


# ---------------------------------------------------------------------------
# 5. ENEMIES / MONSTERS
# ---------------------------------------------------------------------------
m_info_rows = load_table("c_monsterinfotable.json")
m_inh_map = {r["ID"]: r for r in load_table("c_monsterinherentattributetable.json")}
m_armor_map = {r["ArmorID"]: r for r in load_table("c_armorattributetable.json")}
m_icon_map = {r["ID"]: r.get("IconPath") for r in load_table("c_monstericontable.json")}


def norm_res(val) -> float:
    if val is None:
        return 0.0
    v = float(val)
    # Permyriad values (1000 = 10%, 100000 = 1000% immune); fractional values like -0.2 are already decimal
    if abs(v) >= 10.0:
        return round(v / 10000.0, 4)
    return round(v, 4)


enemies = []
# Add standard Training Dummy first for clean baseline testing
enemies.append({
    "id": 0,
    "name": "Standard Target (0% RES)",
    "desc": "Baseline neutral target with 0% Elemental RES and 0% Unstunned DR for pure math benchmarking.",
    "isBoss": False,
    "isHeavy": False,
    "tier": "Dummy",
    "armorId": 1001,
    "armorDesc": "Neutral",
    "unstunDr": 0.0,
    "stunTime": 5.0,
    "enterStunPursuit": 40000,
    "baseDef": 100,
    "defScale": 1.0,
    "hpScale": 1.0,
    "icon": "",
    "resistances": {
        "Fire": 0.0, "Ice": 0.0, "Thunder": 0.0, "Gravity": 0.0,
        "Radiation": 0.0, "Silver": 0.0, "BlackIron": 0.0, "Normal": 0.0,
    },
})

# Track every enemy from c_monsterinfotable (all 114 rows, clean deduplication of identical name+armor+boss+unstunDr while keeping distinct variants!)
seen_enemy_sig = set()
for r in sorted(m_info_rows, key=lambda x: x["ID"]):
    mid = r["ID"]
    name = tr(r.get("Name")) or f"Enemy #{mid}"
    if name == "Temporary Monster Name":
        continue
    desc = tr(r.get("Desc"))
    # Match inherent profile: exact ID, or mid // 100, or mid * 100 + 1
    inh = m_inh_map.get(mid) or m_inh_map.get(mid // 100) or m_inh_map.get(mid * 100 + 1) or {}
    armor_id = inh.get("ArmorID", 10008)
    armor = m_armor_map.get(armor_id, m_armor_map.get(1001, {}))
    is_boss = bool(inh.get("Is_Boss", 0))
    is_heavy = bool(inh.get("Is_Heavy", 0))
    unstun_dr = round(float(inh.get("DEF_UnStun_Dam_Sub_Rate") or 0) / 10000.0, 4)
    stun_time = round(float(inh.get("StunTime") or 5000) / 1000.0, 2)
    enter_stun_pursuit = int(inh.get("EnterStunRegainPursuitValue") or (120000 if is_boss else (40000 if is_heavy else 30000)))

    resistances = {
        "Fire": norm_res(armor.get("DEF_Fire_Res", 0)),
        "Ice": norm_res(armor.get("DEF_Ice_Res", 0)),
        "Thunder": norm_res(armor.get("DEF_Thunder_Res", 0)),
        "Gravity": norm_res(armor.get("DEF_Gravity_Res", 0)),
        "Radiation": norm_res(armor.get("DEF_Radiation_Res", 0)),
        "Silver": norm_res(armor.get("DEF_Silver_Res", 0)),
        "BlackIron": norm_res(armor.get("DEF_BlackIron_Res", 0)),
        "Normal": norm_res(armor.get("DEF_Normal_Res", 0)),
    }

    icon_path = stage_asset(m_icon_map.get(r.get("IconID")), "enemies")
    tier = "Boss" if is_boss else ("Elite" if is_heavy else "Normal")

    # Deduplicate exact clones with same name, icon, tier, armor, and unstunDr (e.g. Cinderella 9001..9005)
    # Keep distinct armor/boss/unstun variants with variant suffix!
    sig = (name, tier, armor_id, unstun_dr, icon_path)
    if sig in seen_enemy_sig:
        continue
    seen_enemy_sig.add(sig)

    enemies.append({
        "id": mid,
        "name": name,
        "desc": desc,
        "isBoss": is_boss,
        "isHeavy": is_heavy,
        "tier": tier,
        "armorId": armor_id,
        "armorDesc": armor.get("ArmorDescription", ""),
        "unstunDr": unstun_dr,
        "stunTime": stun_time,
        "enterStunPursuit": enter_stun_pursuit,
        "baseDef": 100,
        "defScale": 1.0,
        "hpScale": 2.0 if is_boss else (1.4 if is_heavy else 1.0),
        "icon": icon_path,
        "resistances": resistances,
    })

# Add distinct special boss part armors (e.g. BossAshley_Carriage_Center with -20% Ice RES)
if 9003 in m_armor_map:
    a = m_armor_map[9003]
    enemies.append({
        "id": 900399,
        "name": '"Cinderella" — Carriage Center (Ice Weak)',
        "desc": "Special boss part profile from c_armorattributetable (ArmorID 9003: -20% Glacies/Ice RES).",
        "isBoss": True,
        "isHeavy": True,
        "tier": "Boss",
        "armorId": 9003,
        "armorDesc": a.get("ArmorDescription", "BossAshley_Carriage_Center"),
        "unstunDr": 0.0,
        "stunTime": 5.0,
        "enterStunPursuit": 120000,
        "baseDef": 100,
        "defScale": 1.0,
        "hpScale": 2.5,
        "icon": stage_asset(m_icon_map.get(2), "enemies"),
        "resistances": {
            "Fire": norm_res(a.get("DEF_Fire_Res", 0)),
            "Ice": norm_res(a.get("DEF_Ice_Res", 0)),
            "Thunder": norm_res(a.get("DEF_Thunder_Res", 0)),
            "Gravity": norm_res(a.get("DEF_Gravity_Res", 0)),
            "Radiation": norm_res(a.get("DEF_Radiation_Res", 0)),
            "Silver": norm_res(a.get("DEF_Silver_Res", 0)),
            "BlackIron": norm_res(a.get("DEF_BlackIron_Res", 0)),
            "Normal": norm_res(a.get("DEF_Normal_Res", 0)),
        },
    })

# Disambiguate duplicate display names (when same name has different Armor/UnstunDR/Tier/Icon)
name_counts = defaultdict(int)
for e in enemies:
    name_counts[e["name"]] += 1
for e in enemies:
    if name_counts[e["name"]] > 1:
        suffix = f"#{e['id']}"
        if e["unstunDr"] > 0:
            suffix = f"{e['tier']} · {int(round(e['unstunDr']*100))}% Unstun DR · #{e['id']}"
        elif e["armorDesc"]:
            suffix = f"{e['tier']} · {e['armorDesc']} · #{e['id']}"
        e["name"] = f"{e['name']} ({suffix})"

# Sort enemies: Dummy first, then Bosses, then Elites, then Normal (alphabetical within each)
tier_order = {"Dummy": 0, "Boss": 1, "Elite": 2, "Normal": 3}
enemies.sort(key=lambda x: (tier_order.get(x["tier"], 9), x["name"].lower()))

print(f"Extracted {len(enemies)} distinct enemy profiles (from {len(m_info_rows)} raw entries).")


# ---------------------------------------------------------------------------
# 6. LEVEL CURVES & COEFFICIENTS
# ---------------------------------------------------------------------------
char_level_curve = [
    {
        "level": r["Level"],
        "breakLevel": r["BreakLevel"],
        "hp": r["Scale_MAXHP"],
        "atk": r["Scale_ATK"],
        "def": r["Scale_DEF"],
    }
    for r in sorted(load_table("p_leveluptemplatetable.json"), key=lambda x: (x["Level"], x["BreakLevel"]))
]

motive_level_curve = [
    {
        "level": r["Level"],
        "breakLevel": r["BreakLevel"],
        "hp": r["Scale_MAXHP"],
        "atk": r["Scale_ATK"],
    }
    for r in sorted(load_table("p_motiveleveltemplatetable.json"), key=lambda x: (x["Level"], x["BreakLevel"]))
]

monster_level_curve = [
    {
        "level": r["Level"],
        "hp": r["MAXHPGrowthRate"],
        "atk": r["ATKGrowthRate"],
        "def": r["DEFGrowthRate"],
    }
    for r in sorted(
        [x for x in load_table("c_monsterattributegrowthtable.json") if x.get("AttributeGrowthID") == 101],
        key=lambda x: x["Level"],
    )
]

level_coefficients = [
    {
        "level": r["ID"],
        "pursue": r.get("PursueDamageValueCoefficient", 10000.0),
        "abnElem": r.get("LevelCoefficient_AbnElem", 10000.0),
    }
    for r in sorted(load_table("c_levelcoefficientinfo.json"), key=lambda x: x["ID"])
]

abn_coefficients = [
    {
        "type": r["AbnormalStateType"],
        "level": int(r["AbnormalStateLevel"]),
        "coeff": float(r["Coefficient"]),
    }
    for r in load_table("c_abnelementdamagecoefficient.json")
]

# Stage useful UI & buff icons
ui_icons = {
    "atk": stage_asset("icon_attribute_atk", "ui"),
    "hp": stage_asset("icon_attribute_blood", "ui"),
    "def": stage_asset("icon_attribute_def", "ui"),
    "critRate": stage_asset("icon_attribute_crt", "ui"),
    "critDmg": stage_asset("icon_attribute_crtdmg", "ui"),
    "buffAtk": stage_asset("icon_buff_atk_up", "buffs"),
    "buffCrit": stage_asset("icon_buff_critical_up", "buffs"),
    "buffDmg": stage_asset("icon_buff_bleed_up", "buffs"),
    "constellationNums": const_num_icons,
}

# Curated + data-derived selectable Team Buffs / Enemy Debuffs (with game icons!)
def find_suit_icon(sid):
    s = next((x for x in sub_suits if x["id"] == sid), None)
    return s["icon"] if s else ui_icons["buffAtk"]

def find_epi_icon(base_num):
    e = next((x for x in epiphanies if x["id"] == base_num), None)
    return e["icon"] if e else ui_icons["buffCrit"]

def find_motive_icon(mid):
    m = next((x for x in motives if x["id"] == mid), None)
    return m["icon"] if m else ui_icons["buffAtk"]

def find_char_icon(cid):
    c = next((x for x in characters if x["id"] == cid), None)
    return c["headIcon"] if c else ui_icons["buffAtk"]

team_buffs = [
    # Sub-Equipment 4pc Suit Team Buffs (exact values from c_equipmentsuittable.json)
    {
        "id": "suit_retainer",
        "category": "Suit",
        "name": "Retainer's Code (4pc)",
        "source": "Sub-Equipment Suit #3",
        "desc": "Shielded while Pure Grace is active: +7% Team ATK for 50s.",
        "icon": find_suit_icon(3),
        "suitId": 3,
        "effects": {"atkPct": 7},
    },
    {
        "id": "suit_pre_argent",
        "category": "Suit",
        "name": "The Pre-Argent Light (4pc)",
        "source": "Sub-Equipment Suit #4",
        "desc": "Ultimate Charge Eff. >= 125% + Tactical Assault: +20.2% Team CRIT DMG for 50s.",
        "icon": find_suit_icon(4),
        "suitId": 4,
        "effects": {"critDmg": 20.2},
    },
    {
        "id": "suit_hippocratic",
        "category": "Suit",
        "name": "Hippocratic Oath (4pc)",
        "source": "Sub-Equipment Suit #5",
        "desc": "When holder restores HP: +7% Team ATK for 50s.",
        "icon": find_suit_icon(5),
        "suitId": 5,
        "effects": {"atkPct": 7},
    },
    {
        "id": "suit_silver_spoon",
        "category": "Suit",
        "name": "Born With a Silver Spoon (4pc)",
        "source": "Sub-Equipment Suit #15",
        "desc": "After unleashing Ultimate: +12% Team ATK for 50s.",
        "icon": find_suit_icon(15),
        "suitId": 15,
        "effects": {"atkPct": 12},
    },
    {
        "id": "suit_flora_fate",
        "category": "Suit",
        "name": "Flora and Fate (4pc)",
        "source": "Sub-Equipment Suit #16",
        "desc": "Dealing Ignis DMG: +12% ATK to same-element allies for 50s.",
        "icon": find_suit_icon(16),
        "suitId": 16,
        "element": "Fire",
        "effects": {"atkPct": 12},
    },
    {
        "id": "suit_city_grime",
        "category": "Suit",
        "name": "City Grime Alliance (4pc, 10 stacks)",
        "source": "Sub-Equipment Suit #14",
        "desc": "Expend 10 Floral Clusters on shield: +10% Target ATK for 50s.",
        "icon": find_suit_icon(14),
        "suitId": 14,
        "effects": {"atkPct": 10},
    },
    # Epiphany Team Buffs (exact live values from c_mainequipmenttable.json)
    {
        "id": "epi_priest_bread",
        "category": "Epiphany",
        "name": "The Priest and the Bread Thief",
        "source": "Epiphany",
        "desc": "Increases CRIT DMG for all allies sharing the holder's element.",
        "icon": find_epi_icon(3),
        "epiphanyId": 3,
        "effects": {"critDmg": 25},
    },
    {
        "id": "epi_safe_passage",
        "category": "Epiphany",
        "name": "The Price of Safe Passage",
        "source": "Epiphany",
        "desc": "Providing healing with sufficient Ultimate Charge Efficiency increases Team CRIT DMG.",
        "icon": find_epi_icon(4),
        "epiphanyId": 4,
        "effects": {"critDmg": 25},
    },
    {
        "id": "epi_diamond_necklace",
        "category": "Epiphany",
        "name": "Diamond Necklace",
        "source": "Epiphany",
        "desc": "Granting a shield while on-field increases Team ATK.",
        "icon": find_epi_icon(12),
        "epiphanyId": 12,
        "effects": {"atkPct": 6},
    },
    {
        "id": "epi_last_leaf",
        "category": "Epiphany",
        "name": "The Last Leaf (Pessimism)",
        "source": "Epiphany Debuff",
        "desc": "Skill hit applies Pessimism: increases CRIT DMG dealt to affected enemy.",
        "icon": find_epi_icon(9),
        "epiphanyId": 9,
        "effects": {"critDmg": 25},
    },
    {
        "id": "epi_villainous_crown",
        "category": "Epiphany",
        "name": "Villainous Crown (Radiatio)",
        "source": "Epiphany",
        "desc": "Every Radiatio ally in the team increases Radiatio DMG dealt by Radiatio characters.",
        "icon": find_epi_icon(15),
        "epiphanyId": 15,
        "element": "Radiation",
        "effects": {"elemDmg": 25},
    },
    {
        "id": "epi_farewell_chivalrous",
        "category": "Epiphany",
        "name": "Farewell, Chivalrous Age",
        "source": "Epiphany",
        "desc": "When holder provides a shield: +10% Team ATK for 50s + Kite Shield (+5 Ult Energy).",
        "icon": find_epi_icon(24),
        "epiphanyId": 24,
        "effects": {"atkPct": 10},
    },
    {
        "id": "epi_sword_silvernia",
        "category": "Epiphany",
        "name": "The Sword in Silvernia (Alba)",
        "source": "Epiphany",
        "desc": "When holder deals Alba DMG: +12% Alba DMG for all characters in the team for 50s.",
        "icon": find_epi_icon(26),
        "epiphanyId": 26,
        "element": "Silver",
        "effects": {"elemDmg": 12},
    },
    {
        "id": "epi_metamorphosis",
        "category": "Epiphany",
        "name": "The Metamorphosis (3 stacks)",
        "source": "Epiphany",
        "desc": "Expending 3 stacks of Testing Records on Alba DMG: +12% Team ATK (4% × 3) for 50s.",
        "icon": find_epi_icon(29),
        "epiphanyId": 29,
        "effects": {"atkPct": 12},
    },
    # Motive (Weapon) Team Buffs
    {
        "id": "motive_chivalry",
        "category": "Motive",
        "name": "The Chivalry Mystery (R1)",
        "source": "5★ Guardian Motive",
        "desc": "On granting a shield: +5% Team ATK (stacking up to 5x -> +25% max).",
        "icon": find_motive_icon(12052001),
        "motiveId": 12052001,
        "effects": {"atkPct": 25},
    },
    {
        "id": "motive_witness_tactical",
        "category": "Motive",
        "name": "Witness Tactical DMG Aura (R1)",
        "source": "5★ Witness Motive",
        "desc": "Upon unleashing Tactical Assault: +8% DMG to all other teammates for 50s.",
        "icon": find_motive_icon(12056002),
        "motiveId": 12056002,
        "effects": {"allDmg": 8},
    },
    {
        "id": "motive_fulmen_aura",
        "category": "Motive",
        "name": "Fulmen Team Aura (R1, 2 stacks)",
        "source": "4★ Witness Motive",
        "desc": "Skill use grants +3% Fulmen DMG to team (up to 2 stacks = +6%).",
        "icon": find_motive_icon(12046002),
        "motiveId": 12046002,
        "element": "Thunder",
        "effects": {"elemDmg": 6},
    },
    # Character Constellation & Kit Team Buffs (exact values from c_constellationtable.json)
    {
        "id": "char_munin_c5",
        "category": "Character",
        "name": "Munin / Hugin C5",
        "source": "Tactical Assault Team Buff",
        "desc": "Using a Tactical Assault increases ATK of all characters in the team by +15% for 50s.",
        "icon": find_char_icon(1001),
        "charIds": [1001, 1002],
        "effects": {"atkPct": 15},
    },
    {
        "id": "char_gratia_c5",
        "category": "Character",
        "name": "Gratia C5",
        "source": "Team ATK Buff",
        "desc": "Increases ATK of all characters in the team by +20% for 50s.",
        "icon": find_char_icon(1502),
        "charIds": [1502],
        "effects": {"atkPct": 20},
    },
    {
        "id": "char_alf_c5",
        "category": "Character",
        "name": "Alf C5 (Ignis)",
        "source": "Ultimate Team Buff",
        "desc": "Increases Ignis DMG for all characters in the team by +15% for 50s after Ultimate.",
        "icon": find_char_icon(1004),
        "charIds": [1004],
        "element": "Fire",
        "effects": {"elemDmg": 15},
    },
    {
        "id": "char_ashley_c5",
        "category": "Character",
        "name": "Ashley C5 (Ignis)",
        "source": "Quenched State Team Buff",
        "desc": "Entering Quenched State increases Ignis DMG for all characters in the team by +15% for 50s.",
        "icon": find_char_icon(1501),
        "charIds": [1501],
        "element": "Fire",
        "effects": {"elemDmg": 15},
    },
    {
        "id": "elem_phase_transition",
        "category": "Character",
        "name": "Phase Transition (3 Elements)",
        "source": "Team Elemental Resonance",
        "desc": "When the team has 3 characters of different attributes, all characters' Final DMG is increased by 42.7%.",
        "icon": ui_icons["buffDmg"],
        "effects": {"finalDmg": 42.7},
    },
    # General Combat / Field Consumable Buffs (from p_outsidebufftable.json)
    {
        "id": "field_elem_potion_2",
        "category": "Consumable",
        "name": "Elemental Elixir (+10% Elem DMG)",
        "source": "Outside Buff Potion",
        "desc": "Battle consumable granting +10% Elemental DMG for 300s.",
        "icon": ui_icons["buffDmg"],
        "effects": {"allDmg": 10},
    },
    {
        "id": "field_atk_meal",
        "category": "Consumable",
        "name": "Detective's Feast (+15% ATK)",
        "source": "Outside Buff Food",
        "desc": "Battle food granting +15% ATK.",
        "icon": ui_icons["buffAtk"],
        "effects": {"atkPct": 15},
    },
    {
        "id": "field_crit_tonic",
        "category": "Consumable",
        "name": "Precision Tonic (+12% CRIT Rate)",
        "source": "Outside Buff",
        "desc": "Battle tonic granting +12% CRIT Rate.",
        "icon": ui_icons["buffCrit"],
        "effects": {"critRate": 12},
    },
    {
        "id": "debuff_def_shred_20",
        "category": "Debuff",
        "name": "Armor Break (-20% Enemy DEF)",
        "source": "Enemy Debuff",
        "desc": "Reduces target enemy DEF by 20% for the whole squad.",
        "icon": ui_icons["def"],
        "effects": {"defShred": 20},
    },
    {
        "id": "debuff_res_shred_15",
        "category": "Debuff",
        "name": "Elemental Vulnerability (-15% RES)",
        "source": "Enemy Debuff",
        "desc": "Reduces target enemy Elemental Resistance by 15% for the whole squad.",
        "icon": ui_icons["buffDmg"],
        "effects": {"resShred": 15},
    },
]

# Write clean split JSON files into src/data/
def write_json(name: str, obj):
    p = os.path.join(OUT_DATA_DIR, name)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  Wrote {name} ({os.path.getsize(p):,} B)")

write_json("characters.json", characters)
write_json("motives.json", motives)
write_json("epiphanies.json", epiphanies)
write_json("enchants.json", enchants)
write_json("suits.json", sub_suits)
write_json("enemies.json", enemies)
write_json("teamBuffs.json", team_buffs)
# Elemental Resonance (Top-of-HP-bar gauge triggers) from c_elementabnormalui.json + c_damageinfo.json (45xx)
c_elem_abn_ui = {r["ID"]: r for r in load_table("c_elementabnormalui.json")}
RESONANCE_SPECS = [
    (1, "Fire", [
        ("Primary Target Explosion", 4542, 1),
        ("AoE Splash DMG", 4551, 1),
    ]),
    (2, "Ice", [
        ("Zero Degrees Tick", 4554, 1),
        ("Zero Degrees Total (5 ticks)", 4554, 5),
    ]),
    (3, "Thunder", [
        ("Overloaded Trigger Hit", 4566, 1),
        ("Overloaded Total (5 hits)", 4566, 5),
    ]),
    (4, "Gravity", [
        ("Dark Star Initial AoE", 4561, 1),
        ("Gravity Field Continuous", 4564, 1),
    ]),
    (5, "Radiation", [
        ("Decay Zone Tick", 4559, 1),
        ("Decay Zone Full (1s)", 345, 1),
    ]),
    (6, "Silver", [
        ("Purification Explosion (×1)", 4556, 1),
        ("Purification Total (2 bursts)", 4556, 2),
    ]),
    (7, "BlackIron", [
        ("Disintegration Minor Tick (×3)", 4570, 3),
        ("Disintegration Final Burst", 4571, 1),
    ]),
]
resonances = []
for abn_id, elem_key, hit_specs in RESONANCE_SPECS:
    ui_row = c_elem_abn_ui.get(abn_id, {})
    hit_list = []
    for label, did, cnt in hit_specs:
        drow = c_damage_info.get(did, {})
        sc = parse_float_tuple(drow.get("Lev_DamageScales"))
        mv_single = sc[0] if sc else 1.0
        hit_list.append({
            "id": did * 10 + cnt,
            "damageId": did,
            "label": label,
            "hitCount": cnt,
            "mv": round(mv_single * cnt, 6),
            "element": elem_key,
            "sourceAttr": drow.get("SourceAttribute", "Causer_ATK"),
        })
    resonances.append({
        "id": abn_id,
        "elementKey": elem_key,
        "name": tr(ui_row.get("Name")) or f"{elem_key} Resonance",
        "desc": tr(ui_row.get("Desc")),
        "hits": hit_list,
    })

write_json("meta.json", {
    "elements": elements,
    "identities": identities,
    "charLevelCurve": char_level_curve,
    "motiveLevelCurve": motive_level_curve,
    "monsterLevelCurve": monster_level_curve,
    "levelCoefficients": level_coefficients,
    "abnCoefficients": abn_coefficients,
    "resonances": resonances,
    "subEquipmentSlots": sub_equipment_slots,
    "subEquipmentMainScales": dict(sub_equipment_main_scales),
    "subEquipmentRefineScales": sub_equipment_refine_scales,
    "uiIcons": ui_icons,
})

# ---------------------------------------------------------------------------
# 8. GACHA / REVELATION BANNER METADATA & TICKET ICONS (for Pull Tracker)
# ---------------------------------------------------------------------------
gacha_share_names = {
    r["ID"]: tr(r.get("TypeDesc")) for r in load_table("c_gachatypeshare.json")
}
gacha_banners = []
for row in sorted(load_table("c_gachatable.json"), key=lambda x: x["ID"]):
    gid = row["ID"]
    share_id = row.get("GachaTypeShare", 1)
    pool_type = row.get("PoolType", 1)  # 1 = Character, 2 = Motive
    # Official hard pity per banner type from c_gachatable DetailDesc:
    # Share 3 (Limited Character): 100 | Share 4 (Limited Motive): 80 | Share 1/2 (Standard): 80 | Share 5 (Debut): 50
    hard_pity = 100 if share_id == 3 else (50 if share_id == 5 else 80)
    overall_ssr_rate = {1: 1.8, 2: 1.8, 3: 1.63, 4: 1.75, 5: 2.4}.get(share_id, 1.8)
    overall_up_rate = {3: 1.4, 4: 1.5}.get(share_id, overall_ssr_rate)
    ticket_id = 21100002 if share_id == 3 else (21100005 if share_id == 4 else 21100001)
    gacha_banners.append({
        "id": str(gid),
        "shareId": share_id,
        "poolTypeName": gacha_share_names.get(share_id, "Revelation"),
        "bannerName": tr(row.get("Name")),
        "itemKind": "Character" if pool_type == 1 else "Motive",
        "isLimited": share_id in (3, 4),
        "hardPity": hard_pity,
        "srPity": 10,
        "baseSsrRate": 0.8,
        "overallSsrRate": overall_ssr_rate,
        "overallUpRate": overall_up_rate,
        "selectorAt": 200 if share_id == 1 else 0,
        "ticketName": tr(item_ui.get(ticket_id, {}).get("Name")) or "Shot",
        "ticketIcon": stage_asset(item_ui.get(ticket_id, {}).get("Icon"), "gacha"),
        "portrait": stage_asset(row.get("PageImg"), "gacha"),
        "featuredCharIds": row.get("SSRCharacters") or [],
        "featuredMotiveIds": row.get("SSRMotives") or [],
        "srCharIds": row.get("SRCharacters") or [],
        "srMotiveIds": row.get("SRMotives") or [],
    })

gacha_tickets = {}
for tid, key in [
    (21100001, "simulationShot"),
    (21100002, "judgementShot"),
    (21100005, "deductionShot"),
    (21100003, "mindShard"),
    (21100006, "mindGrain"),
]:
    ui_r = item_ui.get(tid, {})
    gacha_tickets[key] = {
        "id": tid,
        "name": tr(ui_r.get("Name")) or key,
        "icon": stage_asset(ui_r.get("Icon"), "gacha"),
    }

write_json("gacha.json", {
    "banners": gacha_banners,
    "tickets": gacha_tickets,
})

print(f"\nTotal textures copied to public/assets/: {len(copied_assets)}")
total_hits = sum(len(s["hits"]) for c in characters for s in c["skills"])
total_methods = sum(len(s["methods"]) for c in characters for s in c["skills"])
print(f"Total playable characters: {len(characters)} | Total named moves: {total_methods} | Total engine damage hits: {total_hits}")
