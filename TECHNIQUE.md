# Développer et intégrer le widget MétéoSuisse

[English](TECHNIQUE.en.md) · [Installation dans ArcGIS Enterprise](README.md)

Compilez une seule fois avec Experience Builder 1.17. Le widget 0.11.3 utilise `projectOperator`, disponible dans Maps SDK 4.32 et 5.0, et les composants React et Jimu de l'hôte. Le même ZIP a été vérifié dans les deux SDK locaux, sur des cartes en Web Mercator et en LV95 (EPSG:2056). [Versions d'Experience Builder et d'ArcGIS Enterprise](https://developers.arcgis.com/experience-builder/guide/release-versions/)

## Compiler le widget

Utilisez Node.js 22.6 ou ultérieur et un client Experience Builder Developer Edition 1.17.0. Installez les dépendances du client et démarrez-le une fois pour créer `client/dist`. Exécutez ces commandes à la racine du dépôt.

```sh
npm ci
export EXB_CLIENT=/chemin/vers/ArcGISExperienceBuilder/client
npm test
```

Avec PowerShell, utilisez `$env:EXB_CLIENT = 'C:\chemin\vers\ArcGISExperienceBuilder\client'`. La commande `npm test` copie le widget dans `client/your-extensions/widgets/meteo-swiss/`, vérifie les types, lance les tests et produit `artifacts/meteo-swiss-widget.zip`. Pour tester uniquement les calculs partagés, lancez `npm run test:shared`.

Modifiez la [carte et les pop-ups](widgets/meteo-swiss/src/runtime/), les [réglages du Builder](widgets/meteo-swiss/src/setting/) ou les [calculs et le chargement des données](widgets/meteo-swiss/src/shared/). Utilisez les composants Calcite fournis par Experience Builder. Si vous changez la [configuration par défaut](widgets/meteo-swiss/config.json), préservez la compatibilité avec les expériences déjà enregistrées.

## Publier le flux

Pour tester votre serveur, servez le [jeu d'exemple](public/example/) tel quel. Pour produire des prévisions à jour, installez Python 3.11 ou ultérieur et exécutez ces commandes.

```sh
python -m pip install -r scripts/requirements.txt
npm run data:refresh
node scripts/validate-forecast.mjs public/data
```

Servez `public/data/` en HTTPS et autorisez les requêtes CORS depuis l'origine de l'expérience. Transférez d'abord les dossiers de calcul, puis remplacez `ch1.json` et `ch2.json`. Le navigateur doit pouvoir revalider les catalogues. Les fichiers datés peuvent être mis en cache. Gardez le calcul précédent pour les cartes déjà ouvertes. Dans les réglages du widget, indiquez l'URL du **dossier** contenant les deux catalogues.

GitHub Actions prépare CH1 et CH2 à 04 h 17 et 16 h 17 UTC. Après validation, le workflow publie le même lot sur Pages et dans la branche `forecast-data`, qui conserve le dernier lot. Pour lancer le cycle à la demande, cochez `publish` dans [Prepare forecast data](.github/workflows/prepare-forecasts.yml). Vous pouvez aussi lancer [Publish forecast data](.github/workflows/publish-forecasts.yml) dans les 24 h suivant une préparation manuelle.

## Format des données

CH1 couvre jusqu'à 33 h et CH2 jusqu'à 120 h. Chaque catalogue décrit la grille WGS84 et donne le chemin de chaque échéance UTC. Les tableaux se lisent d'ouest en est, depuis la ligne la plus au nord. Une valeur manquante vaut `null`. Le widget affiche les heures en `Europe/Zurich`. [Exemple de catalogue](public/example/ch1.json)

| Champ | Unité et sens |
| --- | --- |
| `u`, `v` | Vent à 10 m, composantes vers l'est et le nord en m/s. La flèche suit le déplacement et le texte donne la provenance. |
| `temperature` | Température de l'air à 2 m en °C. |
| `precipitation` | Précipitations sur l'heure écoulée en mm. Un cumul sur 6 ou 24 h exige toutes les heures du même calcul. |
| `snow` | Hauteur de neige au sol modélisée en cm. |

La prévision au point lit dans CH2 la tuile de 8 × 8 cellules correspondante, avec repli sur les grilles horaires. Les observations proviennent directement de SwissMetNet. [Format des tuiles](scripts/prepare_point_tiles.py) · [Dernières mesures des stations](https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv)
