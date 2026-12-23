"""Check the app's claims against the raw map and against sources that are not
this map: the city bus operator's stops (BMTC, 2015) and a satellite picture
(Copernicus Sentinel-2, 11 February 2026).

Usage: node scripts/audit.mjs && python -I pipeline/audit.py bus.zip [out-dir]
The bus file is a public feed in the Mobility Database (BMTC, number 2013).
"""
import collections
import csv
import io
import json
import math
import os
import sys
import zipfile

import numpy as np
import pyarrow.parquet as pq
import shapely

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "research", "results")
LON0, LAT0 = 77.61, 12.965
SCENE = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/P/GQ/2026/2/S2B_43PGQ_20260211_0_L2A/"
s = math.sin(math.radians(LAT0))
MX = math.radians(1) * 6378137.0 * math.cos(math.radians(LAT0)) / math.sqrt(1 - 0.00669437999014 * s * s)
MY = math.radians(1) * 6378137.0 * (1 - 0.00669437999014) / (1 - 0.00669437999014 * s * s) ** 1.5

claims = json.load(open(os.path.join(RAW, "claims.json")))
out = {"map": claims["meta"]}


def m(ll):  # [lat, lon] -> metres
    return [((lon - LON0) * MX, (lat - LAT0) * MY) for lat, lon in ll]


def metres(geoms):
    return shapely.transform(geoms, lambda c: np.column_stack([(c[:, 0] - LON0) * MX, (c[:, 1] - LAT0) * MY]))


def turn(a, b):
    return abs((a - b + 180) % 360 - 180)


def raw_roads():
    """Every road piece of a route: is it on a raw road, and may you ride it this way?"""
    t = pq.read_table(os.path.join(RAW, "transportation_segment.parquet"), columns=["subtype", "class", "names", "access_restrictions", "geometry"]).to_pylist()
    t = [r for r in t if r["subtype"] == "road" and r["class"] not in ("footway", "steps", "pedestrian", "path", "cycleway")]
    lines = metres(shapely.from_wkb([r["geometry"] for r in t]))
    tree = shapely.STRtree(lines)
    rows = []
    for route in claims["routes"]:
        n = bad = 0
        far, names, named = [], 0, 0
        for e in route["edges"]:
            line = shapely.LineString(m(e["line"]))
            if line.length < 1:
                continue
            for q in np.linspace(0.1, 0.9, max(2, int(line.length / 10))):
                p, p2 = line.interpolate(q, normalized=True), line.interpolate(min(1, q + 1 / max(line.length, 10)), normalized=True)
                h = math.degrees(math.atan2(p2.x - p.x, p2.y - p.y))
                best = None
                for i in tree.query(p.buffer(8)):
                    L = lines[i]
                    at = L.project(p)
                    a, b = L.interpolate(max(0, at - 1)), L.interpolate(min(L.length, at + 1))
                    hr = math.degrees(math.atan2(b.x - a.x, b.y - a.y))
                    d = L.distance(p)
                    off = min(turn(h, hr), turn(h, hr + 180))
                    if off < 25 and (best is None or d < best[0]):
                        best = (d, i, "forward" if turn(h, hr) < 90 else "backward", at / L.length)
                n += 1
                if best is None:
                    far.append(99)
                    continue
                far.append(best[0])
                for r in t[best[1]]["access_restrictions"] or []:
                    w = r["when"] or {}
                    span = r["between"] or [0, 1]
                    if r["access_type"] == "denied" and w.get("heading") == best[2] and not w.get("during") and span[0] <= best[3] <= span[1] and (not w.get("mode") or {"motor_vehicle", "car", "vehicle", "motorcycle"} & set(w["mode"])):
                        bad += 1
                        break
                if e["name"]:
                    named += 1
                    nm = t[best[1]]["names"] or {}
                    every = [nm.get("primary")] + [v for _, v in (nm.get("common") or [])] + [x["value"] for x in nm.get("rules") or []]
                    names += e["name"] in every
        far = np.array(far)
        rows.append({"route": route["name"], "points": n, "largest_offset_m": round(float(far.max()), 2), "against_the_rule": bad, "same_name": round(names / max(1, named), 3)})
    return rows


