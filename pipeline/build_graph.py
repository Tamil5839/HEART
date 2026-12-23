"""Turn raw Overture/OSM streets into a graph a person would recognise.

Raw map data describes one busy junction as many separate nodes. A rider sees
one junction. This script:

  1. keeps public roads that a car or two-wheeler may use,
  2. splits them at every connector and applies one-way rules,
  3. groups nearby nodes into one junction,
  4. writes a compact file that the browser and the Node scripts both read.

Nothing is invented here. Every edge keeps the OSM way id it came from.

Usage: python pipeline/build_graph.py            # whole city, for the studies
"""
import collections
import gzip
import json
import math
import os
import re
import struct
import sys

import numpy as np
import pyarrow.parquet as pq
import shapely

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")

# Local flat projection in metres. Error is under 1 m across the study area.
LON0, LAT0 = 77.61, 12.965
_e2 = 0.00669437999014
_a = 6378137.0
_s = math.sin(math.radians(LAT0))
MX = math.radians(1) * _a * math.cos(math.radians(LAT0)) / math.sqrt(1 - _e2 * _s * _s)
MY = math.radians(1) * _a * (1 - _e2) / (1 - _e2 * _s * _s) ** 1.5


def project(lon, lat):
    return (lon - LON0) * MX, (lat - LAT0) * MY


# Road classes, most important first. The index is the class code.
CLASSES = [
    "motorway", "trunk", "primary", "secondary", "tertiary",
    "unclassified", "residential", "living_street", "service", "unknown",
]
CLASS_ID = {c: i for i, c in enumerate(CLASSES)}

F_ONEWAY, F_BRIDGE, F_TUNNEL, F_LINK, F_RING, F_CIRCLE = 1, 2, 4, 8, 16, 32

MOTOR = {"motor_vehicle", "car", "motorcycle", "vehicle"}


def denies_motor(rule):
    """True when an ordinary car or two-wheeler may not use this road."""
    w = rule["when"] or {}
    if rule["access_type"] != "denied" or w.get("heading") or w.get("during"):
        return False
    # "No vehicles over 5.5 m high" closes a road to tall trucks, not to a car.
    # Only a limit that a normal car would break counts as closed.
    for q in w.get("vehicle") or []:
        need = {"height": 2.0, "width": 2.0, "length": 5.0, "weight": 2.5}.get(q["dimension"], 0)
        if q["comparison"].startswith("greater") and q["value"] >= need:
            return False
    return not w.get("mode") or bool(MOTOR & set(w["mode"]))


def is_private(rule):
    """Private roads, and roads open only to people who live or shop there."""
    w = rule["when"] or {}
    if rule["access_type"] != "allowed":
        return False
    if "as_private" in (w.get("recognized") or []):
        return True
    return bool({"at_destination", "as_customer"} & set(w.get("using") or []))


def covers(between, a, b):
    if not between:
        return True
    mid = (a + b) / 2
    return between[0] - 1e-9 <= mid <= between[1] + 1e-9


def rule_value(rules, a, b, key="value", default=None):
    for r in rules or []:
        if covers(r.get("between"), a, b):
            return r[key]
    return default


def clean_name(n):
    if not n:
        return ""
    return re.sub(r"\s+", " ", n).strip()


