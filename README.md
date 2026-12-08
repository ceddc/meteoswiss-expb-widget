# MétéoSuisse pour ArcGIS Experience Builder

[English](README.en.md)

Explorez le vent, les précipitations, la température et la hauteur de neige sur une carte 2D de la Suisse. Cliquez sur une station SwissMetNet pour lire ses dernières mesures, ou choisissez un point sur la carte pour consulter ses prévisions sur 48 h.

![Carte du vent en Suisse et prévisions sur 48 h pour Zurich/Kloten](docs/widget-preview.jpg)

Le même ZIP **0.11.3** a été testé dans les SDK locaux Experience Builder **1.17** et **1.20**, correspondant à **ArcGIS Enterprise 11.5 et 12.1**. Le widget suit la langue de l'expérience et prend en charge le français, l'allemand, l'italien, le romanche et l'anglais, avec le français comme langue de secours.

## Installer dans ArcGIS Enterprise

1. [Téléchargez le widget 0.11.3 (.zip)](https://github.com/ceddc/meteoswiss-expb-widget/releases/download/v0.11.3/meteo-swiss-widget.zip) pour Enterprise 11.5 ou 12.1.
2. Décompressez l'archive et copiez le dossier `meteo-swiss/` sur un serveur HTTPS. Autorisez la lecture anonyme et les requêtes CORS du portail. Servez les fichiers JSON avec le type `application/json`.
3. En tant qu'administrateur du portail, enregistrez l'URL de `meteo-swiss/manifest.json` comme **Widget Experience Builder**. Partagez l'élément avec les auteurs d'applications.
4. Ajoutez le widget à l'expérience et sélectionnez sa **carte 2D**. Le widget utilise par défaut les [prévisions sur GitHub Pages](https://ceddc.github.io/meteoswiss-expb-widget/). Pour utiliser votre propre flux, indiquez l'URL HTTPS du dossier contenant `ch1.json` et `ch2.json`.

Par défaut, la carte limite l'affichage météo au territoire suisse. Pour que le visiteur puisse déplacer le panneau sur ordinateur, placez le widget dans un **Contrôleur de widgets** en mode **Unique** et **Flottant**. [Guide d'installation Esri](https://doc.arcgis.com/fr/experience-builder/11.5/configure-widgets/add-custom-widgets.htm)

Pour modifier le widget, consultez le [guide de compilation](TECHNIQUE.md#compiler-le-widget).

## Données et licence

Le [script Python](scripts/prepare_forecast.py) télécharge les prévisions ICON-CH1 et CH2, les rééchantillonne sur la grille de la carte et génère les fichiers JSON horaires et les tuiles de prévision au point. GitHub Actions publie les données validées deux fois par jour sur Pages et dans la [branche forecast-data](https://github.com/ceddc/meteoswiss-expb-widget/tree/forecast-data). Pour héberger votre propre flux, lancez `npm run data:refresh` et servez le contenu de `public/data/`. [Préparer et héberger le flux](TECHNIQUE.md#publier-le-flux)

L'[exemple du 7 décembre 2026](public/example/) contient les deux catalogues publiés et toutes leurs grilles et tuiles. Consultez [ch1.json](public/example/ch1.json) ou [ch2.json](public/example/ch2.json).

Données météo © MétéoSuisse, CC BY 4.0. [Télécharger les données](https://opendatadocs.meteoswiss.ch/general/download) · [Conditions d'utilisation](https://opendatadocs.meteoswiss.ch/general/terms-of-use)

Frontière suisse © swisstopo, issue de swissBOUNDARIES3D (janvier 2026) et simplifiée à 60 m. [Données de référence](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swissboundaries3d)

Code original © 2026 Cédric Despierre Corporon, sous [licence MIT](LICENSE). [Crédits des données et des palettes](NOTICE)
