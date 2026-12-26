"""Read files out of a modern Blizzard client (CASC storage) by their FileDataID.

The clients the other extractors read (1.12, 2.4.3) keep their files in MPQ archives, by
name. WoW: Forever is built on the modern client: one shared `Data/` folder for every game
installed next to it, and files known by number. CascLib (MIT, github.com/ladislav-zezula/
CascLib) reads it; this is the thin ctypes layer over its DLL, like the StormLib one.

Reading only: the storage is opened as it lies on disk, nothing is downloaded or changed.

BUILD THE DLL (CMake + Ninja + MinGW, about a minute), then put it at .cache/casc/CascLib.dll:
    git clone --depth 1 https://github.com/ladislav-zezula/CascLib && cd CascLib
    cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCASC_UNICODE=ON \\
      -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_SHARED_LINKER_FLAGS=-static \\
      "-DCMAKE_CXX_STANDARD_LIBRARIES=-lws2_32 -lwininet"
    cmake --build build        # -> build/libCascLib.dll
"""
import os, struct, sys
import ctypes as C

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CASCLIB = os.environ.get("CASCLIB") or os.path.join(ROOT, ".cache", "casc", "CascLib.dll")

LOCALE_ENUS = 0x2
OPEN_BY_FILEID = 3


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
        d.CascCloseFile.argtypes = [C.c_void_p]
        d.CascCloseStorage.argtypes = [C.c_void_p]
        d.GetCascError.restype = C.c_uint32
        self.d, self.h = d, C.c_void_p()
        # "*" separates folder and product; without a product CascLib takes the first one.
        if not d.CascOpenStorage(f"{client}*{product}", LOCALE_ENUS, C.byref(self.h)):
            sys.exit(f"Cannot open {product} in {client} (CascLib error {d.GetCascError()})")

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


def minimap_ids(wdt):
    """A map's WDT -> {(col, row): FileDataID of that ADT block's minimap picture}.

    The MAID chunk holds eight FileDataIDs per block, row by row; the last is the minimap."""
    pos = 0
    while pos + 8 <= len(wdt):
        tag, size = wdt[pos:pos + 4], struct.unpack_from("<I", wdt, pos + 4)[0]
        if tag == b"DIAM":  # chunk names are stored backwards
            ids = struct.unpack_from(f"<{64 * 64 * 8}I", wdt, pos + 8)
            return {(i % 64, i // 64): ids[i * 8 + 7] for i in range(64 * 64) if ids[i * 8 + 7]}
        pos += 8 + size
    return {}
