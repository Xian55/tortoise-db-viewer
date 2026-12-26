#!/usr/bin/env python3
"""Pictures of WoW: Forever's new dungeons, drawn from the client's own minimap.

The game has no map of any dungeon, old or new. The site shows Wowhead's drawing where there
is one and falls back to these (src/config.js `dungeonPicture`): seen from above, without
pins, since no source says where in them anybody stands.

A dungeon under the open sky is a cut out of its map's minimap blocks. One inside a building
is put together from the building's indoor pictures (WMOMinimapTexture): each of its rooms has
some, 256px for 128 yards, laid from the room's low corner.

LOCAL ONLY (needs the installed game), output is R2-only: run it, then
`bun run publish -- --only maps-forever`.

REQUIREMENTS  pip install Pillow ; CascLib.dll (scripts/lib/casc.py says how to build it)
ENV           TW_CLIENT (default F:/Game/World of Warcraft) ; CASCLIB
USAGE         python scripts/extract-dungeon-pictures.py            # all
              python scripts/extract-dungeon-pictures.py 2994       # one map
"""
import io, os, struct, sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts", "lib"))
from casc import Casc, chunks, decode_blp, minimap_ids  # noqa: E402

CLIENT = os.environ.get("TW_CLIENT", r"F:/Game/World of Warcraft")
OUT = os.path.join(ROOT, "public", "maps-forever")
WIDTH = 1536
TILE = 512              # px per minimap block
YARD = 2                # px per yard of the indoor pictures
MARGIN = 12             # px around the rooms
GROUND = (20, 22, 28)   # around and between rooms

# wdt: Map.db2's WdtFileDataID. sky: what to cut out, in blocks (left, top, right, bottom).
# rooms: root files of the buildings to draw. A dungeon with both gets them below each other.
DUNGEONS = {
    2970: {"name": "The Drowned City", "wdt": 6992746, "sky": (25.35, 56.02, 28.2, 57.92)},
    2974: {"name": "Blackmaw Hold", "wdt": 7011642, "sky": (24.05, 24.4, 27.55, 26.55), "rooms": [7212893]},
    2994: {"name": "Alcaz Prison", "rooms": [7490002]},
    3001: {"name": "The Shaper's Terrace", "wdt": 7278158, "sky": (32.0, 42.0, 36.0, 44.0)},
    3039: {"name": "Krol'dok Stronghold", "wdt": 7540069, "sky": (38.6, 44.5, 41.4, 46.55)},
}


def need(casc, fdid):
    b = casc.read(fdid)
    if not b:
        sys.exit(f"file {fdid} cannot be read: not installed, or its key has not reached this client (log in once)")
    return b


def sky(casc, wdt, box):
    left, top, right, bottom = (round(v * TILE) for v in box)
    out = Image.new("RGB", (right - left, bottom - top), GROUND)
    for (col, row), fdid in minimap_ids(need(casc, wdt)).items():
        x, y = col * TILE - left, row * TILE - top
        if -TILE < x < out.width and -TILE < y < out.height:
            out.paste(decode_blp(need(casc, fdid)), (x, y))
    return out


def rooms(casc, wmo, textures):
    d = dict(chunks(need(casc, wmo)))
    wmo_id = struct.unpack_from("<I", d[b"MOHD"], 32)[0]
    boxes = [struct.unpack_from("<6f", d[b"MOGI"], i + 4) for i in range(0, len(d[b"MOGI"]) - 31, 32)]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[3] for b in boxes), max(b[4] for b in boxes)
    out = Image.new("RGBA", (int((x1 - x0) * YARD) + 2, int((y1 - y0) * YARD) + 2))
    for room, bx, by, fdid in sorted(textures[wmo_id], key=lambda t: boxes[t[0]][5]):   # upper floors last
        pic = Image.open(io.BytesIO(need(casc, fdid))).convert("RGBA")
        x = round((boxes[room][0] - x0) * YARD) + bx * 256
        y = out.height - round((boxes[room][1] - y0) * YARD) - by * 256 - pic.height
        layer = Image.new("RGBA", out.size)
        layer.paste(pic, (x, y))
        out.alpha_composite(layer)
    # The model's Y runs east and its X south, so a quarter turn puts north on top.
    out = out.crop(out.getbbox()).transpose(Image.Transpose.ROTATE_270)   # some rooms have no picture
    page = Image.new("RGB", (out.width + 2 * MARGIN, out.height + 2 * MARGIN), GROUND)
    page.paste(out, (MARGIN, MARGIN), out)
    return page


def main():
    want = [int(a) for a in sys.argv[1:]] or list(DUNGEONS)
    casc = Casc(CLIENT, "wowf")
    print(f"{casc.unlock()} released keys from the game's own cache")
    textures = {}
    for t in casc.table("WMOMinimapTexture"):
        textures.setdefault(int(t["WMOID"]), []).append(tuple(int(t[k]) for k in ("GroupNum", "BlockX", "BlockY", "FileDataID")))
    os.makedirs(OUT, exist_ok=True)
    for mid in want:
        d = DUNGEONS[mid]
        parts = ([sky(casc, d["wdt"], d["sky"])] if "sky" in d else []) + [rooms(casc, w, textures) for w in d.get("rooms", [])]
        parts = [p.resize((WIDTH, round(p.height * WIDTH / p.width)), Image.LANCZOS) for p in parts]
        out = Image.new("RGB", (WIDTH, sum(p.height for p in parts)), GROUND)
        y = 0
        for p in parts:
            out.paste(p, (0, y))
            y += p.height
        path = os.path.join(OUT, f"dungeon-{mid}.webp")
        out.save(path, "WEBP", quality=85, method=6)
        print(f"{mid} {d['name']}: {out.width}x{out.height}, {os.path.getsize(path) // 1024} KB")
    casc.close()


if __name__ == "__main__":
    main()
