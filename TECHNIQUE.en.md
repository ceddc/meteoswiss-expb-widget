# Develop and integrate the MeteoSwiss widget

[Français](TECHNIQUE.md) · [Install in ArcGIS Enterprise](README.en.md)

Build once with Experience Builder 1.17. Widget 0.11.2 uses `projectOperator`, available in Maps SDK 4.32 and 5.0, and the host's React and Jimu components. The same ZIP was tested in both local SDKs on Web Mercator and Swiss LV95 (EPSG:2056) maps. [Experience Builder and ArcGIS Enterprise versions](https://developers.arcgis.com/experience-builder/guide/release-versions/)

## Local development

Use Node.js 22.6 or later and an Experience Builder Developer Edition 1.17.0 client. Install the client's dependencies and start it once to create `client/dist`. Run these commands from the repository root.

```sh
npm ci
export EXB_CLIENT=/path/to/ArcGISExperienceBuilder/client
npm test
```

In PowerShell, use `$env:EXB_CLIENT = 'C:\path\to\ArcGISExperienceBuilder\client'`. The `npm test` command copies the widget into `client/your-extensions/widgets/meteo-swiss/`, checks types, runs tests and produces `artifacts/meteo-swiss-widget.zip`. For shared calculations alone, run `npm run test:shared`.

Edit the [map and pop-ups](widgets/meteo-swiss/src/runtime/), [Builder settings](widgets/meteo-swiss/src/setting/) or [shared calculations and data loading](widgets/meteo-swiss/src/shared/). Use the Calcite components supplied by Experience Builder. When changing the [default configuration](widgets/meteo-swiss/config.json), keep previously saved experiences compatible.

## Host a forecast feed

To test your server, serve the [example dataset](public/example/) as it is. To generate current forecasts, install Python 3.11 or later and run these commands.

```sh
python -m pip install -r scripts/requirements.txt
npm run data:refresh
node scripts/validate-forecast.mjs public/data
```

Serve `public/data/` over HTTPS and allow CORS requests from the experience's origin. Upload the model run directories first, then replace `ch1.json` and `ch2.json`. Allow the browser to revalidate both catalogues. Dated files can be cached. Keep the previous run available for open maps. In the widget settings, enter the URL of the **folder** containing both catalogues.

GitHub Actions prepares CH1 and CH2 at 04:17 and 16:17 UTC. After validation it publishes the same batch to Pages and the `forecast-data` branch, which keeps the latest batch. To run the cycle on demand, select `publish` in [Prepare forecast data](.github/workflows/prepare-forecasts.yml). You can also run [Publish forecast data](.github/workflows/publish-forecasts.yml) within 24 hours of a manual build.

## Data format

CH1 covers up to 33 hours and CH2 up to 120 hours. Each catalogue describes the WGS84 grid and gives a file path for each UTC forecast hour. Grid arrays run west to east, starting with the northernmost row. Missing values are `null`. The widget displays times in `Europe/Zurich`. [Example catalogue](public/example/ch1.json)

| Field | Unit and meaning |
| --- | --- |
| `u`, `v` | Eastward and northward wind components at 10 m in m/s. Arrows point downwind and text reports where the wind comes from. |
| `temperature` | Air temperature at 2 m in °C. |
| `precipitation` | Precipitation over the preceding hour in mm. A 6- or 24-hour total requires every contributing hour from the same run. |
| `snow` | Modelled snow depth on the ground in cm. |

Location forecasts read the corresponding 8 × 8 cell tile from CH2 and fall back to hourly grids. Station observations come directly from SwissMetNet. [Tile format](scripts/prepare_point_tiles.py) · [Latest station measurements](https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv)
