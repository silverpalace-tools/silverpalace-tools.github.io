export type ElementKey =
  | 'Fire'
  | 'Ice'
  | 'Thunder'
  | 'Gravity'
  | 'Radiation'
  | 'Silver'
  | 'BlackIron';

export interface ElementDef {
  id: number;
  key: ElementKey;
  name: string;
  color: string;
  icon: string;
  iconMono: string;
}

export interface IdentityDef {
  id: number;
  name: string;
  desc: string;
  icon: string;
  whiteIcon: string;
}

export interface CharLevelRow {
  level: number;
  breakLevel: number;
  hp: number;
  atk: number;
  def: number;
}

export interface MotiveLevelRow {
  level: number;
  breakLevel: number;
  hp: number;
  atk: number;
}

export interface MonsterLevelRow {
  level: number;
  hp: number;
  atk: number;
  def: number;
}

export interface LevelCoeffRow {
  level: number;
  pursue: number;
  abnElem: number;
}

export interface AbnCoeffRow {
  type: string;
  level: number;
  coeff: number;
}

export interface SubEquipmentSlotMeta {
  id: 1 | 2 | 3 | 4;
  name: string;
  icon: string;
  mainAttr: string;
}

export interface ResonanceHitDef {
  id: number;
  damageId: number;
  label: string;
  hitCount: number;
  mv: number;
  element: ElementKey;
  sourceAttr: string;
}

export interface ResonanceDef {
  id: number;
  elementKey: ElementKey;
  name: string;
  desc: string;
  hits: ResonanceHitDef[];
}

export interface GameMeta {
  elements: ElementDef[];
  identities: IdentityDef[];
  charLevelCurve: CharLevelRow[];
  motiveLevelCurve: MotiveLevelRow[];
  monsterLevelCurve: MonsterLevelRow[];
  levelCoefficients: LevelCoeffRow[];
  abnCoefficients: AbnCoeffRow[];
  resonances: ResonanceDef[];
  subEquipmentSlots: SubEquipmentSlotMeta[];
  subEquipmentMainScales: Record<string, Record<string, number>>;
  subEquipmentRefineScales: Record<string, number>;
  uiIcons: {
    atk: string;
    hp: string;
    def: string;
    critRate: string;
    critDmg: string;
    buffAtk: string;
    buffCrit: string;
    constellationNums: Record<string, string>;
  };
}

export interface DamageHit {
  id: number;
  calType: string;
  attackType: string;
  element: ElementKey;
  subType: string;
  sourceAttr: string;
  scales: number[];
  adds: number[];
  resBuildup?: number[];
  purseRate: number;
  stunHit: number;
  stagger: number;
  energy: number;
}

export interface SkillMethod {
  id: number;
  name: string;
  formulaLv1: string;
  hitCount: number;
  calType: string;
  attackType: string;
  element: ElementKey;
  sourceAttr: string;
  scales: number[];
  adds: number[];
  resBuildup?: number[];
  stunHit: number;
  purseRate?: number;
  stagger: number;
  matchedDamageIds: { damageId: number; count: number }[];
}

export interface SkillDef {
  id: number;
  type: number;
  typeLabel: string;
  name: string;
  desc: string;
  brief: string;
  icon: string;
  affixIds?: number[];
  parsedStats?: Record<string, number>;
  methods: SkillMethod[];
  hits: DamageHit[];
}

export interface TalentNodeDef {
  nodeId: number;
  branch: number; // 1..5 (Basic, Skill, Ult, Tactical, Passive)
  tier: number;   // 1..3
  unlockLevel: number;
  attr: string;
  value: number;
}

export interface ConstellationDef {
  id: number;
  point: number;
  name: string;
  desc: string;
  affixIds: number[];
  parsedStats: Record<string, number>;
}