def load_edges(bbox):
    w, s, e, n = bbox
    table = pq.read_table(os.path.join(RAW, "transportation_segment.parquet"))
    stats = collections.Counter()
    edges = []  # dicts, one per undirected piece between two connectors
    restrictions = []
    for x in table.to_pylist():
        if x["subtype"] != "road" or x["class"] not in CLASS_ID:
            stats["not a motor road"] += 1
            continue
        b = x["bbox"]
        if b["xmin"] > e or b["xmax"] < w or b["ymin"] > n or b["ymax"] < s:
            continue
        ar = x["access_restrictions"] or []
        flags_all = {f for r in (x["road_flags"] or []) for f in r["values"]}
        if flags_all & {"is_under_construction", "is_abandoned", "is_indoor"}:
            stats["under construction or abandoned"] += 1
            continue
        if any(is_private(r) and not r["between"] for r in ar):
            stats["private"] += 1
            continue
        allow_motor = any(
            r["access_type"] == "allowed" and MOTOR & set((r["when"] or {}).get("mode") or [])
            and not is_private(r) for r in ar
        )
        if any(denies_motor(r) and not r["between"] for r in ar) and not allow_motor:
            stats["closed to motor traffic"] += 1
            continue
        # Parking aisles and driveways are not useful for through travel.
        if x["class"] == "service" and x["subclass"] in {"parking_aisle", "driveway", "drive_through"}:
            stats["parking or driveway"] += 1
            continue

        name = clean_name(x["names"]["primary"] if x["names"] else "")
        if re.search(r"\bu/c\b|under construction", name, re.I):
            stats["named as under construction"] += 1
            continue

        line = shapely.from_wkb(x["geometry"])
        pts = np.array([project(*c[:2]) for c in line.coords])
        seg = np.hypot(*(pts[1:] - pts[:-1]).T)
        cum = np.concatenate([[0], np.cumsum(seg)])
        total = cum[-1]
        if total < 0.05:
            continue
        cons = sorted(x["connectors"], key=lambda c: c["at"])
        for c0, c1 in zip(cons, cons[1:]):
            a, b2 = c0["at"], c1["at"]
            if b2 - a < 1e-9:
                continue
            if any(denies_motor(r) and r["between"] and covers(r["between"], a, b2) for r in ar):
                stats["part closed to motor traffic"] += 1
                continue
            da, db = a * total, b2 * total
            inner = pts[(cum > da + 0.01) & (cum < db - 0.01)]
            p0 = np.array([np.interp(da, cum, pts[:, 0]), np.interp(da, cum, pts[:, 1])])
            p1 = np.array([np.interp(db, cum, pts[:, 0]), np.interp(db, cum, pts[:, 1])])
            geom = np.vstack([p0, inner, p1]) if len(inner) else np.vstack([p0, p1])
            length = float(np.hypot(*(geom[1:] - geom[:-1]).T).sum())
            fwd = bwd = True
            for r in ar:
                h = (r["when"] or {}).get("heading")
                mode = (r["when"] or {}).get("mode")
                if r["access_type"] == "denied" and h and covers(r["between"], a, b2):
                    if mode and not (MOTOR & set(mode)):
                        continue
                    if h == "backward":
                        bwd = False
                    else:
                        fwd = False
            if not fwd and not bwd:
                continue
            fl = 0
            for r in x["road_flags"] or []:
                if covers(r["between"], a, b2):
                    fl |= F_BRIDGE if "is_bridge" in r["values"] else 0
                    fl |= F_TUNNEL if "is_tunnel" in r["values"] else 0
                    fl |= F_LINK if "is_link" in r["values"] else 0
            if x["subclass"] == "link":
                fl |= F_LINK
            level = rule_value(x["level_rules"], a, b2, default=0) or 0
            width = rule_value(x["width_rules"], a, b2, default=0) or 0
            way = 0
            for src in x["sources"]:
                if src["dataset"] == "OpenStreetMap" and covers(src["between"], a, b2):
                    m = re.match(r"w(\d+)", src["record_id"] or "")
                    if m:
                        way = int(m.group(1))
                        break
            flipped = not fwd  # always store one-way edges in their legal direction
            if flipped:
                geom = geom[::-1]
                c_from, c_to = c1["connector_id"], c0["connector_id"]
            else:
                c_from, c_to = c0["connector_id"], c1["connector_id"]
            if not (fwd and bwd):
                fl |= F_ONEWAY
            edges.append(dict(
                u=c_from, v=c_to, geom=geom, len=length, cls=CLASS_ID[x["class"]],
                name=name, flags=fl, level=level, width=width, way=way, seg=x["id"],
                flipped=flipped,
            ))
        for r in x["prohibited_transitions"] or []:
            w_ = r["when"] or {}
            if w_.get("mode") and not (MOTOR & set(w_["mode"])):
                continue
            if w_.get("during"):
                continue
            restrictions.append(dict(
                seg=x["id"], heading=w_.get("heading"), final=r["final_heading"],
                steps=[(q["connector_id"], q["segment_id"]) for q in r["sequence"]],
            ))
    return edges, restrictions, stats


