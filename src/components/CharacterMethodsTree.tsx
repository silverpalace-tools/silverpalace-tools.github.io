import React from 'react';
import { Check, Plus } from 'lucide-react';
import type { CharacterDef, TalentNodeDef } from '../types';
import { STAT_LABELS } from '../engine/damageCalculator';

const BRANCH_CONFIG = [
  { branch: 1, skillType: 1, ascNodeId: 1, short: 'STD' },
  { branch: 2, skillType: 2, ascNodeId: 2, short: 'SKILL' },
  { branch: 3, skillType: 3, ascNodeId: 3, short: 'ULT' },
  { branch: 4, skillType: 4, ascNodeId: 4, short: 'TAC' },
  { branch: 5, skillType: 6, ascNodeId: 5, short: 'PASSIVE' },
] as const;

export function shortStatBadge(attr: string): string {
  if (attr === 'ATK_Multi') return 'ATK%';
  if (attr === 'MAXHP_Multi') return 'HP%';
  if (attr === 'DEF_Multi') return 'DEF%';
  if (attr === 'ATK_CriticalChance') return 'CR%';
  if (attr === 'ATK_CriticalDamage') return 'CD%';
  if (attr.includes('Damage_Add_Rate')) return 'ELM%';
  if (attr === 'EnergyRecover_Rate') return 'ER%';
  if (attr === 'HealBonus_Rate') return 'HEAL';
  if (attr === 'BreakDamage_Add_Rate') return 'BRK%';
  return (STAT_LABELS[attr] ?? attr).slice(0, 4).toUpperCase();
}

export function formatNodeTooltip(node: TalentNodeDef): string {
  const lbl = STAT_LABELS[node.attr] ?? node.attr;
  const pct = (node.value / 100).toFixed(2).replace(/\.?0+$/, '');
  return `${lbl} +${pct}% (Unlock Lv.${node.unlockLevel})`;
}

/* -------------------------------------------------------------------------- */
/* MODE A: BUILD CARD STUDIO (2-STATE: OBTAINED / LOCKED + SKILL LEVELS)      */
/* -------------------------------------------------------------------------- */
interface BuildCardMethodsTreeProps {
  character: CharacterDef;
  enabledNodeIds: number[];
  skillLevels: Record<number, number>;
  bonusSkillLevels?: Record<number, number>;
  includePassive: boolean;
  onToggleNode: (nodeId: number) => void;
  onSetAllNodes: (allOn: boolean) => void;
  onChangeSkillLevel: (skillId: number, lv: number) => void;
  onTogglePassive: () => void;
}

