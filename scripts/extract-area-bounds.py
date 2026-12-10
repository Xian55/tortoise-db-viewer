#!/usr/bin/env python3
"""Extract per-AreaTable bounding boxes from the client ADTs (LOCAL, committed).

WHY
---
The SQL dumps have no exact coord->area mapping, only the loose WorldMapArea
rectangles used for the world map -- which overlap badly (a small zone's box
clips a neighbour, an oversized custom-zone box blankets several real zones), so
point-in-box mis-assigns spawns (Jory Zaga -> Moonglade instead of Darkshore,
Taerar -> Azshara instead of Ashenvale). The client ADT terrain chunks (MCNK)
each carry the real AreaTable id, and this script writes that per-chunk answer
out as-is (area-grid.json): build-db looks a spawn's chunk up directly.

The per-area bounding boxes (subzone-bounds.json) are the OLD answer and are no
longer what decides a spawn's area. A box is the rectangle around an irregular
shape, so two neighbours' boxes overlap -- Dun Morogh's and the Wetlands' share
a ~600-yard strip -- and "smallest box wins" then names whichever zone is a
little smaller, not the one the ground belongs to (Greatfather Winter, NPC
61171, stands on a Dun Morogh chunk and was filed under the Wetlands). The boxes
stay for what they ARE right about: the extent a subzone page fits its map to,
and a fallback where a point has no chunk (a map with no grid, an empty tile).

Only tiles the map's WDT flags are read -- the ones the client actually loads.
The base terrain.MPQ still carries 49 unflagged Azeroth tiles (dev leftovers far
off the playable map, a few of them tagged Dun Morogh), which would stretch that
zone's box across half the continent; and without terrain.MPQ at all, the tiles
Turtle never patched (one Kalimdor sea tile today) are silently missing.

CI has no client, so the output is committed source (same exception as the zone
maps / custom icons -- see CLAUDE.md). Re-run only when the client updates.

OUTPUT (committed)
  scripts/data/subzone-bounds.json  { "<mapId>": [{i:areaId, x0,x1,y0,y1}, ...] }
                                     (world coords; z dropped; ints)
  scripts/data/area-grid.json       { "<mapId>": { "<col>_<row>": tile } }
                                     tile = one areaId when all 256 chunks agree,
                                     else a run-length list [area, count, ...]
                                     over the chunks in index order (iy*16 + ix);
                                     0 = no area. Tiles with no area are omitted.

REQUIREMENTS  StormLib.dll (x64) ; the Turtle WoW client.
ENV           TW_CLIENT (default F:/Game/Turtle WoW) ; STORMLIB
              CLIENT_PROFILE=tbc + AREA_BOUNDS_OUT for the TBC 2.4.3 client
Run:          python scripts/extract-area-bounds.py

TBC: the ADT format is unchanged (MCNK areaid still at header +0x34; split
_obj0/_tex0 ADTs only arrive in Cataclysm), but the MPQ set is completely
different -- clientprofile handles it. The TBC client is the ONLY source of
Outland (map 530, Expansion01) bounds, and its maps 0/1 additionally carry the
Blood Elf / Draenei zones the 1.12 client has never heard of:

  CLIENT_PROFILE=tbc TW_CLIENT="F:/Game/TBC-2.4.3.8606-enGB-Repack" \
  AREA_BOUNDS_OUT=scripts/data/subzone-bounds-tbc.json \
  AREA_GRID_OUT=scripts/data/area-grid-tbc.json \
  python scripts/extract-area-bounds.py

build-db resolves the per-expansion file through clientData().
"""
import ctypes as C
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIENT = os.environ.get("TW_CLIENT", r"F:/Game/Turtle WoW")
STORMLIB = os.environ.get(
    "STORMLIB",
    os.path.join(ROOT, "..", "StormLib", "bin", "StormLib_dll", "x64", "Release", "StormLib.dll"),
)
DATA = os.path.join(CLIENT, "Data")
OUT = os.environ.get("AREA_BOUNDS_OUT") or os.path.join(ROOT, "scripts", "data", "subzone-bounds.json")
if not os.path.isabs(OUT):
    OUT = os.path.join(ROOT, OUT)
