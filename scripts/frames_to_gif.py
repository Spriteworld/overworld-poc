"""Assemble captured PNG frames into a looping GIF.

    python3 scripts/frames_to_gif.py <frames_dir> <out.gif> <x,y,w,h> [width] [max_fps]

<frames_dir> holds f0000.png, f0001.png, ... and times.json (the capture time
of each frame in ms, written by fx-gifs.mjs). Each frame is cropped to the
game canvas, scaled to `width` (default 640) and shown for as long as it
really lasted, so the GIF plays at game speed however fast the capture was.
Frames closer together than 1/max_fps (default 12) are dropped; the frame
kept before them simply lasts longer.

Size matters most for the water clips, where the shader changes almost every
pixel in every frame. Nearest-neighbour scaling keeps pixel art flat, which
compresses far better than smoothed edges. One shared octree palette avoids
colour flicker between frames. Unlike median cut, octree doesn't spend all its
colours on the water's blues, so the reds and whites stay true.
"""
import json
import os
import sys

from PIL import Image

MAX_COLORS = 128
SAMPLE_FRAMES = 6   # frames merged to build the shared palette


def main():
    frames_dir, out, crop = sys.argv[1], sys.argv[2], sys.argv[3]
    width = int(sys.argv[4]) if len(sys.argv) > 4 else 640
    max_fps = float(sys.argv[5]) if len(sys.argv) > 5 else 12
    x, y, w, h = (int(round(float(v))) for v in crop.split(','))

    times = json.load(open(os.path.join(frames_dir, 'times.json')))
    names = sorted(f for f in os.listdir(frames_dir) if f.endswith('.png'))[:len(times)]
    if not names:
        sys.exit(f'no frames in {frames_dir}')

    # Frame-rate cap: keep a frame only once 1/max_fps has passed since the last.
    min_gap = 1000 / max_fps
    kept = [0]
    for i in range(1, len(names)):
        if times[i] - times[kept[-1]] >= min_gap:
            kept.append(i)
    names = [names[i] for i in kept]
    times = [times[i] for i in kept]

    height = round(h * width / w)
    frames = [
        Image.open(os.path.join(frames_dir, n)).convert('RGB')
        .crop((x, y, x + w, y + h)).resize((width, height), Image.NEAREST)
        for n in names
    ]

    # One palette for every frame, built from frames spread over the clip.
    step = max(1, len(frames) // SAMPLE_FRAMES)
    samples = frames[::step][:SAMPLE_FRAMES]
    sheet = Image.new('RGB', (width, height * len(samples)))
    for i, f in enumerate(samples):
        sheet.paste(f, (0, i * height))
    palette = sheet.quantize(MAX_COLORS, method=Image.Quantize.FASTOCTREE)
    paletted = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]

    # Each frame lasts until the next one was captured; the last gets the median.
    gaps = [b - a for a, b in zip(times, times[1:])]
    median = sorted(gaps)[len(gaps) // 2] if gaps else 100
    durations = [max(20, g) for g in gaps] + [median]

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    paletted[0].save(out, save_all=True, append_images=paletted[1:],
                     duration=durations, loop=0, optimize=True, disposal=1)
    print(f'{out}: {len(frames)} frames, {sum(durations) / 1000:.1f}s, '
          f'{os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    main()
