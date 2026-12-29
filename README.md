# Bet261 Quant Pro — Terminal d'Analyse & Pronostics +EV

Plateforme quantitative complète d'analyse sportive dédiée aux cotes live de **`bet261.mg`** (Madagascar), avec site web statique PWA (**GitHub Pages**), rafraîchissement automatisé toutes les 3 heures (**GitHub Actions**) et application Android compilée (**APK Capacitor**).

## Liens rapides
- **Terminal Web (GitHub Pages) :** https://llcryzen-eng.github.io/Gaming/
- **Application Android (`.apk`) :** [`release/bet261-quant-pro.apk`](./release/bet261-quant-pro.apk)

## Architecture
- **`engine/scraper_and_quant.py`** : Extraction directe des cotes et matchs live via l'API JSON officielle de `bet261.mg` (avec fallback automatique ESPN + import JSON manuel dans l'UI), enrichissement statistique ESPN (classements, buts/points par match, forme récente), calcul des probabilités réelles et export dans `data/daily_picks.json`.
- **`engine/quant_models.py`** :
  - **Poisson bivarié + correction Dixon-Coles** (Football : 1X2, Double Chance, Over/Under, BTTS, Top 3 scores exacts).
  - **Elo / Form-Adjusted Power Rating & Modèle Binomial Sets** (Basketball, Tennis, Hockey sur glace, Football américain, Volleyball, Rugby, eSports).
  - **Power Devigging**, **+EV (Value Bet)**, **Cote Fair**, **Notation Setup (`A+`, `A`, `B+`, `B/C`)**, **Niveau de Risque (`Safe`, `Équilibré`, `Agressif`)** et **Critère de Kelly Fractionné (1/4 & 1/2)**.
- **`web/`** : Interface mobile-first Dark Mode (*Terminal Quant*), barre de KPIs, filtres instantanés, gestion de Bankroll en **Ariary (Ar / MGA)** / EUR / USD (`localStorage`), 3 **Tickets Prêts à Jouer**, **Bet Slip interactif**, **Import JSON manuel** et cache hors-ligne (**Service Worker**).
- **`.github/workflows/update_picks.yml`** : Exécution automatique toutes les 3 heures + redéploiement GitHub Pages.
- **`android/` & `release/bet261-quant-pro.apk`** : Wrapper Android Capacitor avec icône personnalisée, splash screen, permissions réseau et synchronisation automatique des pronostics en ligne.

## Exécution locale
```bash
pip install -r engine/requirements.txt
python3 engine/scraper_and_quant.py
```
