import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Shield, ShieldOff, Skull, SlidersHorizontal } from 'lucide-react';
import type { ElementDef, EnemyDef, EnemyState, FormulaConfig, GameMeta } from '../types';
import {
  computeAutoVulnerabilityMult,
  getEnemyDefAtLevel,
  getEnemyHpAtLevel,
} from '../engine/damageCalculator';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';

interface Props {
  enemies: EnemyDef[];
  elements: ElementDef[];
  meta: GameMeta;
  enemyState: EnemyState;
  formula: FormulaConfig;
  pursueBreakDef?: number;
  onChangeEnemy: (patch: Partial<EnemyState>) => void;
  onChangeFormula: (patch: Partial<FormulaConfig>) => void;
}

export const EnemyPanel: React.FC<Props> = ({
  enemies,
  elements,
  meta,
  enemyState,
  formula,
  pursueBreakDef = 100,
  onChangeEnemy,
  onChangeFormula,
}) => {
  const [tierFilter, setTierFilter] = useState<string>('All');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const selectedEnemy = useMemo(
    () => enemies.find((e) => e.id === enemyState.enemyId) ?? enemies[0],
    [enemies, enemyState.enemyId]
  );

  const enemyOptions = useMemo<IconDropdownOption<number>[]>(() => {
    return enemies
      .filter((e) => tierFilter === 'All' || e.tier === tierFilter)
      .map((e) => {
        const tone =
          e.tier === 'Boss'
            ? 'rose'
            : e.tier === 'Elite'
            ? 'amber'
            : e.tier === 'Dummy'
            ? 'sky'
            : 'slate';
        const resFire = Math.round((e.resistances.Fire ?? 0) * 100);
        const resIce = Math.round((e.resistances.Ice ?? 0) * 100);
        const sub = [
          e.unstunDr > 0 ? `Unstun DR ${Math.round(e.unstunDr * 100)}%` : null,
          e.armorDesc || `Armor #${e.armorId}`,
          resFire === resIce ? `Elem RES ${resFire}%` : `Ignis ${resFire}% / Glacies ${resIce}%`,
        ]
          .filter(Boolean)
          .join(' · ');

        return {
          value: e.id,
          label: e.name,
          sublabel: sub,
          icon: e.icon,
          badge: e.tier,
          badgeTone: tone,
          keywords: `${e.tier} ${e.armorDesc} ${e.id}`,
        };
      });
  }, [enemies, tierFilter]);

  const scaledDef = getEnemyDefAtLevel(meta, selectedEnemy, enemyState.level);
  const effectiveShownDef =
    enemyState.customDefOverride.trim() !== '' && Number.isFinite(Number(enemyState.customDefOverride))
      ? Number(enemyState.customDefOverride)
      : scaledDef;
  const estHp = getEnemyHpAtLevel(meta, selectedEnemy, enemyState.level);

  const unstunDr =
    enemyState.customUnstunDrOverride.trim() !== '' &&
    Number.isFinite(Number(enemyState.customUnstunDrOverride))
      ? Number(enemyState.customUnstunDrOverride) / 100
      : selectedEnemy.unstunDr;

  const autoExecVulnPct = Math.floor(computeAutoVulnerabilityMult(pursueBreakDef, 1) * 100);

  return (
    <section className="sp-panel rounded-2xl p-4 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Skull className="w-4 h-4 text-rose-400" />
          <h2 className="font-display text-sm tracking-widest uppercase text-[#e6c88a]">
            Target Enemy
          </h2>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-slate-400 font-mono-num">
          {enemies.length} profiles
        </span>
      </div>

      {/* Selected Enemy Preview Card */}
      <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#0c0f17] border border-white/10">
        <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#141824] border border-white/10 shrink-0 flex items-center justify-center">
          {selectedEnemy.icon ? (
            <img
              src={`./${selectedEnemy.icon}`}
              alt={selectedEnemy.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <Shield className="w-6 h-6 text-slate-500" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                selectedEnemy.tier === 'Boss'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : selectedEnemy.tier === 'Elite'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : selectedEnemy.tier === 'Dummy'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
              }`}
            >
              {selectedEnemy.tier}
            </span>
            <span className="text-sm font-semibold text-white truncate">{selectedEnemy.name}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400 font-mono-num">
            <span>DEF: {Math.round(effectiveShownDef)}</span>
            <span>Est. HP: {estHp.toLocaleString()}</span>
            {unstunDr > 0 && (
              <span className="text-amber-300">Unstun DR: {(unstunDr * 100).toFixed(0)}%</span>
            )}
          </div>
        </div>
      </div>

      {/* Enemy Tier Filter & Icon Dropdown */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1">
          {['All', 'Boss', 'Elite', 'Normal', 'Dummy'].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTierFilter(t)}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                tierFilter === t
                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                  : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <IconDropdown
          options={enemyOptions}
          value={enemyState.enemyId}
          onChange={(val) => {
            if (val !== null) onChangeEnemy({ enemyId: val });
          }}
          placeholder="Select Target Enemy..."
          searchPlaceholder="Search enemy, boss, or armor..."
          fallbackIcon={<Shield className="w-4 h-4 text-slate-500" />}
        />
      </div>

      {/* Enemy Level & Stun/Break State */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-[#0c0f17] rounded-xl p-2.5 border border-white/8">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
            <span>Enemy Level</span>
            <span className="font-mono-num text-white font-semibold">Lv.{enemyState.level}</span>
          </div>
          <input
            type="range"
            min={1}
            max={120}
            value={enemyState.level}
            onChange={(e) => onChangeEnemy({ level: Number(e.target.value) })}
            className="w-full accent-[#d4af68]"
          />
        </div>

        <button
          type="button"
          onClick={() => onChangeEnemy({ isStunned: !enemyState.isStunned })}
          className={`rounded-xl p-2.5 border text-left transition flex flex-col justify-between ${
            enemyState.isStunned
              ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
              : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider opacity-80">Break State</span>
            {enemyState.isStunned ? (
              <ShieldOff className="w-3.5 h-3.5" />
            ) : (
              <Shield className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="text-xs font-semibold mt-1">
            {enemyState.isStunned ? 'Stunned / Broken' : 'Unstunned'}
          </div>
          <div className="text-[10px] opacity-80 leading-snug">
            {enemyState.isStunned
              ? `Exec ×${autoExecVulnPct}%${autoExecVulnPct >= 150 ? ' (Max)' : ''} · BE ${Math.round(pursueBreakDef)}`
              : unstunDr > 0
              ? `-${(unstunDr * 100).toFixed(0)}% DMG · Break DMG (Unstunned)`
              : 'Break DMG (Unstunned) applies'}
          </div>
        </button>
      </div>

      {/* Debuffs */}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">DEF Shred (%)</span>
          <input
            type="number"
            step="1"
            min={0}
            max={100}
            value={enemyState.defShredPct}
            onChange={(e) => onChangeEnemy({ defShredPct: Number(e.target.value) || 0 })}
            className="sp-input px-2.5 py-1 text-xs font-mono-num"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">Element RES Shred (%)</span>
          <input
            type="number"
            step="1"
            value={enemyState.resShredPct}
            onChange={(e) => onChangeEnemy({ resShredPct: Number(e.target.value) || 0 })}
            className="sp-input px-2.5 py-1 text-xs font-mono-num"
          />
        </label>
      </div>

      {/* Elemental Resistances Table */}
      <div className="bg-[#0c0f17] rounded-xl p-2.5 border border-white/8">
        <div className="text-[10.5px] uppercase tracking-wider text-slate-400 mb-2">
          Base Elemental Resistances (Armor #{selectedEnemy.armorId})
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-7 lg:grid-cols-4 gap-1.5">
          {elements.map((el) => {
            const res = selectedEnemy.resistances[el.key] ?? 0;
            const isImmune = res >= 9.9;
            const isWeak = res < 0;
            return (
              <div
                key={el.id}
                className="flex flex-col items-center rounded-lg py-1 px-1 bg-white/4 border border-white/5"
                title={`${el.name} RES: ${isImmune ? 'Immune' : `${(res * 100).toFixed(0)}%`}`}
              >
                {el.icon && (
                  <img src={`./${el.icon}`} alt={el.name} className="w-4 h-4 object-contain" />
                )}
                <span
                  className={`text-[10.5px] font-mono-num mt-0.5 font-medium ${
                    isImmune
                      ? 'text-rose-400'
                      : isWeak
                      ? 'text-emerald-400'
                      : res > 0
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }`}
                >
                  {isImmune ? 'IMM' : `${(res * 100).toFixed(0)}%`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Combat Mode / Casual Assist Settings (s_CSM_BC_AdaptiveDifficultySystem.lua) */}
      <div className="bg-[#0c0f17] rounded-xl p-2.5 border border-white/8 space-y-1.5">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="uppercase tracking-wider text-slate-400">
            Combat Mode / Assist
          </span>
          <span
            className={`font-mono-num font-semibold ${
              formula.parryAssist || formula.attackAssist ? 'text-amber-300' : 'text-emerald-300'
            }`}
          >
            {Math.round(
              (1 - (formula.parryAssist ? 0.04 : 0) - (formula.attackAssist ? 0.04 : 0)) * 100
            )}
            % DMG
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => onChangeFormula({ parryAssist: false, attackAssist: false })}
            className={`px-2 py-1 rounded-lg border font-medium transition ${
              !formula.parryAssist && !formula.attackAssist
                ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/45'
                : 'bg-white/4 text-slate-400 border-white/8 hover:bg-white/10'
            }`}
          >
            Classic
          </button>
          <button
            type="button"
            onClick={() => onChangeFormula({ parryAssist: !formula.parryAssist })}
            title="Parry Assist (Casual Mode): -4.0% Team DMG"
            className={`px-2 py-1 rounded-lg border font-medium transition ${
              formula.parryAssist
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-white/4 text-slate-400 border-white/8 hover:bg-white/10'
            }`}
          >
            Parry -4%
          </button>
          <button
            type="button"
            onClick={() => onChangeFormula({ attackAssist: !formula.attackAssist })}
            title="Attack Assist (Casual Mode): -4.0% Team DMG"
            className={`px-2 py-1 rounded-lg border font-medium transition ${
              formula.attackAssist
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-white/4 text-slate-400 border-white/8 hover:bg-white/10'
            }`}
          >
            Attack -4%
          </button>
        </div>
      </div>

      {/* Advanced Overrides & Formula Settings */}
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="flex items-center justify-between text-xs text-slate-400 hover:text-slate-200 pt-1 border-t border-white/8"
      >
        <span className="flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Overrides & Formula Constants
        </span>
        {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showAdvanced && (
        <div className="space-y-2.5 pt-1 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] text-slate-400">Override DEF</span>
              <input
                type="number"
                placeholder={String(Math.round(scaledDef))}
                value={enemyState.customDefOverride}
                onChange={(e) => onChangeEnemy({ customDefOverride: e.target.value })}
                className="sp-input px-2 py-1 text-xs font-mono-num"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] text-slate-400">Override RES%</span>
              <input
                type="number"
                placeholder="Auto"
                value={enemyState.customResOverride}
                onChange={(e) => onChangeEnemy({ customResOverride: e.target.value })}
                className="sp-input px-2 py-1 text-xs font-mono-num"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] text-slate-400">Unstun DR%</span>
              <input
                type="number"
                placeholder={String(Math.round(selectedEnemy.unstunDr * 100))}
                value={enemyState.customUnstunDrOverride}
                onChange={(e) => onChangeEnemy({ customUnstunDrOverride: e.target.value })}
                className="sp-input px-2 py-1 text-xs font-mono-num"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-slate-400">DEF Formula</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChangeFormula({ defFormulaMode: 'level' })}
                  className={`px-2 py-0.5 rounded border font-mono-num transition ${
                    formula.defFormulaMode !== 'fixed'
                      ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/45'
                      : 'bg-white/4 text-slate-400 border-white/8 hover:bg-white/10'
                  }`}
                >
                  Auto (100+5×Lv)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFormula({ defFormulaMode: 'fixed' })}
                  className={`px-2 py-0.5 rounded border font-mono-num transition ${
                    formula.defFormulaMode === 'fixed'
                      ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/4 text-slate-400 border-white/8 hover:bg-white/10'
                  }`}
                >
                  Fixed K
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 items-end">
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-slate-400">
                  {formula.defFormulaMode === 'fixed' ? 'Fixed DEF Constant (K)' : 'DEF K (Auto)'}
                </span>
                <input
                  type="number"
                  min={50}
                  step={20}
                  disabled={formula.defFormulaMode !== 'fixed'}
                  value={formula.defK}
                  onChange={(e) =>
                    onChangeFormula({ defK: Math.max(1, Number(e.target.value) || 400) })
                  }
                  className="sp-input px-2 py-1 text-xs font-mono-num disabled:opacity-50"
                />
              </label>
              <label className="flex items-center gap-2 bg-[#0c0f17] rounded-lg px-2.5 py-1.5 border border-white/8 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formula.halveNegativeRes}
                  onChange={(e) => onChangeFormula({ halveNegativeRes: e.target.checked })}
                  className="accent-[#d4af68]"
                />
                <span className="text-[11px] text-slate-300">Halve Neg. RES</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
