"""Build site/map.json: simplified Maharashtra district outlines (lon/lat), keyed by e-RaktKosh code.

Boundaries: india-maps-data by udit-001 (Census 2011 districts, with Palghar), pinned to one commit.
Mumbai City and Mumbai Suburban share one outline in that file, so both codes point to it.

    python tools/build_map.py
"""
import json
import math
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
URL = "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@2884453/geojson/states/maharashtra.geojson"
TOL = 0.006  # degrees (~600 m): plenty for a phone-sized map


def dp(pts, tol):
    """Douglas-Peucker simplification of an open polyline."""
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    L = math.hypot(dx, dy) or 1e-12
    best, idx = 0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / L
        if d > best:
            best, idx = d, i
    if best <= tol:
        return [pts[0], pts[-1]]
    return dp(pts[: idx + 1], tol)[:-1] + dp(pts[idx:], tol)


def ring(r, tol=TOL):
    # A closed ring starts and ends on the same point, so split it at the vertex farthest from the start.
    far = max(range(len(r)), key=lambda i: math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]))
    s = dp(r[: far + 1], tol)[:-1] + dp(r[far:], tol)
    return [[round(x, 3), round(y, 3)] for x, y in s] if len(s) >= 4 else None


def main(src=None):
    raw = Path(src).read_text() if src else urllib.request.urlopen(URL, timeout=120).read().decode()
    g = json.loads(raw)
    districts = json.loads((ROOT / "site/districts.json").read_text(encoding="utf-8"))
    by_geo = {}
    for d in districts:
        by_geo.setdefault(d["geo"], []).append(d["code"])
    shapes = []
    for f in g["features"]:
        name = f["properties"]["district"]
        codes = by_geo.get(name)
        if not codes:
            sys.exit(f"no district for outline {name}")
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = [ring(p[0]) for p in polys]
        rings = [r for r in rings if r]
        if not rings:  # a small district (Mumbai): keep more detail
            rings = [r for r in (ring(p[0], TOL / 6) for p in polys) if r]
        # label point: centroid of the largest ring
        big = max(rings, key=len)
        a = cx = cy = 0
        for (x0, y0), (x1, y1) in zip(big, big[1:] + big[:1]):
            c = x0 * y1 - x1 * y0
            a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
        shapes.append({"codes": codes, "rings": rings, "c": [round(cx / (3 * a), 3), round(cy / (3 * a), 3)]})
    missing = {d["code"] for d in districts} - {c for s in shapes for c in s["codes"]}
    if missing:
        sys.exit(f"districts without outline: {missing}")
    out = {"source": "india-maps-data (github.com/udit-001/india-maps-data), Census 2011 boundaries", "shapes": shapes}
    (ROOT / "site/map.json").write_text(json.dumps(out, separators=(",", ":")))
    print(len(shapes), "outlines,", sum(len(r) for s in shapes for r in s["rings"]), "points")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