def raw_things():
    """Each landmark and alarm that the app names: where does it come from?"""
    files = {"places_place": ["names", "geometry", "sources", "confidence", "operating_status"], "base_land_use": ["names", "geometry", "sources"], "buildings_building": ["names", "geometry", "sources"], "base_infrastructure": ["names", "geometry", "sources"], "base_land": ["names", "geometry", "sources"], "base_water": ["names", "geometry", "sources"]}
    want = collections.defaultdict(list)
    for r in claims["routes"]:
        for k, q in enumerate(r["turns"]):
            for x in q["sights"] + ([q["alarm"]] if q["alarm"] and not q["alarm"]["road"] else []):
                want[x["name"].removesuffix(" metro")].append((x["at"], f'{r["name"]} {k + 1}'))
    found = {}
    for f, cols in files.items():
        tab = pq.read_table(os.path.join(RAW, f + ".parquet"), columns=cols)
        names = tab.column("names").to_pylist()
        for i, nm in enumerate(names):
            if not nm:
                continue
            hit = next((v for v in [nm.get("primary")] + [v for _, v in (nm.get("common") or [])] if v in want), None)
            if not hit:
                continue
            row = tab.slice(i, 1).to_pylist()[0]
            g = metres(shapely.from_wkb([row["geometry"]]))[0]
            d = min(g.distance(shapely.Point(m([a])[0])) for a, _ in want[hit])
            if d < 60 and (hit not in found or d < found[hit]["offset_m"]):
                src = row["sources"][0]
                found[hit] = {"offset_m": round(d, 1), "from": src["dataset"], "updated": (src["update_time"] or "")[:10], "confidence": round(row["confidence"], 2) if row.get("confidence") else None, "status": row.get("operating_status")}
    return {n: found.get(n) for n in sorted(want)}


def raw_buildings():
    t = pq.read_table(os.path.join(RAW, "buildings_building.parquet"), columns=["geometry", "bbox"])
    b = t.column("bbox").combine_chunks()
    x0, x1, y0, y1 = (np.asarray(b.field(k)) for k in ("xmin", "xmax", "ymin", "ymax"))
    pts = np.array([[p for p in np.mean(q["ring"], axis=0)] for q in claims["buildings"]])
    keep = np.nonzero((x1 > pts[:, 1].min() - 0.001) & (x0 < pts[:, 1].max() + 0.001) & (y1 > pts[:, 0].min() - 0.001) & (y0 < pts[:, 0].max() + 0.001))[0]
    raw = metres(shapely.from_wkb(t.column("geometry").take(keep).to_pylist()))
    tree = shapely.STRtree(raw)
    both = []
    for q in claims["buildings"]:
        p = shapely.make_valid(shapely.Polygon(m(q["ring"])))
        same = max((raw[i].intersection(p).area / raw[i].union(p).area for i in tree.query(p) if raw[i].is_valid), default=0)
        both.append(same)
    both = np.array(both)
    return {"sample": len(both), "overlap_median": round(float(np.median(both)), 3), "overlap_over_90_percent": round(float((both > 0.9).mean()), 3), "not_found": int((both < 0.5).sum())}


def buses(path):
    """The feed has stops but only one stop time per trip, so it cannot show the
    way that a bus goes. It can still test two things: are stops next to our
    roads, and are they on the left of our one-way roads? India drives on the left."""
    z = zipfile.ZipFile(path)
    stops = [m([(float(r["stop_lat"]), float(r["stop_lon"]))])[0] for r in csv.DictReader(io.TextIOWrapper(z.open("stops.txt"), "utf-8-sig")) if r["stop_lat"]]
    roads = [shapely.LineString(m(r["line"])) for r in claims["roads"]]
    tree = shapely.STRtree(roads)
    box = shapely.union_all(roads).envelope.buffer(-200)
    near, left, right, own_left, own_right = [], 0, 0, 0, 0
    on_route = [shapely.LineString(m(r["line"])) for r in claims["routes"]]
    for p in stops:
        P = shapely.Point(p)
        if not box.contains(P):
            continue
        i = tree.nearest(P)
        L, d = roads[i], roads[i].distance(P)
        near.append(d)
        if not claims["roads"][i]["oneway"] or not 3 < d < 20:
            continue
        at = L.project(P)
        a, b = L.interpolate(max(0, at - 3)), L.interpolate(min(L.length, at + 3))
        is_left = (b.x - a.x) * (p[1] - a.y) - (b.y - a.y) * (p[0] - a.x) > 0
        left += is_left
        right += not is_left
        if any(r.distance(shapely.Point(L.interpolate(at))) < 1 for r in on_route):
            own_left += is_left
            own_right += not is_left
    near = np.array(near)
    return {"feed": "BMTC, dated 2015-10-01", "stops_in_area": len(near), "stop_to_road_m": {"median": round(float(np.median(near)), 1), "p90": round(float(np.percentile(near, 90)), 1)},
            "one_way_roads": {"stops_on_the_left": left, "stops_on_the_right": right}, "one_way_roads_on_our_five_routes": {"left": own_left, "right": own_right}}


