"""Build the practice area that the browser loads: public/area.bin.gz

It holds the real street graph for central Bengaluru plus the things a rider
sees: building footprints, parks, water, trees, metro viaducts, signals,
crossings and named landmarks. Every shape comes from open map data.

What the map does not know is never filled in silently. Unknown building
heights are stored as unknown (0) and the app draws them as unfinished.

Usage: python pipeline/build_area.py [west south east north]
"""
import collections
import math
import os
import re
import sys

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely
import shapely.ops
from shapely.strtree import STRtree

from build_graph import (
    CLASS_ID, F_BRIDGE, F_LINK, F_ONEWAY, RAW, build, clean_name, graph_parts, morton, project, write_pack,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AREA = (77.560, 12.935, 77.655, 12.990)
MARGIN = 0.006  # degrees of extra streets around the drawn area

# Typical half width of the road surface in metres, by class: (one-way, two-way).
# Bengaluru road widths are rarely mapped, so these are assumptions. They are
# then cut down wherever real buildings stand closer than that.
HALF = {
    "motorway": (5.0, 7.5), "trunk": (4.8, 7.2), "primary": (4.4, 6.6), "secondary": (3.9, 5.6),
    "tertiary": (3.4, 4.4), "unclassified": (2.8, 3.4), "residential": (2.6, 3.0),
    "living_street": (2.2, 2.6), "service": (1.9, 2.3), "unknown": (2.2, 2.6),
}
DECK = 6.2       # assumed height of a flyover deck, metres
METRO_DECK = 9.5  # assumed height of a metro viaduct deck, metres
GRADE = 0.055    # assumed steepest ramp


def table(name, box, columns=None):
    t = pq.read_table(os.path.join(RAW, name + ".parquet"), columns=columns)
    b = t["bbox"]
    w, s, e, n = box
    return t.filter(pc.and_(
        pc.and_(pc.less(pc.struct_field(b, "xmin"), e), pc.greater(pc.struct_field(b, "xmax"), w)),
        pc.and_(pc.less(pc.struct_field(b, "ymin"), n), pc.greater(pc.struct_field(b, "ymax"), s)),
    )).to_pylist()


def metres(geom):
    return shapely.transform(geom, lambda c: np.column_stack(project(c[:, 0], c[:, 1])))


def primary(x):
    return clean_name((x["names"] or {}).get("primary") or "") if x.get("names") else ""


def english(x):
    """Prefer an English name when the main name is in another script."""
    n = primary(x)
    if n and not re.search(r"[A-Za-z]", n):
        for lang, v in (x["names"].get("common") or []):
            if lang == "en":
                return clean_name(v)
    return n


def polygons(g):
    if g.geom_type == "Polygon":
        return [g]
    if g.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [p for p in g.geoms if p.geom_type == "Polygon"]
    return []


def ring_parts(name, rings, unit=5):
    """Store closed rings as counts and points. unit=5 means 0.2 m steps."""
    counts = np.array([len(r) for r in rings], dtype=np.uint16)
    pts = np.round(np.vstack(rings) * unit).astype(np.int32) if rings else np.zeros((0, 2), np.int32)
    return [(name + "N", counts, 0), (name + "XY", pts.ravel(), 2)]


# ---------------------------------------------------------------- buildings

def load_buildings(box):
    rows = []
    for x in table("buildings_building", box, ["names", "height", "num_floors", "class", "subtype", "geometry", "bbox", "sources", "is_underground"]):
        if x["is_underground"]:
            continue
        src = {"OpenStreetMap": 0, "Google Open Buildings": 1}.get(x["sources"][0]["dataset"], 2)
        for p in polygons(metres(shapely.from_wkb(x["geometry"]))):
            q = p.simplify(0.35, preserve_topology=True)
            if q.is_empty or q.area < 6:
                continue
            ring = np.array(shapely.geometry.polygon.orient(q, 1.0).exterior.coords)[:-1]  # anticlockwise
            if len(ring) < 3 or len(ring) > 400:
                continue
            # height code: 0 unknown; 1-127 mapped number of floors; 128+ mapped height in metres
            code = 0
            if x["height"] and x["height"] > 2.5:
                code = 128 + min(127, round(x["height"]))
            elif x["num_floors"]:
                code = min(127, int(x["num_floors"]))
            rows.append(dict(ring=ring, poly=q, code=code, src=src, name=english(x), cls=x["class"] or x["subtype"] or ""))
    rows.sort(key=lambda r: morton(*(r["ring"][0] / 4)))
    return rows


# ------------------------------------------------------------- road surface

def road_widths(edges, buildings):
    """Half width per edge: typical for the class, cut to the real gap."""
    tree = STRtree([b["poly"] for b in buildings])
    polys = [b["poly"] for b in buildings]
    out, trimmed = [], 0
    names = list(HALF)
    for ed in edges:
        one = bool(ed["flags"] & F_ONEWAY)
        half = HALF[names[ed["cls"]]][0 if one else 1]
        if ed["flags"] & F_LINK:
            half = min(half, 3.4)
        if ed["width"]:
            half = min(max(ed["width"] / 2, 1.5), 9)
        if not ed["flags"] & F_BRIDGE:
            line = shapely.LineString(ed["geom"])
            n = max(1, int(line.length // 12))
            pts = shapely.line_interpolate_point(line, (np.arange(n) + 0.5) / n, normalized=True)
            gap = []
            for p in np.atleast_1d(pts):
                near = tree.query(p.buffer(half + 1))
                gap.append(min((polys[i].distance(p) for i in near), default=99))
            room = float(np.quantile(gap, 0.35)) - 0.4  # a few overhanging footprints do not count
            if room < half:
                half = max(1.4, room)
                trimmed += 1
        out.append(half)
    print(f"road widths: {trimmed} of {len(edges)} streets cut to the real gap between buildings")
    return out


# --------------------------------------------------------- flyover profiles

def deck_heights(edges, n_nodes):
    """Height of every node. Ramps rise at 5.5% to an assumed 6.2 m deck.

    Only bridges longer than 60 m count as flyovers. Short bridges over storm
    drains stay flat. A ramp starts at the last junction before the bridge.
    """
    at = collections.defaultdict(list)
    for i, ed in enumerate(edges):
        at[ed["u"]].append(i)
        at[ed["v"]].append(i)
    # Join bridge edges that touch, and keep the long ones.
    group, long_bridge = {}, set()
    for i, ed in enumerate(edges):
        if not ed["flags"] & F_BRIDGE or i in group:
            continue
        todo, members = [i], []
        group[i] = i
        while todo:
            k = todo.pop()
            members.append(k)
            for n in (edges[k]["u"], edges[k]["v"]):
                for j in at[n]:
                    if j not in group and edges[j]["flags"] & F_BRIDGE:
                        group[j] = i
                        todo.append(j)
        if sum(edges[k]["len"] for k in members) >= 60:
            long_bridge.update(members)
    raised = {n for i in long_bridge for n in (edges[i]["u"], edges[i]["v"])}
    # Grow each ramp back along the approach until the next real junction.
    ramp = set(long_bridge)
    frontier = [(n, 0.0) for n in raised]
    seen = set(raised)
    while frontier:
        n, run = frontier.pop()
        flat = [i for i in at[n] if i not in ramp]
        if len(flat) != 1 or run > 150:
            continue  # a junction with side roads is on the ground
        i = flat[0]
        ramp.add(i)
        m = edges[i]["v"] if edges[i]["u"] == n else edges[i]["u"]
        if m not in seen:
            seen.add(m)
            frontier.append((m, run + edges[i]["len"]))
    ground = {n for n in range(n_nodes) if at[n] and any(i not in ramp for i in at[n])}
    # Distance to the ground along ramps gives the height.
    import heapq
    dist = {n: 0.0 for n in ground}
    heap = [(0.0, n) for n in ground if any(i in ramp for i in at[n])]
    heapq.heapify(heap)
    while heap:
        d, n = heapq.heappop(heap)
        if d > dist.get(n, 1e9):
            continue
        for i in at[n]:
            if i not in ramp:
                continue
            m = edges[i]["v"] if edges[i]["u"] == n else edges[i]["u"]
            nd = d + edges[i]["len"]
            if nd < dist.get(m, 1e9):
                dist[m] = nd
                heapq.heappush(heap, (nd, m))
    return ramp, dist


def lift(edges, n_nodes):
    """Give every point on a ramp or flyover its height above the ground."""
    ramp, dist = deck_heights(edges, n_nodes)
    top = 0
    for i in ramp:
        ed = edges[i]
        line = shapely.LineString(ed["geom"])
        s = {shapely.line_locate_point(line, shapely.Point(p)) for p in ed["geom"]} | set(np.arange(0, line.length, 12.0)) | {line.length}
        s = np.array(sorted(s))
        s = s[np.concatenate([[True], np.diff(s) > 0.3])]
        s[-1] = line.length
        ed["geom"] = np.array([line.interpolate(q).coords[0] for q in s])
        du, dv = dist.get(ed["u"], 1e9), dist.get(ed["v"], 1e9)
        d = np.minimum(du + s, dv + line.length - s)
        h = np.minimum(DECK, GRADE * d)
        ed["z"] = np.round(h * 20).astype(np.uint8)  # 5 cm steps
        top = max(top, h.max())
    print(f"flyovers and ramps: {len(ramp)} street pieces, highest {top:.1f} m (assumed)")


# ---------------------------------------------------------------- landmarks

# How well a kind of place works as a landmark: it is large or distinct, and it
# is likely to still be there next year. Shops change; stations and parks stay.
PLACE_WEIGHT = {
    "hospital": 0.8, "shopping_mall": 0.85, "movie_theater": 0.8, "hindu_place_of_worship": 0.8,
    "christian_place_of_worship": 0.85, "muslim_place_of_worship": 0.85, "college_university": 0.7,
    "high_school": 0.65, "elementary_school": 0.55, "hotel": 0.6, "gas_station": 0.75, "police_station": 0.75,
    "historic_site": 0.8, "museum": 0.85, "library": 0.7, "stadium_arena": 0.95, "cultural_center": 0.7,
    "post_office": 0.7, "fire_station": 0.8, "government_office": 0.55, "bank_or_credit_union": 0.35,
    "restaurant": 0.35, "fast_food_restaurant": 0.45, "cafe": 0.3, "bar": 0.3, "brewery": 0.45,
    "electronics_store": 0.35, "fashion_and_apparel_store": 0.3, "art_gallery": 0.6, "music_venue": 0.6,
}
USE_WEIGHT = {
    "park": 0.95, "garden": 0.7, "stadium": 1.0, "cemetery": 0.8, "grave_yard": 0.7, "hospital": 0.85,
    "school": 0.75, "college": 0.8, "university": 0.8, "religious": 0.85, "recreation_ground": 0.8,
    "playground": 0.6, "military": 0.6, "retail": 0.4, "commercial": 0.4, "industrial": 0.4,
    "golf_course": 0.8, "plaza": 0.8, "pitch": 0.5, "clinic": 0.55, "education": 0.7,
}
KIND = {  # friendlier words for the app
    "hindu_place_of_worship": "temple", "christian_place_of_worship": "church", "muslim_place_of_worship": "mosque",
    "college_university": "college", "high_school": "school", "elementary_school": "school", "gas_station": "petrol pump",
    "shopping_mall": "mall", "movie_theater": "cinema", "bank_or_credit_union": "bank", "stadium_arena": "stadium",
    "fast_food_restaurant": "restaurant", "electronics_store": "shop", "fashion_and_apparel_store": "shop",
    "religious": "place of worship", "recreation_ground": "ground", "grave_yard": "cemetery", "government_office": "office",
    "historic_site": "landmark", "education": "college", "retail": "shop", "commercial": "building", "clinic": "clinic",
}


def landmarks(box, buildings, uses):
    """Named, visible things, each with an honest source."""
    rows = []  # x, y, name, kind, weight, source, radius

    def add(x, y, name, kind, weight, source, radius=0.0):
        name = re.sub(r"\s*\|.*$", "", name).strip(" -,")
        if not name or len(name) > 48 or re.search(r"\bu/c\b|under construction|private limited", name, re.I):
            return
        if not re.search(r"[A-Za-z]", name):
            return
        rows.append([x, y, name, KIND.get(kind, kind.replace("_", " ")), weight, source, radius])

    for u in uses:
        if u["name"] and u["kind"] in USE_WEIGHT:
            p = u["poly"].representative_point()
            size = min(1.0, math.sqrt(u["poly"].area) / 150)
            add(p.x, p.y, u["name"], u["kind"], USE_WEIGHT[u["kind"]] * (0.75 + 0.25 * size), "OSM", math.sqrt(u["poly"].area / math.pi))
    for b in buildings:
        if b["name"]:
            p = b["poly"].representative_point()
            big = min(1.0, math.sqrt(b["poly"].area) / 40)
            kind = b["cls"] if b["cls"] not in ("", "yes") else "building"
            w = {"religious": 0.85, "temple": 0.85, "church": 0.9, "mosque": 0.9, "hospital": 0.8, "train_station": 0.95, "stadium": 1.0, "cathedral": 1.0, "hotel": 0.65, "government": 0.6, "school": 0.65, "college": 0.7}.get(kind, 0.34)
            if 8 <= b["code"] < 128 or b["code"] >= 128 + 25:
                w = max(w, 0.7)  # a tower is easy to see
            add(p.x, p.y, b["name"], kind, w * (0.7 + 0.3 * big), "OSM", math.sqrt(b["poly"].area / math.pi))
    for x in table("base_infrastructure", box):
        name = english(x)
        if not name:
            continue
        g = metres(shapely.from_wkb(x["geometry"]))
        p = g.centroid
        if x["class"] == "subway_station":
            add(p.x, p.y, name + (" metro" if "metro" not in name.lower() else ""), "metro station", 1.0, "OSM")
        elif x["class"] == "gate":
            add(p.x, p.y, name, "gate", 0.9, "OSM")
        elif x["class"] == "traffic_signals":
            add(p.x, p.y, name, "signal", 0.9, "OSM")
        elif x["class"] in ("bus_stop", "bus_station"):
            add(p.x, p.y, name, "bus stop" if x["class"] == "bus_stop" else "bus station", 0.3 if x["class"] == "bus_stop" else 0.9, "OSM")
        elif x["class"] in ("artwork", "fountain", "water_tower"):
            add(p.x, p.y, name, x["class"], 0.7, "OSM")
    licences = collections.Counter()
    for x in table("places_place", box, ["names", "confidence", "geometry", "basic_category", "sources", "operating_status", "bbox"]):
        w = PLACE_WEIGHT.get(x["basic_category"])
        if not w or x["confidence"] < 0.9 or (x["operating_status"] or "open") != "open":
            continue
        p = metres(shapely.from_wkb(x["geometry"]))
        src = x["sources"][0]
        licences[(src["dataset"], src["license"])] += 1
        add(p.x, p.y, english(x), x["basic_category"], w * (0.6 + 0.4 * x["confidence"]) * 0.92, src["dataset"])
    print("place sources:", dict(licences))
    # Same thing listed twice: keep the better one.
    rows.sort(key=lambda r: -r[4])
    kept, grid = [], collections.defaultdict(list)
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().replace("metro station", "metro"))
    for r in rows:
        k = (int(r[0] // 150), int(r[1] // 150))
        n = norm(r[2])
        dup = False
        for i in range(k[0] - 1, k[0] + 2):
            for j in range(k[1] - 1, k[1] + 2):
                for q in grid[(i, j)]:
                    m = norm(q[2])
                    if math.hypot(q[0] - r[0], q[1] - r[1]) < 150 and (m == n or (len(m) > 6 and m in n) or (len(n) > 6 and n in m)):
                        dup = True
        if not dup:
            kept.append(r)
            grid[k].append(r)
    kept.sort(key=lambda r: morton(r[0] / 4, r[1] / 4))
    return kept


def main():
    box = tuple(map(float, sys.argv[1:5])) if len(sys.argv) >= 5 else AREA
    G = build((box[0] - MARGIN, box[1] - MARGIN, box[2] + MARGIN, box[3] + MARGIN))
    edges = G["edges"]
    buildings = load_buildings(box)
    known = sum(b["code"] > 0 for b in buildings)
    print(f"buildings {len(buildings)}, height or floors mapped for {known} ({100*known/len(buildings):.1f}%)")

    half = road_widths(edges, buildings)
    lift(edges, len(G["nxy"]))

    uses = []
    for name, ok in (("base_land_use", None), ("base_land", {"wood", "forest", "scrub"}), ("base_water", None)):
        for x in table(name, box):
            if ok and x["class"] not in ok or x["subtype"] in ("physical", "land") or x["class"] in ("construction", "sea", "species_management_area"):
                continue
            for p in polygons(metres(shapely.from_wkb(x["geometry"]))):
                q = p.simplify(0.8, preserve_topology=True)
                if q.area > 40:
                    uses.append(dict(poly=q, kind=x["class"], sub=x["subtype"], name=english(x)))

    # Ground areas worth drawing: 1 green, 2 trees, 3 water, 4 open ground.
    GREEN = {"park", "garden", "grass", "golf_course", "cemetery", "grave_yard", "village_green", "orchard", "plant_nursery", "green", "flowerbed"}
    OPEN = {"pitch", "playground", "recreation_ground", "track", "stadium", "plaza"}
    WET = {"water", "lake", "pond", "reservoir", "river", "canal", "drain"}
    areas = []
    for u in uses:
        code = 3 if u["kind"] in WET else 2 if u["kind"] in ("wood", "forest", "scrub") else 1 if u["kind"] in GREEN else 4 if u["kind"] in OPEN else 0
        if code:
            ring = np.array(shapely.geometry.polygon.orient(u["poly"], 1.0).exterior.coords)[:-1]
            if 3 <= len(ring) < 3000:
                areas.append((code, u["poly"].area, ring))
    areas.sort(key=lambda a: (-a[1]))

    # Points: 1 tree, 2 signal, 3 crossing, 4 bus stop, 5 viaduct pillar, 6 street lamp.
    pts = collections.defaultdict(list)
    for x in table("base_land", box):
        g = metres(shapely.from_wkb(x["geometry"]))
        if x["class"] == "tree" and g.geom_type == "Point":
            pts["tree"].append((g.x, g.y))
        elif x["class"] == "tree_row" and g.geom_type == "LineString":
            pts["tree"] += [g.interpolate(d).coords[0] for d in np.arange(0, g.length, 8)]
    for x in table("base_infrastructure", box):
        k = {"traffic_signals": "signal", "crossing": "crossing", "bus_stop": "bus", "bridge_support": "pillar", "street_lamp": "lamp"}.get(x["class"])
        if k:
            c = metres(shapely.from_wkb(x["geometry"])).centroid
            pts[k].append((c.x, c.y))
    point_parts = []
    for k in ("tree", "signal", "crossing", "bus", "pillar", "lamp"):
        a = np.round(np.array(sorted(pts[k], key=lambda p: morton(p[0] / 4, p[1] / 4))) * 5).astype(np.int32)
        point_parts.append((k + "XY", a.ravel(), 2))
        print(f"  {k}: {len(a)}", end="")
    print()

    # Rail: metro on viaducts, and railways on the ground.
    metro, rail = [], []
    for x in table("transportation_segment", box, ["subtype", "class", "rail_flags", "geometry", "bbox"]):
        if x["subtype"] != "rail" or x["class"] not in ("subway", "standard_gauge", "broad_gauge", "light_rail"):
            continue
        line = metres(shapely.from_wkb(x["geometry"]))
        clip = shapely.box(*project(box[0], box[1]), *project(box[2], box[3]))
        spans = [(r["values"], r["between"] or [0, 1]) for r in x["rail_flags"] or []]
        if x["class"] == "subway":
            for v, (a, b) in spans:
                if "is_bridge" in v:
                    part = shapely.ops.substring(line, a, b, normalized=True).intersection(clip).simplify(0.4)
                    metro += [np.array(g.coords) for g in getattr(part, "geoms", [part]) if g.geom_type == "LineString" and g.length > 20]
        elif not any("is_under_construction" in v for v, _ in spans):
            part = line.intersection(clip).simplify(0.6)
            rail += [np.array(g.coords) for g in getattr(part, "geoms", [part]) if g.geom_type == "LineString" and g.length > 20]

    # Neighbourhood names for the map.
    hoods = []
    for x in table("divisions_division", box, ["names", "subtype", "geometry", "bbox"]):
        if x["subtype"] in ("macrohood", "neighborhood", "microhood") and re.search(r"[A-Za-z]", english(x) or ""):
            p = metres(shapely.from_wkb(x["geometry"]))
            hoods.append([round(p.x), round(p.y), english(x), {"macrohood": 0, "microhood": 1, "neighborhood": 2}[x["subtype"]]])
    hoods.sort(key=lambda h: h[3])

    marks = landmarks(box, buildings, uses)
    print("landmarks:", len(marks), collections.Counter(m[5] for m in marks).most_common(), "neighbourhood names:", len(hoods))
    kinds = sorted({m[3] for m in marks})
    sources = sorted({m[5] for m in marks})

    meta, parts = graph_parts(G)
    for name in ("edgeWidth", "edgeLen"):
        parts = [p for p in parts if p[0] != name]
    parts += [
        ("edgeLenCm", np.array([round(e["len"] * 100) for e in edges], dtype=np.uint32), 0),
        ("edgeHalf", np.array([round(h * 20) for h in half], dtype=np.uint8), 0),
        *ring_parts("bld", [b["ring"] for b in buildings]),
        ("bldCode", np.array([b["code"] for b in buildings], dtype=np.uint8), 0),
        ("bldSrc", np.array([b["src"] for b in buildings], dtype=np.uint8), 0),
        *ring_parts("area", [a[2] for a in areas]),
        ("areaKind", np.array([a[0] for a in areas], dtype=np.uint8), 0),
        *ring_parts("metro", metro), *ring_parts("rail", rail),
        *point_parts,
        ("markXY", np.round(np.array([[m[0], m[1]] for m in marks]) * 5).astype(np.int32).ravel(), 2),
        ("markKind", np.array([kinds.index(m[3]) for m in marks], dtype=np.uint8), 0),
        ("markSrc", np.array([sources.index(m[5]) for m in marks], dtype=np.uint8), 0),
        ("markWeight", np.array([round(m[4] * 200) for m in marks], dtype=np.uint8), 0),
        ("markR", np.array([min(255, round(m[6])) for m in marks], dtype=np.uint8), 0),
    ]
    signal_names = {}
    for x in table("base_infrastructure", box):
        if x["class"] == "traffic_signals" and english(x):
            c = metres(shapely.from_wkb(x["geometry"])).centroid
            signal_names[english(x)] = [round(c.x, 1), round(c.y, 1)]
    meta.update(
        area=box, hoods=hoods, markNames=[m[2] for m in marks], markKinds=kinds, markSources=sources,
        signalNames=[[x, y, n] for n, (x, y) in signal_names.items()],
        deck=DECK, metroDeck=METRO_DECK, mapDate="2026-12-05",
        counts=dict(buildings=len(buildings), heightKnown=known, streets=len(edges),
                    streetKm=round(sum(e["len"] for e in edges) / 1000), trees=len(pts["tree"])),
    )
    out = os.path.join(ROOT, "public", "area.bin.gz")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    print(f"wrote {out}  {write_pack(out, meta, parts, compact=True)/1e6:.2f} MB")


if __name__ == "__main__":
    main()
