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
| Draft Odds | Each prospect's chance of being drafted, a verdict, and their stats against past picks. Includes a check against the 2026 draft. |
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
| 2027 prospects | Real players eligible for the 2027 draft with at least a 10% modelled chance of being picked, from 2026 box scores. No tracking data or tool grades. |
| Draft chances and stat bars | Fitted to the 2025 and 2026 drafts. See [Draft odds](#draft-odds). |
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

## Draft odds

`data_pipeline/processors/draft_model.py` learns who gets picked from MLB's own draft lists, which include players who were passed over, joined to NCAA Division I box scores.

- **Chance:** a ridge logistic regression on the season before the draft: stats, conference, playing time, position, height, age, class, summer leagues and earlier draft listings.
- **Verdict:** 50% or better is likely, 20% to 50% is on the bubble, and below that is probably not. College players under 10% are left off the board.
- **Draft bar:** the line three in four drafted players beat, by position group and for Power 4 or other conferences.
- **Check:** each past draft is predicted by a model that never saw it. For 2026, 130 of 221 players marked likely were picked, and 109 of 2,791 marked probably not.
- **High school:** there is no free stats feed, so players are judged on scouting rank. See below.
- **Not covered:** junior college, D2, D3 and NAIA players, and college players who barely played the year before. College seniors are left out until spring box scores show who came back.

The free box scores have batting and pitching numbers from 2024 on, so only two drafts can be learned from. In June the pipeline switches to draft-year stats on its own.

```bash
python -m data_pipeline.export_to_app --only prospects
```

### High school players

`data_pipeline/fetchers/prep_lists.py` reads public rankings and event rosters from `data_pipeline/drop_in/high_school/`, typed up as two CSVs (columns are in that file's docstring). They are merged by name with the showcase players in MLB's Stats API.

- **Ranked players:** the chance comes from how often players near that rank on the same writer's fall list were picked in the 2025 and 2026 drafts. It needs the list for at least two past drafts.
- **Everyone else:** they get the drafted rate of past showcase players the list left out (12 of 307). Most of those played in a Canadian showcase, so it may be low for players picked for bigger events.
- **Check:** predicting each draft from the other, 48 of 70 marked likely were picked, 29 of 90 on the bubble and 15 of 319 marked probably not.
- **Without the CSVs:** only players from MLB's High School All-American Game are kept, at that group's rate (39 of 79).

Published tool grades and showcase stats are shown with credit and never feed a score. Do not add sources whose terms forbid copying: Perfect Game's and Prep Baseball Report's sites do.

High school names go to `src/data/generated/draft_prospects_hs.json`. Git ignores that file and the CSVs, because most of the players are minors. A production build does include them.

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