export interface CharacterDef {
  id: number;
  name: string;
  code: string;
  title: string;
  rarity: number;
  elementId: number;
  elementKey: ElementKey;
  elementName: string;
  elementColor: string;
  elementIcon: string;
  identityId: number;
  identityName: string;
  identityIcon?: string;
  headIcon: string;
  bustIcon: string;
  illustration: string;
  baseStats: {
    MAXHP: number;
    ATK: number;
    DEF: number;
    ATK_CriticalChance: number;
    ATK_CriticalDamage: number;
    ATK_Abn_CriticalChance: number;
    ATK_Abn_CriticalDamage: number;
    ATK_IgnoreTargetDefence: number;
    ATK_NonBreakDamage: number;
    ATK_Pursue_BreakDEF: number;
    ATK_AbnElem_Master: number;
    Liquid_AbsorbRate: number;
    NonBreakCoefficient: number;
  };
  talentNodes: TalentNodeDef[];
  talentTotals: Record<string, number>;
  talentNodeCount: number;
  constellations: ConstellationDef[];
  skills: SkillDef[];
}

export interface MotiveRefine {
  level: number;
  name: string;
  desc: string;
  affixIds: number[];
  parsedStats: Record<string, number>;
}

export interface MotiveDef {
  id: number;
  name: string;
  rarity: number;
  identityId: number;
  identityName: string;
  rawHP: number;
  rawATK: number;
  subStatType: string;
  subStatValue: number;
  icon: string;
  refines: MotiveRefine[];
}

export interface EpiphanySubStat {
  attr: string;
  baseValue: number;
  refineScales: Record<string, number>;
}

export interface EpiphanyRarityVariant {
  id: number;
  rarity: number;
  mainStat: { attr: string; value: number };
  subStat: EpiphanySubStat;
}

export interface EpiphanyDef {
  id: number;
  itemId5: number;
  name: string;
  icon: string;
  enchantPoolId?: number;
  mainStat: { attr: string; value: number };
  subStat: EpiphanySubStat;
  rarities: Record<string, EpiphanyRarityVariant>;
  affixId: number | null;
  desc: string;
  parsedStats: Record<string, number>;
}

export interface EnchantDef {
  id: number;
  kind: 'stat' | 'skillLevel';
  rarity: number;
  attr: string;
  baseValue: number;
  skillTypes: number[];
  factors: Record<string, number>;
}

export interface EnchantPoolEntry {
  enchantId: number;
  weight: number;
  effective: boolean;
  poolPct: number;
}

export interface EnchantBlendedEntry {
  enchantId: number;
  inPityPool: boolean;
  normalPct: number;
  pityPct: number;
  blendedPct: number;
  avgRolls: number;
}

export interface EnchantPoolDef {
  id: number;
  poolType: 1 | 2;
  name: string;
  shortName: string;
  description: string;
  totalWeight: number;
  epiphanyIds: number[];
  entries: EnchantPoolEntry[];
  blendedRates: EnchantBlendedEntry[];
}

export interface EnchantPoolsDataset {
  normalPoolId: number;
  pityThreshold: number;
  maxSlots: number;
  costItemId: number;
  costItemName: string;
  costItemCount: number;
  costMoneyId: number;
  costMoneyName: string;
  costMoneyCount: number;
  recycleRatePct: number;
  normalEffectivePct: number;
  pityReachChancePct: number;
  avgCycleRolls: number;
  normalSharePct: number;
  pitySharePct: number;
  pools: EnchantPoolDef[];
}

export interface EndingEffectSlot {
  enchantId: number | null;
  pips: number; // 1..5
}

export interface SubEquipmentPieceDef {
  slot: 1 | 2 | 3 | 4;
  suitId: number;
  name: string;
  icon: string;
  mainAttr: string;
  mainBaseValue: number;
  subAttr: string;
  subBaseByRarity: Record<string, number>;
}

export interface SubEquipmentSlotConfig {
  suitId: number | null;
  rarity: number; // 1..5
  level: number;  // 20 | 40 | 60 | 70 | 80
  refine: number; // 0..5 (Perfection)
}

