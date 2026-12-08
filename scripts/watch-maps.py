#!/usr/bin/env python3
import json, sys, time, subprocess, hashlib
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLDS = ROOT / "worlds"
LEGACY_MAPS = ROOT / "src" / "maps"
POLL_SECS = 2

STAGES = [("", "outdoor"), ("_inside", "inside"), ("_dungeons", "dungeons")]


def world_watches():
    """One watch per master of every world with a mapbuild.json; each runs
    `worlds/_mapbuild/update_maps.py <world> <stage>`."""
    out = []
    for cfg_path in sorted(WORLDS.glob("*/master/maps/mapbuild.json")):
        world = cfg_path.parents[2].name
        name = json.loads(cfg_path.read_text())["name"]
        for suffix, stage in STAGES:
            out.append((cfg_path.parent / f"{name}{suffix}.json",
                        [str(WORLDS / "_mapbuild" / "update_maps.py"), world, stage]))
    return out


# Legacy region outside worlds/, still on its own per-stage scripts.
LEGACY_WATCHES = [
    (LEGACY_MAPS / "spriteworld" / master, [str(LEGACY_MAPS / "spriteworld" / script)])
    for master, script in [
        ("spriteworld.json",          "update_spriteworld.py"),
        ("spriteworld_inside.json",   "update_spriteworld_insides.py"),
        ("spriteworld_dungeons.json", "update_spriteworld_dungeons.py"),
    ]
]

def ts():
    return datetime.now().strftime("%H:%M:%S")

def log(msg):
    print(f"[{ts()}] [watch-maps] {msg}", flush=True)

def snap(path):
    try:
        return hashlib.md5(path.read_bytes()).hexdigest()
    except OSError:
        return None

active = []

for path, args in world_watches() + LEGACY_WATCHES:
    s = snap(path)
    if not s:
        log(f"skipping {path.name} (file not found)")
        continue
    active.append({
        "file": path,
        "args": args,
        "label": path.name,
        "prev": s,
    })
    log(f"watching {path.name}")

if not active:
    log("nothing to watch — exiting")
    sys.exit(1)

log("ready — waiting for changes")

try:
    while True:
        time.sleep(POLL_SECS)
        for entry in active:
            curr = snap(entry["file"])
            if not curr:
                continue
            if curr != entry["prev"]:
                entry["prev"] = curr
                log(f"{entry['label']} changed — running {' '.join([Path(entry['args'][0]).name, *entry['args'][1:]])}")
                result = subprocess.run(
                    ["python3", *entry["args"]],
                    cwd=str(ROOT),
                )
                if result.returncode != 0:
                    log(f"{entry['label']}: script exited with code {result.returncode}")
                else:
                    log(f"{entry['label']}: done")
except KeyboardInterrupt:
    log("stopped")
