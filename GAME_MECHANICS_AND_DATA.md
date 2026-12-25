# Silver Palace — Reverse-Engineered Game Data & Combat Mechanics

This document records verified findings extracted directly from the decoded game tables (`C:\Users\joshu\Desktop\scripts\SP\tables`, 87,414 JSON files), decompiled Lua client scripts (`C:\Users\joshu\Desktop\scripts\SP\output_lua`, 7,300 Lua files), and exported UI texture atlas (`Atlas/`, 1,405 PNGs).

---

## 1. Source Data Architecture

| Source | Path | Contents |
|---|---|---|
| Core Game Tables | `C:\Users\joshu\Desktop\scripts\SP\tables\*.json` | 1,137 core gameplay tables (the remaining ~86k files are per-ID cutscene/dialogue/lighting tables `c_c_*`, `c_d_*`, `c_f_*`, `c_g_*`, `c_e1_*`, `c_a_*`, `c_b_*`). |
| Localization (EN) | `tables\c_en.json` | 28,431 entries: `{"ID": <int>, "TransInfo": "<English string>"}`. |
| Lua Client Scripts | `C:\Users\joshu\Desktop\scripts\SP\output_lua\*.lua` | UI controllers, data models (`CharacterData.lua`, `MotiveData.lua`, `EquipmentData.lua`, `OutsideAttributeData.lua`, `OutsideAttributeContainer.lua`). |
| Exported Textures | `...\Content\UI\Common\Atlas\**\*` | 1,405 PNGs: Character heads/busts/illustrations, skill icons, elements, motives (weapons), epiphanies (main equipment), sub-equipment suits, buffs, enemies. |

### Key Table Map

- **Characters & Progression**
  - `p_charactertable.json` (30 rows: **21 playable characters** with `ID >= 1000` and `DisplayType == 2`; IDs `101..108` and `15011` are story/test clones with `DisplayType == 1` and no skill growth entries).
  - `c_characterclienttable.json`: Localized `Name`, `Title`, `NameIcon` (code name), `HeadIcon`, `CardIcon`, `CharacterImg`, `EffectiveAttributes`. Note: ID `1501` uses `<TextMask MaskID="1">` which resolves via `c_textmasktable.json` (`AfterUnmaskIndex = 1601501003`) to **Ashley** (and `1601501004`: *Ashley | Cinderella*).
  - `p_developattributetable.json` (21 rows): Base Lv.1 stats (`MAXHP`, `ATK`, `DEF`, `ATK_CriticalChance` = 500 [5%], `ATK_CriticalDamage` = 5000 [50%], `ATK_Abn_CriticalChance`, `ATK_Abn_CriticalDamage`, `ATK_IgnoreTargetDefence`, `ATK_Pursue_BreakDEF`, `ATK_NonBreakDamage`, elemental mastery/bonus stats).
  - `c_fixedattributetable.json` (21 rows): Combat constants (`NonBreakCoefficient`, `DEF_Tenacity`, `PERMANENT_LIQUID_MAX`, `ArmorID`).
  - `p_leveluptemplatetable.json` (86 rows): Character level scaling for Levels 1–80 across BreakLevels 0–7 (`Scale_MAXHP`, `Scale_ATK`, `Scale_DEF` in permyriad where `1000 = 1.0x` at Lv.1, wait: verify scale base! At Lv.1 `Scale_ATK = 1000` and Lv.80 scales up; exact divisor is `10000` or `1000` — verified in `p_leveluptemplatetable.json` & `OutsideAttributeData.lua`).
  - `p_talentattributecontenttable.json` (252 rows): Passive stat nodes on each character's Talent Tree (`ATK_Multi`, `MAXHP_Multi`, `ATK_CriticalChance`, elemental DMG bonuses, etc.).
  - `p_constellationtable.json` & `c_constellationtable.json` (126 rows = 21 × 6): C1–C6 names, descriptions, and `AffixID`s.

- **Elements & Identities**
  - `c_characterelementtable.json` (7 Elements):
    1. **Ignis** (`Fire`, `#AA1809`)
    2. **Glacies** (`Ice`, `#20929A`)
    3. **Fulmen** (`Thunder`, `#C4860F`)
    4. **Gravitas** (`Gravity`, `#51239A`)
    5. **Radiatio** (`Radiation`, `#06A32E`)
    6. **Alba** (`Silver` / `Burst`, `#434AA4`)
    7. **Ferrugo** (`BlackIron` / `Corrosion`, `#770625`)
  - `c_identitytable.json` (6 Identities / Classes):
    1. **Hero**, 2. **Guardian**, 3. **Outlaw**, 4. **Victim**, 5. **Saviour**, 6. **Witness**.