def strongly_connected(n, out):
    """Largest strongly connected component (iterative Tarjan)."""
    index = [-1] * n
    low = [0] * n
    on = [False] * n
    stack, comp, best = [], 0, []
    counter = 0
    for root in range(n):
        if index[root] != -1:
            continue
        work = [(root, 0)]
        while work:
            v, i = work.pop()
            if i == 0:
                index[v] = low[v] = counter
                counter += 1
                stack.append(v)
                on[v] = True
            recurse = False
            for j in range(i, len(out[v])):
                w = out[v][j]
                if index[w] == -1:
                    work.append((v, j + 1))
                    work.append((w, 0))
                    recurse = True
                    break
                if on[w]:
                    low[v] = min(low[v], index[w])
            if recurse:
                continue
            if low[v] == index[v]:
                scc = []
                while True:
                    w = stack.pop()
                    on[w] = False
                    scc.append(w)
                    if w == v:
                        break
                if len(scc) > len(best):
                    best = scc
            if work:
                p = work[-1][0]
                low[p] = min(low[p], low[v])
    return set(best)


def bearing(a, b):
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1]))


def find_rings(edges, max_perimeter=320.0):
    """Find roundabouts ("circles") and set the legal direction on them.

    OpenStreetMap marks a roundabout with a tag that implies one-way traffic.
    Overture does not carry that tag, so a circle arrives here as an ordinary
    two-way road and a router could drive round it the wrong way. Look at the
    shape instead. Traffic keeps left in India, so it runs clockwise and the
    island is on the right: from each edge, keep taking the most rightward exit.
    If that comes back to the start within 320 m, the loop is an island.

      - nearly circular loop: a roundabout. Make it one-way, clockwise.
      - compact loop that is already one-way: treat as one junction.
    """
    out = collections.defaultdict(list)
    turnable = [not ed["flags"] & (F_BRIDGE | F_TUNNEL) for ed in edges]
    head = []
    for i, ed in enumerate(edges):
        g = ed["geom"]
        # (heading out, heading in) for travel along the edge and against it
        head.append(((bearing(g[0], g[1]), bearing(g[-2], g[-1])),
                     (bearing(g[-1], g[-2]), bearing(g[1], g[0]))))
        if turnable[i]:
            out[ed["u"]].append((i, 0))
            if not ed["flags"] & F_ONEWAY:
                out[ed["v"]].append((i, 1))
    rings, seen = 0, set()
    for i, ed in enumerate(edges):
        if not turnable[i] or ed["len"] > 200:
            continue
        for start in ((i, 0), (i, 1)):
            if start[1] and ed["flags"] & F_ONEWAY or start in seen:
                continue
            ring, run, cur = [start], ed["len"], start
            while run <= max_perimeter and len(ring) < 40:
                e, back = cur
                node = edges[e]["u"] if back else edges[e]["v"]
                hin = head[e][back][1]
                best, turn = None, -170
                for nxt in out[node]:
                    if nxt[0] == e:
                        continue
                    t = (head[nxt[0]][nxt[1]][0] - hin + 540) % 360 - 180
                    if turn < t < 150:
                        best, turn = nxt, t
                if best is None or best == start:
                    break
                if best in ring:
                    best = None
                    break
                ring.append(best)
                run += edges[best[0]]["len"]
                cur = best
            else:
                continue
            if best != start or len({e for e, _ in ring}) != len(ring):
                continue
            pts = np.vstack([edges[e]["geom"][::-1][:-1] if back else edges[e]["geom"][:-1] for e, back in ring])
            x, y = pts[:, 0], pts[:, 1]
            area = 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))
            if area >= 0:
                continue
            compact = 4 * math.pi * -area / run ** 2
            oneway = all(edges[e]["flags"] & F_ONEWAY for e, _ in ring)
            small_or_main = run <= 130 or min(edges[e]["cls"] for e, _ in ring) <= CLASS_ID["tertiary"]
            if not (compact >= 0.88 and small_or_main or oneway and compact >= 0.5):
                continue
            for e, back in ring:
                seen.add((e, back))
                q = edges[e]
                if back:  # store in the legal, clockwise direction
                    q["geom"] = q["geom"][::-1]
                    q["u"], q["v"] = q["v"], q["u"]
                    q["flipped"] = not q["flipped"]
                q["flags"] |= F_ONEWAY | F_RING | (F_CIRCLE if compact >= 0.88 and run >= 45 else 0)
                q["ring"] = rings
            rings += 1
    return rings


