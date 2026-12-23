# DiamondOS

An MLB amateur draft board and scouting lab, with a free-data Python pipeline behind it. It covers high school, JUCO and NCAA players for the 2027 to 2029 drafts.

## Run the app

Needs Node 22.18 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # model tests
npm run build      # type check and production build in dist/
```

| View | What it does |
| --- | --- |
| Big Board | Rank and filter by level, position, archetype, risk and price. Switch between the analytics, area scout, crosschecker, own-grade and consensus rankings. |
| Prospect drawer | Tools, archetype fit, raw and translated stats side by side, comps with 90th/50th/10th percentile outcomes, scout splits and workload. |
| Scouting Lab | Position weights, saved presets, and every translation constant on a slider. |
| War Room | 30 clubs, their needs, and a bonus pool optimizer that pairs underslot and overslot picks. |
| Compare | Two to four players. |

Settings, grades, notes and picks are saved in the browser's local storage only.

## What is real and what is not

| Data | Status |
| --- | --- |
| Demo board, 59 players | **Fictional.** Players are invented so that no real, often underage, person gets made-up grades or medical notes. The colleges are real. |
| Real NCAA D1, 240 players | Real 2026 box scores. No tracking data or tool grades. Ages are estimated from class year. |
| Club needs, minor league baselines, draft history | Real data from MLB's Stats API. |
| MLB tracking baselines and pro twins | Real 2026 pitches from a SportsDataverse mirror. Baseball Savant refuses the pipeline's requests, so sprint speed, bat speed and pop time keep built-in estimates. |
| Historical comp tool grades | Editorial estimates. |
| Slot values | 2026 values standing in for 2027, which are not published. |
| Draft order | Baseball America's projection of 21 December 2026. Compensation and competitive balance picks are left out. |
| Farm ranks | MLB Pipeline, August 2026. |
| Translation multipliers and FV weights | Starting estimates, not fitted to outcomes. Change them in the Scouting Lab or in `src/data/modelConfig.json`. |

## Run the pipeline

Needs Python 3.11 or newer. No API keys or paid sources.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r data_pipeline/requirements.txt
python -m data_pipeline.export_to_app                # everything
python -m data_pipeline.export_to_app --only ncaa    # one step
python -m data_pipeline.export_to_app --offline      # cached data only
python -m pytest data_pipeline
```

Responses are cached in `data_pipeline/cache/` and requests are rate limited. If a source is down, its step is reported as skipped and the last good file stays. The app shows each step's status under **How this score works > Data sources**.

## Import high school and showcase spreadsheets

1. Put clean CSVs that match `data_pipeline/templates/amateur_prospects_template.csv` in `data_pipeline/drop_in/`.
2. For any other layout, use the interactive column mapper, which writes a clean copy there:

   ```bash
   python -m data_pipeline.importers.amateur_csv_loader map my_event.csv --set level=SHOWCASE --set draft_year=2027
   ```
3. Run `python -m data_pipeline.export_to_app --only amateur`, then pick **My imports** in the app.

Imported files and `src/data/generated/amateur_prospects.json` are ignored by git because they can name minors. A production build does include them, so don't host a build publicly after importing.

## How the two halves stay in step

The app and the pipeline read the same `src/data/modelConfig.json` and baselines. `tests/fixtures/translation_parity.json` holds results from the TypeScript engine, and the Python tests check that they match. After changing the model, refresh it with `UPDATE_FIXTURES=1 npm test`.
