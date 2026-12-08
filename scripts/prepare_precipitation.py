"""Prepare optional map accumulations from an existing, complete hourly run."""
from __future__ import annotations

import argparse
from collections import deque
from datetime import datetime, timedelta
import json
import os
from pathlib import Path

import numpy as np

WINDOWS = (6, 24)


def write_json(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    os.replace(temporary, path)


def write_precipitation_accumulations(manifest, output):
    frames, grid = manifest["frames"], manifest["grid"]
    run = manifest["run"]
    start = datetime.fromisoformat(run)
    windows = [hours for hours in WINDOWS if hours < len(frames)]
    if not windows:
        return windows
    output = Path(output)
    folder = Path(frames[0]["path"]).parent
    if len(folder.parts) != 1 or folder.name in ("", ".."):
        raise ValueError("Invalid forecast run folder")
    for hours in windows:
        (output / folder / f"precipitation-{hours}h").mkdir(exist_ok=True)
    history = deque(maxlen=max(windows))
    for hour, entry in enumerate(frames):
        if (entry["hour"] != hour or datetime.fromisoformat(entry["validTime"]) != start + timedelta(hours=hour)
                or Path(entry["path"]) != folder / f"{hour:03}.json"):
            raise ValueError("Accumulations require consecutive hourly frames from a single forecast")
        if hour == 0:
            continue  # Initialization has no preceding hour.
        frame = json.loads((output / entry["path"]).read_text(encoding="utf-8"))
        if (frame["run"], frame["hour"], frame["validTime"]) != (run, hour, entry["validTime"]):
            raise ValueError("Mixed run in precipitation accumulation")
        values = np.asarray(frame["precipitation"], dtype="float64")
        if values.shape != (grid["width"] * grid["height"],) or np.any(values < 0) or np.any(np.isinf(values)):
            raise ValueError("Invalid hourly precipitation grid")
        history.append(values)
        for hours in windows:
            if hour < hours:
                continue
            total = np.round(np.sum(list(history)[-hours:], axis=0), 2)
            path = output / folder / f"precipitation-{hours}h" / f"{hour:03}.json"
            write_json(path, {
                "run": run, "hour": hour, "validTime": entry["validTime"], "hours": hours,
                "precipitation": np.where(np.isfinite(total), total, None).tolist(),
            })
    return windows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    manifest["precipitationAccumulations"] = write_precipitation_accumulations(manifest, args.manifest.parent)
    write_json(args.manifest, manifest)
    print(f"Precipitation accumulation grids prepared: {args.manifest}", flush=True)
