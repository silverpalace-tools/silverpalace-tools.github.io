import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileJson, FileText, Upload, X } from 'lucide-react';
import type {
  BuildConfig,
  CatalystDef,
  CharacterDef,
  ComputedStats,
  EnchantDef,
  EnemyDef,
  EnemyState,
  EpiphanyDef,
  FormulaConfig,
  GameMeta,
  MotiveDef,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  calculateHitDamage,
  formatRawStatValue,
  getEnemyDefAtLevel,
  STAT_LABELS,
} from '../engine/damageCalculator';
import type { RotationItem } from './SkillsDamageView';

export interface CalculatorExportPayload {
  version: number;
  exportedAt: string;
  character: {
    id: number;
    name: string;
    element: string;
    identity: string;
  };
  build: BuildConfig;
  gearSummary: {
    motive: string | null;
    epiphany: string | null;
    endingEffects: string[];
    subEquipment: string[];
    catalysts: string[];
  };
  computedStats: {
    baseAtk: number;
    finalAtk: number;
    baseHp: number;
    finalHp: number;
    baseDef: number;
    finalDef: number;
    critRatePct: number;
    critDmgPct: number;
    resonanceCritRatePct: number;
    resonanceCritDmgPct: number;
    elementDmgPct: number;
    skillDmgPct: number;
    basicDmgPct: number;
    chargeDmgPct: number;
    ultDmgPct: number;
    tacticalDmgPct: number;
  };
  enemy: {
    id: number;
    name: string;
    level: number;
    effectiveDef: number;
    isStunned: boolean;
    defShredPct: number;
    resShredPct: number;
  };
  enemyState: EnemyState;
  formula: FormulaConfig;
  skillLevels: Record<number, number>;
  teamIds: (number | null)[];
  activeTeamBuffIds: string[];
  rotation: RotationItem[];
  attacks: {
    skill: string;
    move: string;
    skillLv: number;
    attackType: string;
    element: string;
    mvPct: number;
    nonCrit: number;
    crit: number;
    avg: number;
  }[];
  resonance: {
    name: string;
    element: string;
    hits: {
      label: string;
      damageId: number;
      mvPct: number;
      nonCrit: number;
      crit: number;
      avg: number;
    }[];
  } | null;
}

interface Props {
  character: CharacterDef;
  build: BuildConfig;
  stats: ComputedStats;
  motive: MotiveDef | null;
  epiphany: EpiphanyDef | null;
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  enemy: EnemyDef;
  enemyState: EnemyState;
  effectiveEnemyState: EnemyState;
  formula: FormulaConfig;
  meta: GameMeta;
  skillLevels: Record<number, number>;
  rotation: RotationItem[];
  teamIds: (number | null)[];
  activeTeamBuffIds: string[];
  activeTeamBuffObjs: TeamBuffDef[];
  onImport: (payload: Partial<CalculatorExportPayload>) => void;
  onClose: () => void;
}

