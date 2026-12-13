#!/usr/bin/env python3
"""The bag's pocket icons from Pokémon Essentials → worlds/_base/ui/bag/pocket_<pocket>.png and pocket_<pocket>_off.png.

Essentials' Graphics/UI/Bag/icon_pocket.png has a pocket per column, in Essentials' order (Items, Medicine, Poké Balls,
TMs & HMs, Berries, Mail, Battle Items, Key Items): the open pocket's coloured 28×28 tile along the top, and the other
pockets' grey 20×20 icon below it. The grey icons sit on Essentials' bag background (200, 200, 200), which is made
transparent here so they sit on any window theme. Essentials draws at twice the GBA's size (every art pixel is a 2×2
block), so each icon is halved back to its pixels: 14×14 and 10×10, one art pixel per GBA pixel as the item icons are.
src/objects/menus/BagScreen.js draws them in the pocket pager.

    python3 scripts/extract_pocket_icons.py [--essentials "../other/Pokemon Essentials v21.1 2023-07-30"] [--out worlds/_base/ui/bag]
"""
import argparse
import pathlib
import sys

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
# Essentials' pockets, by column, named as the files are.
POCKETS = ['items', 'medicine', 'poke_balls', 'tms_hms', 'berries', 'mail', 'battle_items', 'key_items']
TILE = 28  # the open pocket's tile
ICON = 20  # the others' icon
GREY_BG = (200, 200, 200)


def halve(img):
    """Essentials' doubled pixel art back to one pixel per 2×2 block (refusing art that isn't doubled)."""
    w, h = img.size
    px = img.load()
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if len({px[x, y], px[x + 1, y], px[x, y + 1], px[x + 1, y + 1]}) > 1:
                sys.exit(f'not doubled pixel art at ({x}, {y}): has icon_pocket.png changed?')
    return img.resize((w // 2, h // 2), Image.NEAREST)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--essentials', type=pathlib.Path,
                    default=ROOT.parent / 'other' / 'Pokemon Essentials v21.1 2023-07-30')
    ap.add_argument('--out', type=pathlib.Path, default=ROOT / 'worlds' / '_base' / 'ui' / 'bag')
    args = ap.parse_args()

    src = args.essentials / 'Graphics' / 'UI' / 'Bag' / 'icon_pocket.png'
    if not src.is_file():
        sys.exit(f'no {src}')
    sheet = Image.open(src).convert('RGBA')
    if sheet.size != (TILE * len(POCKETS), TILE + ICON):
        sys.exit(f'{src} is {sheet.size[0]}×{sheet.size[1]}, not {TILE * len(POCKETS)}×{TILE + ICON}')

    args.out.mkdir(parents=True, exist_ok=True)
    for i, name in enumerate(POCKETS):
        halve(sheet.crop((i * TILE, 0, (i + 1) * TILE, TILE))).save(args.out / f'pocket_{name}.png')
        off = sheet.crop((i * ICON, TILE, (i + 1) * ICON, TILE + ICON))
        px = off.load()
        for y in range(ICON):
            for x in range(ICON):
                if px[x, y][:3] == GREY_BG:
                    px[x, y] = (0, 0, 0, 0)
        halve(off).save(args.out / f'pocket_{name}_off.png')
    print(f'{len(POCKETS) * 2} icons → {args.out}')


if __name__ == '__main__':
    main()
