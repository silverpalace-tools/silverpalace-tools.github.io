import type { GachaCatalog } from './pullTracker';
import {
  assembleScreenshotPages,
  detectRevelationModal,
  detectTextRarityFromRgb,
  inferPullLevel,
  matchItemKind,
  matchItemName,
  matchPoolType,
  parsePageNumber,
  parseTimestamp,
  parseUid,
  type AssembledImportPreview,
  type DetectedModalLayout,
  type GachaI18nCatalog,
  type ParsedScreenshotPage,
  type ParsedScreenshotRow,
  type Rect,
} from './pullScreenshotParser';

export interface OcrProgressUpdate {
  stage: 'loading' | 'extracting_video' | 'ocr' | 'assembling';
  current: number;
  total: number;
  message: string;
}

interface BandSpec {
  id: string;
  y0: number;
  y1: number;
}

interface LoadedFrame {
  sourceName: string;
  canvas: HTMLCanvasElement;
  layout: DetectedModalLayout;
  rgba: Uint8ClampedArray;
}

function toGrayscale(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return gray;
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name);
}

/**
 * Draws a cropped region from `src` onto a scratch canvas, upscales it for crisp OCR,
 * and enhances contrast (using min-RGB for colored text on parchment, or inverted max-RGB
 * for light text on dark bars).
 */
