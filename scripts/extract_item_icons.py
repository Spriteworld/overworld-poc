#!/usr/bin/env python3
"""Item icons from the pokefirered decomp → worlds/_base/items/icons/<item id>.png.

Each FRLG item's 24×24 icon (graphics/items/icons, indexed) is drawn in its own palette
(graphics/items/icon_palettes, JASC .pal) as src/data/item_icon_table.h pairs them, with colour 0
transparent. FRLG's empty slots (ITEM_034 …, the unused berries) are left out. The file is named by the item's id (ITEM_FULL_RESTORE → full_restore.png, as data's
ITEM_IDS), so TMs and HMs come out per number (tm01.png, hm01.png) in their type's colours.
`question_mark.png` (ITEM_NONE's icon) is the bag's stand-in for an item without one.

    python3 scripts/extract_item_icons.py [--decomp ../data/decomps/pokefirered] [--out worlds/_base/items/icons]
"""
import argparse
import pathlib
import re
import sys

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
# FRLG constant (lower case, ITEM_ dropped) → the project's item id, where they differ.
RENAMES = {'paralyze_heal': 'parlyz_heal', 'none': 'question_mark'}


def incbin_paths(decomp):
    """`gItemIcon_X` / `gItemIconPalette_X` → the file the symbol is built from, as a source .png / .pal."""
    src = (decomp / 'src/data/graphics/items.h').read_text()
    paths = {}
    for sym, path in re.findall(r'const u32 (gItemIcon\w+)\[\]\s*=\s*INCBIN_U32\("([^"]+)"\);', src):
        path = re.sub(r'\.4bpp(\.lz)?$', '.png', path)
        path = re.sub(r'\.gbapal(\.lz)?$', '.pal', path)
        paths[sym] = decomp / path
    return paths


def read_pal(path):
    lines = path.read_text().split()
    assert lines[0] == 'JASC-PAL', path
    n = int(lines[2])
    nums = [int(v) for v in lines[3:3 + n * 3]]
    return [tuple(nums[i:i + 3]) for i in range(0, len(nums), 3)]


def icon(png, pal):
    """The icon in its palette, still indexed (16 colours), with colour 0 transparent."""
    im = Image.open(png)
    assert im.mode == 'P', png
    out = im.copy()
    out.putpalette([c for rgb in read_pal(pal) for c in rgb])
    out.info['transparency'] = 0
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--decomp', type=pathlib.Path, default=HERE / '../../data/decomps/pokefirered')
    ap.add_argument('--out', type=pathlib.Path, default=HERE / '../worlds/_base/items/icons')
    args = ap.parse_args()
    decomp = args.decomp.resolve()
    table = (decomp / 'src/data/item_icon_table.h').read_text()
    paths = incbin_paths(decomp)
    args.out.mkdir(parents=True, exist_ok=True)
    written = 0
    for const, pic, pal in re.findall(r'\[ITEM_(\w+)\]\s*=\s*\{(\w+),\s*(\w+)\}', table):
        name = const.lower()
        if re.fullmatch(r'[0-9a-f]{3}', name) or name.startswith('unused_'):
            continue  # FRLG's empty item slots (ITEM_034 …)
        name = RENAMES.get(name, name)
        icon(paths[pic], paths[pal]).save(args.out / f'{name}.png', optimize=True, transparency=0)
        written += 1
    print(f'{written} icons → {args.out}')


if __name__ == '__main__':
    sys.exit(main())