export const ExportImportModal: React.FC<Props> = ({
  character,
  build,
  stats,
  motive,
  epiphany,
  enchants,
  suits,
  catalysts,
  enemy,
  enemyState,
  effectiveEnemyState,
  formula,
  meta,
  skillLevels,
  rotation,
  teamIds,
  activeTeamBuffIds,
  activeTeamBuffObjs,
  onImport,
  onClose,
}) => {
  const [mode, setMode] = useState<'export' | 'import'>('export');
  const [copiedType, setCopiedType] = useState<'json' | 'text' | null>(null);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const payload = useMemo<CalculatorExportPayload>(() => {
    const primaryElemDmg =
      stats.allDmg + stats.allElemDmg + (stats.elementDmg[character.elementKey] ?? 0);

    const endingEffects = (build.endingEffects || [])
      .filter((s) => s.enchantId !== null)
      .map((s) => {
        const en = enchants.find((x) => x.id === s.enchantId);
        if (!en) return '';
        const maxPips = Math.max(1, Object.keys(en.factors || {}).length || 5);
        const pips = Math.max(1, Math.min(maxPips, s.pips || 1));
        const fac = en.factors[String(pips - 1)] ?? pips * 10000;
        const valStr =
          en.kind === 'skillLevel'
            ? `+${Math.round((en.baseValue * fac) / 10000)} Lv`
            : formatRawStatValue(en.attr, (en.baseValue * fac) / 10000);
        return `${STAT_LABELS[en.attr] || en.attr} ${valStr} (${pips}/${maxPips}p)`;
      })
      .filter(Boolean);

    const slotNames = ['Head', 'Neck', 'Secondary Weapon', 'Accessory'];
    const subEquipment = (build.subEquipment || []).map((slotCfg, idx) => {
      if (!slotCfg?.suitId) return `${slotNames[idx]}: None`;
      const suit = suits.find((s) => s.id === slotCfg.suitId);
      const piece = suit?.pieces?.find((p) => p.slot === idx + 1);
      return `${slotNames[idx]}: ${piece?.name || suit?.name || slotCfg.suitId} (${slotCfg.rarity}★ Lv.${slotCfg.level} +${slotCfg.refine})`;
    });

    const catalystSummary = (build.catalysts || [])
      .filter((s) => s && s.catalystId !== null)
      .map((s) => {
        const cat = catalysts.find((c) => c.id === s.catalystId);
        if (!cat) return '';
        const extra: string[] = [];
        if (!s.active) extra.push('OFF');
        if (cat.modes && s.mode) {
          const m = cat.modes.find((x) => x.id === s.mode);
          if (m) extra.push(m.shortLabel);
        }
        if (cat.stackConfig && s.stacks !== undefined) {
          extra.push(`${s.stacks} ${cat.stackConfig.label}`);
        }
        return extra.length > 0 ? `${cat.name} (${extra.join(', ')})` : cat.name;
      })
      .filter(Boolean);

    const attacks: CalculatorExportPayload['attacks'] = [];
    for (const sk of character.skills) {
      const baseLv = skillLevels[sk.id] ?? 10;
      const effLv = Math.min(20, baseLv + (stats.bonusSkillLevels[sk.type] || 0));
      for (const m of sk.methods) {
        const r = calculateHitDamage(m, effLv, stats, enemy, effectiveEnemyState, meta, formula);
        if (r.isHeal) continue;
        attacks.push({
          skill: `${sk.typeLabel}: ${sk.name}`,
          move: m.name,
          skillLv: effLv,
          attackType: m.attackType,
          element: m.element,
          mvPct: Number((r.mv * 100).toFixed(2)),
          nonCrit: Math.round(r.nonCrit),
          crit: Math.round(r.crit),
          avg: Math.round(r.avg),
        });
      }
    }

    const resDef = meta.resonances?.find((r) => r.elementKey === character.elementKey) ?? null;
    const resonance = resDef
      ? {
          name: resDef.name,
          element: character.elementName,
          hits: resDef.hits.map((rh) => {
            const r = calculateHitDamage(
              {
                calType: 'AbnElement_Damage',
                attackType: 'AbnAttack',
                element: rh.element,
                sourceAttr: rh.sourceAttr,
                scales: [rh.mv],
                adds: [0],
              },
              1,
              stats,
              enemy,
              effectiveEnemyState,
              meta,
              formula
            );
            return {
              label: rh.label,
              damageId: rh.damageId,
              mvPct: Number((rh.mv * 100).toFixed(2)),
              nonCrit: Math.round(r.nonCrit),
              crit: Math.round(r.crit),
              avg: Math.round(r.avg),
            };
          }),
        }
      : null;

    const scaledDef = getEnemyDefAtLevel(meta, enemy, enemyState.level);

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      character: {
        id: character.id,
        name: character.name,
        element: character.elementName,
        identity: character.identityName,
      },
      build,
      gearSummary: {
        motive: motive
          ? `${motive.name} (${motive.rarity}★ Lv.${build.motiveLevel} B${build.motiveBreak} R${build.motiveRefine})`
          : null,
        epiphany: epiphany
          ? `${epiphany.name} (${build.epiphanyRarity}★ +${build.epiphanySubRefine})`
          : null,
        endingEffects,
        subEquipment,
        catalysts: catalystSummary,
      },
      computedStats: {
        baseAtk: stats.totalBaseAtk,
        finalAtk: Math.round(stats.finalAtk),
        baseHp: stats.totalBaseHp,
        finalHp: Math.round(stats.finalHp),
        baseDef: stats.totalBaseDef,
        finalDef: Math.round(stats.finalDef),
        critRatePct: Number((stats.critRate * 100).toFixed(2)),
        critDmgPct: Number((stats.critDmg * 100).toFixed(2)),
        resonanceCritRatePct: Number((stats.abnCritRate * 100).toFixed(2)),
        resonanceCritDmgPct: Number((stats.abnCritDmg * 100).toFixed(2)),
        elementDmgPct: Number((primaryElemDmg * 100).toFixed(2)),
        skillDmgPct: Number((stats.selfSkillDmg * 100).toFixed(2)),
        basicDmgPct: Number((stats.basicDmg * 100).toFixed(2)),
        chargeDmgPct: Number((stats.chargeDmg * 100).toFixed(2)),
        ultDmgPct: Number((stats.ultDmg * 100).toFixed(2)),
        tacticalDmgPct: Number((stats.chainSkillDmg * 100).toFixed(2)),
      },
      enemy: {
        id: enemy.id,
        name: enemy.name,
        level: enemyState.level,
        effectiveDef: Math.round(scaledDef),
        isStunned: enemyState.isStunned,
        defShredPct: effectiveEnemyState.defShredPct,
        resShredPct: effectiveEnemyState.resShredPct,
      },
      enemyState,
      formula,
      skillLevels,
      teamIds,
      activeTeamBuffIds,
      rotation,
      attacks,
      resonance,
    };
  }, [
    character,
    build,
    stats,
    motive,
    epiphany,
    enchants,
    suits,
    catalysts,
    enemy,
    enemyState,
    effectiveEnemyState,
    formula,
    meta,
    skillLevels,
    rotation,
    teamIds,
    activeTeamBuffIds,
  ]);

  const jsonString = useMemo(() => JSON.stringify(payload, null, 2), [payload]);

  const readableSummary = useMemo(() => {
    const assistPct = Math.round(
      (1 - (formula.parryAssist ? 0.04 : 0) - (formula.attackAssist ? 0.04 : 0)) * 100
    );
    const lines: string[] = [
      `## ${character.name} (Lv.${build.charLevel} B${build.charBreak}, ${character.elementName} · ${character.identityName})`,
      `- **Stats**: ATK ${payload.computedStats.finalAtk} (${payload.computedStats.baseAtk}+${payload.computedStats.finalAtk - payload.computedStats.baseAtk}) | HP ${payload.computedStats.finalHp} | DEF ${payload.computedStats.finalDef} | CR ${payload.computedStats.critRatePct}% | CD ${payload.computedStats.critDmgPct}% | ${character.elementName} DMG +${payload.computedStats.elementDmgPct}% | Skill DMG +${payload.computedStats.skillDmgPct}%`,
      `- **Motive**: ${payload.gearSummary.motive || 'None'} (Passive: ${build.includeMotivePassive ? 'ON' : 'OFF'})`,
      `- **Epiphany**: ${payload.gearSummary.epiphany || 'None'} (Passive: ${build.includeEpiphanyPassive ? 'ON' : 'OFF'})${payload.gearSummary.endingEffects.length ? ` | Ending: ${payload.gearSummary.endingEffects.join(', ')}` : ''}`,
      `- **Sub-Equipment**: ${payload.gearSummary.subEquipment.join(' | ')} (4/4 Passive: ${build.includeSuitPassive ? 'ON' : 'OFF'})`,
      ...(payload.gearSummary.catalysts.length
        ? [`- **Reactor Catalysts**: ${payload.gearSummary.catalysts.join(' | ')}`]
        : []),
      `- **Target**: ${enemy.name} Lv.${enemyState.level} (DEF ${payload.enemy.effectiveDef}, ${enemyState.isStunned ? 'Stunned' : 'Unstunned'}, K=${formula.defK}, Assist=${assistPct}%)${activeTeamBuffObjs.length ? ` | Team Buffs: ${activeTeamBuffObjs.map((b) => b.name).join(', ')}` : ''}`,
      '',
      '| Skill | Move | Lv | MV | Non-Crit | Crit | Avg |',
      '|---|---|---:|---:|---:|---:|---:|',
      ...payload.attacks.map(
        (a) =>
          `| ${a.skill} | ${a.move} | ${a.skillLv} | ${a.mvPct}% | ${a.nonCrit} | ${a.crit} | ${a.avg} |`
      ),
    ];
    if (payload.resonance) {
      lines.push('', `### Top-Bar Elemental Resonance: ${payload.resonance.name} (${payload.resonance.element})`);
      lines.push('| Resonance Hit | MV | Non-Crit | Res. Crit | Avg |', '|---|---:|---:|---:|---:|');
      for (const h of payload.resonance.hits) {
        lines.push(`| ${h.label} | ${h.mvPct}% | ${h.nonCrit} | ${h.crit} | ${h.avg} |`);
      }
    }
    return lines.join('\n');
  }, [payload, character, build, enemy, enemyState, formula, activeTeamBuffObjs]);

  const handleCopy = async (kind: 'json' | 'text') => {
    try {
      await navigator.clipboard.writeText(kind === 'json' ? jsonString : readableSummary);
      setCopiedType(kind);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // fallback ignored
    }
  };

  const handleDownload = () => {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sp-${character.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-lv${build.charLevel}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyImport = () => {
    setImportError(null);
    try {
      const parsed = JSON.parse(importText);
      if (!parsed || typeof parsed !== 'object') {
        setImportError('Invalid JSON object.');
        return;
      }
      if (!parsed.build && !parsed.character && !parsed.enemyState) {
        setImportError('JSON does not look like a Silver Palace Calculator export.');
        return;
      }
      onImport(parsed);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse JSON.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setImportError(null);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="sp-panel rounded-2xl max-w-2xl w-full p-5 space-y-4 border-[#d4af68]/40 max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileJson className="w-4 h-4 text-[#e6c88a]" />
            <h3 className="font-display text-sm uppercase tracking-wider text-[#e6c88a]">
              Export / Import Build & Attacks
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-[#0b0e15] p-1 rounded-xl border border-white/8 text-xs">
          <button
            type="button"
            onClick={() => setMode('export')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition ${
              mode === 'export'
                ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Export Snapshot
          </button>
          <button
            type="button"
            onClick={() => setMode('import')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition ${
              mode === 'import'
                ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
        </div>

        {mode === 'export' ? (
          <div className="space-y-3 flex-1 min-h-0 flex flex-col">
            <p className="text-xs text-slate-400">
              Includes {character.name}&apos;s full build, Character Methods nodes, Motive, Epiphany +
              4 Ending Effects, 4 Sub-Equipment pieces, Target Enemy, Combat Assist mode, all{' '}
              <strong className="text-slate-200">{payload.attacks.length}</strong> computed attacks,
              Resonance DMG, and Rotation.
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleCopy('json')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/45 transition"
              >
                {copiedType === 'json' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedType === 'json' ? 'Copied JSON!' : 'Copy Full JSON'}
              </button>
              <button
                type="button"
                onClick={() => handleCopy('text')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/18 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 transition"
              >
                {copiedType === 'text' ? <Check className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                {copiedType === 'text' ? 'Copied Table!' : 'Copy Markdown Table'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/15 text-slate-200 border border-white/12 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Download .json
              </button>
            </div>

            <textarea
              readOnly
              value={jsonString}
              className="sp-input w-full flex-1 min-h-[260px] p-3 text-[11px] font-mono-num resize-none"
            />
          </div>
        ) : (
          <div className="space-y-3 flex-1 min-h-0 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Paste an exported JSON snapshot or upload a <span className="font-mono-num">.json</span> file to restore the exact build, enemy, and rotation.
              </p>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-slate-200 border border-white/12 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" />
                Load .json File
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              placeholder='Paste exported JSON here (starts with { "version": 1, ... })'
              className="sp-input w-full flex-1 min-h-[240px] p-3 text-[11px] font-mono-num resize-none"
            />

            {importError && (
              <div className="text-xs text-rose-300 bg-rose-500/12 border border-rose-500/30 rounded-lg px-3 py-2">
                {importError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs bg-white/6 hover:bg-white/12 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={handleApplyImport}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/35 disabled:opacity-40 text-emerald-200 border border-emerald-400/45 transition"
              >
                Import Build & Settings
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
