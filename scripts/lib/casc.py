"""Read files out of a modern Blizzard client (CASC storage) by their FileDataID.

The clients the other extractors read (1.12, 2.4.3) keep their files in MPQ archives, by
name. WoW: Forever is built on the modern client: one shared `Data/` folder for every game
installed next to it, and files known by number. CascLib (MIT, github.com/ladislav-zezula/
CascLib) reads it; this is the thin ctypes layer over its DLL, like the StormLib one.

Reading only: the storage is opened as it lies on disk, nothing in it is changed.

Some files are encrypted until Blizzard releases what is in them; the game server then sends
the key to every client at login. unlock() takes those keys from this client's own cache
(log in once if a released file will not open). What is not released yet stays closed, and no
key is written anywhere.

BUILD THE DLL (CMake + Ninja + MinGW, about a minute), then put it at .cache/casc/CascLib.dll:
    git clone --depth 1 https://github.com/ladislav-zezula/CascLib && cd CascLib
    cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCASC_UNICODE=ON \\
      -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_SHARED_LINKER_FLAGS=-static \\
      "-DCMAKE_CXX_STANDARD_LIBRARIES=-lws2_32 -lwininet"
    cmake --build build        # -> build/libCascLib.dll
"""
import csv, io, os, struct, subprocess, sys
import ctypes as C

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CASCLIB = os.environ.get("CASCLIB") or os.path.join(ROOT, ".cache", "casc", "CascLib.dll")

LOCALE_ENUS = 0x2
OPEN_BY_FILEID = 3
TACT_KEY = 0xDF2F53CF   # the key table's hash in DBCache.bin (WoWDBDefs manifest)
RELEASED = 1            # record state; the others take a record back or say "not public"


class Casc:
    """`client` is the folder that holds `.build.info`, `product` the game in it ("wowf")."""

    def __init__(self, client, product, dll_path=CASCLIB):
        if not os.path.exists(dll_path):
            sys.exit(f"CascLib.dll not found: {dll_path}\nSee scripts/lib/casc.py for how to build it, or set CASCLIB.")
        d = C.WinDLL(dll_path)
        d.CascOpenStorage.argtypes = [C.c_wchar_p, C.c_uint32, C.POINTER(C.c_void_p)]
        d.CascOpenStorage.restype = C.c_bool
        d.CascOpenFile.argtypes = [C.c_void_p, C.c_void_p, C.c_uint32, C.c_uint32, C.POINTER(C.c_void_p)]
        d.CascOpenFile.restype = C.c_bool
        d.CascGetFileSize64.argtypes = [C.c_void_p, C.POINTER(C.c_uint64)]
        d.CascGetFileSize64.restype = C.c_bool
        d.CascReadFile.argtypes = [C.c_void_p, C.c_void_p, C.c_uint32, C.POINTER(C.c_uint32)]
        d.CascReadFile.restype = C.c_bool
        d.CascAddEncryptionKey.argtypes = [C.c_void_p, C.c_uint64, C.c_char_p]
        d.CascAddEncryptionKey.restype = C.c_bool
        d.CascCloseFile.argtypes = [C.c_void_p]
        d.CascCloseStorage.argtypes = [C.c_void_p]
        d.GetCascError.restype = C.c_uint32
        self.d, self.h, self.client, self.product = d, C.c_void_p(), client, product
        # "*" separates folder and product; without a product CascLib takes the first one.
        if not d.CascOpenStorage(f"{client}*{product}", LOCALE_ENUS, C.byref(self.h)):
            sys.exit(f"Cannot open {product} in {client} (CascLib error {d.GetCascError()})")

    def table(self, name):
        """Rows of a client table in this client's build, from wago.tools (kept in .cache/casc).
        By curl: the site turns Python's own web client away."""
        with open(os.path.join(self.client, ".build.info"), encoding="utf8") as f:
            info = list(csv.DictReader(f, delimiter="|"))
        build = next(r["Version!STRING:0"] for r in info if r["Product!STRING:0"] == self.product)
        path = os.path.join(ROOT, ".cache", "casc", f"{name}-{build}.csv")
        if not os.path.exists(path):
            subprocess.run(["curl", "-fsS", "--create-dirs", "-o", path, f"https://wago.tools/db2/{name}/csv?build={build}"], check=True)
        with open(path, encoding="utf8") as f:
            return list(csv.DictReader(f))

    def unlock(self, folder="_forever_"):
        """Add the keys of released content that the server sent this client. -> how many"""
        path = os.path.join(self.client, folder, "Cache", "ADB", "enUS", "DBCache.bin")
        if not os.path.exists(path):
            return 0
        keys, b, p = {}, open(path, "rb").read(), 44   # layout: eachHotfix() in db2defs.mjs
        while p + 32 <= len(b):
            table, rec, size, status = struct.unpack_from("<IIiB", b, p + 16)
            if table == TACT_KEY and status == RELEASED and size == 16:
                keys[rec] = b[p + 32:p + 48]
            p += 32 + max(0, size)
        # Which key opens what is public, the keys themselves are not in that table.
        names = {int(r["ID"]): int.from_bytes(bytes(int(r[f"TACTID_{i}"]) for i in range(8)), "little")
                 for r in self.table("TactKeyLookup")}
        return sum(self.d.CascAddEncryptionKey(self.h, names[i], k) for i, k in keys.items() if i in names)

    def read(self, fdid):
        """The whole file, or None if the client does not have it."""
        f = C.c_void_p()
        if not self.d.CascOpenFile(self.h, C.c_void_p(fdid), 0, OPEN_BY_FILEID, C.byref(f)):
            return None
        try:
            size, got = C.c_uint64(), C.c_uint32()
            if not self.d.CascGetFileSize64(f, C.byref(size)):
                return None
            buf = C.create_string_buffer(size.value)
            if not self.d.CascReadFile(f, buf, size.value, C.byref(got)) or got.value != size.value:
                return None
            return buf.raw[: size.value]
        finally:
            self.d.CascCloseFile(f)

    def close(self):
        self.d.CascCloseStorage(self.h)


def chunks(b):
    """Yield (name, data) of a chunked file (WDT, WMO); names are stored backwards."""
    pos = 0
    while pos + 8 <= len(b):
        size = struct.unpack_from("<I", b, pos + 4)[0]
        yield b[pos:pos + 4][::-1], b[pos + 8:pos + 8 + size]
        pos += 8 + size


def minimap_ids(wdt):
    """A map's WDT -> {(col, row): FileDataID of that ADT block's minimap picture}.

    The MAID chunk holds eight FileDataIDs per block, row by row; the last is the minimap."""
    for tag, d in chunks(wdt):
        if tag == b"MAID":
            ids = struct.unpack_from(f"<{64 * 64 * 8}I", d)
            return {(i % 64, i // 64): ids[i * 8 + 7] for i in range(64 * 64) if ids[i * 8 + 7]}
    return {}


def decode_blp(b):
    """BLP -> RGB. Pillow unpacks a DXT1 BLP in Python: 80 ms at 512px, and white comes out as
    248. Its own C decoder does neither, so hand it the first mip. The rest goes to Pillow."""
    from PIL import Image
    if b[:4] == b"BLP2" and b[8] == 2 and b[10] == 0:   # DXT, alpha type 0 = DXT1
        w, h, off = struct.unpack_from("<3I", b, 12)
        size = max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * 8
        return Image.frombytes("RGBA", (w, h), b[off:off + size], "bcn", 1).convert("RGB")
    return Image.open(io.BytesIO(b)).convert("RGB")