GRID_OUT = os.environ.get("AREA_GRID_OUT") or os.path.join(ROOT, "scripts", "data", "area-grid.json")
if not os.path.isabs(GRID_OUT):
    GRID_OUT = os.path.join(ROOT, GRID_OUT)
sys.path.insert(0, os.path.join(ROOT, "scripts", "lib"))
from clientprofile import archives  # noqa: E402

ARCHIVE_ORDER = archives([
    "terrain.MPQ", "dbc.MPQ", "interface.MPQ", "patch.MPQ", "patch-2.MPQ",
    "patch-3.mpq", "patch-4.mpq", "patch-5.mpq", "patch-6.mpq",
    "patch-7.mpq", "patch-8.mpq", "patch-9.mpq", "patch-Y.mpq", "_Patch-W.mpq",
])
TILE = 533.3333333  # one ADT tile, yards


class Storm:
    def __init__(self, dll):
        if not os.path.exists(dll):
            sys.exit(f"StormLib.dll not found: {dll}\nSet STORMLIB env var.")
        d = C.WinDLL(dll)
        d.SFileOpenArchive.argtypes = [C.c_wchar_p, C.c_uint32, C.c_uint32, C.POINTER(C.c_void_p)]; d.SFileOpenArchive.restype = C.c_int
        d.SFileOpenFileEx.argtypes = [C.c_void_p, C.c_char_p, C.c_uint32, C.POINTER(C.c_void_p)]; d.SFileOpenFileEx.restype = C.c_int
        d.SFileGetFileSize.argtypes = [C.c_void_p, C.POINTER(C.c_uint32)]; d.SFileGetFileSize.restype = C.c_uint32
        d.SFileReadFile.argtypes = [C.c_void_p, C.c_void_p, C.c_uint32, C.POINTER(C.c_uint32), C.c_void_p]; d.SFileReadFile.restype = C.c_int
        self.d = d
        self.handles = []
        for arc in ARCHIVE_ORDER:
            p = os.path.join(DATA, arc)
            if not os.path.exists(p):
                continue
            h = C.c_void_p()
            if d.SFileOpenArchive(p, 0, 0x100, C.byref(h)):
                self.handles.append(h)

    def read(self, name):
        b = name.encode("latin1")
        for h in reversed(self.handles):
            hf = C.c_void_p()
            if not self.d.SFileOpenFileEx(h, b, 0, C.byref(hf)):
                continue
            sz = self.d.SFileGetFileSize(hf, None)
            if sz == 0xFFFFFFFF or sz == 0:
                continue
            buf = (C.c_char * sz)()
            rd = C.c_uint32()
            self.d.SFileReadFile(hf, buf, sz, C.byref(rd), None)
            return bytes(buf[: rd.value])
        return None


def map_dirs(storm):
    data = storm.read("DBFilesClient\\Map.dbc")
    rec, fields, recsize = struct.unpack_from("<III", data, 4)
    base = 20
    strbase = base + rec * recsize
    def s(off):
        e = data.index(b"\0", strbase + off)
        return data[strbase + off:e].decode("latin1")
    out = {}
    for r in range(rec):
        o = base + r * recsize
        mid = struct.unpack_from("<i", data, o)[0]
        out[mid] = s(struct.unpack_from("<I", data, o + 4)[0])
    return out


def wdt_tiles(storm, mdir):
    """The set of (col, row) tiles the map's WDT flags as present, or None if no WDT.

    MAIN is 64x64 8-byte entries indexed [row][col] (the ADT file is <map>_<col>_<row>),
    bit 0 = has ADT. The client loads exactly these, whatever else an archive holds."""
    wdt = storm.read(f"World\\Maps\\{mdir}\\{mdir}.wdt")
    if not wdt:
        return None
    i, n = 0, len(wdt)
    while i + 8 <= n:
        tag = wdt[i:i + 4][::-1]
        sz = struct.unpack_from("<I", wdt, i + 4)[0]
        if tag == b"MAIN":
            base = i + 8
            return {
                (col, row)
                for row in range(64)
                for col in range(64)
                if struct.unpack_from("<I", wdt, base + (row * 64 + col) * 8)[0] & 1
            }
        i += 8 + sz
    return None


