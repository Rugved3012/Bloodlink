"""Take one snapshot of blood stock for every blood bank in Maharashtra.

Writes:
  site/data/latest.json          what the website shows (one record per blood bank)
  data/history/YYYY-MM-DD.csv.gz one row per bank x category per snapshot (for forecasting later)
  data/district_snapshots.csv    one row per district x category x group per snapshot

    python -m collector.collect
"""
import csv
import gzip
import hashlib
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from collector.erakt import COMPONENTS, GROUPS, IST, Client, parse_bank, parse_phones, parse_time, parse_units

ROOT = Path(__file__).resolve().parents[1]
STATE = "27"  # Maharashtra
DISTRICTS = json.loads((ROOT / "site/districts.json").read_text(encoding="utf-8"))


def district_code(raw):
    """Map the district written in a bank's address to an e-RaktKosh district code."""
    r = raw.lower().strip()
    for d in DISTRICTS:
        if r == d["portal"].lower():
            return d["code"]
    for d in DISTRICTS:  # e.g. 'Nanded (Blood Bank)'
        if r.startswith(d["portal"].lower()):
            return d["code"]
    for d in DISTRICTS:
        if r in d["aliases"]:
            return d["code"]
    return None


def bank_id(name, address):
    return hashlib.sha1(f"{name}|{address}".lower().encode()).hexdigest()[:10]


def snapshot(client=None, now=None):
    now = now or datetime.now(IST)
    client = client or Client()
    banks = {}
    unmatched = set()
    for cat, comps in COMPONENTS.items():
        for comp in comps:
            for row in client.stock(STATE, comp):
                if len(row) < 5:
                    continue
                info = parse_bank(row[1])
                code = district_code(info["district_raw"])
                if code is None:
                    unmatched.add(info["district_raw"])
                    continue
                bid = bank_id(info["name"], info["address"])
                b = banks.setdefault(bid, {
                    "id": bid, "name": info["name"], "address": info["address"], "district": code,
                    "type": (row[2] or "").strip().replace("null", "Unknown") or "Unknown",
                    "phones": parse_phones(info["phone"]), "email": info["email"],
                    "stock": {c: {} for c in COMPONENTS}, "updated": None, "live": False,
                })
                t, live = parse_time(row[4], now)
                b["live"] = b["live"] or live
                if b["updated"] is None or t > datetime.fromisoformat(b["updated"]):
                    b["updated"] = t.isoformat(timespec="minutes")
                for g, n in parse_units(row[3]).items():
                    b["stock"][cat][g] = b["stock"][cat].get(g, 0) + n
    if unmatched:
        print("unmatched districts:", sorted(unmatched), file=sys.stderr)
    return {
        "snapshot": now.isoformat(timespec="minutes"),
        "state": "Maharashtra",
        "source": "e-RaktKosh, Ministry of Health & Family Welfare (eraktkosh.mohfw.gov.in)",
        "categories": {c: list(v.values()) for c, v in COMPONENTS.items()},
        "banks": sorted(banks.values(), key=lambda b: (b["district"], b["name"])),
    }


def write(snap):
    (ROOT / "site/data").mkdir(parents=True, exist_ok=True)
    (ROOT / "site/data/latest.json").write_text(json.dumps(snap, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    t = snap["snapshot"]
    day = t[:10]
    hist = ROOT / f"data/history/{day}.csv.gz"
    hist.parent.mkdir(parents=True, exist_ok=True)
    old = gzip.open(hist, "rt", encoding="utf-8").read() if hist.exists() else ""
    buf = io.StringIO()
    w = csv.writer(buf)
    if not old:
        w.writerow(["snapshot", "bank_id", "district", "category", "bank_updated", *GROUPS])
    for b in snap["banks"]:
        for cat, st in b["stock"].items():
            w.writerow([t, b["id"], b["district"], cat, b["updated"], *[st.get(g, 0) for g in GROUPS]])
    with gzip.open(hist, "wt", encoding="utf-8") as f:
        f.write(old + buf.getvalue())

    agg = ROOT / "data/district_snapshots.csv"
    new = not agg.exists()
    with open(agg, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["snapshot", "district", "category", "group", "units", "banks_reporting_72h", "banks_with_stock"])
        snap_t = datetime.fromisoformat(t)
        for d in DISTRICTS:
            bs = [b for b in snap["banks"] if b["district"] == d["code"]]
            fresh = [b for b in bs if (snap_t - datetime.fromisoformat(b["updated"])).total_seconds() <= 72 * 3600]
            for cat in snap["categories"]:
                for g in GROUPS:
                    units = sum(b["stock"][cat].get(g, 0) for b in fresh)
                    with_stock = sum(1 for b in fresh if b["stock"][cat].get(g, 0) > 0)
                    w.writerow([t, d["code"], cat, g, units, len(fresh), with_stock])


if __name__ == "__main__":
    s = snapshot()
    n = len(s["banks"])
    print(f"{s['snapshot']}: {n} blood banks across {len({b['district'] for b in s['banks']})} districts")
    if n < 100:  # the portal answered but something is clearly wrong; fail loudly instead of publishing it
        sys.exit("too few banks in snapshot; nothing written")
    write(s)