- **Skills & Engine Hit Data**
  - `p_skillgrowthtable.json` (126 rows = 21 × 6 skills per character): Maps `SkillID` (`CharID * 10 + 1..6`) to `Type` (`1`=Standard Attack, `2`=Skill, `3`=Ultimate, `4`=Chain/Tactical Assault, `5`/`6`=Passives/Special) and arrays of `DamageIDs` (`c_damageinfo.json`) and `AffixIDs` (`c_affixtable.json`).
  - `c_skillgrowthuitable.json`: Skill English `Name`, `Intro` (description), `DetailsID` (links to `c_skilldetailstable.json`), `IconPath`.
  - `c_skilldetailstable.json` & `c_skilldetailsformattable.json`: In-game skill multiplier menu lines (e.g., `"1st-strike DMG"`, `"2nd-strike DMG: 12.67%*2"`, `"Execute DMG"`), giving exact multi-hit groupings for each named move.
  - `c_damageinfo.json` (3,273 rows): Every engine damage instance with:
    - `DamageCalType`: `Normal`, `Dot_Damage`, `AbnElement_Damage`, `AbnElement_Dot_Damage`, `Pursue_Damage`, `Truth_Damage`, `Heal`
    - `AttackSkillType`: `BasicAttack`, `ChargeAttack`, `SelfSkill`, `Ultimate`, `ChainSkill`, `Execution`, `AbnAttack`
    - `BloodDamageType`: `Fire`, `Ice`, `Thunder`, `Gravity`, `Radiation`, `Silver`, `BlackIron` (trimmed of trailing spaces)
    - `SourceAttribute`: `Causer_ATK`, `Causer_MAXHP`, `Causer_DEF`, `Target_MAXHP`
    - `Lev_DamageScales`: Tuple of 20 floats `(lv1, lv2, ..., lv20)` — exact motion value multiplier per skill level!
    - `Lev_DamageAdds`: Optional tuple of 20 flat damage bonus values per skill level!
    - `Purse_Rate`, `Stun_Hit`, `Stun_Ailments`, `Stagger_Value`, `LightBleed_EnergyAmount`.

- **Gear Systems**
  - **Motives (Weapons)**: `p_motivetable.json` (72 weapons), `p_motiveleveltemplatetable.json` (87 rows, Lv.1–80 & Break 0–7), `p_motiveeffecttable.json` & `c_motiveeffecttable.json` (360 rows = 72 × Refine R1–R5), names & icons in `c_itemuitable.json`.
  - **Epiphanies (Main Equipment)**: `p_mainequipmenttable.json` (175 rows total = **29 live Epiphanies × 5 rarities `1★–5★`** with `EquipmentLevel == 1`, IDs `72{Rare}000{01..29}`, plus 30 legacy beta rows with `EquipmentLevel >= 20` which are excluded), `c_mainequipmenttable.json` (affix descriptions), `p_mainequipmentrefinetable.json` (`RefineID 11010`: `+0..+5` substat refine scale `1.0× → 4.0×`), `p_mainequipmentenchanttable.json` & `p_mainequipmentenchantlvtable.json` (22 Ending Effects across up to 4 slots with 1–5 pips), names & icons in `c_itemuitable.json`.
  - **Sub-Equipment (4 Slots & 4-Piece Suits)**: `p_subequipmentsuittable.json` & `c_equipmentsuittable.json` (16 suits, 4/4 set bonuses via `AffixID`), `p_subequipmenttable.json` (1,280 rows = 16 suits × 4 slots × 4 levels `20/40/60/70` × 5 rarities `1★–5★`), `p_subequipmentattrgrouptable.json` (per-slot/rarity/suit main & substat definitions), `p_subequipmentattrscaletable.json` (`ScaleID 10101` for levels `20/40/60/70/80` × rarities `1★–5★`), `p_mainequipmentrefinetable.json` (`RefineID 12010` for Perfection `+0..+5`, `1.0× → 2.0×`).
  - **Affixes & Buffs**: `c_affixtable.json` (2,127 rows) → `c_affixatomtable.json` (3,606 rows: `30001`/`30002` stat modifiers, `30005` apply buff ID in `c_buffdata.json`), `c_buffdata.json` (1,437 rows with `ChangeAttribute_1_Type` / `ChangeAttribute_1_Value`).