function renderEnhancedBand(
  src: HTMLCanvasElement,
  box: Rect,
  mode: 'light_bg' | 'dark_bg',
  targetMinHeight = 56
): HTMLCanvasElement {
  const scale = Math.max(1.6, Math.min(3.0, targetMinHeight / Math.max(1, box.h)));
  const outW = Math.max(16, Math.round(box.w * scale));
  const outH = Math.max(16, Math.round(box.h * scale));

  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, outW, outH);

  const img = ctx.getImageData(0, 0, outW, outH);
  const d = img.data;

  if (mode === 'light_bg') {
    // min(R,G,B) gives strong contrast for Black (3★), Purple (4★), AND Gold (5★) text on light parchment
    for (let i = 0; i < d.length; i += 4) {
      const m = Math.min(d[i], d[i + 1], d[i + 2]);
      let v = ((m - 72) * 255) / (196 - 72);
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  } else {
    // Light text on dark header/footer -> invert so Tesseract sees black text on white background
    for (let i = 0; i < d.length; i += 4) {
      const m = Math.max(d[i], d[i + 1], d[i + 2]);
      let v = 255 - ((m - 78) * 255) / (205 - 78);
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Stitches all relevant regions of a single Revelation Records screenshot into one clean
 * white-background vertical composite canvas so Tesseract.js processes the whole page in
 * a single fast `recognize()` call.
 */
function buildCompositeForPage(
  frame: LoadedFrame
): { canvas: HTMLCanvasElement; bands: BandSpec[] } {
  const { canvas: src, layout } = frame;
  const pieces: { id: string; c: HTMLCanvasElement }[] = [];

  pieces.push({ id: 'dropdown', c: renderEnhancedBand(src, layout.dropdownBox, 'dark_bg', 58) });
  pieces.push({ id: 'pagination', c: renderEnhancedBand(src, layout.paginationBox, 'light_bg', 54) });
  if (layout.uidBox) {
    pieces.push({ id: 'uid', c: renderEnhancedBand(src, layout.uidBox, 'dark_bg', 52) });
  }
  if (layout.rows[0]) {
    pieces.push({ id: 'row0_pool', c: renderEnhancedBand(src, layout.rows[0].poolBox, 'light_bg', 54) });
  }

  layout.rows.forEach((row, idx) => {
    pieces.push({ id: `r${idx}_type`, c: renderEnhancedBand(src, row.typeBox, 'light_bg', 54) });
    pieces.push({ id: `r${idx}_name`, c: renderEnhancedBand(src, row.nameBox, 'light_bg', 66) });
    pieces.push({ id: `r${idx}_time`, c: renderEnhancedBand(src, row.timeBox, 'light_bg', 56) });
  });

  const padX = 28;
  const padY = 26;
  const maxW = pieces.reduce((m, p) => Math.max(m, p.c.width), 320) + padX * 2;
  const totalH = pieces.reduce((s, p) => s + p.c.height + padY, padY);

  const comp = document.createElement('canvas');
  comp.width = maxW;
  comp.height = totalH;
  const ctx = comp.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, maxW, totalH);

  const bands: BandSpec[] = [];
  let curY = padY;
  for (const p of pieces) {
    ctx.drawImage(p.c, padX, curY);
    bands.push({ id: p.id, y0: curY - 10, y1: curY + p.c.height + 10 });
    curY += p.c.height + padY;
  }

  return { canvas: comp, bands };
}

async function blobToLoadedFrame(
  blob: Blob,
  sourceName: string,
  maxW = 2200
): Promise<LoadedFrame | null> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Failed to decode image ${sourceName}`));
      el.src = url;
    });

    const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);

    const rgba = ctx.getImageData(0, 0, w, h).data;
    const gray = toGrayscale(rgba, w, h);
    const layout = detectRevelationModal(gray, w, h);
    if (!layout || layout.rows.length === 0) return null;

    return { sourceName, canvas, layout, rgba };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadImageFileToFrame(file: File): Promise<LoadedFrame | null> {
  return blobToLoadedFrame(file, file.name, 2200);
}

/**
 * Downsamples the table body to a tiny 64x32 grayscale fingerprint for ultra-fast
 * motion/page-change detection inside screen recordings.
 */
function computeTableThumb(canvas: HTMLCanvasElement, box: Rect): Uint8Array {
  const tw = 64;
  const th = 32;
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, tw, th);
  const d = ctx.getImageData(0, 0, tw, th).data;
  const out = new Uint8Array(tw * th);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
  }
  return out;
}

function thumbMad(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/**
 * Software WASM fallback using @ffmpeg/ffmpeg (single-threaded core — no SharedArrayBuffer
 * needed, works on GitHub Pages) when the user's browser cannot natively decode a mobile
 * HEVC/H.265 (`hvc1`) or unusual `.mp4`/`.mov` screen recording.
 */
async function extractVideoFramesViaFfmpegWasm(
  file: File,
  onProgress: (u: OcrProgressUpdate) => void,
  signal?: AbortSignal
): Promise<LoadedFrame[]> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  onProgress({
    stage: 'extracting_video',
    current: 0,
    total: 100,
    message: `HEVC / H.265 video detected — loading built-in decoder (100% local)...`,
  });

  const [{ FFmpeg }, { fetchFile, toBlobURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ]);

  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm';
  const ffmpeg = new FFmpeg();
  const extMatch = file.name.match(/\.(mp4|mov|webm|m4v|mkv)$/i);
  const inputName = `input.${extMatch ? extMatch[1].toLowerCase() : 'mp4'}`;

  ffmpeg.on('progress', ({ progress }) => {
    const pct = Math.max(1, Math.min(99, Math.round((progress || 0) * 100)));
    onProgress({
      stage: 'extracting_video',
      current: pct,
      total: 100,
      message: `Decoding ${file.name} keyframes locally (${pct}%)...`,
    });
  });

  try {
    const [coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    ]);

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    await ffmpeg.load({ coreURL, wasmURL }, { signal });

    onProgress({
      stage: 'extracting_video',
      current: 5,
      total: 100,
      message: `Loading ${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB) into decoder...`,
    });

    await ffmpeg.writeFile(inputName, await fetchFile(file), { signal });
    await ffmpeg.createDir('frames', { signal }).catch(() => undefined);

    // Pass 1: Extract I-frame keyframes (60x faster than decoding every frame in WASM;
    // mobile screen recorders emit ~1 keyframe/sec)
    await ffmpeg.exec(
      [
        '-skip_frame',
        'nokey',
        '-i',
        inputName,
        '-fps_mode',
        'vfr',
        '-vf',
        "scale='min(1920,iw)':-2",
        '-q:v',
        '3',
        'frames/f_%04d.jpg',
      ],
      -1,
      { signal }
    );

    let entries = (await ffmpeg.listDir('frames', { signal }))
      .filter((e) => !e.isDir && e.name.endsWith('.jpg'))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Fallback if the video had fewer than 3 keyframes (e.g. single-keyframe recording)
    if (entries.length < 3) {
      for (const e of entries) {
        await ffmpeg.deleteFile(`frames/${e.name}`).catch(() => undefined);
      }
      onProgress({
        stage: 'extracting_video',
        current: 15,
        total: 100,
        message: `Few keyframes found — sampling ${file.name} at 1.5 fps...`,
      });
      await ffmpeg.exec(
        [
          '-i',
          inputName,
          '-vf',
          "fps=1.5,scale='min(1920,iw)':-2",
          '-q:v',
          '3',
          'frames/f_%04d.jpg',
        ],
        -1,
        { signal }
      );
      entries = (await ffmpeg.listDir('frames', { signal }))
        .filter((e) => !e.isDir && e.name.endsWith('.jpg'))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    const keptFrames: LoadedFrame[] = [];
    let lastKeptThumb: Uint8Array | null = null;

    for (let i = 0; i < entries.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const entry = entries[i];
      if (i % 4 === 0 || i === entries.length - 1) {
        onProgress({
          stage: 'extracting_video',
          current: i + 1,
          total: entries.length,
          message: `Inspecting decoded frame ${i + 1}/${entries.length} · ${keptFrames.length} pages found`,
        });
      }

      const rawData = await ffmpeg.readFile(`frames/${entry.name}`, undefined, { signal });
      const bytes = rawData instanceof Uint8Array ? new Uint8Array(rawData) : new TextEncoder().encode(String(rawData));
      const blob = new Blob([bytes], { type: 'image/jpeg' });
      const frame = await blobToLoadedFrame(blob, `${file.name} #${i + 1}`, 1920);
      if (!frame) continue;

      const thumb = computeTableThumb(frame.canvas, frame.layout.tableBodyBox);
      const isNewPage = lastKeptThumb === null || thumbMad(thumb, lastKeptThumb) > 2.4;
      if (isNewPage) {
        keptFrames.push(frame);
        lastKeptThumb = thumb;
      }
    }

    return keptFrames;
  } finally {
    try {
      ffmpeg.terminate();
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Extracts unique Revelation Records page frames from a user's screen recording.
 * Tries native browser `<video>` first (instant, 0 KB download), and automatically falls
 * back to local FFmpeg WASM decoding if the browser does not support the codec (e.g. HEVC).
 */
async function extractVideoFrames(
  file: File,
  onProgress: (u: OcrProgressUpdate) => void,
  signal?: AbortSignal
): Promise<LoadedFrame[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  let nativeLoaded = false;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('NATIVE_VIDEO_UNSUPPORTED'));
    });
    nativeLoaded = video.videoWidth > 0 && video.videoHeight > 0 && Number.isFinite(video.duration) && video.duration > 0;
  } catch {
    nativeLoaded = false;
  }

  if (!nativeLoaded) {
    video.src = '';
    URL.revokeObjectURL(url);
    return extractVideoFramesViaFfmpegWasm(file, onProgress, signal);
  }

  try {
    const duration = Math.min(video.duration || 0, 300); // cap at 5 min
    if (!Number.isFinite(duration) || duration <= 0) return [];

    const maxW = 1920;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));

    const stepSec = duration > 90 ? 0.5 : 0.35;
    const totalSteps = Math.max(1, Math.ceil(duration / stepSec));

    const keptFrames: LoadedFrame[] = [];
    let lastKeptThumb: Uint8Array | null = null;

    const scratch = document.createElement('canvas');
    scratch.width = w;
    scratch.height = h;
    const sctx = scratch.getContext('2d', { willReadFrequently: true })!;

    for (let step = 0; step <= totalSteps; step++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const t = Math.min(duration - 0.05, step * stepSec);
      if (t < 0) break;

      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        video.currentTime = t;
      });

      sctx.drawImage(video, 0, 0, w, h);
      const rgba = sctx.getImageData(0, 0, w, h).data;
      const gray = toGrayscale(rgba, w, h);
      const layout = detectRevelationModal(gray, w, h);

      if (step % 3 === 0 || step === totalSteps) {
        onProgress({
          stage: 'extracting_video',
          current: step,
          total: totalSteps,
          message: `Scanning ${file.name} (${t.toFixed(1)}s / ${duration.toFixed(1)}s) · ${keptFrames.length} pages found`,
        });
      }

      if (!layout || layout.rows.length === 0) {
        continue;
      }

      const thumb = computeTableThumb(scratch, layout.tableBodyBox);
      const isNewPage = lastKeptThumb === null || thumbMad(thumb, lastKeptThumb) > 2.4;

      if (isNewPage) {
        const snap = document.createElement('canvas');
        snap.width = w;
        snap.height = h;
        snap.getContext('2d')!.drawImage(scratch, 0, 0);
        const snapRgba = new Uint8ClampedArray(rgba);
        keptFrames.push({
          sourceName: `${file.name} @ ${t.toFixed(1)}s`,
          canvas: snap,
          layout,
          rgba: snapRgba,
        });
        lastKeptThumb = thumb;
      }
    }

    return keptFrames;
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

