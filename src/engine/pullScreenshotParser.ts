import type { GachaCatalog, RawGachaExport, RawGachaPull } from './pullTracker';

export interface GachaI18nLanguage {
  code: string;
  label: string;
  tessLang: string;
}

export interface GachaI18nPool {
  poolId: string;
  shareId: number;
  canonical: string;
  names: Record<string, string>;
}

export interface GachaI18nItem {
  id: number;
  canonical: string;
  kind: 'Character' | 'Motive';
  rarity: 3 | 4 | 5;
  names: Record<string, string[]>;
}

export interface GachaI18nCatalog {
  languages: GachaI18nLanguage[];
  pools: GachaI18nPool[];
  kindWords: Record<string, { Character: string[]; Motive: string[] }>;
  items: GachaI18nItem[];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectedRowBoxes {
  typeBox: Rect;
  nameBox: Rect;
  poolBox: Rect;
  timeBox: Rect;
  hasContent: boolean;
}

export interface DetectedModalLayout {
  modal: Rect;
  dropdownBox: Rect;
  paginationBox: Rect;
  uidBox: Rect | null;
  tableBodyBox: Rect;
  rows: DetectedRowBoxes[];
}

export interface ParsedScreenshotRow {
  rowId: string;
  rawType: string;
  rawName: string;
  rawPool: string;
  rawTime: string;
  itemName: string;
  itemType: 'Character' | 'Motive';
  itemId: number | null;
  rarity: 3 | 4 | 5;
  date: string;
  level: number;
  matchScore: number; // 0..1
  needsReview: boolean;
  reviewReason?: string;
}

export interface ParsedScreenshotPage {
  sourceName: string;
  pageIndex: number | null;
  totalPages: number | null;
  poolId: string;
  poolTypeName: string;
  poolConfidence: number;
  uid: string | null;
  rows: ParsedScreenshotRow[];
  avgScore: number;
}

export interface PoolImportPreview {
  poolId: string;
  poolTypeName: string;
  expectedPages: number | null;
  capturedPages: number[];
  missingPages: number[];
  incompletePages: number[]; // non-last pages with < 5 visible rows (e.g. 5th row cut off by scrollbar)
  duplicatePagesSkipped: number;
  rows: ParsedScreenshotRow[];
}

export interface AssembledImportPreview {
  uid: string | null;
  pools: PoolImportPreview[];
  totalRows: number;
  reviewCount: number;
  skippedImages: string[];
}

// ---------------------------------------------------------------------------
// 1. PURE GEOMETRY DETECTOR FOR REVELATION RECORDS MODAL
// ---------------------------------------------------------------------------

function findWidestSpan(mask: boolean[], minGapBridge = 2): [number, number] | null {
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;
  let gap = 0;

  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      if (curStart === -1) curStart = i;
      gap = 0;
    } else if (curStart !== -1) {
      gap++;
      if (gap > minGapBridge) {
        const end = i - gap;
        if (end - curStart > bestEnd - bestStart) {
          bestStart = curStart;
          bestEnd = end;
        }
        curStart = -1;
        gap = 0;
      }
    }
  }
  if (curStart !== -1) {
    const end = mask.length - 1 - gap;
    if (end - curStart > bestEnd - bestStart) {
      bestStart = curStart;
      bestEnd = end;
    }
  }
  return bestStart >= 0 && bestEnd > bestStart ? [bestStart, bestEnd] : null;
}

function groupConsecutive(indices: number[], maxGap = 2): number[] {
  if (indices.length === 0) return [];
  const centers: number[] = [];
  let start = indices[0];
  let prev = indices[0];
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] <= prev + maxGap) {
      prev = indices[i];
    } else {
      centers.push(Math.round((start + prev) / 2));
      start = indices[i];
      prev = indices[i];
    }
  }
  centers.push(Math.round((start + prev) / 2));
  return centers;
}

function clampRect(r: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(width - 1, Math.round(r.x)));
  const y = Math.max(0, Math.min(height - 1, Math.round(r.y)));
  const x2 = Math.max(x + 1, Math.min(width, Math.round(r.x + r.w)));
  const y2 = Math.max(y + 1, Math.min(height, Math.round(r.y + r.h)));
  return { x, y, w: x2 - x, h: y2 - y };
}

