# 🩸 BloodLink

**Find blood in Maharashtra, fast.** Live blood stock for every blood bank in all 36 districts, by blood group and component. In English, मराठी and हिंदी.

**Live site:** https://rugved3012.github.io/Bloodlink/

> Project 05/60 in the Nikita & Rugved series, built by **Nikita Kaner & Rugved Korhale**. [All our projects](https://nikita-rugved.vercel.app)

## What it does

| | |
|---|---|
| **Find blood** | Pick a blood group, then red cells, plasma or platelets, then your district or "use my location". You see the blood banks that have it, nearest first. Each one shows units, when the bank last updated, a call button and a map link. |
| **Shortage map** | All 36 districts coloured red (critical), orange (low), yellow (moderate), green (sufficient) or grey (no recent data). Tap a district to see units for every group. |
| **Rare groups** | O−, AB−, A− and B− totals for the state, and how many districts have none. |
| **Data check** | How many banks keep their stock up to date, district by district, and which banks have gone quiet. |
| **Emergency request** | Builds a clear request message (group, units, hospital, urgency, contact) to share on WhatsApp. Nothing is stored or sent by BloodLink. |
| **Ask** | A rule-based assistant that answers questions like "B+ near Nashik", "which districts have an O− shortage" or "how do I become a donor" in all three languages. It needs no paid AI API. |

## How it works

```
e-RaktKosh (MoHFW)  ──every 3 h──▶  collector/  ──▶  site/data/latest.json  ──▶  static site on GitHub Pages
                                         └──────▶  data/history/*.csv.gz, data/district_snapshots.csv
```

- `collector/erakt.py` reads e-RaktKosh's public "Blood Availability" tables for Maharashtra, one component at a time, with pauses between requests.
- `collector/collect.py` merges the components into **red cells** (whole blood, PRBC, SAGM PRBC), **plasma** (FFP) and **platelets** (platelet concentrate, SDP, RDP). It matches each bank to a district and writes the files above. A GitHub Action runs it every 3 hours.
- `site/` is plain HTML, CSS and JavaScript with no build step and no framework, so it stays light on slow rural connections. `site/core.js` holds the logic: shortage levels, nearest banks, the audit and question parsing.
- The history files keep collecting so a shortage forecast can be trained once there are enough weeks of data.

### Shortage rules

Only stock updated in the last 7 days counts.
- **One group:** 0 units is critical, 1–9 is low, 10–29 is moderate, and 30+ is sufficient.
- **All groups:** the level depends on how many of the 8 groups are at zero. 0 is sufficient, 1–2 is moderate, 3–4 is low, and 5+ is critical.

## Data files

The collected data is free to reuse under the MIT licence.

| File | One row per | Columns |
|---|---|---|
| `site/data/latest.json` | – | The latest snapshot the site reads: every blood bank with its district, last update time and stock. |
| `data/history/YYYY-MM-DD.csv.gz` | bank × category, for every snapshot that day | `snapshot`, `bank_id`, `district`, `category`, `bank_updated`, then units for each group from `A+` to `AB-` |
| `data/district_snapshots.csv` | district × category × group, for every snapshot | `snapshot`, `district`, `category`, `group`, `units`, `banks_reporting_72h`, `banks_with_stock` |

- `district` is the district `code` in `site/districts.json`, which also has the English, Marathi and Hindi names.
- `category` is `rbc` (red cells), `plasma` or `platelets`.
- In `district_snapshots.csv`, `units` and `banks_with_stock` only count banks that updated in the last 72 hours, and `banks_reporting_72h` is how many banks that is.

## Run it yourself

```bash
pip install -r requirements.txt
python -m collector.collect              # take a snapshot
python -m http.server -d site 8000       # open http://localhost:8000
python -m pytest -q tests && node --test tests/core.test.mjs
```

## Limits

- **Stock comes from the banks themselves.** Each blood bank updates its own numbers on e-RaktKosh. Some update live, some daily, and some stopped months ago. The "data check" tab shows which. **Always call before you go.**
- **"Whole blood" alone is almost always 0.** Banks split donations into components, so BloodLink combines whole blood and packed red cells as "red cells".
- **Distances are approximate.** They are measured between district centres because the portal publishes no bank coordinates.
- **The portal lists some banks without a name or phone.** They are shown as "name not listed".
- BloodLink is not affiliated with the Government of India.

## Roadmap

- [ ] **Shortage forecast:** 1, 3 and 7 days ahead per district and group, with confidence intervals and festival or seasonal effects. This needs a few weeks of collected history first.
- [ ] **Donor registry and alerts:** verified donors notified for nearby requests, with appreciation points. This needs a backend, consent and compliance with the DPDP Act 2023, so it is not rushed.
- [ ] More states (the collector already takes a state code).

## Credits

- Blood stock: [e-RaktKosh](https://eraktkosh.mohfw.gov.in/), Ministry of Health & Family Welfare, Government of India.
- District outlines: [india-maps-data](https://github.com/udit-001/india-maps-data) (Census 2011 boundaries, plus Palghar), simplified by `tools/build_map.py`.

MIT © 2026 Rugved Korhale & Nikita Kaner