export interface SubSuitDef {
  id: number;
  name: string;
  icon: string;
  pieceCount: number;
  desc: string;
  affixIds: number[];
  parsedStats: Record<string, number>;
  pieces: SubEquipmentPieceDef[];
}

export interface CatalystModeDef {
  id: 'primary' | 'alt';
  label: string;
  shortLabel: string;
  stats: Record<string, number>;
}

export interface CatalystStackConfig {
  label: string;
  min: number;
  max: number;
  defaultStacks: number;
  perStackAttr: string;
  perStackValue: number;
  attackTypes?: string[];
  synergyBonusStacks?: Record<string, number>;
}

export interface CatalystDef {
  id: number;
  name: string;
  gemType: number;
  color: string;
  effectTag: string;
  synergyGroup: string | null;
  scope: 'self' | 'team' | 'enemy' | 'synergy';
  elementKey: ElementKey | null;
  icon: string;
  summary: string;
  desc: string;
  stats: Record<string, number>;
  modes?: CatalystModeDef[];
  stackConfig?: CatalystStackConfig;
  attackTypes?: string[];
  enemyDmgTakenPct?: number;
  synergyWith?: number[];
  synergyNote?: string;
}

export interface CatalystSlotConfig {
  catalystId: number | null;
  active: boolean;
  mode?: 'primary' | 'alt';
  stacks?: number;
}

export interface EnemyDef {
  id: number;
  name: string;
  desc: string;
  isBoss: boolean;
  isHeavy: boolean;
  tier: 'Dummy' | 'Boss' | 'Elite' | 'Normal';
  armorId: number;
  armorDesc: string;
  unstunDr: number;
  stunTime: number;
  enterStunPursuit?: number;
  baseDef: number;
  defScale: number;
  hpScale: number;
  icon: string;
  resistances: Record<string, number>;
}

export interface BuildConfig {
  charLevel: number;
  charBreak: number;
  includeTalents: boolean;
  enabledTalentNodes?: number[];
  includePassiveSkill: boolean;
  constellationLevel: number;
  includeConstellationStats: boolean;

  motiveId: number | null;
  motiveLevel: number;
  motiveBreak: number;
  motiveRefine: number;
  includeMotivePassive: boolean;

  epiphanyId: number | null;
  epiphanyRarity: number;
  epiphanySubRefine: number;
  includeEpiphanyPassive: boolean;
  endingEffects: EndingEffectSlot[];

  suitId: number | null;
  includeSuitPassive: boolean;
  subEquipment: [
    SubEquipmentSlotConfig,
    SubEquipmentSlotConfig,
    SubEquipmentSlotConfig,
    SubEquipmentSlotConfig
  ];

  // Reactor Catalysts (up to 3 slots per character; slot costs 1 / 2 / 4, squad limit 14)
  catalysts?: [CatalystSlotConfig, CatalystSlotConfig, CatalystSlotConfig];

  // Sub-Equipment & Manual Gear Stats (in human units: flat numbers or % points like 25 = 25%)
  subFlatAtk: number;
  subFlatHp: number;
  subFlatDef: number;
  subAtkPct: number;
  subHpPct: number;
  subDefPct: number;
  subCritRate: number;
  subCritDmg: number;
  subAbnCritRate?: number;
  subAbnCritDmg?: number;
  subElemDmg: number;
  subAllDmg: number;
  subSkillDmg: number;
  subIgnoreDef: number;
  subNonBreakDmg: number;
  subFinalDmg: number;

  // External / Team Buffs (% points)
  buffAtkPct: number;
  buffCritRate: number;
  buffCritDmg: number;
  buffAbnCritRate?: number;
  buffAbnCritDmg?: number;
  buffDmgBonus: number;
  buffSkillMvBonus: number;
  buffFinalDmg: number;

  // Direct Sheet Overrides (empty string = auto-calculate)
  overrideAtk: string;
  overrideHp: string;
  overrideDef: string;
  overrideCritRate: string;
  overrideCritDmg: string;
  overrideAbnCritRate?: string;
  overrideAbnCritDmg?: string;
}

