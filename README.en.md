# MeteoSwiss Weather for ArcGIS Experience Builder

[Français](README.md)

Explore wind, precipitation, temperature and snow depth on a 2D map of Switzerland. Click a SwissMetNet station for its latest observations, or select a point to see its 48-hour forecast.

![Wind over Switzerland and the 48-hour forecast for Zürich/Kloten](docs/widget-preview.en.jpg)

[Station observations](docs/station-observations.en.jpg) · [Widget settings](docs/widget-settings.en.png) · [Layer colours](docs/layer-colours.en.png)

The same **0.11.2** ZIP was tested locally in Experience Builder Developer Edition **1.17** and **1.20**, the versions used by **ArcGIS Enterprise 11.5 and 12.1**. The widget follows the experience language and supports German, French, Italian, Romansh and English, with French as the fallback.

## Install in Enterprise

1. [Download widget 0.11.2 (.zip)](https://github.com/ceddc/meteoswiss-expb-widget/releases/download/v0.11.2/meteo-swiss-widget.zip) for Enterprise 11.5 or 12.1.
2. Extract the ZIP and copy the `meteo-swiss/` folder to an HTTPS web server. Allow anonymous reads, serve JSON as `application/json` and enable CORS for your portal.
3. As a portal administrator, register the hosted `meteo-swiss/manifest.json` as an **Experience Builder widget** and share the item with your app authors.
4. Add the widget to an experience and select its **2D Map**. New widgets use the [GitHub Pages forecast feed](https://ceddc.github.io/meteoswiss-expb-widget/) by default. To use your own feed, enter the HTTPS folder containing `ch1.json` and `ch2.json` in the widget settings.

The map clips weather to Switzerland by default. For a movable desktop panel, place the widget in a **Widget Controller** with **Single** and **Floating** selected. [Esri installation guide](https://doc.arcgis.com/en/experience-builder/11.5/configure-widgets/add-custom-widgets.htm)

To modify the widget, see the [build instructions](TECHNIQUE.en.md#local-development).

## Data and license

The [Python script](scripts/prepare_forecast.py) downloads ICON-CH1 and CH2 forecasts, resamples them onto the map grid and writes hourly JSON files and location tiles. GitHub Actions publishes the validated data twice a day to Pages and the [forecast-data branch](https://github.com/ceddc/meteoswiss-expb-widget/tree/forecast-data). To host your own feed, run `npm run data:refresh` and serve `public/data/`. [Prepare and host the feed](TECHNIQUE.en.md#host-a-forecast-feed)

The [7 December 2026 example](public/example/) contains both published catalogues and all their grids and tiles. Start with [ch1.json](public/example/ch1.json) or [ch2.json](public/example/ch2.json).

Weather data © MeteoSwiss, CC BY 4.0. [Data downloads](https://opendatadocs.meteoswiss.ch/general/download) · [MeteoSwiss terms](https://opendatadocs.meteoswiss.ch/general/terms-of-use)

Swiss boundary © swisstopo, simplified to 60 m from the January 2026 edition of swissBOUNDARIES3D. [Boundary dataset](https://www.swisstopo.admin.ch/en/landscape-model-swissboundaries3d)

Original code © 2026 Cédric Despierre Corporon, licensed under [MIT](LICENSE). [Data and colour table credits](NOTICE)