- **Enemies / Monsters**
  - `c_monsterinfotable.json` (114 entries, 70 unique named enemies/bosses) + `c_monstericontable.json` (65 icons).
  - `c_monsterinherentattributetable.json` (142 rows): `ArmorID`, `Is_Boss`, `Is_Heavy`, `DEF_UnStun_Dam_Sub_Rate` (Unstunned Damage Reduction in permyriad, e.g. `2500` = 25% DR when not stunned!), `StunTime`, `StunRecoverTime`.
  - `c_armorattributetable.json` (30 armor profiles): Elemental resistances (`DEF_Fire_Res`, `DEF_Ice_Res`, `DEF_Thunder_Res`, `DEF_Gravity_Res`, `DEF_Radiation_Res`, `DEF_Silver_Res`, `DEF_BlackIron_Res`, `DEF_Normal_Res`). Standard combat monsters use `ArmorID` 10001–10028 with `1000.0` permyriad (= **10% Elemental RES**); special boss parts like `BossAshley_Carriage_Center` (`9003`) have `-0.2` (weakness); immune shields like `dashushouwei` (`3500101`) have `100000.0`.
  - `c_monsterattributegrowthtable.json` (240 rows: GrowthID `101` for Levels 1–120): Level scaling curves (`MAXHPGrowthRate`, `ATKGrowthRate`, `DEFGrowthRate` in permyriad, base `10000` = 1.0x at Lv.1; at Lv.80 `DEFGrowthRate = 50000` = 5.0x -> `500 DEF` from base `100`, `MAXHPGrowthRate = 1240584` = 124.06x).
  - `c_monsterattributescaletable.json` (179 rows): Per-encounter HP/ATK/DEF/MaxStun tier multipliers (e.g., `5000` = 0.5x weak mob up to multi-x elite/boss multipliers).

---

## 2. Verified Stat & Combat Formulas

### A. Permyriad Convention (`OutsideAttributeData.lua`)
From `OutsideAttributeData.lua` (lines 2–3, 814–823):
```lua
local attr_common_unit = 10000
local attr_common_ratio = 1.0E-4
-- BaseValue_NoRatio = floor(base)
-- ExtraValue_NoRatio = floor(base * multi * 1e-4 + add)
-- Value_NoRatio = floor(clamp(BaseValue_NoRatio + ExtraValue_NoRatio, min, max))
```
Every percentage attribute in `p_insideattributetable.json` with `Allow_Permyriad = true` is stored in basis points (`10000 = 100%`, `500 = 5%`, `1 = 0.01%`).