/**
 * Locates the bright Revelation Records modal, dropdown bar, table grid cells,
 * pagination footer, and bottom-left UID watermark on any aspect ratio.
 */
export function detectRevelationModal(
  gray: Uint8Array,
  width: number,
  height: number
): DetectedModalLayout | null {
  if (width < 200 || height < 120 || gray.length < width * height) return null;

  // Step 1: Detect bright modal columns (light parchment > 165)
  const colBrightMask = new Array<boolean>(width).fill(false);
  for (let x = 0; x < width; x++) {
    let bright = 0;
    for (let y = 0; y < height; y += 2) {
      if (gray[y * width + x] > 165) bright++;
    }
    if (bright / (height / 2) > 0.22) colBrightMask[x] = true;
  }

  const xSpan = findWidestSpan(colBrightMask, Math.max(3, Math.round(width * 0.008)));
  if (!xSpan) return null;
  const [mx0, mx1] = xSpan;
  const mw = mx1 - mx0;
  if (mw < width * 0.3) return null;

  // Step 2: Detect bright modal rows strictly inside [mx0, mx1].
  // Note: Both the dark dropdown bar and dark table header span the middle of the modal,
  // while the outer left & right parchment margins (1.5%..5.5% inside mx0..mx1) stay
  // unbroken from the very top of the white body to the bottom edge.
  const rowBrightMask = new Array<boolean>(height).fill(false);
  const sampleStepX = Math.max(1, Math.floor(mw / 160));
  const leftM0 = mx0 + Math.round(mw * 0.015);
  const leftM1 = mx0 + Math.max(leftM0 - mx0 + 2, Math.round(mw * 0.055));
  const rightM0 = mx1 - Math.round(mw * 0.055);
  const rightM1 = mx1 - Math.round(mw * 0.015);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let lSum = 0;
    let lCnt = 0;
    for (let x = leftM0; x < leftM1; x++) {
      lSum += gray[rowOff + x];
      lCnt++;
    }
    let rSum = 0;
    let rCnt = 0;
    for (let x = rightM0; x < rightM1; x++) {
      rSum += gray[rowOff + x];
      rCnt++;
    }
    const marginsBright = lCnt > 0 && rCnt > 0 && lSum / lCnt > 165 && rSum / rCnt > 165;

    if (marginsBright) {
      rowBrightMask[y] = true;
      continue;
    }

    let bright = 0;
    let total = 0;
    for (let x = mx0; x <= mx1; x += sampleStepX) {
      if (gray[rowOff + x] > 165) bright++;
      total++;
    }
    if (total > 0 && bright / total > 0.45) rowBrightMask[y] = true;
  }

  const ySpan = findWidestSpan(rowBrightMask, Math.max(4, Math.round(height * 0.025)));
  if (!ySpan) return null;
  const [my0, my1] = ySpan;
  const mh = my1 - my0;
  if (mh < height * 0.25) return null;

  // Helper to compute mean luminance in modal-relative coordinates
  const modalRowMean = (ry: number, rxStartFrac: number, rxEndFrac: number): number => {
    const absY = my0 + ry;
    const x0 = mx0 + Math.round(mw * rxStartFrac);
    const x1 = mx0 + Math.round(mw * rxEndFrac);
    let sum = 0;
    let cnt = 0;
    const off = absY * width;
    for (let x = x0; x < x1; x += 2) {
      sum += gray[off + x];
      cnt++;
    }
    return cnt > 0 ? sum / cnt : 255;
  };

  // Step 3: Locate Dropdown Bar (first contiguous dark bar near top of modal: 0..20% height)
  let ddTop = -1;
  let ddBot = -1;
  const ddMaxY = Math.round(mh * 0.21);
  for (let ry = 2; ry < ddMaxY; ry++) {
    if (modalRowMean(ry, 0.26, 0.84) < 135) {
      if (ddTop === -1) ddTop = ry;
      ddBot = ry;
    } else if (ddTop !== -1 && ry - ddBot >= 3) {
      break;
    }
  }
  const dropdownBox = clampRect(
    ddTop >= 0 && ddBot - ddTop >= Math.max(10, mh * 0.04)
      ? {
          x: mx0 + mw * 0.2,
          y: my0 + ddTop + 1,
          w: mw * 0.67,
          h: Math.max(8, ddBot - ddTop - 2),
        }
      : {
          x: mx0 + mw * 0.2,
          y: my0 + mh * 0.03,
          w: mw * 0.67,
          h: mh * 0.14,
        },
    width,
    height
  );

  // Step 4: Locate Table Header Bar (tallest contiguous dark band around 20..44% of modal height)
  const hdrStart = Math.round(mh * 0.2);
  const hdrEnd = Math.round(mh * 0.45);
  const hdrMask = new Array<boolean>(Math.max(1, hdrEnd - hdrStart + 1)).fill(false);
  for (let ry = hdrStart; ry <= hdrEnd; ry++) {
    hdrMask[ry - hdrStart] = modalRowMean(ry, 0.1, 0.88) < 158;
  }
  const hdrSpan = findWidestSpan(hdrMask, 1);
  let hdrTop = hdrSpan ? hdrStart + hdrSpan[0] : -1;
  let hdrBot = hdrSpan ? hdrStart + hdrSpan[1] : -1;
  if (hdrTop < 0 || hdrBot - hdrTop < Math.max(8, mh * 0.035)) {
    hdrTop = Math.round(mh * 0.27);
    hdrBot = Math.round(mh * 0.365);
  }

  // Step 5: Locate Horizontal Grid Lines below header
  const innerX0 = mx0 + Math.round(mw * 0.09);
  const innerX1 = mx0 + Math.round(mw * 0.89);
  const innerSpan = Math.max(1, innerX1 - innerX0);
  const gridCandidates: number[] = [];
  const scanTop = Math.min(mh - 1, hdrBot + 1);
  const scanBot = Math.round(mh * 0.875);

  for (let ry = scanTop; ry < scanBot; ry++) {
    const off = (my0 + ry) * width;
    let dark = 0;
    let cnt = 0;
    for (let x = innerX0; x < innerX1; x += 2) {
      if (gray[off + x] < 178) dark++;
      cnt++;
    }
    if (cnt > 0 && dark / cnt > 0.68) {
      gridCandidates.push(ry);
    }
  }

  const rawHLines = groupConsecutive(gridCandidates, 2);
  // Filter lines so consecutive boundaries are at least 5.5% of modal height apart.
  // If the very first grid line is only a short sliver (1.5%..5.5% below hdrBot),
  // the user had scrolled slightly down and Row 1 is clipped at the top: start cleanly
  // at that grid line instead of merging the clipped sliver into the next row!
  const minRowH = Math.max(14, Math.round(mh * 0.055));
  const minSliverH = Math.max(6, Math.round(mh * 0.014));
  let startY = hdrBot + 1;
  let lineIdx = 0;
  if (
    rawHLines.length >= 2 &&
    rawHLines[0] - startY >= minSliverH &&
    rawHLines[0] - startY < minRowH
  ) {
    startY = rawHLines[0];
    lineIdx = 1;
  }

  const rowBounds: number[] = [startY];
  for (let i = lineIdx; i < rawHLines.length; i++) {
    const ly = rawHLines[i];
    if (ly - rowBounds[rowBounds.length - 1] >= minRowH) {
      rowBounds.push(ly);
    }
  }

  // Fallback to 5 uniform rows if grid lines couldn't be cleanly detected
  if (rowBounds.length < 2) {
    const tTop = hdrBot + 2;
    const tBot = Math.round(mh * 0.835);
    const step = (tBot - tTop) / 5;
    rowBounds.length = 0;
    for (let i = 0; i <= 5; i++) {
      rowBounds.push(Math.round(tTop + i * step));
    }
  } else if (rowBounds.length > 6) {
    // Cap at 5 table rows max
    rowBounds.length = 6;
  }

  const tableBodyTop = rowBounds[0];
  const tableBodyBot = rowBounds[rowBounds.length - 1];

  // Step 6: Locate Vertical Column Dividers inside table body
  const vCandidates: number[] = [];
  const bodyH = Math.max(1, tableBodyBot - tableBodyTop);
  for (let rx = Math.round(mw * 0.04); rx <= Math.round(mw * 0.95); rx++) {
    let dark = 0;
    let cnt = 0;
    const absX = mx0 + rx;
    for (let ry = tableBodyTop + 3; ry < tableBodyBot - 3; ry += 2) {
      if (gray[(my0 + ry) * width + absX] < 178) dark++;
      cnt++;
    }
    if (cnt > 0 && dark / cnt > 0.62) {
      vCandidates.push(rx);
    }
  }
  const detectedVLines = groupConsecutive(vCandidates, 2);

  // Expected 5 column borders (Type | Name | Revelation Type | Revelation Time)
  const expectedFracs = [0.069, 0.216, 0.453, 0.691, 0.93];
  const colXs = expectedFracs.map((frac) => {
    const target = Math.round(mw * frac);
    const tol = Math.round(mw * 0.04);
    let best = target;
    let bestDist = tol + 1;
    for (const vx of detectedVLines) {
      const d = Math.abs(vx - target);
      if (d < bestDist) {
        bestDist = d;
        best = vx;
      }
    }
    return mx0 + best;
  });

  // Helper to check if a table row actually contains text ink
  const hasInk = (box: Rect): boolean => {
    let dark = 0;
    let total = 0;
    const padX = Math.max(2, Math.round(box.w * 0.04));
    const padY = Math.max(2, Math.round(box.h * 0.1));
    for (let y = box.y + padY; y < box.y + box.h - padY; y += 2) {
      const off = y * width;
      for (let x = box.x + padX; x < box.x + box.w - padX; x += 2) {
        if (gray[off + x] < 145) dark++;
        total++;
      }
    }
    return total > 0 && dark / total > 0.004;
  };

  // Build row cell boxes (trim 2px inside borders to remove grid line artifacts)
  const pad = Math.max(2, Math.round(mw * 0.002));
  const maxSingleRowH = Math.round(mh * 0.24); // empty-state tables produce one huge box (>35% mh)
  const rows: DetectedRowBoxes[] = [];
  for (let i = 0; i < rowBounds.length - 1; i++) {
    const y0 = my0 + rowBounds[i] + pad;
    const y1 = my0 + rowBounds[i + 1] - pad;
    if (y1 - y0 < 12 || y1 - y0 > maxSingleRowH) continue;
    const typeBox = clampRect(
      { x: colXs[0] + pad, y: y0, w: colXs[1] - colXs[0] - pad * 2, h: y1 - y0 },
      width,
      height
    );
    const nameBox = clampRect(
      { x: colXs[1] + pad, y: y0, w: colXs[2] - colXs[1] - pad * 2, h: y1 - y0 },
      width,
      height
    );
    const poolBox = clampRect(
      { x: colXs[2] + pad, y: y0, w: colXs[3] - colXs[2] - pad * 2, h: y1 - y0 },
      width,
      height
    );
    const timeBox = clampRect(
      { x: colXs[3] + pad, y: y0, w: colXs[4] - colXs[3] - pad * 2, h: y1 - y0 },
      width,
      height
    );
    const content = hasInk(nameBox) || hasInk(timeBox);
    if (content) {
      rows.push({ typeBox, nameBox, poolBox, timeBox, hasContent: true });
    }
  }

  // Step 7: Pagination box (between table bottom and modal bottom, centered between < and > arrows)
  const pagY0 = my0 + Math.max(tableBodyBot + 2, Math.round(mh * 0.84));
  const pagY1 = my0 + Math.round(mh * 0.985);
  const paginationBox = clampRect(
    {
      x: mx0 + mw * 0.435,
      y: pagY0,
      w: mw * 0.13,
      h: Math.max(14, pagY1 - pagY0),
    },
    width,
    height
  );

  // Step 8: Bottom-left UID watermark (only when modal does not occupy bottom edge)
  const uidBox =
    my1 < height * 0.94
      ? clampRect(
          {
            x: 0,
            y: height * 0.935,
            w: width * 0.28,
            h: height * 0.065,
          },
          width,
          height
        )
      : null;

  const tableBodyBox = clampRect(
    {
      x: colXs[0],
      y: my0 + tableBodyTop,
      w: Math.max(10, colXs[4] - colXs[0]),
      h: Math.max(10, bodyH),
    },
    width,
    height
  );

  void innerSpan;
  return {
    modal: { x: mx0, y: my0, w: mw, h: mh },
    dropdownBox,
    paginationBox,
    uidBox,
    tableBodyBox,
    rows,
  };
}

