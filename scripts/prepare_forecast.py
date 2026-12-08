"""Download one consistent MeteoSwiss ICON control run and create browser grids.

No server account or API key is required. Never publish the temporary signed URLs.
The manifest is replaced only after every requested field/hour has been validated.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import eccodes as ec
import numpy as np
from scipy.spatial import cKDTree
from prepare_point_tiles import write_point_tiles
from prepare_precipitation import write_precipitation_accumulations

API = "https://data.geo.admin.ch/api/stac/v1"
VARIABLES = ("U_10M", "V_10M", "T_2M", "TOT_PREC", "H_SNOW")
ROOT = Path(__file__).resolve().parents[1]


def request_json(url, body=None):
    request = Request(url, data=json.dumps(body).encode() if body else None,
                      headers={"Content-Type": "application/json", "User-Agent": "MeteoExperience/0.1"})
    with urlopen(request, timeout=90) as response:
        return json.load(response)


def download(url, path):
    if path.exists():
        return path
    with urlopen(url, timeout=120) as response:
        data = response.read()
        checksum = response.headers.get("x-amz-meta-sha256")
    if checksum and hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError("GRIB SHA-256 checksum mismatch")
    temporary = path.with_suffix(".part")
    temporary.write_bytes(data)
    temporary.replace(path)
    return path


def read_messages(path):
    messages = []
    with path.open("rb") as stream:
        while (handle := ec.codes_grib_new_from_file(stream)) is not None:
            try:
                ec.codes_set(handle, "stepUnits", 1)  # Normalize newer ecCodes minute-valued steps to hours.
                keys = ("shortName", "units", "uuidOfHGrid", "dataDate", "dataTime",
                        "validityDate", "validityTime", "startStep", "endStep", "stepType")
                meta = {}
                for key in keys:
                    try:
                        meta[key] = ec.codes_get(handle, key, int) if key in ("startStep", "endStep") else ec.codes_get(handle, key)
                    except ec.CodesInternalError:
                        pass
                values = ec.codes_get_values(handle)
                values[values == ec.codes_get(handle, "missingValue")] = np.nan
                messages.append((meta, values))
            finally:
                ec.codes_release(handle)
    return messages


def search(collection, reference, variable, hour):
    return request_json(f"{API}/search", {
        "collections": [collection], "forecast:reference_datetime": reference,
        "forecast:variable": variable, "forecast:perturbed": False,
        "forecast:horizon": f"P{hour // 24}DT{hour % 24:02}H00M00S"})["features"]


def iso(value):
    return value.isoformat(timespec="seconds").replace("+00:00", "Z")


def atomic_json(path, data):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    os.replace(temporary, path)


def build(model="ch1", hours=33, reference=None, output=ROOT / "public/data"):
    collection = f"ch.meteoschweiz.ogd-forecasting-icon-{model}"
    step = 3 if model == "ch1" else 6
    if reference is None:
        candidate = datetime.now(timezone.utc) - timedelta(hours=3 if model == "ch1" else 4)
        candidate = candidate.replace(hour=candidate.hour // step * step, minute=0, second=0, microsecond=0)
        for back in range(5):
            value = iso(candidate - timedelta(hours=step * back))
            if search(collection, value, "T_2M", hours):
                reference = value
                break
        if reference is None:
            raise RuntimeError("No complete recent model run found")
    run_date = datetime.fromisoformat(reference.replace("Z", "+00:00"))
    run_id = f"icon-{model}-{run_date:%Y%m%dT%H%MZ}"
    cache = ROOT / ".tmp/grib" / run_id
    cache.mkdir(parents=True, exist_ok=True)
    output = Path(output)
    run_dir = output / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    assets = request_json(f"{API}/collections/{collection}/assets")["assets"]
    horizontal = next(a for a in assets if a["id"].startswith("horizontal_constants"))
    constants_path = download(horizontal["href"], cache / "horizontal.grib2")
    constants = read_messages(constants_path)
    print("Static fields:", [(m["shortName"], m["units"], len(v)) for m, v in constants], flush=True)
    longitude = next((v for m, v in constants if m["shortName"].lower() in ("clon", "tlon", "tlong", "longitude")), None)
    latitude = next((v for m, v in constants if m["shortName"].lower() in ("clat", "tlat", "latitude")), None)
    if longitude is None or latitude is None:
        raise ValueError("Horizontal constants do not identify longitude and latitude")
    if np.nanmax(np.abs(latitude)) < math.pi:
        latitude, longitude = np.degrees(latitude), np.degrees(longitude)
    longitude = (longitude + 180) % 360 - 180
    uuid = constants[0][0]["uuidOfHGrid"]
    # Pixel extents; sample cell centres. Row zero is north. Approx 1.5 x 2.2 km.
    west, south, east, north = 5.8, 45.65, 10.6, 47.95
    width, height = 300, 144
    xs = west + (np.arange(width) + .5) * (east - west) / width
    ys = north - (np.arange(height) + .5) * (north - south) / height
    xx, yy = np.meshgrid(xs, ys)
    # Earth-centred unit vectors make nearest-neighbour distance valid in all directions.
    def xyz(lon, lat):
        lon, lat = np.radians(lon), np.radians(lat)
        return np.column_stack((np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)))
    tree = cKDTree(xyz(longitude, latitude))
    distance, indices = tree.query(xyz(xx.ravel(), yy.ravel()))
    max_distance_km = 2 if model == "ch1" else 4
    covered = distance * 6371 <= max_distance_km
    del tree, constants

    def field(variable, hour):
        path = cache / f"{variable}-{hour}.grib2"
        if not path.exists():
            features = search(collection, reference, variable, hour)
            matches = [f for f in features if f["properties"]["forecast:reference_datetime"] == reference]
            # A republished STAC item may point to the same GRIB object with a
            # different signed query. Distinct objects are still ambiguous.
            objects = {}
            for item in sorted(matches, key=lambda item: item["properties"].get("updated", "")):
                for asset in item["assets"].values():
                    href = asset["href"]
                    address = urlsplit(href)
                    objects[(address.scheme, address.netloc, address.path)] = href
            if len(objects) != 1:
                raise ValueError(f"Missing or ambiguous {variable} +{hour}h for {reference}")
            download(next(iter(objects.values())), path)
        messages = read_messages(path)
        if len(messages) != 1:
            raise ValueError(f"Expected one control field: {variable} +{hour}h")
        meta, values = messages[0]
        expected = run_date + timedelta(hours=hour)
        if (meta["uuidOfHGrid"] != uuid or len(values) != len(latitude)
                or meta["dataDate"] != int(run_date.strftime("%Y%m%d"))
                or meta["dataTime"] != int(run_date.strftime("%H%M"))
                or meta["validityDate"] != int(expected.strftime("%Y%m%d"))
                or meta["validityTime"] != int(expected.strftime("%H%M"))):
            raise ValueError(f"Grid or forecast time mismatch for {variable} +{hour}h")
        result = values[indices].copy()
        result[~covered] = np.nan
        return meta, result

    with ThreadPoolExecutor(max_workers=5) as executor:
        previous_precip = None
        frames = []
        for hour in range(hours + 1):
            fields = dict(zip(VARIABLES, executor.map(lambda v: field(v, hour), VARIABLES)))
            if hour == 0:
                print("GRIB metadata:", {v: m for v, (m, _) in fields.items()}, flush=True)
            u, v = fields["U_10M"][1], fields["V_10M"][1]
            temp = fields["T_2M"][1] - 273.15
            snow = fields["H_SNOW"][1] * 100
            for variable, allowed in (("U_10M", ("m s**-1", "m s-1")), ("V_10M", ("m s**-1", "m s-1")),
                                      ("T_2M", ("K",)), ("H_SNOW", ("m",)), ("TOT_PREC", ("kg m**-2", "kg m-2"))):
                if fields[variable][0]["units"] not in allowed:
                    raise ValueError(f"Unexpected units for {variable}: {fields[variable][0]['units']}")
            precip_meta, total = fields["TOT_PREC"]
            # Only produce one-hour precipitation if GRIB describes that exact interval,
            # or if adjacent cumulative fields both start at the run initialization.
            if hour > 0 and precip_meta["startStep"] == hour - 1:
                rain = total
            elif hour > 0 and precip_meta["startStep"] == 0 and previous_precip is not None:
                difference = total - previous_precip
                rain = np.where(difference >= -.01, np.maximum(0, difference), np.nan)
            else:
                rain = np.full(total.shape, np.nan)
            previous_precip = total if precip_meta["startStep"] == 0 else None
            def serial(values):
                return [round(float(n), 2) if np.isfinite(n) else None for n in values]
            filename = f"{hour:03}.json"
            atomic_json(run_dir / filename, {"run": reference, "hour": hour, "validTime": iso(run_date + timedelta(hours=hour)),
                        "u": serial(u), "v": serial(v), "temperature": serial(temp),
                        "precipitation": serial(rain), "snow": serial(snow)})
            frames.append({"hour": hour, "validTime": iso(run_date + timedelta(hours=hour)), "path": f"{run_id}/{filename}"})
            print(f"{run_id} +{hour:02}h: temperature {np.nanmin(temp):.1f}..{np.nanmax(temp):.1f} C; snow max {np.nanmax(snow):.0f} cm", flush=True)
    manifest = {"schemaVersion": 1, "source": "MeteoSwiss", "sourceUrl": "https://opendatadocs.meteoswiss.ch/e-forecast-data/e2-e3-numerical-weather-forecasting-model",
                "model": f"ICON-{model.upper()}-EPS", "member": "control", "run": reference, "generatedAt": iso(datetime.now(timezone.utc)),
                "collection": collection, "grid": {"west": west, "south": south, "east": east, "north": north, "width": width, "height": height,
                "rowOrder": "north-to-south", "resampling": "nearest", "maxDistanceKm": max_distance_km, "nativeGridUuid": uuid},
                "units": {"u": "m/s", "v": "m/s", "temperature": "C", "precipitation": "mm/1h", "snow": "cm"}, "frames": frames}
    manifest["pointTiles"] = write_point_tiles(manifest, output)
    manifest["precipitationAccumulations"] = write_precipitation_accumulations(manifest, output)
    atomic_json(output / f"{model}.json", manifest)
    print(f"Published local manifest: {output / f'{model}.json'}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=("ch1", "ch2"), default="ch1")
    parser.add_argument("--hours", type=int)
    parser.add_argument("--run", help="UTC ISO initialization; default finds a recent published run")
    parser.add_argument("--output", type=Path, default=ROOT / "public/data")
    args = parser.parse_args()
    horizon = args.hours if args.hours is not None else (33 if args.model == "ch1" else 120)
    if horizon < 1 or horizon > (33 if args.model == "ch1" else 120):
        parser.error("hours must be between 1 and the model horizon")
    build(args.model, horizon, args.run, args.output)