def encode_tile(cells):
    """256 chunk areas -> one int when uniform, else [area, run, area, run, ...]."""
    if all(c == cells[0] for c in cells):
        return cells[0]
    out, prev, run = [], cells[0], 0
    for c in cells:
        if c == prev:
            run += 1
        else:
            out += [prev, run]
            prev, run = c, 1
    out += [prev, run]
    return out


def adt_area_chunks(adt):
    """Yield (indexX, indexY, areaid) for each MCNK via the MCIN directory."""
    # find MCIN
    i = 0
    mcin = None
    n = len(adt)
    while i + 8 <= n:
        tag = adt[i:i + 4][::-1]
        sz = struct.unpack_from("<I", adt, i + 4)[0]
        if tag == b"MCIN":
            mcin = i + 8
            break
        i += 8 + sz
    if mcin is None:
        return
    for idx in range(256):
        off = struct.unpack_from("<I", adt, mcin + idx * 16)[0]
        if not off or off + 8 + 0x38 > n:
            continue
        hdr = off + 8  # skip 'MCNK'+size
        ix, iy = struct.unpack_from("<ii", adt, hdr + 4)   # IndexX (col), IndexY (row)
        areaid = struct.unpack_from("<I", adt, hdr + 0x34)[0]
        if areaid:
            yield ix, iy, areaid


def main():
    if not os.path.isdir(DATA):
        sys.exit(f"Turtle client Data dir not found: {DATA}\nSet TW_CLIENT env var.")
    storm = Storm(STORMLIB)
    dirs = map_dirs(storm)
    print(f"maps: {len(dirs)}")

    out = {}
    grid_out = {}
    for mid, mdir in sorted(dirs.items()):
        if not mdir:
            continue
        flagged = wdt_tiles(storm, mdir)
        bounds = {}  # areaId -> [x0,x1,y0,y1]
        grid = {}    # "<col>_<row>" -> encoded tile
        tiles = 0
        for col in range(64):       # col indexes the world Y (west) axis
            for row in range(64):   # row indexes the world X (north) axis
                if flagged is not None and (col, row) not in flagged:
                    continue
                adt = storm.read(f"World\\Maps\\{mdir}\\{mdir}_{col}_{row}.adt")
                if not adt:
                    continue
                tiles += 1
                cells = [0] * 256
                for ix, iy, aid in adt_area_chunks(adt):
                    if 0 <= ix < 16 and 0 <= iy < 16:
                        cells[iy * 16 + ix] = aid
                if any(cells):
                    grid[f"{col}_{row}"] = encode_tile(cells)
                for ix, iy, aid in adt_area_chunks(adt):
                    # chunk world bounds (consistent with resolve: tx=32-y/TILE, ty=32-x/TILE)
                    xMax = (32 - (row + iy / 16)) * TILE
                    xMin = (32 - (row + (iy + 1) / 16)) * TILE
                    yMax = (32 - (col + ix / 16)) * TILE
                    yMin = (32 - (col + (ix + 1) / 16)) * TILE
                    b = bounds.get(aid)
                    if b is None:
                        bounds[aid] = [xMin, xMax, yMin, yMax]
                    else:
                        if xMin < b[0]: b[0] = xMin
                        if xMax > b[1]: b[1] = xMax
                        if yMin < b[2]: b[2] = yMin
                        if yMax > b[3]: b[3] = yMax
        if not bounds:
            continue
        out[str(mid)] = [
            {"i": aid, "x0": round(b[0]), "x1": round(b[1]), "y0": round(b[2]), "y1": round(b[3])}
            for aid, b in sorted(bounds.items())
        ]
        grid_out[str(mid)] = grid
        print(f"  map {mid} ({mdir}): {tiles} tiles, {len(bounds)} areas")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")
    print(f"wrote {os.path.relpath(OUT, ROOT)} ({sum(len(v) for v in out.values())} area boxes across {len(out)} maps)")
    os.makedirs(os.path.dirname(GRID_OUT), exist_ok=True)
    with open(GRID_OUT, "w", encoding="utf-8") as f:
        json.dump(grid_out, f, separators=(",", ":"))
        f.write("\n")
    print(f"wrote {os.path.relpath(GRID_OUT, ROOT)} ({sum(len(v) for v in grid_out.values())} tiles across {len(grid_out)} maps)")


if __name__ == "__main__":
    main()