/**
 * Inspects colored ink pixels inside a Name cell to detect 5★ (gold/amber) or 4★ (purple)
 * as a fallback if a brand-new item isn't in gachaI18n.json yet.
 */
export function detectTextRarityFromRgb(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  box: Rect
): 3 | 4 | 5 | null {
  let goldPx = 0;
  let purplePx = 0;
  let darkInkPx = 0;

  for (let y = box.y + 2; y < box.y + box.h - 2; y++) {
    for (let x = box.x + 2; x < box.x + box.w - 2; x++) {
      const idx = (y * imgWidth + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = (r + g + b) / 3;
      if (lum > 185) continue; // background
      darkInkPx++;
      if (r - b > 36 && r > 120 && g > 75) {
        goldPx++;
      } else if (b - g > 22 && r - g > 14 && b > 95) {
        purplePx++;
      }
    }
  }

  if (darkInkPx < 12) return null;
  if (goldPx / darkInkPx > 0.28) return 5;
  if (purplePx / darkInkPx > 0.28) return 4;
  return 3;
}

// ---------------------------------------------------------------------------
// 2. MULTILINGUAL FUZZY MATCHING & NORMALIZATION
// ---------------------------------------------------------------------------

export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/['’`"“”.,:;!?()[\]{}·•\-—–_/\\|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

export function stringSimilarity(rawA: string, rawB: string): number {
  const a = normalizeForMatch(rawA);
  const b = normalizeForMatch(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const maxLen = Math.max(a.length, b.length);
  const levSim = 1 - levenshtein(a, b) / maxLen;

  // Compact (no-space) similarity helps with CJK & OCR merged words
  const ca = a.replace(/\s+/g, '');
  const cb = b.replace(/\s+/g, '');
  const compactSim =
    ca && cb ? 1 - levenshtein(ca, cb) / Math.max(ca.length, cb.length) : levSim;

  return Math.max(levSim, compactSim);
}

export function matchItemKind(
  rawText: string,
  langCode: string,
  i18n: GachaI18nCatalog
): 'Character' | 'Motive' | null {
  const clean = normalizeForMatch(rawText);
  if (!clean) return null;

  const langSet = i18n.kindWords[langCode] ?? i18n.kindWords.en;
  const enSet = i18n.kindWords.en;
  const charWords = [...new Set([...(langSet?.Character ?? []), ...(enSet?.Character ?? []), 'character', 'charakter'])];
  const motiveWords = [...new Set([...(langSet?.Motive ?? []), ...(enSet?.Motive ?? []), 'motive', 'motiv'])];

  let bestChar = 0;
  for (const w of charWords) bestChar = Math.max(bestChar, stringSimilarity(clean, w));
  let bestMotive = 0;
  for (const w of motiveWords) bestMotive = Math.max(bestMotive, stringSimilarity(clean, w));

  if (Math.max(bestChar, bestMotive) < 0.45) return null;
  return bestChar >= bestMotive ? 'Character' : 'Motive';
}

export function matchPoolType(
  rawText: string,
  langCode: string,
  i18n: GachaI18nCatalog
): { poolId: string; poolTypeName: string; confidence: number } | null {
  const clean = normalizeForMatch(rawText);
  if (!clean) return null;

  let best: { poolId: string; poolTypeName: string; confidence: number } | null = null;
  for (const p of i18n.pools) {
    const candidates = new Set<string>([p.canonical]);
    if (p.names[langCode]) candidates.add(p.names[langCode]);
    for (const v of Object.values(p.names)) candidates.add(v);

    for (const cand of candidates) {
      const sim = stringSimilarity(clean, cand);
      if (!best || sim > best.confidence) {
        best = { poolId: p.poolId, poolTypeName: p.canonical, confidence: sim };
      }
    }
  }
  return best && best.confidence >= 0.42 ? best : null;
}

export function matchItemName(
  rawText: string,
  hintKind: 'Character' | 'Motive' | null,
  langCode: string,
  i18n: GachaI18nCatalog
): { item: GachaI18nItem; score: number } | null {
  // Strip trailing star-emblem OCR artifacts next to 4★/5★ names (e.g. "Firtho &", "Argos *")
  const stripped = rawText.replace(/(?:\s+[&*★☆✦✧^+xX#]+)+$/g, '').trim();
  const clean = normalizeForMatch(stripped);
  if (!clean) return null;

  let bestItem: GachaI18nItem | null = null;
  let bestScore = 0;

  for (const item of i18n.items) {
    const candidates = new Set<string>([item.canonical]);
    for (const n of item.names[langCode] ?? []) candidates.add(n);
    for (const n of item.names.en ?? []) candidates.add(n);

    let localBest = 0;
    for (const cand of candidates) {
      const s = stringSimilarity(clean, cand);
      if (s > localBest) localBest = s;
    }

    // Small bonus when item kind agrees with the Type column
    const adjusted =
      hintKind && item.kind === hintKind
        ? Math.min(1, localBest + 0.06)
        : hintKind && item.kind !== hintKind
        ? localBest * 0.88
        : localBest;

    if (adjusted > bestScore) {
      bestScore = adjusted;
      bestItem = item;
    }
  }

  return bestItem && bestScore >= 0.48 ? { item: bestItem, score: bestScore } : null;
}

export function parseTimestamp(rawText: string): string {
  // Normalize common OCR digit confusions inside timestamps
  const fixed = rawText
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Zz]/g, '2')
    .replace(/[—–_]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  // Standard YYYY-MM-DD HH:MM:SS (with flexible separators)
  const m = fixed.match(
    /(20\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\s+(\d{1,2})\s*[:.;]\s*(\d{1,2})\s*[:.;]\s*(\d{1,2})/
  );
  if (m) {
    const [, yr, mo, dy, hh, mm, ss] = m;
    const pad2 = (v: string) => v.padStart(2, '0');
    return `${yr}-${pad2(mo)}-${pad2(dy)} ${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
  }

  // Fallback: extract 14 raw digits (YYYYMMDDHHMMSS)
  const digits = fixed.replace(/\D/g, '');
  if (digits.length >= 14 && digits.startsWith('20')) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)} ${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}`;
  }

  return '';
}

export function parsePageNumber(rawText: string): { page: number; totalPages: number } | null {
  const cleaned = rawText
    .replace(/[Il|!]/g, '1')
    .replace(/[OoQq]/g, '0')
    .replace(/[Ss]/g, '5')
    .replace(/[Zz]/g, '2')
    .replace(/[Bb]/g, '8')
    .trim();

  const m = cleaned.match(/(\d{1,4})\s*[/\\]\s*(\d{1,4})/);
  if (!m) return null;
  const page = Number(m[1]);
  const totalPages = Number(m[2]);
  if (!Number.isFinite(page) || !Number.isFinite(totalPages) || page < 1 || totalPages < 1) {
    return null;
  }
  if (page > totalPages) return null;
  return { page, totalPages };
}

export function parseUid(rawText: string): string | null {
  const m = rawText.match(/U[I1l|]D\s*[:;.\-]?\s*(\d{6,15})/i);
  if (m) return m[1];
  const digits = rawText.match(/\b(\d{8,12})\b/);
  return digits ? digits[1] : null;
}

// ---------------------------------------------------------------------------
// 3. LEVEL INFERENCE & MULTI-PAGE ASSEMBLY
// ---------------------------------------------------------------------------

/**
 * Infers the official Silver Palace gacha `level` code:
 *  0 = 3★
 *  1 = 4★ off-rate
 *  2 = 4★ featured
 *  3 = 5★ off-rate
 *  4 = 5★ featured (resets limited guarantee counter)
 */
export function inferPullLevel(
  poolId: string,
  itemId: number | null,
  kind: 'Character' | 'Motive',
  rarity: 3 | 4 | 5,
  gacha: GachaCatalog
): number {
  if (rarity <= 3) return 0;

  const isLimited = poolId.startsWith('2') || poolId.startsWith('3');
  const standardCharBanner = gacha.banners.find((b) => b.id === '1001');
  const standardMotiveBanner = gacha.banners.find((b) => b.id === '1002');
  const standardCharIds = new Set(standardCharBanner?.featuredCharIds ?? []);
  const standardMotiveIds = new Set(standardMotiveBanner?.featuredMotiveIds ?? []);

  // All limited banners sharing the same category (2001/2002 or 3001/3002)
  const matchingBanners = gacha.banners.filter((b) =>
    poolId.startsWith('2')
      ? b.id.startsWith('2')
      : poolId.startsWith('3')
      ? b.id.startsWith('3')
      : b.id === poolId
  );

  if (rarity === 5) {
    if (!isLimited) return 3; // Standard / Debut 5★ always resets pity
    if (itemId == null) return 4;
    if (kind === 'Character') {
      // Standard 5★ characters on Limited Character banner are off-rate (level 3);
      // any limited character (not in standard pool) is featured (level 4).
      return standardCharIds.has(itemId) ? 3 : 4;
    } else {
      return standardMotiveIds.has(itemId) ? 3 : 4;
    }
  }

  // rarity === 4
  if (!isLimited || itemId == null) return 1;
  const isFeaturedSr = matchingBanners.some((b) =>
    kind === 'Character' ? b.srCharIds.includes(itemId) : b.srMotiveIds.includes(itemId)
  );
  return isFeaturedSr ? 2 : 1;
}

function rowContentFingerprint(rows: ParsedScreenshotRow[]): string {
  return rows.map((r) => `${r.itemName}|${r.date}`).join('||');
}

function rowSig(r: ParsedScreenshotRow): string {
  return `${r.itemName}|${r.date}`;
}

/**
 * Stitches two screenshots of the SAME page when one was captured at the top of the scrollbox
 * (e.g. rows 1–4) and another scrolled down slightly (e.g. rows 2–5).
 */
function tryStitchSamePage(
  a: ParsedScreenshotPage,
  b: ParsedScreenshotPage
): ParsedScreenshotPage | null {
  if (a.rows.length >= 5 && b.rows.length >= 5) return null;
  if (a.rows.length === 0 || b.rows.length === 0) return null;

  const tryOrder = (top: ParsedScreenshotPage, bot: ParsedScreenshotPage): ParsedScreenshotRow[] | null => {
    const topSigs = top.rows.map(rowSig);
    const botSigs = bot.rows.map(rowSig);
    const maxK = Math.min(topSigs.length, botSigs.length);
    for (let k = maxK; k >= 1; k--) {
      let ok = true;
      for (let i = 0; i < k; i++) {
        if (topSigs[topSigs.length - k + i] !== botSigs[i]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const stitched = [...top.rows, ...bot.rows.slice(k)];
        if (stitched.length > Math.max(top.rows.length, bot.rows.length) && stitched.length <= 5) {
          return stitched;
        }
      }
    }
    return null;
  };

  const mergedRows = tryOrder(a, b) ?? tryOrder(b, a);
  if (!mergedRows) return null;

  return {
    ...a,
    rows: mergedRows,
    avgScore: mergedRows.reduce((s, r) => s + r.matchScore, 0) / mergedRows.length,
  };
}

/**
 * Sorts pages by (poolId, pageIndex), removes duplicate screenshots of the same page
 * (keeping the highest-confidence OCR parse or stitching scrolled views of the same page),
 * detects missing & clipped pages, and produces a clean review structure.
 */
export function assembleScreenshotPages(
  pages: ParsedScreenshotPage[],
  skippedImages: string[] = []
): AssembledImportPreview {
  // Most frequent detected UID across all screenshots
  const uidCounts = new Map<string, number>();
  for (const p of pages) {
    if (p.uid) uidCounts.set(p.uid, (uidCounts.get(p.uid) ?? 0) + 1);
  }
  let bestUid: string | null = null;
  let bestUidCnt = 0;
  for (const [u, c] of uidCounts.entries()) {
    if (c > bestUidCnt) {
      bestUid = u;
      bestUidCnt = c;
    }
  }

  // Group pages by poolId
  const byPool = new Map<string, ParsedScreenshotPage[]>();
  for (const p of pages) {
    // Filter out empty-table placeholder pages (e.g. "No records")
    const validRows = p.rows.filter(
      (r) => r.matchScore >= 0.5 || /^20\d{2}-\d{2}-\d{2}/.test(r.date)
    );
    if (validRows.length === 0) continue;
    const cleaned = validRows.length === p.rows.length ? p : { ...p, rows: validRows };
    const arr = byPool.get(cleaned.poolId) ?? [];
    arr.push(cleaned);
    byPool.set(cleaned.poolId, arr);
  }

  const poolOrder = ['2001', '3001', '1001', '1002', '4001'];
  const sortedPoolIds = Array.from(byPool.keys()).sort((a, b) => {
    const ia = poolOrder.indexOf(a);
    const ib = poolOrder.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });

  const pools: PoolImportPreview[] = [];
  let totalRows = 0;
  let reviewCount = 0;

  for (const poolId of sortedPoolIds) {
    const list = byPool.get(poolId) ?? [];
    const poolTypeName = list[0]?.poolTypeName || 'Limited-Time Repertoire';

    // Determine expected total pages (majority vote among detected totalPages)
    const totalVote = new Map<number, number>();
    for (const p of list) {
      if (p.totalPages && p.totalPages > 0) {
        totalVote.set(p.totalPages, (totalVote.get(p.totalPages) ?? 0) + 1);
      }
    }
    let expectedPages: number | null = null;
    let maxVote = 0;
    for (const [tp, cnt] of totalVote.entries()) {
      if (cnt > maxVote || (cnt === maxVote && tp > (expectedPages ?? 0))) {
        expectedPages = tp;
        maxVote = cnt;
      }
    }

    // Deduplicate pages by pageIndex (stitching scrolled partial views or keeping best parse)
    const byPageNum = new Map<number, ParsedScreenshotPage>();
    const unnumbered: ParsedScreenshotPage[] = [];
    const seenFingerprints = new Set<string>();
    let duplicatePagesSkipped = 0;

    for (const p of list) {
      const fp = rowContentFingerprint(p.rows);
      if (p.pageIndex != null) {
        const existing = byPageNum.get(p.pageIndex);
        if (!existing) {
          if (seenFingerprints.has(fp)) {
            duplicatePagesSkipped++;
          } else {
            byPageNum.set(p.pageIndex, p);
            seenFingerprints.add(fp);
          }
        } else {
          duplicatePagesSkipped++;
          const stitched = tryStitchSamePage(existing, p);
          if (stitched) {
            byPageNum.set(p.pageIndex, stitched);
          } else if (
            p.rows.length > existing.rows.length ||
            (p.rows.length === existing.rows.length && p.avgScore > existing.avgScore)
          ) {
            byPageNum.set(p.pageIndex, p);
          }
        }
      } else {
        if (seenFingerprints.has(fp)) {
          duplicatePagesSkipped++;
        } else {
          seenFingerprints.add(fp);
          unnumbered.push(p);
        }
      }
    }

    const capturedPages = Array.from(byPageNum.keys()).sort((a, b) => a - b);
    const missingPages: number[] = [];
    const incompletePages: number[] = [];
    if (expectedPages && capturedPages.length > 0) {
      const capSet = new Set(capturedPages);
      for (let i = 1; i <= expectedPages; i++) {
        if (!capSet.has(i)) missingPages.push(i);
      }
      for (const pgNum of capturedPages) {
        const pg = byPageNum.get(pgNum)!;
        if (pgNum < expectedPages && pg.rows.length < 5) {
          incompletePages.push(pgNum);
        }
      }
    }

    // Order pages: numbered 1..N first (newest-first in game UI), then any unnumbered sorted by newest row date
    const orderedPages: ParsedScreenshotPage[] = capturedPages.map((num) => byPageNum.get(num)!);
    if (unnumbered.length > 0) {
      unnumbered.sort((a, b) => (b.rows[0]?.date || '').localeCompare(a.rows[0]?.date || ''));
      orderedPages.push(...unnumbered);
    }

    const mergedRows: ParsedScreenshotRow[] = [];
    for (const pg of orderedPages) {
      for (const r of pg.rows) {
        mergedRows.push(r);
        totalRows++;
        if (r.needsReview) reviewCount++;
      }
    }

    pools.push({
      poolId,
      poolTypeName,
      expectedPages,
      capturedPages,
      missingPages,
      incompletePages,
      duplicatePagesSkipped,
      rows: mergedRows,
    });
  }

  return {
    uid: bestUid,
    pools,
    totalRows,
    reviewCount,
    skippedImages,
  };
}

/**
 * Converts the reviewed preview into the exact `RawGachaExport` JSON format
 * consumed by `mergePullExports` and `analyzePullExport`.
 */
export function buildExportFromPreview(
  preview: AssembledImportPreview,
  uidOverride: string,
  region = 'global'
): RawGachaExport {
  const pools: Record<string, RawGachaPull[]> = {};
  for (const p of preview.pools) {
    if (p.rows.length === 0) continue;
    pools[p.poolId] = p.rows.map((r) => ({
      pool_type_name: p.poolTypeName,
      item_name: r.itemName,
      item_type_name: r.itemType,
      date: r.date,
      level: r.level,
    }));
  }

  return {
    uid: uidOverride.trim() || preview.uid || 'Mobile',
    region,
    pools,
  };
}