export interface EnemyState {
  enemyId: number;
  level: number;
  isStunned: boolean;
  defShredPct: number;
  resShredPct: number;
  customDefOverride: string;
  customResOverride: string;
  customUnstunDrOverride: string;
  customHp: number;
}

export interface TeamBuffEffects {
  atkPct?: number;
  critRate?: number;
  critDmg?: number;
  abnCritRate?: number;
  abnCritDmg?: number;
  allDmg?: number;
  elemDmg?: number;
  finalDmg?: number;
  defShred?: number;
  resShred?: number;
  enemyDmgTaken?: number;
}

export interface TeamBuffDef {
  id: string;
  category: 'Suit' | 'Epiphany' | 'Motive' | 'Character' | 'Catalyst' | 'Consumable' | 'Debuff';
  name: string;
  source: string;
  desc: string;
  icon: string;
  element?: ElementKey;
  charIds?: number[];
  suitId?: number;
  epiphanyId?: number;
  motiveId?: number;
  catalystId?: number;
  effects: TeamBuffEffects;
}

export interface FormulaConfig {
  defK: number;
  defFormulaMode?: 'level' | 'fixed'; // 'level' = 100 + 5 * CharLv (verified against live Lv.41 Punk Boss)
  halveNegativeRes: boolean;
  parryAssist?: boolean;  // Casual Mode Parry Assist (-4.0% DMG)
  attackAssist?: boolean; // Casual Mode Attack Assist (-4.0% DMG)
}

export interface ComputedStats {
  charLevel: number;
  charBaseAtk: number;
  charBaseHp: number;
  charBaseDef: number;
  motiveBaseAtk: number;
  motiveBaseHp: number;
  totalBaseAtk: number;
  totalBaseHp: number;
  totalBaseDef: number;

  atkPct: number;
  hpPct: number;
  defPct: number;
  flatAtk: number;
  flatHp: number;
  flatDef: number;

  finalAtk: number;
  finalHp: number;
  finalDef: number;

  critRate: number;
  critDmg: number;
  chargeCritDmgBonus: number;
  abnCritRate: number;
  abnCritDmg: number;
  enemyDmgTakenBonus: number;

  allDmg: number;
  allElemDmg: number;
  elementDmg: Record<ElementKey, number>;
  basicDmg: number;
  chargeDmg: number;
  selfSkillDmg: number;
  chainSkillDmg: number;
  execDmg: number;
  ultDmg: number;
  skillDmg: number;
  nonBreakDmg: number;
  finalDmg: number;
  finalFlatAdd: number;
  bonusSkillLevels: Record<number, number>;

  basicMvBonus: number;
  chargeMvBonus: number;
  execMvBonus: number;
  ultMvBonus: number;
  globalMvBonus: number;

  ignoreDef: number;
  healBonus: number;
  pursueBreakDef: number;
  liquidAbsorbRate: number;
}

export interface SubHitBreakdown {
  damageId: number;
  count: number;
  mv: number;
  nonCrit: number;
  crit: number;
  avg: number;
}

export interface DamageResult {
  isHeal: boolean;
  isTruth: boolean;
  isAbn: boolean;
  isExecution: boolean;
  nonCrit: number;
  crit: number;
  avg: number;
  mv: number;
  flatAdd: number;
  scalingStatLabel: string;
  scalingStatValue: number;
  mvBonus: number;
  baseHit: number;
  dmgBonusMult: number;
  enemyDef: number;
  effDef: number;
  usedDefK: number;
  defMult: number;
  baseRes: number;
  effRes: number;
  resMult: number;
  unstunDr: number;
  unstunMult: number;
  enemyDmgTakenMult: number;
  vulnMult: number;
  autoStunVulnMult: number;
  finalMult: number;
  usedCritRate: number;
  usedCritDmg: number;
}
