#!/usr/bin/env python3
"""
Silver Palace Interactive Map Dataset & Tile Pipeline
-----------------------------------------------------
1. Converts exported 1024x1024 official map tiles (SP_WP_1000..1065) to crisp WebP
   in parallel (ThreadPoolExecutor) and builds a stitched low-res overview.webp.
2. Converts exported official T_Navigation_*.png pin icons to 64x64 WebP sprites.
3. Extracts all Silvernia world pins, landmarks, districts, and enrichment zones
   from SP/tables/ and writes src/data/mapData.json.
"""

from __future__ import annotations

import base64
import glob
import json
import math
import os
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TABLES_DIR = Path(r"C:\Users\joshu\Desktop\scripts\SP\tables")
EXPORT_ROOT = Path(r"C:\Users\joshu\AppData\Local\FModelMcp\Exports")

TILES_OUT = ROOT / "public" / "assets" / "map" / "tiles"
SEWERS_OUT = ROOT / "public" / "assets" / "map" / "sewers"
INDOORS_OUT = ROOT / "public" / "assets" / "map" / "indoors"
ICONS_OUT = ROOT / "public" / "assets" / "map" / "icons"
OVERVIEW_OUT = ROOT / "public" / "assets" / "map" / "overview.webp"
DATA_OUT = ROOT / "src" / "data" / "mapData.json"

# Exact verified Silver Palace BigMap constants (c_maptable.json ID=1 + visual landmark check)
TILE_SIZE = 1024
FULL_COLS = 10
FULL_ROWS = 8
MIN_COL, MAX_COL = 2, 7  # 6 active columns -> 6144 px wide
MIN_ROW, MAX_ROW = 2, 5  # 4 active rows    -> 4096 px tall
ORIGIN_W = FULL_COLS * TILE_SIZE  # 10240.0
ORIGIN_H = FULL_ROWS * TILE_SIZE  # 8192.0
MAP_W = (MAX_COL - MIN_COL + 1) * TILE_SIZE  # 6144
MAP_H = (MAX_ROW - MIN_ROW + 1) * TILE_SIZE  # 4096
CENTER_WX = 95852.190247
CENTER_WY = 75424.949745
PIXEL_SIZE_RATE = 39.0625


def world_to_map(wx: float, wy: float) -> tuple[float, float]:
    orig_x = ORIGIN_W * 0.5 + (wx - CENTER_WX) / PIXEL_SIZE_RATE
    orig_y = ORIGIN_H * 0.5 + (wy - CENTER_WY) / PIXEL_SIZE_RATE
    return (orig_x - MIN_COL * TILE_SIZE, orig_y - MIN_ROW * TILE_SIZE)


def in_silvernia_bounds(mx: float, my: float, margin: float = 120.0) -> bool:
    return -margin <= mx <= MAP_W + margin and -margin <= my <= MAP_H + margin


def load_table(name: str) -> Any:
    p = TABLES_DIR / name
    if not p.exists():
        return None
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f)


def to_map(data: Any, key: str = "ID") -> dict[Any, dict[str, Any]]:
    out: dict[Any, dict[str, Any]] = {}
    if isinstance(data, list):
        for r in data:
            if isinstance(r, dict) and key in r:
                out[r[key]] = r
    elif isinstance(data, dict):
        for k, v in data.items():
            if isinstance(v, dict):
                out[v.get(key, k)] = v
    return out


def parse_fvector(obj: Any) -> tuple[float, float, float] | None:
    if not isinstance(obj, dict):
        return None
    items = obj.get("items")
    if not isinstance(items, list) or len(items) < 4:
        return None
    try:
        x = float(items[1])
        y = float(items[2])
        z = float(items[3]) if items[3] != "" else 0.0
        return (x, y, z)
    except (ValueError, TypeError):
        return None


def decode_sp_text(raw: str, params: list[Any] | None = None) -> str:
    if not raw:
        return ""
    s = raw.strip()
    # Multi-line Silver Palace strings in tables are sometimes Base64-encoded
    if len(s) >= 20 and " " not in s and re.fullmatch(r"[A-Za-z0-9+/=]+", s):
        try:
            decoded = base64.b64decode(s, validate=True).decode("utf-8")
            if sum(1 for ch in decoded if 32 <= ord(ch) <= 126 or ch in "\n\r\t") / max(1, len(decoded)) > 0.85:
                s = decoded
        except Exception:
            pass
    if params:
        for i, val in enumerate(params):
            s = s.replace("{" + str(i) + "}", str(val))
    # Resolve Unreal plural markup: e.g. "1|plural(one=stack,other=stacks)"
    def repl_plural(m: re.Match[str]) -> str:
        num_str, one_w, other_w = m.group(1), m.group(2), m.group(3)
        try:
            return one_w if float(num_str) == 1.0 else other_w
        except ValueError:
            return other_w
    s = re.sub(r"(\d+(?:\.\d+)?)\|plural\(one=([^,)]+),other=([^)]+)\)", repl_plural, s)
    # Strip Unreal rich-text tags like <Highlight22.5>...</> or <S_Increase22>...</>
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def parse_xyz_csv(val: Any) -> tuple[float, float, float] | None:
    if not isinstance(val, str):
        return None
    parts = [x.strip() for x in val.split(",")]
    if len(parts) < 3:
        return None
    try:
        x, y, z = float(parts[0]), float(parts[1]), float(parts[2])
        if 10000.0 < x < 240000.0 and -50000.0 < y < 200000.0:
            return (x, y, z)
    except ValueError:
        pass
    return None


def find_export_dirs() -> list[Path]:
    dirs = [p for p in EXPORT_ROOT.glob("export-*") if p.is_dir()]
    if not dirs:
        raise FileNotFoundError(f"No FModel export directories found under {EXPORT_ROOT}")
    # Oldest first so newer exports override older ones when indexing
    dirs.sort(key=lambda p: p.stat().st_mtime)
    return dirs


