"""Builds Herdr98_retro's two fonts on this Mac from their original fonts (Latin: mods/herdr-desk/fonts/, Korean: fonts-src/):

  Herdr98 Sans (Regular, Bold)  the panels and menus: Pixelated MS Sans Serif + Galmuri11's Hangul
  Herdr98 VGA                   the terminals:        PxPlus IBM VGA 8x16 + NeoDunggeunmo's Hangul

The Latin font is kept as it is; every character it lacks comes from the Korean font, scaled so one pixel of
each is the same size (Galmuri11: 100 units a pixel, Pixelated MS Sans Serif: 2048/11; NeoDunggeunmo: 64,
PxPlus: 100). Herdr98 Sans keeps the 2,350 Hangul syllables of KS X 1001 and no Hanja; the rest of Hangul
comes from the system's font. This keeps it small, since Herdr holds every font file in memory twice.

The originals are under licenses that cannot be met by one merged file shipped together (CC BY-SA and the SIL
OFL), so the repository holds only the originals and each Mac builds its own copy with this script. A Latin
original the repository does not have is taken from the person's own Herdr: its win98 mod brings the same three
(<Herdr's home>/mods/win98/fonts), and so does a copy of this layout that was installed with them.

  uv run --with fonttools python tools/build-fonts.py            # into ~/.config/herdr-app/fonts
  uv run --with fonttools python tools/build-fonts.py --out DIR  # somewhere else

Restart Herdr afterwards: fonts load when it starts.
"""
import argparse, logging, os, sys
try:
    from fontTools.ttLib import TTFont
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    from fontTools import subset
except ImportError:  # said in main(), after the originals are checked
    TTFont = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.environ.get("HERDR_APP_HOME") or os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "herdr-app")
LATIN = os.path.join(ROOT, "mods", "herdr-desk", "fonts")
LATIN_ELSEWHERE = [os.path.join(HOME, "mods", "herdr-desk", "fonts"), os.path.join(HOME, "mods", "win98", "fonts")]
KOREAN = os.path.join(ROOT, "fonts-src")

# (output file, family, style, Latin original, Korean original, scale, keep only KS X 1001 Hangul)
FONTS = [
    ("Herdr98Sans-Regular.ttf", "Herdr98 Sans", "Regular", "PixelatedMSSansSerif-Regular.ttf", "Galmuri11.ttf", 2048 / 1100, True),
    ("Herdr98Sans-Bold.ttf", "Herdr98 Sans", "Bold", "PixelatedMSSansSerif-Bold.ttf", "Galmuri11-Bold.ttf", 2048 / 1100, True),
    ("Herdr98VGA-Regular.ttf", "Herdr98 VGA", "Regular", "PxPlus_IBM_VGA_8x16.ttf", "neodgm.ttf", 1600 / 1024, False),
]


def latin(name):
    """Where a Latin original is: here, else in the person's Herdr; the repository's path when it is nowhere."""
    for folder in [LATIN, *LATIN_ELSEWHERE]:
        if os.path.isfile(os.path.join(folder, name)):
            return os.path.join(folder, name)
    return os.path.join(LATIN, name)


def ks_hangul():
    out = set()
    for hi in range(0xB0, 0xC9):
        for lo in range(0xA1, 0xFF):
            try:
                out.add(ord(bytes([hi, lo]).decode("euc_kr")))
            except UnicodeDecodeError:
                pass
    return out