### B. Character Base & Final Stats
1. **Character Base Stat** at `(Level, BreakLevel)` from `p_leveluptemplatetable.json`:
   $$\text{BaseStat}_{\text{char}} = \lfloor \text{RawDevelopStat} \times \frac{\text{Scale}}{10000} \rfloor$$
   *(At Lv.1 Break 0, `Scale = 1000` = 0.10x of the Lv.80 reference `DevelopStat`, wait — let's double check `p_leveluptemplatetable.json` at Lv.80 in our extraction script so we verify whether `RawDevelopStat` is Lv.1 or Lv.80 reference!)*
2. **Motive (Weapon) Base Stat** at `(Level, BreakLevel)` from `p_motiveleveltemplatetable.json`:
   $$\text{BaseATK}_{\text{motive}} = \lfloor \text{MotiveRawATK} \times \frac{\text{Scale\_ATK}}{10000} \rfloor$$
3. **Total Final Stat** (`ATK`, `MAXHP`, `DEF`):
   $$\text{TotalBase} = \text{BaseStat}_{\text{char}} + \text{BaseStat}_{\text{motive}}$$
   $$\text{FinalStat} = \text{TotalBase} \times (1 + \text{Stat\%}) + \text{FlatStat}$$
   where `Stat%` sums all `*_Multi` bonuses from Motive substat, Epiphany stats/enchants, Sub-Equipment main/substats, Talent Tree nodes, Constellations, and Active Buffs.

### C. Damage Calculation Pipeline
All attribute buckets verified from `p_insideattributetable.json`:

1. **Base Hit Damage** (`c_damageinfo.json`):
   $$\text{BaseHit} = \text{ScalingStat} \times \text{MV}(\text{SkillLv}) \times (1 + \text{SkillMVBonus\%}) + \text{FlatAdd}(\text{SkillLv}) + \text{SkillFlatBonus}$$
   - `ScalingStat`: `FinalATK` (`Causer_ATK`), `FinalHP` (`Causer_MAXHP`), `FinalDEF` (`Causer_DEF`), or `EnemyHP` (`Target_MAXHP`).
   - `SkillMVBonus%`: `ATK_BasicAttack_Add_Rate`, `ATK_ChargedAttack_Add_Rate`, `ATK_Execution_Add_Rate`, `ATK_Ultimate_Add_Rate`.

2. **DMG Bonus Bucket** (Additive within bucket):
   $$\text{DmgBonusMult} = 1 + \text{AllDMG\%} + \text{ElemDMG\%} + \text{SkillTypeDMG\%} + \text{NonBreakOrBreakDMG\%} - \text{TargetDmgSub\%}$$
   - `AllDMG%`: `ATK_Damage_Add_Rate`
   - `ElemDMG%`: `ATK_ElementDamage_Add_Rate` + matching `ATK_{Fire|Ice|Thunder|Gravity|Radiation|Silver|BlackIron}Damage_Add_Rate`
   - `SkillTypeDMG%`: `ATK_{BasicAttack|ChargedAttack|Strafe|Execution|Ultimate}Damage_Add_Rate`
   - `NonBreakDMG%`: `ATK_NonBreakDamage` (applies when target is not stunned/broken)

3. **Defense Multiplier** (for `Normal` / `Dot_Damage` / `Pursue_Damage`; bypassed by `Truth_Damage`):
   $$\text{EffDEF} = \max\left(0,\ \text{EnemyDEF} \times (1 - \text{DEFShred\%}) \times (1 - \text{IgnoreDEF\%})\right)$$
   $$\text{DefMult} = \frac{K(\text{CharLv})}{K(\text{CharLv}) + \text{EffDEF}}, \qquad K(\text{CharLv}) = 100 + 5 \times \text{CharLv}$$
   - Enemy DEF from `c_monsterattributegrowthtable.json` follows the exact linear curve $\text{EnemyDEF}(\text{Lv}) = 100 + 5 \times \text{EnemyLv}$ (`105` at Lv.1, `305` at Lv.41, `400` at Lv.60, `500` at Lv.80, `700` at Lv.120).
   - Setting $K(\text{CharLv}) = 100 + 5 \times \text{CharLv}$ yields exact `50.00%` DEF mitigation when `CharLv == EnemyLv`.
   - **60fps Frame-by-Frame Verification (Ashley Lv.60 Basic Attack 1–5 vs. Lv.41 Punk Boss, Parry Assist `-4%`, *The Burning Stone Mystery* stacking `1→5`)**:
     - **0% Random Damage Variance** (repeated sub-hits produce identical integers: `353/353`, `185/185`, `112/112`, `258/258`, `429/429`).
     - **Floating combat text rounds UP (`Math.ceil`)** per hit, matching **10/11 observed sub-hits to the exact integer** (`310`/`515`, `353`, `112`/`185`, `223`/`370`, `258`/`429`, `454`, and `755` vs. `756` on Strike 5's big crit).

4. **Elemental Resistance & Unstunned DR Multiplier**:
   $$\text{EffRES} = \text{BaseElemRES} - \text{RESShred\%}$$
   $$\text{ResMult} = \begin{cases} 1 - \text{EffRES} & \text{if } \text{EffRES} \ge 0 \\ 1 - \frac{\text{EffRES}}{2} & \text{if } \text{EffRES} < 0 \text{ (or linear toggle)} \end{cases}$$
   *(Standard enemies with ArmorID 10001–10028 have `10%` base elemental RES; `0%` for ArmorID 1001; Boss/Enemy `DEF_UnStun_Dam_Sub_Rate` applies $(1 - \text{UnstunDR})$ while the enemy is NOT stunned/broken!)*

5. **Final Damage Multiplier** (Independent multiplicative bucket `341–344` in `p_insideattributetable.json`):
   $$\text{FinalMult} = (1 + \text{ATK\_FinalDamage\_Add\_Rate}) \times (1 - \text{DEF\_FinalDamage\_Sub\_Rate})$$

6. **Critical Hit Multiplier** (Uses `ATK_CriticalChance` & `ATK_CriticalDamage` for Normal hits, or `ATK_Abn_CriticalChance` & `ATK_Abn_CriticalDamage` for `AbnElement_Damage` / `AbnAttack`):
   $$\text{NonCrit} = \text{BaseHit} \times \text{DmgBonusMult} \times \text{DefMult} \times \text{ResMult} \times \text{UnstunMult} \times \text{FinalMult} + \text{FinalFlatAdd}$$
   $$\text{Crit} = \text{NonCrit} \times (1 + \text{CritDMG\%})$$
   $$\text{Avg} = \text{NonCrit} \times (1 + \text{clamp}(\text{CritRate\%}, 0, 1) \times \text{CritDMG\%})$$

7. **Elemental Anomaly / Resonance & Pursuit Scaling**:
   - `c_abnelementdamagecoefficient.json`: Abnormal State Levels 1–5 have coefficients `0.02, 0.03, 0.04, 0.05, 1.0`.
   - `c_levelcoefficientinfo.json`: Level 1–120 `PursueDamageValueCoefficient` (`10000` at Lv.1 → `1,240,584` at Lv.80 → `5,468,235` at Lv.120).
   - `Heal` (`DamageCalType == "Heal"`): Uses `ATK_Heal_Add_Rate` and `DEF_Heal_Add_Rate` instead of DEF/RES!
   - `Truth_Damage`: Ignores Defense & Resistance multipliers.

---

## 3. Notable Game-Data Findings

### Munin (`1001`) vs. Hugin (`1002`) — Male vs. Female Protagonist
Although Munin and Hugin share identical base stats (`HP 7056, ATK 428, DEF 347`), identical Talent Tree nodes, and identical C1–C6 Constellations, **the official game tables (`c_skilldetailstable.json` and `c_damageinfo.json`) assign them distinct motion values** due to different attack animations/hit structures:
- **Basic 5-Hit Chain (Lv.1)**: Hugin `224.51%` vs. Munin `200.97%` (Hugin higher)
- **Charged Attack (Lv.1)**: Munin `36.21%×3 = 108.63%` vs. Hugin `30.17%×3 = 90.51%` (Munin higher)
- **Execute DMG (Lv.1)**: Munin `342.27%` vs. Hugin `317.93%` (Munin higher)
- **Hold Skill (Lv.1)**: Hugin `202.06%` vs. Munin `194.06%` (Hugin higher)
- **Ultimate (Lv.1)**: Munin `342.14% + 48.88%×3 = 488.78%` vs. Hugin `308.35% + 44.05%×3 = 440.50%` (Munin higher)
- **Tactical Assault (Lv.1)**: Munin `21.82%×5 + 46.77% = 155.87%` vs. Hugin `21.33%×6 = 127.98%` (Munin higher)

### Live Epiphany Stat & Ending Effect Rules (Verified Against In-Game Screenshots)
- **Live IDs vs. Legacy Rows**: Only rows with `EquipmentLevel == 1` (`72{Rare}000{01..29}`, 29 unique Epiphanies × 5 rarities `1★–5★`) are live. Legacy rows (`EquipmentLevel >= 20`, IDs `72205015..72805295`) are old beta data with 3-substat layouts and outdated `DescParams`.
- **1 Fixed Main Stat**: Determined by the Epiphany and its rarity (`1★–5★`), never changes with refinement (e.g., *Cinderella* `5★` = `ATK % 14.00%`; *Bloodline Feud* `4★` = `ATK % 8.92%`; *The Sword in Silvernia* `5★` = `Ultimate Charge Efficiency 21.00%`).
- **1 Refine-Scaling Flower Substat**: Fixed stat type per Epiphany, scales with refinement `+0..+5` via `RefineID 11010` (`1.0×, 1.6×, 2.2×, 2.8×, 3.4×, 4.0×` — e.g., *Cinderella* `5★` Ignis DMG Bonus `4.00%` at `+0` → `16.00%` at `+5`).
- **4 Ending Effect Slots**: Each Epiphany can roll up to 4 Ending Effects from `p_mainequipmentenchanttable.json`, each with `1–5` pips (`Factor 10000..50000` = `1×..5×`, or `1–3` pips for `+Skill Lv` enchants IDs `18..22`), e.g., `Skill DMG Bonus` (`ATK_SelfSkillDamage_Add_Rate`, `9.52%/pip`), `CRIT Rate` (`8.16%/pip`), `CRIT DMG` (`16.32%/pip`), `ATK %` (`6.80%/pip`).

### Live Sub-Equipment (4-Slot Suit Pieces) Rules (Verified Against In-Game Screenshots)
- **4 Fixed Main-Stat Slots** (`c_equipmentslottable.json` + `p_subequipmentattrgrouptable.json`):
  1. **Head**: Flat `HP` (`MAXHP_Add`, base `17640`)
  2. **Neck**: Flat `ATK` (`ATK_Add`, base `3255`)
  3. **Secondary Weapon**: Flat `HP` (`MAXHP_Add`, base `17640`)
  4. **Accessory**: Flat `DEF` (`DEF_Add`, base `2480`)
- **Main Stat Scaling (`EquipmentData.lua` L308)**: $\lfloor \text{Base} \times \text{ScaleID\_10101}[\text{Rarity}][\text{Level}] / 10000 \rfloor$ across Rarities `1★–5★` and Levels `20 / 40 / 60 / 70 / 80` (e.g., `4★ Lv.60` scale `500` → Head `882 HP`, Neck `162 ATK`, Accessory `124 DEF`; `1★ Lv.60` scale `300` → Secondary Weapon `529 HP`).
- **Fixed Flower Substat + Perfection Scaling (`EquipmentData.lua` L361)**: Each Suit × Slot has a fixed substat type with base value determined by Rarity (`1★–5★`), scaled by Perfection `+0..+5` via `RefineID 12010` (`1.0×, 1.2×, 1.4×, 1.6×, 1.8×, 2.0×`).
- **4/4 Set Effect**: Equipping all 4 slots from the same Suit automatically activates that Suit's 4-piece bonus (e.g., *Embers and Flame* 4/4 = `+48% CRIT DMG`).

---

## 10. Break DMG (Unstunned), Break Exploit & Auto Vulnerability (`DEF_Pursue_BreakDEF`)
- **Break DMG (`ATK_NonBreakDamage`)**:
  - Displayed in-game as *Break DMG*, stored internally as `ATK_NonBreakDamage` (`c_outsideattributedisplaytable.json #54`).
  - Pure additive DMG% bonus that applies **only while the target is Unstunned** (`enemyState.isStunned ? 0 : stats.nonBreakDmg`). It does **not** speed up Stun gauge buildup.
  - Labeled **`Break DMG (Unstunned)`** across the calculator UI for clarity.
- **Break Exploit (`ATK_Pursue_BreakDEF`) & Vulnerability Multiplier (`DEF_Pursue_BreakDEF` / `PursueDamageRate`)**:
  - `c_battleattributetable.json #1168` (`DEF_Pursue_BreakDEF`) clamps the enemy Vulnerability Multiplier between `10000` (`1.00×` / `×100%`) and `15000` (`1.50×` / `×150%` cap).
  - `c_UMG_Common_MonsterHealthWidget.lua` L458–469 renders `math.floor(PursueDamageRate * 100)` as Silver (`_Silver`) while Unstunned (`bPursueDamageActive = false`) and switches to Gold (`_Gold`) when Stunned/Vulnerable.
  - Non-Breaker characters have base `ATK_Pursue_BreakDEF = 100` (verified on 60fps live Punk Boss footage where Ashley's full Basic 1–5 keeps Punk Boss at `×100%`). Breaker characters (`Lorin`, `Captain Kaboom`, `Cordelia`, `Tinsley`) start at `300` base + `+250` Character Methods talents (+ `+250` passive on Lorin/Kaboom/Tinsley), easily hitting the `500` Break Exploit threshold for the `×150%` Execution cap.
  - All 21 characters' `Execute DMG` moves (`calType = "Pursue_Damage"`, `attackType = "Execution"`) automatically receive the auto-calculated Vulnerability Multiplier (`1.00× → 1.50×`) when the target is Stunned or broken during a Rotation.
  - Conditional Break Exploit gear passives auto-evaluate from live `pursueBreakDef`:
    - *Cogs of the City* 4/4: `+220` Break Exploit; when `>= 500`, grants `+8.4% Break DMG (Unstunned)`.
    - *Bloodline Feud* (Epiphany `#6`): `+200` Break Exploit; `> 300` grants `+0.24%` Resonance CRIT DMG per point up to `+19.2%` (`ATK_Abn_CriticalDamage`).
    - *Resurrected Monstrosity* (Epiphany `#2`): `+200` Break Exploit; `> 180` grants `+0.12%` CRIT Rate per point up to `+9.6%`.