def cluster_nodes(nodes_xy, edges, degree):
    """Group nodes that a person would call one junction.

    Two rules, both conservative:
      - join real junction nodes that a short edge connects (under 32 m), or
        under 45 m when the edge is a gap between two one-way carriageways;
      - never let one junction grow past 90 m across, or 38 m on small streets.
    """
    n = len(nodes_xy)
    parent = list(range(n))
    box = [[x, y, x, y] for x, y in nodes_xy]
    big = [False] * n  # does this group touch a main road or a divided road?
    for ed in edges:
        if ed["cls"] <= CLASS_ID["tertiary"]:
            big[ed["u"]] = big[ed["v"]] = True

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    # Everything on one roundabout is one junction, whatever its size.
    for ed in edges:
        if ed["flags"] & F_RING:
            a, b = find(ed["u"]), find(ed["v"])
            if a != b:
                A, B = box[a], box[b]
                box[a] = [min(A[0], B[0]), min(A[1], B[1]), max(A[2], B[2]), max(A[3], B[3])]
                parent[b] = a
                big[a] = big[a] or big[b]

    oneway_at = collections.Counter()
    for ed in edges:
        if ed["flags"] & F_ONEWAY:
            oneway_at[ed["u"]] += 1
            oneway_at[ed["v"]] += 1
    cand = []
    for ed in edges:
        u, v = ed["u"], ed["v"]
        if u == v or degree[u] < 3 or degree[v] < 3:
            continue
        # A flyover and the road under it are different places.
        if ed["flags"] & (F_BRIDGE | F_TUNNEL):
            continue
        minor = ed["cls"] >= CLASS_ID["residential"]
        limit = 20 if minor and not (oneway_at[u] and oneway_at[v]) else 32
        if oneway_at[u] >= 2 and oneway_at[v] >= 2:
            limit = 45
        if ed["len"] <= limit:
            cand.append((ed["len"], u, v))
    cand.sort()
    for _, u, v in cand:
        a, b = find(u), find(v)
        if a == b:
            continue
        A, B = box[a], box[b]
        m = [min(A[0], B[0]), min(A[1], B[1]), max(A[2], B[2]), max(A[3], B[3])]
        if math.hypot(m[2] - m[0], m[3] - m[1]) > (90 if big[a] and big[b] else 38):
            continue
        parent[b] = a
        big[a] = big[a] or big[b]
        box[a] = m
    return [find(i) for i in range(n)]


def turn_bans(edges, restrictions, conn_new):
    """Match "you may not go from A to B" rules to graph edges.

    A street in the source can pass straight through a junction, so the rule
    says which way you arrive (heading) and which way you leave (final).
    Returns direct bans (edge in, node, edge out) and longer chains of edges.
    """
    arrive, leave, touch = (collections.defaultdict(list) for _ in range(3))
    for i, ed in enumerate(edges):
        # Direction of travel along the source street: +1 along it, -1 against.
        along = -1 if ed["flipped"] else 1
        ways = [(ed["u"], ed["v"], along)]
        if not ed["flags"] & F_ONEWAY:
            ways.append((ed["v"], ed["u"], -along))
        for a, b, sign in ways:
            h = "forward" if sign > 0 else "backward"
            leave[(ed["seg"], a, h)].append(i)
            arrive[(ed["seg"], b, h)].append(i)
            touch[(ed["seg"], a)].append((b, i))
    bans, chains, used = [], [], 0
    for r in restrictions:
        nodes = [conn_new.get(c) for c, _ in r["steps"]]
        if None in nodes:
            continue
        starts = arrive[(r["seg"], nodes[0], r["heading"])] if r["heading"] else (
            arrive[(r["seg"], nodes[0], "forward")] + arrive[(r["seg"], nodes[0], "backward")])
        last = r["steps"][-1][1]
        ends = leave[(last, nodes[-1], r["final"])] if r["final"] else (
            leave[(last, nodes[-1], "forward")] + leave[(last, nodes[-1], "backward")])
        if not starts or not ends:
            continue
        # Middle streets: walk each one from connector to connector.
        middle = [[]]
        for (_, seg), a, b in zip(r["steps"][:-1], nodes, nodes[1:]):
            walks = walk_segment(touch, seg, a, b)
            middle = [m + w for m in middle for w in walks]
        if not middle:
            continue
        used += 1
        for a in starts:
            for z in ends:
                if len(r["steps"]) == 1:
                    bans.append((a, nodes[0], z))
                else:
                    chains += [[a, *m, z] for m in middle]
    return bans, chains, used