def satellite(out_dir):
    os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    import rasterio
    from rasterio.features import rasterize
    from rasterio.warp import transform as warp
    from rasterio.windows import from_bounds
    lat = [p[0] for r in claims["main"] for p in r]
    lon = [p[1] for r in claims["main"] for p in r]
    band = {}
    for n in ("green", "red", "nir", "visual"):
        f = {"green": "B03", "red": "B04", "nir": "B08", "visual": "TCI"}[n]
        with rasterio.open(f"/vsicurl/{SCENE}{f}.tif") as d:
            xs, ys = warp("EPSG:4326", d.crs, [min(lon), max(lon), min(lon), max(lon)], [min(lat), min(lat), max(lat), max(lat)])
            w = from_bounds(min(xs), min(ys), max(xs), max(ys), d.transform).round_offsets().round_lengths()
            band[n] = d.read(window=w).astype("float32")
            tf, crs = d.window_transform(w), d.crs
    g, r, n = band["green"][0], band["red"][0], band["nir"][0]
    H, W = g.shape
    water, green = (g - n) / (g + n + 1), (n - r) / (n + r + 1)

    def utm(ring):
        x, y = warp("EPSG:4326", crs, [p[1] for p in ring], [p[0] for p in ring])
        return list(zip(x, y))

    polys = [(a["kind"], shapely.make_valid(shapely.Polygon(utm(a["ring"])))) for a in claims["areas"] if len(a["ring"]) > 3]
    mask = lambda kinds, size: rasterize([(p, 1) for k, p in polys if k in kinds and p.area > size], (H, W), transform=tf, fill=0, dtype="uint8").astype(bool)
    inv = ~tf

    def slide(lines, field, step=10, span=60):
        """Mean of `field` along the lines, after moving the lines by dx, dy metres."""
        pts = [L.interpolate(q) for L in lines for q in np.arange(5, L.length, step)]
        x, y = np.array([p.x for p in pts]), np.array([p.y for p in pts])
        grid = {}
        for dx in range(-span, span + 1, 10):
            for dy in range(-span, span + 1, 10):
                c, q = inv * (x + dx, y + dy)
                c, q = np.floor(c).astype(int), np.floor(q).astype(int)
                ok = (c >= 0) & (c < W) & (q >= 0) & (q < H)
                grid[dx, dy] = float(field[q[ok], c[ok]].mean())
        return grid, len(pts)

    def fit(grid, n, want):
        best = want(grid, key=grid.get)
        away = [v for (dx, dy), v in grid.items() if math.hypot(dx, dy) >= 40]
        return {"points": n, "best_when_moved_by_m": list(best), "value_in_place": round(grid[0, 0], 3), "value_40_m_or_more_away": round(float(np.mean(away)), 3)}

    light = band["visual"].mean(axis=0)
    gy, gx = np.gradient(green)
    edge = np.hypot(gx, gy)
    shores = [p.exterior for k, p in polys if k in (1, 2, 3) and p.geom_type == "Polygon" and p.area > 20000]
    main = [shapely.LineString(utm(l)) for l in claims["main"]]
    ours = [shapely.LineString(utm(r["line"])) for r in claims["routes"]]
    res = {"scene": "Sentinel-2B, 2026-02-11, 10 m per pixel, no cloud",
           "greenness": {"mapped_parks_and_woods": round(float(green[mask({1, 2}, 20000)].mean()), 3), "rest": round(float(green[~mask({1, 2, 3, 4}, 0)].mean()), 3)},
           "park_and_lake_outlines": {"measure": "strength of the edge in the picture, most is best", **fit(*slide(shores, edge), max)},
           "main_roads": {"measure": "brightness, asphalt is darker than roofs, least is best", **fit(*slide(main, light), min)},
           "our_five_routes": {"measure": "brightness, least is best", **fit(*slide(ours, light), min)}}
    # A picture for a person to look at.
    try:
        from PIL import Image, ImageDraw
        z = 2
        rgb = np.clip(band["visual"].transpose(1, 2, 0) * 1.15, 0, 255).astype("uint8")
        im = Image.fromarray(rgb).resize((W * z, H * z), Image.LANCZOS)
        d = ImageDraw.Draw(im, "RGBA")
        px = lambda pts: [tuple(z * v for v in inv * p) for p in pts]
        for k, p in polys:
            if p.area < 15000 or p.geom_type != "Polygon":
                continue
            d.line(px(p.exterior.coords), fill={3: (90, 200, 255, 255), 1: (170, 255, 120, 230), 2: (170, 255, 120, 230)}.get(k, (0, 0, 0, 0)), width=2)
        for name, col in (("demo, fastest", (255, 90, 80, 255)), ("demo, easy", (255, 224, 58, 255))):
            route = next(r for r in claims["routes"] if r["name"] == name)
            d.line(px(utm(route["line"])), fill=col, width=3, joint="curve")
        im.convert("RGB").save(os.path.join(out_dir, "satellite-check.jpg"), quality=82)
    except ImportError:
        pass
    return res


if __name__ == "__main__":
    out["route_roads_in_raw_map"] = raw_roads()
    out["named_things_in_raw_map"] = raw_things()
    out["buildings_in_raw_map"] = raw_buildings()
    if len(sys.argv) > 1 and os.path.exists(sys.argv[1]):
        out["bus_operator"] = buses(sys.argv[1])
    try:
        out["satellite"] = satellite(OUT)
    except Exception as e:  # needs the network and rasterio
        out["satellite"] = f"not run: {e}"
    json.dump(out, open(os.path.join(OUT, "geography.json"), "w"), indent=1, ensure_ascii=False)
    print(json.dumps(out, indent=1, ensure_ascii=False))
