"""Stage a forecast build for Pages, including the preceding runs for open maps."""

import argparse
import json
import re
import shutil
import tarfile
import tempfile
from datetime import datetime
from pathlib import Path


RUN = r"icon-ch[12]-[0-9]{8}T[0-9]{4}Z"
SUBDIR = r"points|precipitation-(?:6|24)h"
GRID = r"[0-9]{3}|points/[0-9]+-[0-9]+|precipitation-(?:6|24)h/[0-9]{3}"


def unpack_forecasts(archive, destination):
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            name = member.name.removeprefix("./")
            if member.isdir() and (name in ("", ".") or re.fullmatch(rf"{RUN}(?:/(?:{SUBDIR}))?", name)):
                continue
            if not member.isfile() or not re.fullmatch(rf"(?:ch[12]|{RUN}/(?:{GRID}))\.json", name):
                raise ValueError(f"Unexpected file in forecast build: {member.name}")
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as source, target.open("xb") as output:
                shutil.copyfileobj(source, output)


def run_date(directory, model):
    catalogue = json.loads((directory / f"{model}.json").read_text(encoding="utf-8"))
    return datetime.fromisoformat(catalogue["run"])


def stage(build, site, previous=None):
    site.mkdir()
    unpack_forecasts(build, site)
    shutil.copyfile(build, site / "meteoswiss-forecasts.tar.gz")
    if previous:
        with tempfile.TemporaryDirectory(dir=site.parent) as temp:
            old = Path(temp)
            unpack_forecasts(previous, old)
            for model in ("ch1", "ch2"):
                before, after = run_date(old, model), run_date(site, model)
                if before > after:
                    raise ValueError(f"{model}: the published forecast is newer than this build")
                if before < after:
                    folder = f"icon-{model}-{before:%Y%m%dT%H%MZ}"
                    shutil.move(old / folder, site / folder)
    shutil.copyfile(Path(__file__).resolve().parents[1] / "docs/forecast-index.html", site / "index.html")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path)
    parser.add_argument("site", type=Path)
    parser.add_argument("previous", type=Path, nargs="?")
    args = parser.parse_args()
    stage(args.build, args.site, args.previous)
