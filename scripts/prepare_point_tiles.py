"""Optional compact all-hour tiles for exact browser point forecasts.

Reads the already validated hourly JSON once; a disk-backed int32 cube keeps
memory bounded. Tiles finish before the caller publishes its manifest.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import tempfile
import numpy as np

FIELDS = ("u", "v", "temperature", "precipitation", "snow")
MISSING = -2147483648


def write_point_tiles(manifest, output, size=8):
    output = Path(output)
    grid, frames = manifest["grid"], manifest["frames"]
    width, height = grid["width"], grid["height"]
    run_dir = output / Path(frames[0]["path"]).parent
    folder = run_dir / "points"
    folder.mkdir(parents=True, exist_ok=True)
    scratch = tempfile.NamedTemporaryFile(prefix="meteo-points-", suffix=".bin", dir=run_dir, delete=False)
    scratch_path = Path(scratch.name)
    scratch.close()
    cube = None
    try:
        cube = np.memmap(scratch_path, mode="w+", dtype="int32", shape=(len(frames), len(FIELDS), height, width))
        for i, entry in enumerate(frames):
            frame = json.loads((output / entry["path"]).read_text(encoding="utf-8"))
            if frame["run"] != manifest["run"] or frame["hour"] != entry["hour"] or frame["validTime"] != entry["validTime"]:
                raise ValueError("Mixed run in point tiles")
            for j, field in enumerate(FIELDS):
                values = np.asarray(frame[field], dtype="float64").reshape(height, width)
                scaled = np.rint(values * 100)
                finite = np.isfinite(values)
                if np.any(finite & ((scaled <= MISSING) | (scaled > 2147483647))):
                    raise ValueError("Value outside compact tile range")
                cube[i, j] = np.where(finite, scaled, MISSING).astype("int32")
        times = [{"hour": f["hour"], "validTime": f["validTime"]} for f in frames]
        for y in range(0, height, size):
            for x in range(0, width, size):
                w, h = min(size, width-x), min(size, height-y)
                tile = {"schemaVersion": 1, "scale": 100, "run": manifest["run"], "grid": grid,
                        "x": x, "y": y, "width": w, "height": h, "frames": times}
                for j, field in enumerate(FIELDS):
                    tile[field] = cube[:, j, y:y+h, x:x+w].transpose(1, 2, 0).ravel().tolist()
                path = folder / f"{x//size}-{y//size}.json"
                temporary = path.with_suffix(".tmp")
                temporary.write_text(json.dumps(tile, separators=(",", ":"), allow_nan=False), encoding="utf-8")
                os.replace(temporary, path)
        return {"size": size, "path": f"{Path(frames[0]['path']).parent.as_posix()}/points"}
    finally:
        if cube is not None:
            cube.flush()
            cube._mmap.close()
        scratch_path.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    manifest["pointTiles"] = write_point_tiles(manifest, args.manifest.parent)
    temporary = args.manifest.with_suffix(".tmp")
    temporary.write_text(json.dumps(manifest, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    os.replace(temporary, args.manifest)
    print(f"Point tiles published: {args.manifest}", flush=True)