def merge(out, family, style, latin_file, korean_file, scale, ks_only):
    base, kor = TTFont(latin(latin_file)), TTFont(os.path.join(KOREAN, korean_file))
    bcmap, kcmap = base.getBestCmap(), kor.getBestCmap()
    kglyphs, glyf, hmtx = kor.getGlyphSet(), base["glyf"], base["hmtx"]
    order, added = list(base.getGlyphOrder()), {}
    for cp, kname in sorted(kcmap.items()):
        if cp in bcmap:
            continue
        name = added.get(kname)
        if name is None:
            name = f"k{len(added):05d}"
            rec, pen = DecomposingRecordingPen(kglyphs), TTGlyphPen(None)
            kglyphs[kname].draw(rec)
            rec.replay(TransformPen(pen, (scale, 0, 0, scale, 0, 0)))
            g = pen.glyph()
            glyf[name] = g
            g.recalcBounds(glyf)
            hmtx[name] = (round(kor["hmtx"][kname][0] * scale), getattr(g, "xMin", 0))
            order.append(name)
            added[kname] = name
        for table in base["cmap"].tables:
            if table.isUnicode() and (table.format == 12 or cp <= 0xFFFF):
                table.cmap[cp] = name
    if not any(t.format == 12 for t in base["cmap"].tables) and max(kcmap) > 0xFFFF:
        from fontTools.ttLib.tables._c_m_a_p import cmap_format_12_or_13
        t = cmap_format_12_or_13(12); t.platformID, t.platEncID, t.language = 3, 10, 0
        t.cmap = dict(base.getBestCmap()); base["cmap"].tables.append(t)
    base.setGlyphOrder(order)
    base["post"].formatType = 3.0
    os2 = base["OS/2"]
    os2.ulCodePageRange1 |= 1 << 19            # Korean (Wansung)
    os2.ulUnicodeRange1 |= 1 << 28              # Hangul Jamo
    os2.ulUnicodeRange2 |= 1 << (56 - 32)       # Hangul syllables
    name = base["name"]
    full = f"{family} {style}"
    for nid, value in [(1, family), (2, style), (3, f"{full} 1.0"), (4, full), (5, "Version 1.0"),
                       (6, full.replace(" ", "")), (16, family), (17, style)]:
        name.setName(value, nid, 3, 1, 0x409)
        name.setName(value, nid, 1, 0, 0)
    if ks_only:
        ks = ks_hangul()
        keep = [c for c in base.getBestCmap()
                if not (0x3400 <= c <= 0x9FFF or 0xF900 <= c <= 0xFAFF) and (not 0xAC00 <= c <= 0xD7A3 or c in ks)]
        o = subset.Options()
        o.layout_features = ["*"]; o.name_IDs = ["*"]; o.name_languages = ["*"]; o.notdef_outline = True
        o.hinting = True; o.legacy_cmap = True; o.symbol_cmap = True; o.glyph_names = False; o.name_legacy = True
        s = subset.Subsetter(o); s.populate(unicodes=keep); s.subset(base)
    base.save(out)
    return len(base.getBestCmap())


def missing_originals():
    """The original fonts FONTS names that are not there, as paths from the repository's root, each once."""
    out = []
    for _out, _family, _style, latin_file, korean_file, _scale, _ks in FONTS:
        for path in (latin(latin_file), os.path.join(KOREAN, korean_file)):
            if not os.path.isfile(path) and os.path.relpath(path, ROOT) not in out:
                out.append(os.path.relpath(path, ROOT))
    return out


def main():
    logging.getLogger("fontTools.subset").setLevel(logging.ERROR)  # "FFTM NOT subset": a FontForge timestamp, dropped
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--out", default=os.path.join(HOME, "fonts"))
    a = p.parse_args()
    # Checked before anything is written: a half-built set of fonts is worse than none.
    missing = missing_originals()
    if missing:
        print(f"build-fonts: {len(missing)} original font{'' if len(missing) == 1 else 's'} missing, nothing was built:", file=sys.stderr)
        for path in missing:
            print(f"  {path}", file=sys.stderr)
        print("Put each file at the path shown, then run this again. Herdr's own win98 mod brings the Latin ones: they are "
              f"looked for in {LATIN_ELSEWHERE[-1]} too. The README's font section says where each font comes from.", file=sys.stderr)
        return 1
    if TTFont is None:
        print("build-fonts: fontTools is not installed. Run it through uv, which fetches it:\n"
              "  uv run --with fonttools python tools/build-fonts.py", file=sys.stderr)
        return 1
    os.makedirs(a.out, exist_ok=True)
    taken = sorted({os.path.dirname(latin(f[3])) for f in FONTS} - {LATIN})
    if taken:
        print(f"Latin originals from {', '.join(taken)}")
    for out, family, style, latin_file, korean_file, scale, ks in FONTS:
        n = merge(os.path.join(a.out, out), family, style, latin_file, korean_file, scale, ks)
        print(f"{out}: {n} characters -> {os.path.join(a.out, out)}")
    print("Restart Herdr to load them.")


if __name__ == "__main__":
    sys.exit(main())
