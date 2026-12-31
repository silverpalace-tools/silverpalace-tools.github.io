import rawFrameData from '../data/frameData.json';

export interface MoveFrameTiming {
  comboSec: number;
  comboFrames: number;
  dodgeSec?: number;
  unlockSec: number;
  fullSec: number;
  source: 'exact' | 'fallback' | 'table';
  file?: string;
}

interface FrameDataCatalog {
  fps: number;
  byChar: Record<
    string,
    {
      name: string;
      folder: string;
      methods: Record<string, MoveFrameTiming>;
    }
  >;
}

const CATALOG = rawFrameData as unknown as FrameDataCatalog;

export function getMoveFrameTiming(charId: number, methodId: number): MoveFrameTiming | null {
  const ch = CATALOG.byChar[String(charId)];
  if (!ch) return null;
  return ch.methods[String(methodId)] ?? null;
}

export function formatFrameTooltip(t: MoveFrameTiming): string {
  const parts = [`Combo / Next Action: ${t.comboSec.toFixed(2)}s (${t.comboFrames}f @ 60fps)`];
  if (t.dodgeSec && t.dodgeSec < t.comboSec) {
    parts.push(`Dodge/Skill Cancel: ${t.dodgeSec.toFixed(2)}s (${Math.round(t.dodgeSec * 60)}f)`);
  }
  if (t.unlockSec > t.comboSec + 0.02) {
    parts.push(`Walk Unlock: ${t.unlockSec.toFixed(2)}s (${Math.round(t.unlockSec * 60)}f)`);
  }
  if (t.fullSec > t.unlockSec + 0.02) {
    parts.push(`Full Recovery: ${t.fullSec.toFixed(2)}s (${Math.round(t.fullSec * 60)}f)`);
  }
  if (t.file) {
    parts.push(`Source: ${t.file}`);
  }
  return parts.join('\n');
}