def walk_segment(touch, seg, a, b, limit=12):
    """Edge ids that lead from node a to node b without leaving one street."""
    todo, seen, out = [(a, [])], {a}, []
    while todo:
        n, path = todo.pop()
        if n == b and path:
            out.append(path)
            continue
        for m, i in touch[(seg, n)]:
            if m not in seen and len(path) < limit:
                seen.add(m)
                todo.append((m, path + [i]))
    return out


def morton(x, y):
    """Sort key that keeps neighbours in space close together in the file."""
    x, y, key = int(x) + 32768, int(y) + 32768, 0
    for b in range(17):
        key |= ((x >> b) & 1) << (2 * b) | ((y >> b) & 1) << (2 * b + 1)
    return key


def build(bbox, log=print):
    """Read, clean, connect and group the streets inside a bounding box."""
    edges, restrictions, stats = load_edges(bbox)
    log("skipped:", dict(stats))
    ids = {}
    for ed in edges:
        ed["u"] = ids.setdefault(ed["u"], len(ids))
        ed["v"] = ids.setdefault(ed["v"], len(ids))

    two_way = sum(not ed["flags"] & F_ONEWAY for ed in edges)
    log("roundabouts and small one-way loops:", find_rings(edges),
        "| edges made one-way:", two_way - sum(not ed["flags"] & F_ONEWAY for ed in edges))

    adj = [[] for _ in ids]
    for ed in edges:
        adj[ed["u"]].append(ed["v"])
        if not ed["flags"] & F_ONEWAY:
            adj[ed["v"]].append(ed["u"])
    keep = strongly_connected(len(ids), adj)
    lost = collections.Counter()
    for ed in edges:
        if not (ed["u"] in keep and ed["v"] in keep) and ed["cls"] <= CLASS_ID["tertiary"]:
            lost[(CLASSES[ed["cls"]], ed["name"])] += ed["len"]
    log("main roads you cannot both reach and leave (dropped), metres:",
        [(c, n or "-", round(L)) for (c, n), L in lost.most_common(8)])
    edges = [ed for ed in edges if ed["u"] in keep and ed["v"] in keep]

    xy = {}
    for ed in edges:
        xy[ed["u"]] = ed["geom"][0]
        xy[ed["v"]] = ed["geom"][-1]
    order = sorted(xy, key=lambda n: morton(*(xy[n] / 4)))
    remap = {old: new for new, old in enumerate(order)}
    for ed in edges:
        ed["u"], ed["v"] = remap[ed["u"]], remap[ed["v"]]
    edges.sort(key=lambda ed: (ed["u"], ed["v"]))
    nxy = [xy[old] for old in order]
    conn_new = {cid: remap[i] for cid, i in ids.items() if i in remap}
    degree = collections.Counter()
    for ed in edges:
        degree[ed["u"]] += 1
        degree[ed["v"]] += 1
    cl, cid = cluster_nodes(nxy, edges, degree), {}
    cl = [cid.setdefault(c, len(cid)) for c in cl]
    log(f"nodes {len(nxy)}  edges {len(edges)}  junction groups {len(cid)}")
    bans, chains, used = turn_bans(edges, restrictions, conn_new)
    log(f"turn bans used: {used} of {len(restrictions)}  (direct {len(bans)}, through a short link {len(chains)})")
    return dict(edges=edges, nxy=nxy, cl=cl, clusters=len(cid), bans=bans, chains=chains, bbox=bbox)