def convert_assets_multithreaded(export_dirs: list[Path], tiles_cfg: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], set[str]]:
    TILES_OUT.mkdir(parents=True, exist_ok=True)
    ICONS_OUT.mkdir(parents=True, exist_ok=True)

    # Index exported PNGs across all export batches
    tile_pngs: dict[str, Path] = {}
    icon_pngs: dict[str, Path] = {}
    CURRENCY_ICON_MAP = {
        "icon_item_1": "icon_ounce",
        "icon_item_770002": "icon_reactor_crystal",
    }
    for export_dir in export_dirs:
        for p in export_dir.rglob("*.png"):
            stem = p.stem
            if re.fullmatch(r"SP_WP_\d{4}", stem):
                tile_pngs[stem] = p
            elif stem.startswith("T_Navigation_"):
                icon_pngs[stem] = p
            elif stem in CURRENCY_ICON_MAP:
                icon_pngs[CURRENCY_ICON_MAP[stem]] = p

    # Prepare tile manifest from c_maptile_sp.json
    tile_entries: list[dict[str, Any]] = []
    for row_obj in tiles_cfg:
        r = row_obj.get("ID")
        if r is None or not (MIN_ROW <= r <= MAX_ROW):
            continue
        for c in range(MIN_COL, MAX_COL + 1):
            arr = row_obj.get(f"ID_{c}")
            if not arr:
                continue
            tid = arr[0]
            stem = f"SP_WP_{tid}"
            if stem in tile_pngs:
                tile_entries.append({
                    "id": tid,
                    "col": c - MIN_COL,
                    "row": r - MIN_ROW,
                    "file": f"{stem}.webp",
                    "_src": tile_pngs[stem],
                })

    max_workers = min(32, (os.cpu_count() or 8) * 2)
    print(f"Converting {len(tile_entries)} map tiles and {len(icon_pngs)} navigation icons using {max_workers} threads...")

    # Convert tiles in parallel & keep 256x256 thumbnails for overview stitching
    overview_scale = 4  # 6144/4 = 1536, 4096/4 = 1024
    thumb_px = TILE_SIZE // overview_scale
    thumbs: dict[tuple[int, int], Image.Image] = {}

    def process_tile(entry: dict[str, Any]) -> tuple[tuple[int, int], Image.Image, int]:
        src: Path = entry["_src"]
        dst = TILES_OUT / entry["file"]
        im = Image.open(src).convert("RGB")
        im.save(dst, "WEBP", quality=85, method=4)
        thumb = im.resize((thumb_px, thumb_px), Image.Resampling.LANCZOS)
        return ((entry["col"], entry["row"]), thumb, dst.stat().st_size)

    def process_icon(stem: str, src: Path) -> tuple[str, int]:
        dst = ICONS_OUT / f"{stem}.webp"
        im = Image.open(src).convert("RGBA")
        # Auto-trim excess transparent border into a centered square (+8% margin) so
        # icons with large atlas padding (e.g. T_Navigation_Regional_Box) render crisp & full-sized.
        bbox = im.getbbox()
        if bbox:
            cropped = im.crop(bbox)
            side = max(cropped.width, cropped.height)
            pad = max(2, round(side * 0.08))
            canvas_side = side + pad * 2
            sq = Image.new("RGBA", (canvas_side, canvas_side), (0, 0, 0, 0))
            sq.paste(cropped, ((canvas_side - cropped.width) // 2, (canvas_side - cropped.height) // 2))
            im = sq
        if im.width != 96 or im.height != 96:
            im = im.resize((96, 96), Image.Resampling.LANCZOS)
        im.save(dst, "WEBP", quality=92, method=4)
        return (stem, dst.stat().st_size)

    total_tile_bytes = 0
    total_icon_bytes = 0
    available_icons: set[str] = set()

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        tile_futs = [pool.submit(process_tile, e) for e in tile_entries]
        icon_futs = [pool.submit(process_icon, s, p) for s, p in icon_pngs.items()]

        for fut in as_completed(tile_futs):
            (col, row), thumb, sz = fut.result()
            thumbs[(col, row)] = thumb
            total_tile_bytes += sz

        for fut in as_completed(icon_futs):
            stem, sz = fut.result()
            available_icons.add(stem)
            total_icon_bytes += sz

    # Stitch overview mipmap (1536 x 1024)
    overview = Image.new("RGB", (MAP_W // overview_scale, MAP_H // overview_scale), (17, 23, 34))
    for (col, row), thumb in thumbs.items():
        overview.paste(thumb, (col * thumb_px, row * thumb_px))
    overview.save(OVERVIEW_OUT, "WEBP", quality=84, method=5)
    ov_sz = OVERVIEW_OUT.stat().st_size

    print(
        f"  Tiles: {len(tile_entries)} WebP files ({total_tile_bytes / 1024 / 1024:.2f} MB)"
        f" | Overview: {ov_sz / 1024:.1f} KB"
        f" | Icons: {len(available_icons)} WebP files ({total_icon_bytes / 1024:.1f} KB)"
    )

    clean_tiles = [{k: v for k, v in e.items() if k != "_src"} for e in tile_entries]
    return clean_tiles, available_icons


def build_sewer_overlays(export_dirs: list[Path], tr_fn) -> list[dict[str, Any]]:
    SEWERS_OUT.mkdir(parents=True, exist_ok=True)
    sewer_pngs: dict[str, Path] = {}
    for d in export_dirs:
        for p in d.rglob("T_MapTiles_*.png"):
            sewer_pngs[p.stem] = p

    indoor_rows = load_table("c_indoortable.json") or []
    floor_m = to_map(load_table("c_floortable.json"))

    SEWER_NAMES = {
        116: ("Four Crowns Sewer", "Central Toroid"),
        117: ("South Church Sewer", "South Church Quarter"),
        118: ("North Church Sewer", "North Church Quarter"),
        119: ("Meadow Park Sewer", "Meadow"),
    }

    sewers_out: list[dict[str, Any]] = []
    total_bytes = 0

    for ind in indoor_rows:
        if ind.get("IndoorGroup") != 2:
            continue
        ind_id = int(ind["ID"])
        wl = ind.get("WorldLocation", {}).get("items", [])
        if len(wl) < 3:
            continue
        wx, wy = float(wl[1]), float(wl[2])
        cx, cy = world_to_map(wx, wy)
        sname, sdist = SEWER_NAMES.get(ind_id, (f"Sewer #{ind_id}", "Sewer"))

        floors_meta: list[dict[str, Any]] = []
        mw_final, mh_final = 0.0, 0.0

        for idx, fid in enumerate(ind.get("FloorIDList") or [], start=1):
            fl = floor_m.get(fid)
            if not fl:
                continue
            tsheet_name = str(fl.get("TileSheetName") or "").lower() + ".json"
            tgrid = load_table(tsheet_name) or []
            rows_n = int(fl.get("TileRowNum") or 1)
            cols_n = int(fl.get("TileColNum") or 1)
            rate = float(fl.get("PixelSizeRate") or 20.0)
            mw = (cols_n * 1024.0 * rate) / PIXEL_SIZE_RATE
            mh = (rows_n * 1024.0 * rate) / PIXEL_SIZE_RATE
            mw_final, mh_final = mw, mh

            stitched = Image.new("RGBA", (cols_n * 1024, rows_n * 1024), (0, 0, 0, 0))
            prefix = str(fl.get("TileImagePath") or "").split("/")[-1].split(".")[0]
            tiles_found = 0
            for r_obj in tgrid:
                rr = r_obj.get("ID")
                if rr is None or rr >= rows_n:
                    continue
                for cc in range(cols_n):
                    arr = r_obj.get(f"ID_{cc}")
                    if not arr:
                        continue
                    stem = prefix % arr[0]
                    if stem in sewer_pngs:
                        im = Image.open(sewer_pngs[stem]).convert("RGBA")
                        stitched.paste(im, (cc * 1024, rr * 1024))
                        tiles_found += 1

            if tiles_found == 0:
                continue

            # Keep sharp 1024-base resolution (max 2048px on longest edge for crisp ultra-fast WebP)
            max_dim = max(stitched.width, stitched.height)
            if max_dim > 2048:
                scale = 2048.0 / max_dim
                stitched = stitched.resize(
                    (max(1, round(stitched.width * scale)), max(1, round(stitched.height * scale))),
                    Image.Resampling.LANCZOS,
                )

            fname = f"sewer_{ind_id}_l{idx}.webp"
            out_path = SEWERS_OUT / fname
            stitched.save(out_path, "WEBP", quality=86, method=4)
            total_bytes += out_path.stat().st_size

            fl_label = tr_fn(fl.get("NameID")) or f"Level {idx}"
            floors_meta.append({
                "level": idx,
                "floorId": fid,
                "label": fl_label,
                "file": fname,
            })

        if floors_meta:
            sewers_out.append({
                "id": ind_id,
                "name": sname,
                "dist": sdist,
                "cx": round(cx, 1),
                "cy": round(cy, 1),
                "x": round(cx - mw_final * 0.5, 1),
                "y": round(cy - mh_final * 0.5, 1),
                "w": round(mw_final, 1),
                "h": round(mh_final, 1),
                "floors": floors_meta,
            })

    print(f"  Sewers: {len(sewers_out)} networks ({sum(len(s['floors']) for s in sewers_out)} WebP floor layers, {total_bytes / 1024:.1f} KB)")
    return sewers_out


def build_indoor_overlays(
    export_dirs: list[Path],
    tr_fn,
    nearest_district_fn,
) -> tuple[list[dict[str, Any]], dict[int, tuple[float, float, float, float]]]:
    """
    Converts all official indoor building floorplan blueprints (c_indoortable.json IndoorGroup==1
    plus Quadric Emporium / First Crown Mall T_MapTiles_Mall_1 & 2) into crisp WebP overlays
    and computes exact tight world footprints from non-transparent blueprint pixels.
    """
    INDOORS_OUT.mkdir(parents=True, exist_ok=True)
    indoor_pngs: dict[str, Path] = {}
    for d in export_dirs:
        for p in d.rglob("T_MapTiles_*.png"):
            if "MiniIndoor" in p.parts or "Sewer" in p.parts:
                continue
            indoor_pngs[p.stem] = p

    indoor_rows = load_table("c_indoortable.json") or []
    floor_m = to_map(load_table("c_floortable.json"))

    # Collect entries from c_indoortable (IndoorGroup == 1) + Quadric Emporium (First Crown Mall)
    specs: list[dict[str, Any]] = []
    for ind in indoor_rows:
        if ind.get("IndoorGroup") != 1:
            continue
        ind_id = int(ind["ID"])
        wl = ind.get("WorldLocation", {}).get("items", [])
        if len(wl) < 3:
            continue
        wx, wy = float(wl[1]), float(wl[2])
        name = tr_fn(ind.get("NameID")) or f"Building #{ind_id}"
        fl_specs = []
        for fid in ind.get("FloorIDList") or []:
            fl = floor_m.get(fid)
            if not fl:
                continue
            img_path = str(fl.get("ImagePath") or "")
            stem = img_path.split("/")[-1].split(".")[0]
            img_sz = fl.get("ImageSize", {}).get("items", [])
            px_w = float(img_sz[1]) if len(img_sz) >= 3 and img_sz[1] else 1024.0
            px_h = float(img_sz[2]) if len(img_sz) >= 3 and img_sz[2] else 1024.0
            fl_specs.append({
                "floorId": int(fid),
                "floorNum": int(fl.get("FloorNum") or 1),
                "label": tr_fn(fl.get("NameID")) or f"F{fl.get('FloorNum') or 1}",
                "stem": stem,
                "px_w": px_w,
                "px_h": px_h,
                "rate": float(fl.get("PixelSizeRate") or 5.0),
            })
        if fl_specs:
            specs.append({"id": ind_id, "name": name, "wx": wx, "wy": wy, "floors": fl_specs})

    # Add Quadric Emporium (First Crown Mall) — official 2-floor blueprint (T_MapTiles_Mall_1 / 2)
    # Verified aligned onto the First Crown department store roof at (51160, 77540) @ rate=5.0
    if "T_MapTiles_Mall_1" in indoor_pngs:
        specs.append({
            "id": 120,
            "name": "Quadric Emporium (First Crown Mall)",
            "wx": 51160.0,
            "wy": 77540.0,
            "floors": [
                {
                    "floorId": 12001,
                    "floorNum": 1,
                    "label": "GF",
                    "stem": "T_MapTiles_Mall_1",
                    "px_w": 2816.0,
                    "px_h": 2816.0,
                    "rate": 5.0,
                },
                {
                    "floorId": 12002,
                    "floorNum": 2,
                    "label": "1F",
                    "stem": "T_MapTiles_Mall_2",
                    "px_w": 2816.0,
                    "px_h": 2816.0,
                    "rate": 5.0,
                },
            ],
        })

    indoors_out: list[dict[str, Any]] = []
    tight_boxes: dict[int, tuple[float, float, float, float]] = {}
    total_bytes = 0

    INDOOR_DIST_OVERRIDES = {
        102: "Sentinel",
    }

    for sp in specs:
        ind_id = sp["id"]
        wx, wy = sp["wx"], sp["wy"]
        cx, cy = world_to_map(wx, wy)
        dist_name = INDOOR_DIST_OVERRIDES.get(ind_id) or nearest_district_fn(wx, wy)

        floors_meta: list[dict[str, Any]] = []
        mw_final, mh_final = 0.0, 0.0
        min_wx, min_wy, max_wx, max_wy = 1e18, 1e18, -1e18, -1e18

        # Sort floors ascending: Basement (-1), GF (1), 1F (2), 2F (3)
        for fl in sorted(sp["floors"], key=lambda x: x["floorNum"]):
            src_png = indoor_pngs.get(fl["stem"])
            if not src_png:
                continue
            im = Image.open(src_png).convert("RGBA")
            orig_w, orig_h = im.size
            rate = fl["rate"]
            mw = (orig_w * rate) / PIXEL_SIZE_RATE
            mh = (orig_h * rate) / PIXEL_SIZE_RATE
            mw_final, mh_final = mw, mh

            bbox = im.getbbox()
            if bbox:
                x0, y0, x1, y1 = bbox
                min_wx = min(min_wx, wx + (x0 - orig_w * 0.5) * rate)
                min_wy = min(min_wy, wy + (y0 - orig_h * 0.5) * rate)
                max_wx = max(max_wx, wx + (x1 - orig_w * 0.5) * rate)
                max_wy = max(max_wy, wy + (y1 - orig_h * 0.5) * rate)

            # Cap longest edge at 1024px WebP for crisp zooming & tiny download size
            max_dim = max(orig_w, orig_h)
            if max_dim > 1024:
                scale = 1024.0 / max_dim
                im = im.resize(
                    (max(1, round(orig_w * scale)), max(1, round(orig_h * scale))),
                    Image.Resampling.LANCZOS,
                )

            fnum_tag = f"b{abs(fl['floorNum'])}" if fl["floorNum"] < 0 else f"f{fl['floorNum']}"
            fname = f"indoor_{ind_id}_{fnum_tag}.webp"
            out_path = INDOORS_OUT / fname
            im.save(out_path, "WEBP", quality=88, method=4)
            total_bytes += out_path.stat().st_size

            floors_meta.append({
                "floorNum": fl["floorNum"],
                "floorId": fl["floorId"],
                "label": fl["label"],
                "file": fname,
            })

        if floors_meta and min_wx < max_wx:
            # Visual focus center = midpoint of actual non-transparent building footprint
            fcx, fcy = world_to_map((min_wx + max_wx) * 0.5, (min_wy + max_wy) * 0.5)
            tight_boxes[ind_id] = (min_wx, min_wy, max_wx, max_wy)
            indoors_out.append({
                "id": ind_id,
                "name": sp["name"],
                "dist": dist_name,
                "cx": round(fcx, 1),
                "cy": round(fcy, 1),
                "x": round(cx - mw_final * 0.5, 1),
                "y": round(cy - mh_final * 0.5, 1),
                "w": round(mw_final, 1),
                "h": round(mh_final, 1),
                "gossipCount": 0,
                "pinCount": 0,
                "floors": floors_meta,
            })

    print(f"  Indoors: {len(indoors_out)} buildings ({sum(len(b['floors']) for b in indoors_out)} WebP blueprints, {total_bytes / 1024:.1f} KB)")
    return indoors_out, tight_boxes


def build_map_data() -> None:
    export_dirs = find_export_dirs()
    print(f"Using {len(export_dirs)} FModel export dir(s)")

    en_raw = load_table("c_en.json") or []
    en: dict[str, str] = {}
    if isinstance(en_raw, list):
        for r in en_raw:
            if isinstance(r, dict) and "ID" in r:
                en[str(r["ID"])] = str(r.get("TransInfo", ""))
    elif isinstance(en_raw, dict):
        for k, v in en_raw.items():
            en[str(k)] = str(v.get("TransInfo", "")) if isinstance(v, dict) else str(v)

    ten_raw = load_table("c_task_en.json") or []
    for r in ten_raw:
        if isinstance(r, dict) and "ID" in r:
            k = str(r["ID"])
            if k not in en:
                en[k] = str(r.get("TransInfo", ""))

    def tr(val: Any) -> str:
        if val is None or val == "":
            return ""
        return decode_sp_text(en.get(str(val), str(val))).strip()

    tiles_cfg = load_table("c_maptile_sp.json") or []
    clean_tiles, available_icons = convert_assets_multithreaded(export_dirs, tiles_cfg)
    sewer_overlays = build_sewer_overlays(export_dirs, tr)

    def icon_file(stem: str, fallback: str = "T_Navigation_LandMark_Obtained") -> str:
        if stem in available_icons:
            return f"{stem}.webp"
        return f"{fallback}.webp"

    # 1. Regions & Sub-Regions (Districts)
    region_rows = load_table("c_regiondata.json") or []
    subregion_rows = load_table("c_subregiondata.json") or []

    regions: list[dict[str, Any]] = []
    region_by_id: dict[int, str] = {}
    for r in region_rows:
        rid = str(r.get("ID", ""))
        if not rid.startswith("100001"):
            continue
        vec = parse_fvector(r.get("WorldLocation"))
        if not vec:
            continue
        mx, my = world_to_map(vec[0], vec[1])
        rname = tr(r.get("NameID"))
        region_by_id[int(r["ID"])] = rname
        regions.append({
            "id": r["ID"],
            "name": rname,
            "x": round(mx, 1),
            "y": round(my, 1),
        })

    subregions: list[dict[str, Any]] = []
    subregion_by_id: dict[int, str] = {}
    for s in subregion_rows:
        sid = s.get("ID")
        name = tr(s.get("NameID"))
        if sid is not None and name:
            subregion_by_id[int(sid)] = name
        if not str(sid).startswith("100001"):
            continue
        vec = parse_fvector(s.get("WorldLocation"))
        if not vec:
            continue
        mx, my = world_to_map(vec[0], vec[1])
        parent_region = region_by_id.get(int(sid) // 1000, "")
        subregions.append({
            "id": sid,
            "name": name,
            "region": parent_region,
            "x": round(mx, 1),
            "y": round(my, 1),
            "wx": round(vec[0], 1),
            "wy": round(vec[1], 1),
        })

    def nearest_district(wx: float, wy: float, explicit_map_id: int | None = None) -> str:
        if explicit_map_id:
            if str(explicit_map_id).startswith("103001"):
                return "Sewer (Underground)"
            if explicit_map_id in subregion_by_id:
                return subregion_by_id[explicit_map_id]
        best_name = "Silvernia"
        best_d2 = float("inf")
        for s in subregions:
            dx = wx - s["wx"]
            dy = wy - s["wy"]
            d2 = dx * dx + dy * dy
            if d2 < best_d2:
                best_d2 = d2
                best_name = s["name"]
        return best_name

    # Load supporting tables
    wc_rows = load_table("p_worldcollectobjtable.json") or []
    col_m = to_map(load_table("p_collectiontable.json"))
    drop_m = to_map(load_table("p_droptable.json"))
    item_ui = to_map(load_table("c_itemuitable.json"))
    fnpc_main = to_map(load_table("p_functionalnpctable_main.json"))
    fnpc_com = to_map(load_table("p_functionalnpc_com.json"))
    finfo = to_map(load_table("c_functionalnpcinfo.json"))
    icons_tbl = to_map(load_table("c_mapicontable.json"))
    wd_tbl = to_map(load_table("c_worlddungeonnpctable.json"))
    pvs_rows = load_table("c_worldpvsobj.json") or []
    duct_rows = load_table("p_ductinstanceobject.json") or []
    house_reg = load_table("c_houseregion.json") or []
    house_c = to_map(load_table("c_housetable.json"))
    house_p = to_map(load_table("p_housetable.json"))
    landmark_rows = load_table("c_maplandmark.json") or []
    enrich_rows = load_table("c_collectionenrichmentarea.json") or []
    expose_rows = load_table("c_intelcentermonsterexpose.json") or []

    def resolve_icon_stem_from_id(icon_id: Any) -> str:
        ic = icons_tbl.get(icon_id) or {}
        path = str(ic.get("IconPath", ""))
        if not path:
            return ""
        return path.split("/")[-1].split(".")[0]

    def resolve_lore_name(tid: int) -> str:
        c = col_m.get(tid) or {}
        for did in c.get("DropID") or []:
            dr = drop_m.get(did) or {}
            for entry in dr.get("FixedDrop") or []:
                iid_s = str(entry).split("=")[0]
                if iid_s.isdigit():
                    iu = item_ui.get(int(iid_s))
                    if iu:
                        nm = tr(iu.get("Name") or iu.get("NameID"))
                        if nm:
                            return nm
        return f"Lore Document #{tid}"

    # Category definitions
    categories = [
        # Group: Locations & Travel
        {
            "id": "cognito_pin",
            "name": "Cognito Pins (Teleporters)",
            "group": "Locations & Travel",
            "color": "#38bdf8",
            "icon": icon_file("T_Navigation_Transmission_Open"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "sewer_entrance",
            "name": "Sewer Entrances / Exits",
            "group": "Locations & Travel",
            "color": "#a855f7",
            "icon": icon_file("T_Navigation_Sewer"),
            "defaultVisible": True,
            "trackable": False,
        },
        {
            "id": "landmark",
            "name": "Landmarks",
            "group": "Locations & Travel",
            "color": "#e2b857",
            "icon": icon_file("T_Navigation_LandMark_Obtained"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "shop",
            "name": "Shops & Dining",
            "group": "Locations & Travel",
            "color": "#fb923c",
            "icon": icon_file("T_Navigation_Shop_Common"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "liftway",
            "name": "Liftways & Circuitways",
            "group": "Locations & Travel",
            "color": "#60a5fa",
            "icon": icon_file("T_Navigation_Air_Duct_UnLock"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "real_estate",
            "name": "Real Estate & Properties",
            "group": "Locations & Travel",
            "color": "#f59e0b",
            "icon": icon_file("T_Navigation_RealEstate_Core_Get"),
            "defaultVisible": False,
            "trackable": False,
        },
        # Group: Chests & Exploration
        {
            "id": "chest_luxury",
            "name": "Luxury Chests",
            "group": "Chests & Exploration",
            "color": "#fbbf24",
            "icon": icon_file("T_Navigation_Luxury"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "chest_exquisite",
            "name": "Exquisite Chests",
            "group": "Chests & Exploration",
            "color": "#a78bfa",
            "icon": icon_file("T_Navigation_Regional_Box"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "chest_common",
            "name": "Common Chests",
            "group": "Chests & Exploration",
            "color": "#94a3b8",
            "icon": icon_file("T_Navigation_Regional_Box"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "vault_safe",
            "name": "Combination Vaults / Safes",
            "group": "Chests & Exploration",
            "color": "#facc15",
            "icon": icon_file("T_Navigation_Regional_Decrypt", "T_Navigation_Luxury"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "lost_package",
            "name": "Lost Packages",
            "group": "Chests & Exploration",
            "color": "#f472b6",
            "icon": icon_file("T_Navigation_Regional_LostackPage"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "streetside_gossip",
            "name": "Streetside Gossip",
            "group": "Chests & Exploration",
            "color": "#38bdf8",
            "icon": icon_file("T_Navigation_Regional_Message"),
            "defaultVisible": True,
            "trackable": True,
        },
        # Group: Lore & World Curios (Non-Progress)
        {
            "id": "phonograph",
            "name": "Phonographs (Vinyls)",
            "group": "Lore & World Curios",
            "color": "#e879f9",
            "icon": icon_file("T_Navigation_Shop_Special"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "curio",
            "name": "Curios & Memorabilia",
            "group": "Lore & World Curios",
            "color": "#fbbf24",
            "icon": icon_file("T_Navigation_UrbanMemory_Reach"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "lore_note",
            "name": "Lore Notes & Readables",
            "group": "Lore & World Curios",
            "color": "#cbd5e1",
            "icon": icon_file("T_Navigation_Regional_Message"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "billboard",
            "name": "Billboards & Posters",
            "group": "Lore & World Curios",
            "color": "#94a3b8",
            "icon": icon_file("T_Navigation_ClueBoard"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "cognito_sand",
            "name": "Cognito Sand",
            "group": "Specialty Materials",
            "color": "#2dd4bf",
            "icon": icon_file("T_Navigation_Regional_Collecting"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "street_pickup",
            "name": "Street Food & Pickups",
            "group": "Specialty Materials",
            "color": "#fb923c",
            "icon": icon_file("T_Navigation_Shop_Buff"),
            "defaultVisible": False,
            "trackable": False,
        },
        # Group: Bosses & Encounters
        {
            "id": "catalyst_boss",
            "name": "Catalyst Bosses (Perilous Personage)",
            "group": "Bosses & Encounters",
            "color": "#f59e0b",
            "icon": icon_file("T_Navigation_Boss"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "implement_overhaul",
            "name": "Implement Overhaul (Bosses)",
            "group": "Bosses & Encounters",
            "color": "#ef4444",
            "icon": icon_file("T_Navigation_Predation"),
            "defaultVisible": True,
            "trackable": False,
        },
        {
            "id": "potential_exploration",
            "name": "Potential Exploration (Elemental)",
            "group": "Bosses & Encounters",
            "color": "#38bdf8",
            "icon": icon_file("T_Navigation_MaterialPoint"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "method_mastery",
            "name": "Method Mastery (Domains)",
            "group": "Bosses & Encounters",
            "color": "#f97316",
            "icon": icon_file("T_Navigation_WorldBoss_S"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "daily_routine",
            "name": "Daily Routine (Materials)",
            "group": "Bosses & Encounters",
            "color": "#34d399",
            "icon": icon_file("T_Navigation_MaterialPoint"),
            "defaultVisible": True,
            "trackable": False,
        },
        {
            "id": "farm_werewolf",
            "name": "Enemy Sites: Werewolves (Claws)",
            "group": "Bosses & Encounters",
            "color": "#f87171",
            "icon": icon_file("T_Navigation_Expose_Werewolves"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "farm_miss",
            "name": "Enemy Sites: MISS (Name Tags)",
            "group": "Bosses & Encounters",
            "color": "#f472b6",
            "icon": icon_file("T_Navigation_Boss"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "farm_umi",
            "name": "Enemy Sites: UMI Security (Receivers)",
            "group": "Bosses & Encounters",
            "color": "#60a5fa",
            "icon": icon_file("T_Navigation_Boss"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "farm_punkster",
            "name": "Enemy Sites: Street Punksters (Chains)",
            "group": "Bosses & Encounters",
            "color": "#fb923c",
            "icon": icon_file("T_Navigation_Boss"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "farm_automaton",
            "name": "Enemy Sites: Automata (Power Cores)",
            "group": "Bosses & Encounters",
            "color": "#a78bfa",
            "icon": icon_file("T_Navigation_Boss"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "corrupting_tide",
            "name": "Corrupting Tides",
            "group": "Bosses & Encounters",
            "color": "#c084fc",
            "icon": icon_file("T_Navigation_Horde"),
            "defaultVisible": True,
            "trackable": False,
        },
        {
            "id": "stronghold",
            "name": "Crisis Resolved (Strongholds)",
            "group": "Bosses & Encounters",
            "color": "#f43f5e",
            "icon": icon_file("T_Navigation_Stronghold", "T_Navigation_Boss"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "nightmare",
            "name": "Collective Nightmares",
            "group": "Bosses & Encounters",
            "color": "#a855f7",
            "icon": icon_file("T_Navigation_Nightmare", "T_Navigation_Horde"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "exposed_monster",
            "name": "Exposed Monster Hunts",
            "group": "Bosses & Encounters",
            "color": "#fb7185",
            "icon": icon_file("T_Navigation_Expose_Werewolves"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "mini_enigma",
            "name": "Mini Enigmas (Puzzles)",
            "group": "Chests & Exploration",
            "color": "#38bdf8",
            "icon": icon_file("T_Navigation_Regional_Decrypt", "T_Navigation_ClueBoard"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "borough_blitz",
            "name": "Borough Blitz (Challenges)",
            "group": "Bosses & Encounters",
            "color": "#fb923c",
            "icon": icon_file("T_Navigation_Combat_Target", "T_Navigation_Boss"),
            "defaultVisible": True,
            "trackable": True,
        },
        {
            "id": "casual_commission",
            "name": "Casual Commissions",
            "group": "Chests & Exploration",
            "color": "#60a5fa",
            "icon": icon_file("T_Navigation_Regional_Explore", "T_Navigation_LandMark_Obtained"),
            "defaultVisible": True,
            "trackable": True,
        },
        # Group: Specialty Materials
        {
            "id": "mat_mistletoe",
            "name": "Golden Bough Mistletoe",
            "group": "Specialty Materials",
            "color": "#eab308",
            "icon": icon_file("T_Navigation_Golden_Mistletoe"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "mat_core",
            "name": "Ephemeral Electrified Core",
            "group": "Specialty Materials",
            "color": "#38bdf8",
            "icon": icon_file("T_Navigation_Electrode_Core"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "mat_whitesand",
            "name": "Recyclable Whitesand",
            "group": "Specialty Materials",
            "color": "#e2e8f0",
            "icon": icon_file("T_Navigation_Recyclable_WhiteSand"),
            "defaultVisible": False,
            "trackable": False,
        },
        {
            "id": "mat_conch",
            "name": "Can Conch",
            "group": "Specialty Materials",
            "color": "#22d3ee",
            "icon": icon_file("T_Navigation_Small_Snail"),
            "defaultVisible": False,
            "trackable": False,
        },
    ]

    pins: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    def add_pin(
        pin_id: str,
        cat: str,
        name: str,
        wx: float,
        wy: float,
        wz: float,
        district: str,
        desc: str = "",
        icon_override: str = "",
        underground: bool = False,
        code: str = "",
        both_layers: bool = False,
    ) -> None:
        if pin_id in seen_ids:
            return
        mx, my = world_to_map(wx, wy)
        if not in_silvernia_bounds(mx, my):
            return
        seen_ids.add(pin_id)
        obj: dict[str, Any] = {
            "id": pin_id,
            "cat": cat,
            "name": name,
            "x": round(mx, 1),
            "y": round(my, 1),
            "wx": round(wx),
            "wy": round(wy),
            "wz": round(wz),
            "dist": district,
        }
        if desc:
            obj["desc"] = desc
        if icon_override:
            obj["icon"] = icon_override
        if underground:
            obj["ug"] = True
        if both_layers:
            obj["bothLayers"] = True
        if code:
            obj["code"] = code
        pins.append(obj)

    # A. Cognito Pins (Teleporters) from p_functionalnpctable_main
    for fid, r in sorted(fnpc_main.items()):
        if r.get("NPCInfoID") not in (13, 14):
            continue
        map_id = int(r.get("MapID") or 0)
        if not (str(map_id).startswith("100001") or str(map_id).startswith("103001")):
            continue
        vec = parse_fvector(r.get("Position"))
        if not vec:
            continue
        ug = str(map_id).startswith("103001")
        dist = nearest_district(vec[0], vec[1], map_id)
        label = f"Cognito Pin — {dist}"
        desc = "Underground Sewer fast-travel point." if ug else f"Fast-travel Cognito Pin in {dist}."
        add_pin(
            f"tp_{fid}",
            "cognito_pin",
            label,
            vec[0],
            vec[1],
            vec[2],
            dist,
            desc=desc,
            underground=ug,
        )

    # A2. Sewer Entrances / Exits (all 12 verified portals across all 4 sewer networks)
    # Sources: p_functionalnpctable_main (Type=102, TID=103121) + DA_SewerRegionData_103..106.uasset
    # + SceneManagement/Static/*/WorldRegionEditMode/*_Partition.json (exact 64cm actor bounds).
    sewer_entrances: list[tuple[str, str, str, float, float, float, str]] = [
        # Four Crowns Sewer (World 103)
        (
            "sewer_ent_103_1",
            "Four Crowns Sewer — West Entrance",
            "First Crown",
            55401.0,
            99407.0,
            30638.0,
            "Surface ↔ Underground access connecting First Crown to Four Crowns Sewer (West).",
        ),
        (
            "sewer_ent_103_103101",
            "Four Crowns Sewer — Southwest Access",
            "Finance Quarter",
            78450.0,
            110825.0,
            31900.0,
            "Surface ↔ Underground passage connecting Finance Quarter to Four Crowns Sewer (Southwest).",
        ),
        (
            "sewer_ent_103_103100",
            "Four Crowns Sewer — South Entrance",
            "Finance Quarter",
            81100.0,
            121400.0,
            33450.0,
            "Surface ↔ Underground access connecting Finance Quarter to Four Crowns Sewer (South).",
        ),
        (
            "sewer_ent_103_103201",
            "Four Crowns Sewer — East Entrance",
            "Boutique",
            109814.0,
            88003.0,
            31860.0,
            "Surface ↔ Underground access connecting Boutique to Four Crowns Sewer (East).",
        ),
        # South Church Sewer (World 104)
        (
            "sewer_ent_104_1",
            "South Church Sewer — West Entrance",
            "Boutique",
            129721.0,
            90342.0,
            32434.0,
            "Surface ↔ Underground access connecting Boutique to South Church Sewer (West).",
        ),
        (
            "sewer_ent_104_5",
            "South Church Sewer — East Entrance",
            "South Church Quarter",
            143068.0,
            84544.0,
            32103.0,
            "Surface ↔ Underground access connecting South Church Quarter to South Church Sewer (East).",
        ),
        # North Church Sewer (World 105)
        (
            "sewer_ent_105_1",
            "North Church Sewer — North Entrance",
            "North Church Quarter",
            165041.0,
            18653.0,
            31568.0,
            "Surface ↔ Underground access connecting North Church Quarter to North Church Sewer (North).",
        ),
        (
            "sewer_ent_105_2",
            "North Church Sewer — West Entrance",
            "Riverside",
            157665.0,
            30592.0,
            32112.0,
            "Surface ↔ Underground access connecting Riverside to North Church Sewer (West).",
        ),
        (
            "sewer_ent_105_3",
            "North Church Sewer — South Entrance",
            "Felix",
            157980.0,
            45449.0,
            32111.0,
            "Surface ↔ Underground access connecting Felix to North Church Sewer (South).",
        ),
    ]

    # Pull Meadow Park Sewer (World 106) directly from p_functionalnpctable_main (Type=102, TID=103121)
    meadow_labels = {
        44010001: "Meadow Park Sewer — West Entrance",
        44010002: "Meadow Park Sewer — Central Entrance",
        44010003: "Meadow Park Sewer — East Entrance",
    }
    for fid, r in sorted(fnpc_main.items()):
        if r.get("TemplateID") != 103121 or not str(r.get("MapID", "")).startswith("100001"):
            continue
        vec = parse_fvector(r.get("Position"))
        if not vec:
            continue
        dist = nearest_district(vec[0], vec[1], int(r.get("MapID") or 0))
        label = meadow_labels.get(int(fid), f"Meadow Park Sewer Entrance — {dist}")
        sewer_entrances.append((
            f"sewer_ent_106_{fid}",
            label,
            dist,
            vec[0],
            vec[1],
            vec[2],
            f"Surface ↔ Underground access connecting {dist} to Meadow Park Sewer.",
        ))

    for pin_id, label, dist, wx, wy, wz, desc in sewer_entrances:
        add_pin(
            pin_id,
            "sewer_entrance",
            label,
            wx,
            wy,
            wz,
            dist,
            desc=desc,
            both_layers=True,
        )

    # B. Landmarks (c_maplandmark.json)
    for r in landmark_rows:
        vec = parse_fvector(r.get("Position"))
        if not vec:
            continue
        name = tr(r.get("TextID"))
        if not name:
            continue
        map_id = int(r.get("MapID") or 0)
        dist = nearest_district(vec[0], vec[1], map_id)
        add_pin(
            f"lm_{r['ID']}",
            "landmark",
            name,
            vec[0],
            vec[1],
            vec[2],
            dist,
            desc=f"Notable Silvernia landmark in {dist}.",
        )

    # C. World Dungeons, Bosses, Daily Routines, Corrupting Tides & Shops (c_worldpvsobj SystemType=4)
    pvs_st4 = {r["InstanceID"]: r for r in pvs_rows if r.get("SystemType") == 4}
    for inst_id, p in sorted(pvs_st4.items()):
        fc = fnpc_com.get(inst_id) or fnpc_main.get(inst_id)
        if not fc:
            continue
        tid = fc.get("TemplateID")
        ninfo_id = fc.get("NPCInfoID") or 0
        # Only Type=104 entries are live World Dungeon / Boss / Routine portals;
        # Type=102 rows referencing a dungeon TemplateID (e.g. 10041, 10043) are unused dev duplicates.
        wd_row = (wd_tbl.get(tid) or wd_tbl.get(inst_id)) if fc.get("Type") == 104 else None
        if not ninfo_id and wd_row:
            ninfo_id = wd_row.get("UnLockInfoID") or wd_row.get("LockInfoID") or 0
        if not ninfo_id or ninfo_id in (13, 14, 1074):
            continue
        info = finfo.get(ninfo_id)
        if not info:
            continue
        name = tr(info.get("NameID")) or tr(info.get("IconNameID"))
        func = tr(info.get("IconFuncNameID"))
        if not name:
            continue
        ic_stem = resolve_icon_stem_from_id(info.get("IconID"))
        tag = info.get("TagType")

        if tag == 20 or "Corrupting Tide" in name:
            cat = "corrupting_tide"
        elif func == "Implement Overhaul":
            cat = "implement_overhaul"
        elif func == "Method Mastery":
            cat = "method_mastery"
        elif func == "Daily Routine":
            cat = "daily_routine"
        elif tag in (5, 6, 7, 9, 14) or func in ("Store", "Food & Drink", "Dining Venue", "Grocery Vendor", "Special Vendor"):
            cat = "shop"
        else:
            continue

        dist = nearest_district(p["PosX"], p["PosY"], int(fc.get("MapID") or 0) or None)
        desc_parts = [x for x in [func, tr(info.get("DescID"))] if x]
        add_pin(
            f"npc_{inst_id}",
            cat,
            name,
            p["PosX"],
            p["PosY"],
            p["PosZ"],
            dist,
            desc=" · ".join(desc_parts) if desc_parts else f"{name} in {dist}.",
            icon_override=icon_file(ic_stem) if ic_stem in available_icons else "",
        )

    # C2. Complete Method Mastery (Guardian's Resilience & Saviour's Aid) & Potential Exploration (7 Elemental Bosses)
    rdg_rows = to_map(load_table("c_repeatabledungeonsgrouptable.json"))
    added_pin_ids = {p["id"] for p in pins}
    for wd in wd_tbl.values():
        dgid = int(wd.get("DungeonGroupID") or 0)
        wid = int(wd.get("ID") or 0)
        if dgid in (20301, 20302, 20303, 20304, 20305, 20306):
            pid = f"npc_{wid}"
            if pid in added_pin_ids:
                continue
            p = pvs_st4.get(wid)
            if not p:
                continue
            rdg = rdg_rows.get(dgid) or {}
            name = tr(rdg.get("DungeonGroupName")) or f"Method Mastery #{dgid}"
            dist = nearest_district(p["PosX"], p["PosY"])
            desc = tr(rdg.get("ListDesc")) or f"Method Mastery domain in {dist}."
            add_pin(pid, "method_mastery", name, p["PosX"], p["PosY"], p["PosZ"], dist, desc=f"Method Mastery · {desc}")
            added_pin_ids.add(pid)
        elif 20601 <= dgid <= 20607:
            tp_id = int(wd.get("TeleportPointID") or 0)
            fn = fnpc_main.get(tp_id) or fnpc_com.get(tp_id)
            if not fn:
                continue
            vec = parse_fvector(fn.get("Position"))
            if not vec:
                continue
            rdg = rdg_rows.get(dgid) or {}
            name = tr(rdg.get("DungeonGroupName")) or f"Potential Exploration #{dgid}"
            desc = tr(rdg.get("ListDesc")) or "Elemental Character Ascension material domain."
            dist = nearest_district(vec[0], vec[1], int(fn.get("MapID") or 0))
            add_pin(f"pe_{dgid}", "potential_exploration", name, vec[0], vec[1], vec[2], dist, desc=f"Potential Exploration · {desc}")

    # C3. Enemy Drop Farm Sites (c_monsternavtable.json -> MonsterAIEditMode/*_Partition.json real Silvernia world coords)
    mnav_rows = load_table("c_monsternavtable.json") or []
    monster_ai_pos: dict[int, tuple[float, float, float]] = {}
    for exp_dir in export_dirs:
        mai_root = exp_dir / "raw" / "SilverPalace" / "Content" / "SceneManagement" / "Static" / "100" / "MonsterAIEditMode"
        if not mai_root.exists():
            continue
        for pf in sorted(mai_root.rglob("*_Partition.json")):
            try:
                pdata = json.loads(pf.read_text(encoding="utf-8"))
            except Exception:
                continue
            cells = (pdata.get("streamingCells") or []) + (pdata.get("nonStreamingCells") or [])
            for cell in cells:
                cb = (cell.get("runtimeCellData") or {}).get("contentBounds") or {}
                if not cb.get("isValid"):
                    continue
                bmin, bmax = cb.get("min") or {}, cb.get("max") or {}
                cx = (float(bmin.get("x", 0)) + float(bmax.get("x", 0))) * 0.5
                cy = (float(bmin.get("y", 0)) + float(bmax.get("y", 0))) * 0.5
                cz = (float(bmin.get("z", 0)) + float(bmax.get("z", 0))) * 0.5
                # Guard against non-Silvernia / local origin coords
                if not (25000.0 <= cx <= 220000.0 and 5000.0 <= cy <= 145000.0):
                    continue
                for sysm in (cell.get("instanceBySystemMap") or {}).values():
                    for iid in sysm.get("instanceIds") or []:
                        monster_ai_pos.setdefault(int(iid), (cx, cy, cz))

    farm_group_meta = {
        101: ("farm_umi", "UMI Security Personnel Site", "Drops Signal Receivers (Broken / Intact / Special / Customised)."),
        102: ("farm_punkster", "Street Punkster Site", "Drops Chains (Old / Mass-Produced / Newly-Forged / Artificed)."),
        103: ("farm_werewolf", "Werewolf Site", "Drops Metal-Blooded Claws (Crude / Intact / Rare / Heirloom)."),
        104: ("farm_miss", "MISS Member Site", "Drops Maid Name Tags (Intern / Official / Advanced / Royal)."),
        105: ("farm_automaton", "Automaton Site", "Drops Power Cores (Damaged / Short-Circuited / Complete / Custom)."),
    }
    for r in mnav_rows:
        pm_id = int(r.get("PatrolMonsterID") or 0)
        pos = monster_ai_pos.get(pm_id)
        if not pos:
            continue
        for gid in r.get("MonsterNavGroupIDList") or []:
            if gid not in farm_group_meta:
                continue
            cat_id, label, desc = farm_group_meta[gid]
            dist = nearest_district(pos[0], pos[1])
            add_pin(f"mnav_{gid}_{pm_id}", cat_id, f"{label} ({dist})", pos[0], pos[1], pos[2], dist, desc=desc)

    # D. Exposed Monster Hunts (c_intelcentermonsterexpose.json)
    for r in expose_rows:
        vec = parse_fvector(r.get("Position"))
        if not vec:
            continue
        name = tr(r.get("Name")) or f"Exposed Hunt #{r['ID']}"
        info_txt = tr(r.get("Info"))
        ic_stem = resolve_icon_stem_from_id(r.get("MapIconID"))
        dist = nearest_district(vec[0], vec[1])
        add_pin(
            f"exp_{r['ID']}",
            "exposed_monster",
            name,
            vec[0],
            vec[1],
            vec[2],
            dist,
            desc=info_txt or f"Intel Center exposed monster zone in {dist}.",
            icon_override=icon_file(ic_stem, "T_Navigation_Expose_Werewolves"),
        )

    # E. Liftways & Circuitways (p_ductinstanceobject.json, Silvernia 100001 only)
    for r in duct_rows:
        sub_id = int(r.get("SubRegionID") or 0)
        if not str(sub_id).startswith("100001"):
            continue
        vec = parse_fvector(r.get("Location"))
        if not vec:
            continue
        dtype = r.get("DuctType", 0)
        dist = nearest_district(vec[0], vec[1], sub_id)
        if dtype == 2:
            label = f"Circuitway Hub — {dist}"
            ic = icon_file("T_Navigation_Air_Duct_Gold")
            desc = "Elevated Circuitway hub station."
        elif dtype == 1:
            label = f"Vertical Liftway — {dist}"
            ic = icon_file("T_Navigation_Air_Duct_Vertical")
            desc = "Vertical pneumatic Liftway shaft."
        else:
            label = f"Liftway Station — {dist}"
            ic = icon_file("T_Navigation_Air_Duct_UnLock")
            desc = "Pneumatic Liftway transit point."
        add_pin(f"duct_{r['ID']}", "liftway", label, vec[0], vec[1], vec[2], dist, desc=desc, icon_override=ic)

    # F. Real Estate & Businesses (c_houseregion.json + c_housetable.json + p_housetable.json)
    for r in house_reg:
        hid = r.get("HouseId")
        vec = parse_fvector(r.get("RegionLocation"))
        if not vec or not hid:
            continue
        hc = house_c.get(hid) or {}
        hp = house_p.get(hid) or {}
        map_id = int(hc.get("MapID") or hp.get("MapID") or 0)
        if map_id and not str(map_id).startswith("100001"):
            continue
        bname = tr(hc.get("BusinessName")) or f"Property #{hid}"
        rname = tr(hc.get("RealEstateName"))
        htype = hp.get("HouseType", 2)
        price = hp.get("Price", 0)
        income = hp.get("BaseIncome", 0)
        dist = nearest_district(vec[0], vec[1], map_id or None)
        is_core = htype == 1
        desc_bits = []
        if is_core:
            desc_bits.append("Core Property")
        if rname:
            desc_bits.append(f"Agency: {rname}")
        if price:
            desc_bits.append(f"Price: {price:,} Ounce")
        if income:
            desc_bits.append(f"Base Income: {income}/min")
        add_pin(
            f"house_{hid}",
            "real_estate",
            bname,
            vec[0],
            vec[1],
            vec[2],
            dist,
            desc=" · ".join(desc_bits),
            icon_override=icon_file("T_Navigation_RealEstate_Core_Get" if is_core else "T_Navigation_RealEstate_Nearby_NotOwned"),
        )

    # G. World Collectibles (p_worldcollectobjtable.json): Chests, Lost Packages, Lore Notes, Phonographs, Curios, Cognito Sand, Materials, Street Food & Pickups
    drop_sys = to_map(load_table("p_droptable_system.json"))
    CHEST_COMMON = {200, 301, 302}
    CHEST_EXQUISITE = {201, 203, 304, 6204}
    CHEST_LUXURY = {202}
    COGNITO_SAND = {20000, 20001, 20002, 20003}
    MAT_MISTLETOE = {1010101, 1010102, 1010103}
    MAT_CONCH = {1010201, 1010202, 1010203}
    MAT_CORE = {1010301, 1010302, 1010303}
    MAT_WHITESAND = {1010401, 1010402, 1010403}

    def resolve_drop_items(tid: int) -> list[tuple[str, str]]:
        c = col_m.get(tid) or {}
        dids = c.get("DropID") or []
        if isinstance(dids, int):
            dids = [dids]
        found_items: list[tuple[str, str]] = []
        for did in dids:
            dr = drop_m.get(did) or drop_sys.get(did) or {}
            for entry in dr.get("FixedDrop") or []:
                parts = str(entry).split("=")
                iid_s = parts[0]
                qty = parts[1] if len(parts) > 1 else "1"
                if iid_s == "1":
                    found_items.append(("Ounce", qty))
                elif iid_s.isdigit():
                    iu = item_ui.get(int(iid_s))
                    nm = tr(iu.get("Name") or iu.get("NameID")) if iu else ""
                    if nm:
                        found_items.append((nm, qty))
        return found_items

    for r in wc_rows:
        bid = str(r.get("BlockID") or "")
        # Keep Silvernia main world (100001) & Cognito Sand layer (206001); skip isolated dungeon/story instances
        if not (bid.startswith("100001") or bid.startswith("206001")):
            continue
        wx = float(r.get("PosX") or 0)
        wy = float(r.get("PosY") or 0)
        wz = float(r.get("PosZ") or 0)
        if wz < 15000.0:  # exclude interior/test rooms well below ground level
            continue
        tid = int(r.get("TemplateID") or 0)
        oid = r["ID"]
        dist = nearest_district(wx, wy, int(bid) if bid.isdigit() else None)
        ug = wz < 30800.0

        if tid in CHEST_LUXURY:
            add_pin(
                f"wc_{oid}", "chest_luxury", "Luxury Chest", wx, wy, wz, dist,
                desc="Rewards: 20× Reactor Crystal, Science of All Things Vol. III, Gold Bookmark, 4,000 Ounce.",
                underground=ug,
            )
        elif tid in CHEST_EXQUISITE:
            sub_lbl = "Guarded Exquisite Chest" if tid in (203, 6204) else "Exquisite Chest"
            add_pin(
                f"wc_{oid}", "chest_exquisite", sub_lbl, wx, wy, wz, dist,
                desc="Rewards: 10× Reactor Crystal, Science of All Things Vol. II, Steel Bookmark, 2,000 Ounce.",
                underground=ug,
            )
        elif tid in CHEST_COMMON:
            sub_lbl = "Sky Chest (Common)" if tid == 302 else ("Postbox Chest (Common)" if tid == 301 else "Common Chest")
            add_pin(
                f"wc_{oid}", "chest_common", sub_lbl, wx, wy, wz, dist,
                desc="Rewards: 5× Reactor Crystal, Science of All Things Vol. I, Paper Bookmark, 1,000 Ounce.",
                underground=ug,
            )
        elif tid == 3002:
            add_pin(
                f"wc_{oid}", "lost_package", "Lost Package", wx, wy, wz, dist,
                desc="Collectible Lost Package deliverable for exploration progress.",
                underground=ug,
            )
        elif 40000 <= tid < 100000:
            lore_title = resolve_lore_name(tid)
            add_pin(
                f"wc_{oid}", "lore_note", lore_title, wx, wy, wz, dist,
                desc=f"Readable lore collectible found in {dist}.",
                underground=ug,
            )
        elif 2010200 <= tid < 2010300:
            items = resolve_drop_items(tid)
            nm = items[0][0] if items else f"Phonograph Record #{tid}"
            add_pin(
                f"wc_{oid}", "phonograph", nm, wx, wy, wz, dist,
                desc=f"Collectible Phonograph / Magnetic Cymatics record found in {dist} (does not count toward 100% map progress).",
                underground=ug,
            )
        elif 2010300 <= tid < 2010400:
            items = resolve_drop_items(tid)
            nm = items[0][0] if items else f"Curio #{tid}"
            add_pin(
                f"wc_{oid}", "curio", nm, wx, wy, wz, dist,
                desc=f"World Curio / Memorabilia collectible found in {dist} (does not count toward 100% map progress).",
                underground=ug,
            )
        elif 2020001 <= tid <= 2020028:
            items = resolve_drop_items(tid)
            if items:
                non_ounce = [x for x in items if x[0] != "Ounce"]
                if non_ounce:
                    nm = non_ounce[0][0]
                    rew_txt = ", ".join(f"{q}× {n}" for n, q in items)
                else:
                    nm = f"Street Coins ({int(items[0][1]):,} Ounce)"
                    rew_txt = f"{int(items[0][1]):,} Ounce"
            else:
                nm = "Street Pickup"
                rew_txt = "Ounce / Food item"
            add_pin(
                f"wc_{oid}", "street_pickup", nm, wx, wy, wz, dist,
                desc=f"World street pickup ({rew_txt}). Optional collectible — does not count toward 100% map exploration.",
                underground=ug,
            )
        elif tid in COGNITO_SAND:
            add_pin(
                f"wc_{oid}", "cognito_sand", "Cognito Sand", wx, wy, wz, dist,
                desc="Rewards: 15× Cognito Sand.",
                underground=ug,
            )
        elif tid in MAT_MISTLETOE:
            add_pin(
                f"wc_{oid}", "mat_mistletoe", "Golden Bough Mistletoe", wx, wy, wz, dist,
                desc="Character ascension specialty material.",
            )
        elif tid in MAT_CORE:
            add_pin(
                f"wc_{oid}", "mat_core", "Ephemeral Electrified Core", wx, wy, wz, dist,
                desc="Character ascension specialty material.",
            )
        elif tid in MAT_WHITESAND:
            add_pin(
                f"wc_{oid}", "mat_whitesand", "Recyclable Whitesand", wx, wy, wz, dist,
                desc="Character ascension specialty material.",
            )
        elif tid in MAT_CONCH:
            add_pin(
                f"wc_{oid}", "mat_conch", "Can Conch", wx, wy, wz, dist,
                desc="Character ascension specialty material.",
            )

    # G2. Streetside Gossip (all 129 live Type=108 ObserveCollection spots) & Billboards/Posters (c_billboardtable)
    obs_col = to_map(load_table("p_observecollectiontable.json"))
    obs_board = to_map(load_table("c_observeboardtable.json"))
    bill_tbl = to_map(load_table("c_billboardtable.json"))

    # Collect active City Exploration sequence IDs from official region progress tables
    active_seq_ids: set[int] = set()
    for fn in ("p_regionprogresstable_morgue.json", "p_regionprogresstable_four.json", "p_regionprogresstable_dayfair.json"):
        for r in load_table(fn) or []:
            for sq in r.get("SequenceID") or []:
                active_seq_ids.add(int(sq))

    reg_seqs_all: list[dict[str, Any]] = []
    for fn in ("p_regionsequencetable_morgue.json", "p_regionsequencetable_four.json", "p_regionsequencetable_dayfair.json"):
        reg_seqs_all.extend(load_table(fn) or [])
    reg_seqs = [s for s in reg_seqs_all if int(s.get("ID") or 0) in active_seq_ids] if active_seq_ids else reg_seqs_all

    # Parse exported WorldRegionEditMode streaming-cell bounds to locate all 106 Streetside Gossip NPCs
    # whose exact coordinates are streamed from the game server (CS_NPC_POS_REQ / SC_NPC_POS_RES)
    # rather than shipped in p_functionalnpc_com.json or c_worldpvsobj.json.
    # Stores (cx, cy, cz, span, min_x, min_y, max_x, max_y).
    wrem_cell_pos: dict[int, tuple[float, float, float, float, float, float, float, float]] = {}
    for exp_d in export_dirs:
        for sub in (
            exp_d / "raw" / "SilverPalace" / "Content" / "SceneManagement" / "Static" / "100" / "WorldRegionEditMode",
            exp_d / "SilverPalace" / "Content" / "SceneManagement" / "Static" / "100" / "WorldRegionEditMode",
        ):
            if not sub.exists():
                continue
            for pf in sorted(sub.rglob("*_Partition.json")):
                try:
                    pdata = json.loads(pf.read_text(encoding="utf-8"))
                except Exception:
                    continue
                for cell in (pdata.get("streamingCells") or []) + (pdata.get("nonStreamingCells") or []):
                    wrem = (cell.get("instanceBySystemMap") or {}).get("WorldRegionEditMode") or {}
                    ids = wrem.get("instanceIds") or []
                    if not ids:
                        continue
                    cb = (cell.get("runtimeCellData") or {}).get("contentBounds") or {}
                    mn, mx = cb.get("min") or {}, cb.get("max") or {}
                    if not mn or not mx:
                        continue
                    mnx, mny = float(mn["x"]), float(mn["y"])
                    mxx, mxy = float(mx["x"]), float(mx["y"])
                    # Intersect with grid cellBounds when present so overhanging actors in the same cell don't inflate the search box
                    cstr = str((cell.get("runtimeCellData") or {}).get("cellBounds") or "")
                    cm = re.search(
                        r"Min=\(X=([-\d.]+),Y=([-\d.]+),Z=[-\d.]+\),Max=\(X=([-\d.]+),Y=([-\d.]+),Z=[-\d.]+\)",
                        cstr,
                    )
                    if cm:
                        c_mnx, c_mny, c_mxx, c_mxy = map(float, cm.groups())
                        ix0, iy0 = max(mnx, c_mnx), max(mny, c_mny)
                        ix1, iy1 = min(mxx, c_mxx), min(mxy, c_mxy)
                        if ix1 > ix0 + 50.0 and iy1 > iy0 + 50.0:
                            mnx, mny, mxx, mxy = ix0, iy0, ix1, iy1
                    cx = (mnx + mxx) * 0.5
                    cy = (mny + mxy) * 0.5
                    cz = (float(mn["z"]) + float(mx["z"])) * 0.5
                    span = max(mxx - mnx, mxy - mny)
                    for iid in ids:
                        iid_int = int(iid)
                        prev = wrem_cell_pos.get(iid_int)
                        if prev is None or span < prev[3]:
                            wrem_cell_pos[iid_int] = (cx, cy, cz, span, mnx, mny, mxx, mxy)

    # Add all 129 live Streetside Gossip entries from p_functionalnpc_com (Type=108),
    # preferring exact c_worldpvsobj coordinates when present and falling back to WorldRegionEditMode cell bounds.
    added_gossip_ids: set[int] = set()
    cell_stack_counts: dict[tuple[int, int], int] = {}
    for inst_id, fc in sorted(fnpc_com.items()):
        if fc.get("Type") != 108:
            continue
        tid = fc.get("TemplateID")
        if tid not in obs_col and tid not in obs_board:
            continue
        p = pvs_st4.get(inst_id)
        is_exact = p is not None
        approx_box: list[float] | None = None
        approx_meters: list[int] | None = None
        if p is not None:
            wx, wy, wz = float(p["PosX"]), float(p["PosY"]), float(p["PosZ"])
        elif inst_id in wrem_cell_pos:
            wx, wy, wz, _, mnx, mny, mxx, mxy = wrem_cell_pos[inst_id]
            bx0, by0 = world_to_map(mnx, mny)
            bx1, by1 = world_to_map(mxx, mxy)
            approx_box = [
                round(min(bx0, bx1), 1),
                round(min(by0, by1), 1),
                round(max(bx0, bx1), 1),
                round(max(by0, by1), 1),
            ]
            approx_meters = [max(1, round((mxx - mnx) / 100.0)), max(1, round((mxy - mny) / 100.0))]
            # Spread pins sharing identical cell bounds slightly (~180 UU = ~4.5 map px) so every pin is clickable
            cell_key = (int(round(wx)), int(round(wy)))
            idx = cell_stack_counts.get(cell_key, 0)
            cell_stack_counts[cell_key] = idx + 1
            if idx > 0:
                angle = (idx - 1) * 2.399963229728653  # golden angle
                radius = 180.0 * math.sqrt(idx)
                wx += math.cos(angle) * radius
                wy += math.sin(angle) * radius
        else:
            continue

        b = obs_board.get(tid) or {}
        title = decode_sp_text(tr(b.get("UnlockedTitle1") or b.get("UnlockedTitle2"))) or f"Streetside Gossip #{tid}"
        if inst_id == 1010297 and title.startswith("Streetside Gossip #"):
            title = "Restricted Area (Royal Bank)"
        content = decode_sp_text(tr(b.get("UnlockedContent")))
        if len(content) > 190:
            content = content[:187] + "..."
        map_id = int(fc.get("MapID") or 0)
        dist = nearest_district(wx, wy, map_id or None)
        ug = wz < 30800.0
        desc_txt = content or f"Streetside Gossip observation spot in {dist} (Rewards: 1,000 Antique Coin)."
        add_pin(
            f"gossip_{inst_id}",
            "streetside_gossip",
            title,
            wx,
            wy,
            wz,
            dist,
            desc=desc_txt,
            underground=ug,
        )
        if not is_exact and approx_box is not None and pins and pins[-1]["id"] == f"gossip_{inst_id}":
            pins[-1]["approxBox"] = approx_box
            if approx_meters is not None:
                pins[-1]["approxSizeM"] = approx_meters
        added_gossip_ids.add(inst_id)

    for inst_id, p in sorted(pvs_st4.items()):
        if inst_id in added_gossip_ids:
            continue
        fc = fnpc_com.get(inst_id) or fnpc_main.get(inst_id)
        if not fc:
            continue
        tid = fc.get("TemplateID")
        if tid in obs_col or tid in obs_board:
            b = obs_board.get(tid) or {}
            title = decode_sp_text(tr(b.get("UnlockedTitle1") or b.get("UnlockedTitle2"))) or f"Streetside Gossip #{tid}"
            content = decode_sp_text(tr(b.get("UnlockedContent")))
            if len(content) > 190:
                content = content[:187] + "..."
            dist = nearest_district(p["PosX"], p["PosY"], int(fc.get("MapID") or 0) or None)
            ug = p["PosZ"] < 30800.0
            add_pin(
                f"gossip_{inst_id}",
                "streetside_gossip",
                title,
                p["PosX"],
                p["PosY"],
                p["PosZ"],
                dist,
                desc=content or f"Streetside Gossip observation spot in {dist} (Rewards: 1,000 Antique Coin).",
                underground=ug,
            )
        elif tid in bill_tbl:
            bl = bill_tbl[tid]
            t1 = decode_sp_text(tr(bl.get("Title1")))
            t2 = decode_sp_text(tr(bl.get("Title2")))
            content = decode_sp_text(tr(bl.get("Content")))
            if len(content) > 190:
                content = content[:187] + "..."
            title = t1 or t2 or f"Billboard #{tid}"
            if t2 and t2 != t1:
                title = f"{title} ({t2})"
            dist = nearest_district(p["PosX"], p["PosY"], int(fc.get("MapID") or 0) or None)
            ug = p["PosZ"] < 30800.0
            add_pin(
                f"bill_{inst_id}",
                "billboard",
                title,
                p["PosX"],
                p["PosY"],
                p["PosZ"],
                dist,
                desc=content or f"Readable street billboard / poster in {dist} (does not count toward 100% map progress).",
                underground=ug,
            )

    # H. Combination Vaults / Safes (c_safetable.json + POI nav points)
    safe_rows = load_table("c_safetable.json") or []
    gem_m = to_map(load_table("p_gemtable.json"))
    poi_tlist = to_map(load_table("p_taskslist_poiquest.json"))
    poi_tsteps = to_map(load_table("p_tasksteps_poiquest.json"))
    poi_tacts = to_map(load_table("p_taskactions_poiquest.json"))
    poi_act_ui = to_map(load_table("c_taskactionuitable_poi.json"))
    poi_task_ui = to_map(load_table("c_tasktaskuitable_poi.json"))

    safe_param_nav: dict[int, tuple[float, float, float]] = {}
    safe_task_ids: set[int] = set()
    for a in poi_tacts.values():
        p1 = str(a.get("client_param1", ""))
        if p1.isdigit():
            au = poi_act_ui.get(a["ID"]) or {}
            xyz = parse_xyz_csv(au.get("nav_point"))
            if xyz:
                safe_param_nav.setdefault(int(p1), xyz)

    # Build official safe -> district map from active region progress sequences
    safe_seq_dist: dict[int, str] = {}
    for seq in reg_seqs:
        if seq.get("Type") in (5, 9):
            s_dist = tr(seq.get("SubRegionName"))
            if s_dist:
                for pid in seq.get("ParamID") or []:
                    safe_seq_dist[int(pid)] = s_dist

    for sf in safe_rows:
        sid = int(sf["ID"])
        pw = str(sf.get("Password") or "").strip()
        tui = poi_task_ui.get(sid) or {}
        pos = parse_xyz_csv(tui.get("POI_Point")) or safe_param_nav.get(sid)
        if not pos:
            rvec = parse_fvector(sf.get("ResetPosition"))
            if rvec and rvec[0] > 10000.0:
                pos = rvec
        if not pos:
            continue
        safe_task_ids.add(sid)
        sub_id = int(tui.get("SubregionID") or 0)
        ug = pos[2] < 30800.0 or str(sid).startswith("61")
        in_exploration = sid in safe_seq_dist
        if in_exploration:
            dist = safe_seq_dist[sid]
        elif ug:
            dist = "Sewer (Underground)"
        else:
            dist = nearest_district(pos[0], pos[1], sub_id or None)
        tname = decode_sp_text(tr(tui.get("task_name")))
        label = tname if tname and not tname.isdigit() else "Combination Safe"
        if label == "Challenger's Lockbox":
            label = f"Challenger's Lockbox — {dist}"
        if in_exploration:
            desc = "Number-combination vault/safe (counts toward district Mini Enigma progress). Collect nearby clues or reveal the 4-digit passcode below."
        else:
            desc = "Quest / Extra combination safe (does not count toward surface district Mini Enigma progress). Reveal the 4-digit passcode below."
        add_pin(
            f"safe_{sid}",
            "vault_safe",
            label,
            pos[0],
            pos[1],
            pos[2],
            dist,
            desc=desc,
            underground=ug,
            code=pw,
        )

    # I. Region Exploration POI Tasks: 12 Catalyst Bosses (Perilous Personage), Mini Enigmas, Borough Blitz, Strongholds, Nightmares, Casual Commissions
    # (Uses active reg_seqs filtered by p_regionprogresstable_* loaded above)

    poi_type_to_cat = {
        4: ("catalyst_boss", "Powerful Adversary"),
        5: ("mini_enigma", "Mini Enigma"),
        9: ("mini_enigma", "Mini Enigma"),
        8: ("borough_blitz", "Borough Blitz"),
        13: ("stronghold", "Crisis Resolved"),
        14: ("nightmare", "Collective Nightmare"),
        1: ("casual_commission", "Casual Commission"),
    }

    for seq in reg_seqs:
        stype = seq.get("Type")
        if stype not in poi_type_to_cat:
            continue
        cat_id, default_label = poi_type_to_cat[stype]
        seq_sub = tr(seq.get("SubRegionName"))
        for tid in seq.get("ParamID") or []:
            # Skip Combination Safes already added to their own dedicated vault_safe category
            if tid in safe_task_ids and stype in (5, 9):
                continue
            tl = poi_tlist.get(tid) or {}
            tui = poi_task_ui.get(tid) or {}
            pos = parse_xyz_csv(tui.get("POI_Point"))
            action_desc = ""
            for sid in tl.get("steps") or []:
                st = poi_tsteps.get(sid) or {}
                for aid in st.get("actions") or []:
                    aui = poi_act_ui.get(aid) or {}
                    act = poi_tacts.get(aid) or {}
                    if not pos:
                        pos = parse_xyz_csv(aui.get("nav_point")) or parse_xyz_csv(act.get("client_param1"))
                    if not action_desc:
                        ad = decode_sp_text(tr(aui.get("action_description")))
                        if ad:
                            action_desc = ad
            if not pos:
                continue

            sub_id = int(tui.get("SubregionID") or 0)
            dist = seq_sub or nearest_district(pos[0], pos[1], sub_id or None)
            ug = pos[2] < 30800.0

            if stype == 4:
                # Powerful Adversary -> Catalyst reward from p_gemtable!
                rew_id = tl.get("reward_id") or tui.get("ui_reward_id")
                gem = gem_m.get(rew_id) or {}
                cat_name = tr(gem.get("GemName"))
                cat_eff = decode_sp_text(tr(gem.get("GemDesc")), gem.get("GemDescParams"))
                label = f"Catalyst: {cat_name}" if cat_name else f"Powerful Adversary — {dist}"
                desc = f"Drops Reactor Catalyst [{cat_name}]: {cat_eff}" if cat_name and cat_eff else (
                    f"Defeat the Powerful Adversary in {dist} to obtain the {cat_name} Reactor Catalyst." if cat_name else f"Powerful Adversary boss in {dist}."
                )
            else:
                tname = decode_sp_text(tr(tui.get("task_name")))
                tdesc = decode_sp_text(tr(tui.get("tasktarget_desc"))) or action_desc
                label = tname if tname and not tname.isdigit() else f"{default_label} — {dist}"
                if tdesc and len(tdesc) > 180:
                    tdesc = tdesc[:177] + "..."
                desc = tdesc or f"{default_label} exploration activity in {dist}."

            add_pin(f"poi_{tid}", cat_id, label, pos[0], pos[1], pos[2], dist, desc=desc, underground=ug)

    # J. Gathering Enrichment Zones (c_collectionenrichmentarea.json)
    zones: list[dict[str, Any]] = []
    for r in enrich_rows:
        vec = parse_fvector(r.get("Location"))
        if not vec:
            continue
        mx, my = world_to_map(vec[0], vec[1])
        if not in_silvernia_bounds(mx, my):
            continue
        title = tr(r.get("TitleNameID"))
        desc = tr(r.get("DescNameID"))
        diam_world = float(r.get("AreaDiameter") or 5000)
        radius_px = (diam_world * 0.5) / PIXEL_SIZE_RATE
        ic_stem = resolve_icon_stem_from_id(r.get("MapIconID"))
        # Map to matching material category color
        color = "#eab308"
        cat_ref = "mat_mistletoe"
        if "Electrified" in title or "Electrode" in ic_stem:
            color, cat_ref = "#38bdf8", "mat_core"
        elif "Whitesand" in title or "WhiteSand" in ic_stem:
            color, cat_ref = "#e2e8f0", "mat_whitesand"
        elif "Conch" in title or "Snail" in ic_stem:
            color, cat_ref = "#22d3ee", "mat_conch"
        zones.append({
            "id": r["ID"],
            "name": title,
            "desc": desc,
            "cat": cat_ref,
            "color": color,
            "icon": icon_file(ic_stem, "T_Navigation_Golden_Mistletoe"),
            "x": round(mx, 1),
            "y": round(my, 1),
            "r": round(radius_px, 1),
        })

    # K. Official Indoor Building Floorplans (10 c_indoortable buildings + Quadric Emporium Mall)
    # and automatic + curated indoor pin tagging (especially Streetside Gossips inside buildings!)
    indoor_overlays, indoor_tight_boxes = build_indoor_overlays(export_dirs, tr, nearest_district)
    indoor_by_id = {b["id"]: b for b in indoor_overlays}

    # Explicit indoor floor assignments & coordinate refinements for streaming-cell gossips
    # whose cell midpoint drifted slightly outside their building walls
    CURATED_INDOOR_GOSSIPS: dict[str, dict[str, Any]] = {
        # The Corner Clinic (#103): Basement (z~31422..31605) & GF Ward (z~32503)
        "gossip_10050205": {"bldgId": 103, "floor": "Basement"},
        "gossip_10050201": {"bldgId": 103, "floor": "Basement"},
        "gossip_10050202": {"bldgId": 103, "floor": "Basement"},
        "gossip_10050200": {"bldgId": 103, "floor": "GF"},
        "gossip_10050203": {"bldgId": 103, "floor": "GF", "wx": 139700.0, "wy": 82880.0},
        "gossip_10050204": {"bldgId": 103, "floor": "GF", "wx": 140050.0, "wy": 83060.0},
        # River Constabulary (#102): GF / 1F
        "gossip_10050188": {"bldgId": 102, "floor": "GF"},
        "gossip_10050189": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_10050190": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_10050195": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_100104100": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_100104300": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_100104200": {"bldgId": 102, "floor": "GF / 1F"},
        "gossip_100103700": {"bldgId": 102, "floor": "1F"},
        # S.T.A.T.S. (#101)
        "gossip_10050022": {"bldgId": 101, "floor": "GF / 1F"},
        # Skea Private Hospital (#105)
        "gossip_10050212": {"bldgId": 105, "floor": "GF"},
        "gossip_1010268": {"bldgId": 105, "floor": "GF / 1F"},
        # Royal Bank (#111)
        "gossip_1010295": {"bldgId": 111, "floor": "GF"},
        "gossip_1010296": {"bldgId": 111, "floor": "GF"},
        "gossip_1010297": {"bldgId": 111, "floor": "GF"},
        # Quadric Emporium / First Crown Mall (#120)
        "gossip_1001014": {"bldgId": 120, "floor": "GF"},
        "gossip_1001020": {"bldgId": 120, "floor": "GF"},
        "gossip_1001021": {"bldgId": 120, "floor": "GF"},
    }

    for p in pins:
        if p.get("ug") and p.get("cat") != "streetside_gossip":
            continue
        pid = p["id"]
        curated = CURATED_INDOOR_GOSSIPS.get(pid)
        matched_bid: int | None = None
        floor_label = ""

        if curated and curated["bldgId"] in indoor_by_id:
            matched_bid = curated["bldgId"]
            floor_label = curated["floor"]
            if "wx" in curated and "wy" in curated:
                p["wx"] = round(curated["wx"])
                p["wy"] = round(curated["wy"])
                mx_n, my_n = world_to_map(curated["wx"], curated["wy"])
                p["x"] = round(mx_n, 1)
                p["y"] = round(my_n, 1)
        else:
            gx, gy = float(p["wx"]), float(p["wy"])
            margin = 350.0 if p["cat"] == "streetside_gossip" else 0.0
            for bid, (x0, y0, x1, y1) in indoor_tight_boxes.items():
                if (x0 - margin) <= gx <= (x1 + margin) and (y0 - margin) <= gy <= (y1 + margin):
                    matched_bid = bid
                    b_obj = indoor_by_id[bid]
                    if len(b_obj["floors"]) == 1:
                        floor_label = b_obj["floors"][0]["label"]
                    else:
                        floor_label = " / ".join(fl["label"] for fl in b_obj["floors"])
                    break

        if matched_bid is not None and matched_bid in indoor_by_id:
            b_obj = indoor_by_id[matched_bid]
            p["bldgId"] = matched_bid
            p["bldg"] = b_obj["name"]
            if floor_label:
                p["floor"] = floor_label
            # Indoor pins already belong to this building's floorplan; drop oversized outdoor Grid64 boxes
            if "approxBox" in p:
                del p["approxBox"]
            if "approxSizeM" in p:
                del p["approxSizeM"]
            b_obj["pinCount"] += 1
            if p["cat"] == "streetside_gossip":
                b_obj["gossipCount"] += 1

    # Sort indoor buildings with gossips first (descending gossipCount, then name)
    indoor_overlays.sort(key=lambda b: (-b["gossipCount"], -b["pinCount"], b["name"]))

    # Attach counts to categories and drop empty categories if any
    cat_counts: dict[str, int] = {}
    for p in pins:
        cat_counts[p["cat"]] = cat_counts.get(p["cat"], 0) + 1
    for c in categories:
        c["count"] = cat_counts.get(c["id"], 0)
    categories = [c for c in categories if c["count"] > 0]

    # Sort subregions cleanly without wx/wy bloat (preserving parent Major Region)
    clean_subregions = [
        {"id": s["id"], "name": s["name"], "region": s["region"], "x": s["x"], "y": s["y"]}
        for s in subregions
    ]

    # Exact verified per-chest rewards (from p_collectiontable + p_collectiondroptable + p_droptable)
    chest_rewards = {
        "chest_common": {
            "label": "Common Chest",
            "reactorCrystals": 5,
            "ounce": 1000,
            "expBookName": "The Science of All Things: Vol. I",
            "expBooks": 2,
            "bookmarkName": "Paper Bookmark of Conspiracy",
            "bookmarks": 2,
        },
        "chest_exquisite": {
            "label": "Exquisite Chest",
            "reactorCrystals": 10,
            "ounce": 2000,
            "expBookName": "The Science of All Things: Vol. II",
            "expBooks": 2,
            "bookmarkName": "Steel Bookmark of Deceit",
            "bookmarks": 2,
        },
        "chest_luxury": {
            "label": "Luxury Chest",
            "reactorCrystals": 20,
            "ounce": 4000,
            "expBookName": "The Science of All Things: Vol. III",
            "expBooks": 2,
            "bookmarkName": "Gold Bookmark of Simulation",
            "bookmarks": 2,
        },
    }

    output = {
        "map": {
            "name": "Silvernia",
            "tileSize": TILE_SIZE,
            "fullCols": FULL_COLS,
            "fullRows": FULL_ROWS,
            "minCol": MIN_COL,
            "maxCol": MAX_COL,
            "minRow": MIN_ROW,
            "maxRow": MAX_ROW,
            "width": MAP_W,
            "height": MAP_H,
            "centerWorldX": CENTER_WX,
            "centerWorldY": CENTER_WY,
            "pixelSizeRate": PIXEL_SIZE_RATE,
            "overview": "assets/map/overview.webp",
            "tileBasePath": "assets/map/tiles/",
            "sewerBasePath": "assets/map/sewers/",
            "indoorBasePath": "assets/map/indoors/",
            "iconBasePath": "assets/map/icons/",
            "tiles": clean_tiles,
        },
        "sewers": sewer_overlays,
        "indoors": indoor_overlays,
        "chestRewards": chest_rewards,
        "regions": regions,
        "subregions": clean_subregions,
        "zones": zones,
        "categories": categories,
        "pins": pins,
    }

    DATA_OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_OUT, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, separators=(",", ":"))

    print(f"\nWrote {DATA_OUT} ({DATA_OUT.stat().st_size / 1024:.1f} KB)")
    print(f"Total pins: {len(pins)} | Regions: {len(regions)} | Districts: {len(clean_subregions)} | Zones: {len(zones)}")
    for c in categories:
        print(f"  [{c['group']:20s}] {c['name']:30s}: {c['count']:4d}  (default={'ON' if c['defaultVisible'] else 'off'})")


if __name__ == "__main__":
    build_map_data()