export const BuildCardMethodsTree: React.FC<BuildCardMethodsTreeProps> = ({
  character,
  enabledNodeIds,
  skillLevels,
  bonusSkillLevels = {},
  includePassive,
  onToggleNode,
  onSetAllNodes,
  onChangeSkillLevel,
  onTogglePassive,
}) => {
  const enabledSet = new Set(enabledNodeIds);

  return (
    <div className="rounded-xl bg-[#090c14] border border-white/10 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10.5px] font-display font-bold uppercase tracking-wider text-[#e6c88a]">
          Character Methods (Click Nodes &amp; Skills You Have)
        </span>
        <div className="flex items-center gap-2 text-[10.5px]">
          <button
            type="button"
            onClick={() => onSetAllNodes(true)}
            className="text-emerald-300 hover:text-emerald-200 font-medium"
          >
            Unlock All 12
          </button>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={() => onSetAllNodes(false)}
            className="text-slate-400 hover:text-slate-200"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Exact 5-Branch Vertical Tree matching in-game Character Methods (2-3-2-3-2) */}
      <div className="grid grid-cols-5 gap-1.5 items-end pt-1">
        {BRANCH_CONFIG.map((bc) => {
          const skill = character.skills.find((s) => s.type === bc.skillType);
          // Stack top-to-bottom: Tier 3 -> Tier 2 -> Tier 1
          const nodes = (character.talentNodes || [])
            .filter((n) => n.branch === bc.branch)
            .sort((a, b) => b.tier - a.tier);
          const isPassive = bc.branch === 5;
          const baseLv = skill ? skillLevels[skill.id] ?? 1 : 1;
          const bonusLv = bonusSkillLevels[bc.skillType] ?? 0;
          const effLv = baseLv + bonusLv;
          const maxCap = 10 + bonusLv;

          return (
            <div key={bc.branch} className="flex flex-col items-center">
              {/* Vertical Stat Nodes (Tier 3 -> Tier 1) */}
              <div className="flex flex-col items-center">
                {nodes.map((node) => {
                  const active = enabledSet.has(node.nodeId);
                  return (
                    <React.Fragment key={node.nodeId}>
                      <button
                        type="button"
                        onClick={() => onToggleNode(node.nodeId)}
                        title={`${formatNodeTooltip(node)} — Click to toggle`}
                        className={`w-10 h-10 rounded-full border-2 flex flex-col items-center justify-center transition ${
                          active
                            ? 'bg-[#f3d99d]/18 border-[#f3d99d] text-[#f3d99d] shadow-[0_0_12px_rgba(243,217,157,0.35)]'
                            : 'bg-[#101522] border-slate-600/50 text-slate-500 hover:border-slate-400 hover:text-slate-300'
                        }`}
                      >
                        <span className="text-[9px] font-mono-num font-bold leading-none">
                          {shortStatBadge(node.attr)}
                        </span>
                        <span className="text-[8px] font-mono-num opacity-80 leading-none mt-0.5">
                          +{(node.value / 100).toFixed(1).replace(/\.0$/, '')}%
                        </span>
                      </button>
                      <div
                        className={`w-0.5 h-3 transition ${
                          active ? 'bg-[#e6c88a]/80' : 'bg-slate-700/60'
                        }`}
                      />
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Bottom Skill Icon Circle */}
              {isPassive ? (
                <button
                  type="button"
                  onClick={onTogglePassive}
                  title={`${skill?.name || 'Passive'} — Click to toggle unlocked`}
                  className={`w-12 h-12 rounded-full border-2 p-1.5 flex items-center justify-center transition ${
                    includePassive
                      ? 'bg-[#e6c88a]/15 border-[#f3d99d] shadow-[0_0_14px_rgba(243,217,157,0.35)]'
                      : 'bg-[#0e121d] border-slate-600/60 opacity-50 hover:opacity-80'
                  }`}
                >
                  {skill?.icon ? (
                    <img
                      src={`./${skill.icon}`}
                      alt={bc.short}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-slate-300">PAS</span>
                  )}
                </button>
              ) : (
                <div
                  title={skill ? `${skill.name} (${skill.typeLabel})` : bc.short}
                  className="w-12 h-12 rounded-full border-2 border-[#d4af68]/75 bg-[#121726] p-1.5 flex items-center justify-center shadow-[0_0_10px_rgba(212,175,104,0.2)]"
                >
                  {skill?.icon ? (
                    <img
                      src={`./${skill.icon}`}
                      alt={bc.short}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-[#f3d99d]">{bc.short}</span>
                  )}
                </div>
              )}

              {/* Skill Level Control / Pill */}
              <div className="mt-1.5 text-center w-full">
                {isPassive ? (
                  <div className="flex flex-col items-center gap-0.5">
                    <button
                      type="button"
                      onClick={onTogglePassive}
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono-num font-bold border transition ${
                        includePassive
                          ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                          : 'bg-white/5 text-slate-400 border-white/10'
                      }`}
                    >
                      {includePassive ? '1/1' : '0/1'}
                    </button>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider">
                      {bc.short}
                    </span>
                  </div>
                ) : skill ? (
                  <div className="flex flex-col items-center gap-0.5">
                    <select
                      value={baseLv}
                      onChange={(e) => onChangeSkillLevel(skill.id, Number(e.target.value))}
                      className="bg-[#121726] border border-white/15 focus:border-[#d4af68] rounded-full px-1.5 py-0.5 text-[10.5px] font-mono-num font-bold text-white outline-none text-center cursor-pointer"
                      title={`Base level ${baseLv}${bonusLv > 0 ? ` (+${bonusLv} from Ending Effects = ${effLv}/${maxCap})` : ''}`}
                    >
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((lv) => (
                        <option key={lv} value={lv}>
                          {lv + bonusLv}/{maxCap}
                        </option>
                      ))}
                    </select>
                    <span className="text-[9px] text-slate-400 uppercase tracking-wider">
                      {bc.short}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* MODE B: ASCENSION PLANNER (3-STATE: OBTAINED / NEEDED / SKIP + CUR->TGT)   */
/* -------------------------------------------------------------------------- */
interface PlannerMethodsTreeProps {
  character: CharacterDef;
  skillsState: Record<number, { cur: number; target: number }>;
  attrNodesState: Record<number, { cur: boolean; target: boolean }>;
  onChangeSkill: (ascNodeId: number, cur: number, target: number) => void;
  onCycleAttrNode: (nodeId: number) => void;
  onSetAllAttrMode: (mode: 'goal' | 'owned' | 'skip') => void;
  onSkipAllSkills: () => void;
}

export const PlannerMethodsTree: React.FC<PlannerMethodsTreeProps> = ({
  character,
  skillsState,
  attrNodesState,
  onChangeSkill,
  onCycleAttrNode,
  onSetAllAttrMode,
  onSkipAllSkills,
}) => {
  return (
    <div className="rounded-xl bg-[#090c14] border border-white/10 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10.5px] font-display font-bold uppercase tracking-wider text-slate-300">
          Character Methods Tree
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <button
            type="button"
            onClick={() => onSetAllAttrMode('goal')}
            className="text-[#f3d99d] hover:underline font-medium"
          >
            All Needed
          </button>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={() => onSetAllAttrMode('owned')}
            className="text-emerald-300 hover:underline font-medium"
          >
            All Obtained
          </button>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={onSkipAllSkills}
            className="text-slate-400 hover:text-slate-200"
          >
            Skip Skills
          </button>
        </div>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/30 border border-emerald-400 inline-block" />
          Obtained
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#d4af68]/30 border border-[#f3d99d] inline-block" />
          Still Needed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-800 border border-slate-600 inline-block" />
          Skip (click node to cycle)
        </span>
      </div>

      {/* Exact 5-Branch Vertical Tree */}
      <div className="grid grid-cols-5 gap-1 items-end pt-1">
        {BRANCH_CONFIG.map((bc) => {
          const skill = character.skills.find((s) => s.type === bc.skillType);
          const nodes = (character.talentNodes || [])
            .filter((n) => n.branch === bc.branch)
            .sort((a, b) => b.tier - a.tier);
          const isPassive = bc.branch === 5;
          const skCfg = skillsState[bc.ascNodeId] ?? {
            cur: isPassive ? 0 : 1,
            target: isPassive ? 1 : 1,
          };

          return (
            <div key={bc.branch} className="flex flex-col items-center">
              {/* Vertical Stat Nodes */}
              <div className="flex flex-col items-center">
                {nodes.map((node) => {
                  const st = attrNodesState[node.nodeId] ?? { cur: false, target: false };
                  const mode = st.cur ? 'owned' : st.target ? 'goal' : 'skip';
                  return (
                    <React.Fragment key={node.nodeId}>
                      <button
                        type="button"
                        onClick={() => onCycleAttrNode(node.nodeId)}
                        title={`${formatNodeTooltip(node)} — Status: ${
                          mode === 'owned' ? 'Obtained' : mode === 'goal' ? 'Still Needed' : 'Skipped'
                        } (click to cycle)`}
                        className={`w-10 h-10 rounded-full border-2 flex flex-col items-center justify-center relative transition ${
                          mode === 'owned'
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : mode === 'goal'
                            ? 'bg-[#d4af68]/20 border-[#f3d99d] text-[#f3d99d] shadow-[0_0_10px_rgba(243,217,157,0.3)]'
                            : 'bg-[#0d111b] border-slate-700 text-slate-500 hover:border-slate-500'
                        }`}
                      >
                        <span className="text-[8.5px] font-mono-num font-bold leading-none">
                          {shortStatBadge(node.attr)}
                        </span>
                        <span className="mt-0.5">
                          {mode === 'owned' ? (
                            <Check className="w-2.5 h-2.5 text-emerald-300" />
                          ) : mode === 'goal' ? (
                            <Plus className="w-2.5 h-2.5 text-[#f3d99d]" />
                          ) : (
                            <span className="text-[8px]">—</span>
                          )}
                        </span>
                      </button>
                      <div
                        className={`w-0.5 h-2.5 ${
                          mode === 'owned'
                            ? 'bg-emerald-400/70'
                            : mode === 'goal'
                            ? 'bg-[#e6c88a]/75'
                            : 'bg-slate-700/60'
                        }`}
                      />
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Bottom Skill Icon */}
              <div
                title={skill ? `${skill.name} (${skill.typeLabel})` : bc.short}
                className={`w-11 h-11 rounded-full border-2 p-1.5 flex items-center justify-center ${
                  isPassive
                    ? skCfg.cur >= 1
                      ? 'bg-emerald-500/15 border-emerald-400/80'
                      : skCfg.target >= 1
                      ? 'bg-[#d4af68]/15 border-[#f3d99d]'
                      : 'bg-[#0e121d] border-slate-700 opacity-50'
                    : skCfg.target > skCfg.cur
                    ? 'bg-[#d4af68]/15 border-[#f3d99d]'
                    : 'bg-emerald-500/12 border-emerald-400/60'
                }`}
              >
                {skill?.icon ? (
                  <img
                    src={`./${skill.icon}`}
                    alt={bc.short}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[9px] font-bold text-slate-300">{bc.short}</span>
                )}
              </div>

              {/* Cur -> Target Control (stacks vertically on phones so columns never overlap, row on sm+) */}
              <div className="mt-1.5 flex flex-col items-center gap-0.5 w-full min-w-0">
                {isPassive ? (
                  <div className="h-[52px] sm:h-auto flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (skCfg.cur === 0 && skCfg.target === 1) onChangeSkill(bc.ascNodeId, 1, 1);
                        else if (skCfg.cur === 1) onChangeSkill(bc.ascNodeId, 0, 0);
                        else onChangeSkill(bc.ascNodeId, 0, 1);
                      }}
                      className={`px-2 py-1 sm:px-1.5 sm:py-0.5 rounded text-[10px] font-mono-num font-bold border transition ${
                        skCfg.cur >= 1
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                          : skCfg.target >= 1
                          ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/45'
                          : 'bg-white/5 text-slate-500 border-white/10'
                      }`}
                      title="Click to cycle: Still Needed → Obtained → Skip"
                    >
                      {skCfg.cur >= 1 ? 'Done ✓' : skCfg.target >= 1 ? 'Need' : 'Skip'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 font-mono-num w-full">
                    <select
                      value={skCfg.cur}
                      onChange={(e) => {
                        const c = Number(e.target.value);
                        onChangeSkill(bc.ascNodeId, c, Math.max(c, skCfg.target));
                      }}
                      className="appearance-none bg-[#121726] border border-white/15 hover:border-emerald-400/50 rounded px-1 py-0.5 text-[11px] font-semibold text-emerald-300 outline-none w-9 sm:w-auto sm:min-w-[30px] text-center cursor-pointer transition"
                      title={`Current ${bc.short} level`}
                    >
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((lv) => (
                        <option key={lv} value={lv} className="bg-[#0d111a]">
                          {lv}
                        </option>
                      ))}
                    </select>
                    <span className="text-[9px] leading-none text-slate-500 sm:hidden">↓</span>
                    <span className="hidden sm:inline text-[10px] text-slate-500">→</span>
                    <select
                      value={skCfg.target}
                      onChange={(e) => {
                        const t = Math.max(skCfg.cur, Number(e.target.value));
                        onChangeSkill(bc.ascNodeId, skCfg.cur, t);
                      }}
                      className="appearance-none bg-[#121726] border border-[#d4af68]/45 hover:border-[#f3d99d] rounded px-1 py-0.5 text-[11px] text-[#f3d99d] font-bold outline-none w-9 sm:w-auto sm:min-w-[30px] text-center cursor-pointer transition"
                      title={`Target ${bc.short} level`}
                    >
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((lv) => (
                        <option key={lv} value={lv} disabled={lv < skCfg.cur} className="bg-[#0d111a]">
                          {lv}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <span className="text-[8.5px] text-slate-400 uppercase tracking-wider mt-0.5">
                  {bc.short}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