def graph_parts(G):
    """Arrays and header fields that src/engine/graph.js reads."""
    edges = G["edges"]
    names, name_id = [""], {"": 0}
    for ed in edges:
        if ed["name"] not in name_id:
            name_id[ed["name"]] = len(names)
            names.append(ed["name"])
    E = len(edges)
    geo_off = np.zeros(E + 1, dtype=np.uint32)
    geo, height = [], []
    for i, ed in enumerate(edges):
        g = np.round(ed["geom"] * 10).astype(np.int32)  # decimetres
        keep_pt = np.ones(len(g), bool)
        keep_pt[1:-1] = np.any(g[1:-1] != g[:-2], axis=1)
        height.append(ed.get("z", np.zeros(len(g), np.uint8))[keep_pt])
        g = g[keep_pt]
        geo.append(g)
        geo_off[i + 1] = geo_off[i] + len(g)
    geo = np.vstack(geo).astype(np.int32)
    parts = [
        ("nodeXY", np.round(np.array(G["nxy"]) * 10).astype(np.int32).ravel(), 2),
        ("nodeCluster", np.array(G["cl"], dtype=np.uint32), 1),
        ("edgeU", np.array([e["u"] for e in edges], dtype=np.uint32), 1),
        ("edgeV", np.array([e["v"] for e in edges], dtype=np.uint32), 1),
        ("edgeLen", np.array([e["len"] for e in edges], dtype=np.float32), 0),
        ("edgeName", np.array([name_id[e["name"]] for e in edges], dtype=np.uint32), 0),
        ("edgeWay", np.array([e["way"] for e in edges], dtype=np.uint32), 0),
        ("geoOff", geo_off, 1),
        ("geo", geo.ravel(), 2),
        ("geoZ", np.concatenate(height), 0),  # deck height of flyovers, 5 cm steps, 0 = ground
        ("bans", np.array(G["bans"], dtype=np.uint32).ravel() if G["bans"] else np.zeros(0, np.uint32), 0),
        ("edgeWidth", np.array([round(e["width"] * 10) for e in edges], dtype=np.uint16), 0),
        ("edgeClass", np.array([e["cls"] for e in edges], dtype=np.uint8), 0),
        ("edgeFlags", np.array([e["flags"] for e in edges], dtype=np.uint8), 0),
        ("edgeLevel", np.array([e["level"] for e in edges], dtype=np.int8), 0),
    ]
    meta = dict(
        lon0=LON0, lat0=LAT0, mx=MX, my=MY, bbox=G["bbox"], classes=CLASSES,
        names=names, clusters=G["clusters"], chains=G["chains"],
        source="OpenStreetMap contributors (ODbL), via Overture Maps 2026-12-16.0",
    )
    return meta, parts


def write_pack(path, meta, parts, compact=False):
    """One JSON header, then typed arrays. src/engine/pack.js reads it back.

    parts: (name, array, stride). With compact=True, whole-number arrays with a
    stride are stored as differences from the value `stride` places before, and
    split into byte planes. That makes gzip about three times as effective.
    """
    header, blob, off = [], [], 0
    for name, arr, stride in parts:
        h = dict(name=name, type=arr.dtype.name, count=int(arr.size))
        if compact and arr.dtype.kind in "iu" and arr.dtype.itemsize > 1 and arr.size:
            v = arr.astype(np.int64)
            if stride:
                d = v.copy()
                d[stride:] -= v[:-stride]
                v = np.where(d >= 0, 2 * d, -2 * d - 1)  # small numbers, no sign
                h["delta"] = stride
            elif v.min() < 0:
                raise ValueError(f"{name}: negative values need a stride")
            planes = max(1, (int(v.max()).bit_length() + 7) // 8)
            raw = b"".join(((v >> (8 * k)) & 255).astype(np.uint8).tobytes() for k in range(planes))
            h["planes"] = planes
        else:
            raw = arr.tobytes()
        raw += b"\0" * ((-len(raw)) % 4)
        h["offset"] = off
        off += len(raw)
        header.append(h)
        blob.append(raw)
    mj = json.dumps(dict(meta, arrays=header), ensure_ascii=False, separators=(",", ":")).encode()
    mj += b" " * ((-len(mj)) % 4)
    data = struct.pack("<4sI", b"BYH1", len(mj)) + mj + b"".join(blob)
    if path.endswith(".gz"):
        data = gzip.compress(data, 9, mtime=0)
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def main():
    out = os.path.join(RAW, "graph.bin")
    size = write_pack(out, *graph_parts(build((77.50, 12.87, 77.72, 13.06))))
    print(f"wrote {out}  {size/1e6:.1f} MB")


if __name__ == "__main__":
    main()