/**
 * Runs 100% client-side OCR across any combination of mobile/desktop screenshots
 * and screen-recording videos, returning a sorted, deduplicated review preview.
 */
export async function processPullMediaFiles(
  files: File[],
  langCode: string,
  i18n: GachaI18nCatalog,
  gacha: GachaCatalog,
  onProgress: (u: OcrProgressUpdate) => void,
  signal?: AbortSignal
): Promise<AssembledImportPreview> {
  const frames: LoadedFrame[] = [];
  const skippedImages: string[] = [];

  onProgress({
    stage: 'loading',
    current: 0,
    total: files.length,
    message: 'Inspecting screenshots & videos...',
  });

  // Step 1: Decode images & extract unique keyframes from videos
  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const file = files[i];
    if (isVideoFile(file)) {
      const vFrames = await extractVideoFrames(file, onProgress, signal);
      if (vFrames.length === 0) {
        skippedImages.push(`${file.name} (no Revelation Records table found)`);
      } else {
        frames.push(...vFrames);
      }
    } else {
      onProgress({
        stage: 'loading',
        current: i + 1,
        total: files.length,
        message: `Detecting table layout (${i + 1}/${files.length}): ${file.name}`,
      });
      try {
        const frame = await loadImageFileToFrame(file);
        if (frame) frames.push(frame);
        else skippedImages.push(file.name);
      } catch {
        skippedImages.push(file.name);
      }
    }
  }

  if (frames.length === 0) {
    return {
      uid: null,
      pools: [],
      totalRows: 0,
      reviewCount: 0,
      skippedImages,
    };
  }

  // Step 2: Lazily initialize Tesseract.js worker pool
  const langDef = i18n.languages.find((l) => l.code === langCode) ?? i18n.languages[0];
  const tessLang = langDef?.tessLang || 'eng';

  onProgress({
    stage: 'loading',
    current: 0,
    total: frames.length,
    message: `Loading OCR engine (${langDef?.label || 'English'})...`,
  });

  const Tesseract = await import('tesseract.js');
  const workerCount = Math.max(
    1,
    Math.min(3, frames.length, typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2)
  );
  const scheduler = Tesseract.createScheduler();
  const workers = [];

  try {
    for (let wIdx = 0; wIdx < workerCount; wIdx++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const worker = await Tesseract.createWorker(tessLang);
      await worker.setParameters({
        tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
      });
      scheduler.addWorker(worker);
      workers.push(worker);
    }

    let completed = 0;
    const parsedPages: ParsedScreenshotPage[] = [];

    const jobs = frames.map(async (frame, frameIdx) => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const { canvas: comp, bands } = buildCompositeForPage(frame);
      const res = await scheduler.addJob('recognize', comp, {}, { text: true, blocks: true });

      // Bucket every OCR word into its matching vertical band
      const bandWords = new Map<string, { x: number; y: number; text: string }[]>();
      for (const b of bands) bandWords.set(b.id, []);

      for (const block of res.data.blocks ?? []) {
        for (const para of block.paragraphs ?? []) {
          for (const line of para.lines ?? []) {
            for (const word of line.words ?? []) {
              const txt = (word.text || '').trim();
              if (!txt) continue;
              const cy = (word.bbox.y0 + word.bbox.y1) / 2;
              const hit = bands.find((b) => cy >= b.y0 && cy <= b.y1);
              if (hit) {
                bandWords.get(hit.id)!.push({
                  x: word.bbox.x0,
                  y: word.bbox.y0,
                  text: txt,
                });
              }
            }
          }
        }
      }

      const readBand = (id: string): string => {
        const ws = bandWords.get(id) ?? [];
        if (ws.length === 0) return '';
        // Sort into visual lines (tolerance 18px) then left-to-right
        ws.sort((a, b) => (Math.abs(a.y - b.y) > 18 ? a.y - b.y : a.x - b.x));
        return ws.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
      };

      const rawDropdown = readBand('dropdown');
      const rawRow0Pool = readBand('row0_pool');
      const rawPagination = readBand('pagination');
      const rawUid = readBand('uid');

      const poolMatchRow0 = matchPoolType(rawRow0Pool, langCode, i18n);
      const poolMatchDd = matchPoolType(rawDropdown, langCode, i18n);
      const poolMatch =
        poolMatchRow0 && (!poolMatchDd || poolMatchRow0.confidence >= poolMatchDd.confidence)
          ? poolMatchRow0
          : poolMatchDd;
      const poolId = poolMatch?.poolId ?? '2001';
      const poolTypeName = poolMatch?.poolTypeName ?? 'Limited-Time Repertoire';
      const poolConfidence = poolMatch?.confidence ?? 0.3;

      const pageInfo = parsePageNumber(rawPagination);
      const uid = parseUid(rawUid);

      const rows: ParsedScreenshotRow[] = [];
      let scoreSum = 0;

      frame.layout.rows.forEach((rowBox, rIdx) => {
        const rawType = readBand(`r${rIdx}_type`);
        const rawName = readBand(`r${rIdx}_name`);
        const rawTime = readBand(`r${rIdx}_time`);

        if (!rawName && !rawTime) return;

        const hintKind = matchItemKind(rawType, langCode, i18n);
        const itemMatch = matchItemName(rawName, hintKind, langCode, i18n);
        const parsedDate = parseTimestamp(rawTime);
        const colorRarity = detectTextRarityFromRgb(frame.rgba, frame.canvas.width, rowBox.nameBox);

        const itemName = itemMatch ? itemMatch.item.canonical : rawName || 'Unknown';
        const itemType: 'Character' | 'Motive' =
          itemMatch?.item.kind ?? hintKind ?? 'Motive';
        const itemId = itemMatch?.item.id ?? null;
        const rarity: 3 | 4 | 5 = itemMatch?.item.rarity ?? colorRarity ?? 3;
        const matchScore = itemMatch ? itemMatch.score : 0.25;
        const level = inferPullLevel(poolId, itemId, itemType, rarity, gacha);

        const reasons: string[] = [];
        if (!itemMatch || matchScore < 0.72) reasons.push('Check item name');
        if (!parsedDate) reasons.push('Check date/time');

        scoreSum += matchScore;
        rows.push({
          rowId: `${frameIdx}-${rIdx}-${Date.now().toString(36)}`,
          rawType,
          rawName,
          rawPool: rawDropdown || rawRow0Pool,
          rawTime,
          itemName,
          itemType,
          itemId,
          rarity,
          date: parsedDate || rawTime,
          level,
          matchScore,
          needsReview: reasons.length > 0,
          reviewReason: reasons.length > 0 ? reasons.join(' · ') : undefined,
        });
      });

      parsedPages.push({
        sourceName: frame.sourceName,
        pageIndex: pageInfo?.page ?? null,
        totalPages: pageInfo?.totalPages ?? null,
        poolId,
        poolTypeName,
        poolConfidence,
        uid,
        rows,
        avgScore: rows.length > 0 ? scoreSum / rows.length : 0,
      });

      completed++;
      onProgress({
        stage: 'ocr',
        current: completed,
        total: frames.length,
        message: `Reading page ${completed} / ${frames.length}...`,
      });
    });

    await Promise.all(jobs);

    onProgress({
      stage: 'assembling',
      current: frames.length,
      total: frames.length,
      message: 'Sorting pages & checking for gaps...',
    });

    return assembleScreenshotPages(parsedPages, skippedImages);
  } finally {
    await scheduler.terminate().catch(() => undefined);
  }
}
