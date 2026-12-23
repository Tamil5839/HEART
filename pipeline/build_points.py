"""Signals and sampling points in the same local metres as the street graph."""
import json
import os

import pyarrow.parquet as pq
import shapely

from build_graph import RAW, project


def primary(x):
    return (x["names"] or {}).get("primary") or ""


def main():
    infra = pq.read_table(os.path.join(RAW, "base_infrastructure.parquet")).to_pylist()
    signals = []
    for x in infra:
        if x["class"] != "traffic_signals":
            continue
        g = shapely.from_wkb(x["geometry"]).centroid
        px, py = project(g.x, g.y)
        signals.append([round(px, 1), round(py, 1), primary(x)])
    json.dump(signals, open(os.path.join(RAW, "signals.json"), "w"), ensure_ascii=False)

    places = pq.read_table(
        os.path.join(RAW, "places_place.parquet"),
        columns=["names", "confidence", "geometry", "basic_category", "operating_status"],
    ).to_pylist()
    pts = []
    for x in places:
        if x["confidence"] < 0.9 or not primary(x):
            continue
        g = shapely.from_wkb(x["geometry"])
        px, py = project(g.x, g.y)
        pts.append([round(px, 1), round(py, 1), primary(x), x["basic_category"]])
    json.dump(pts, open(os.path.join(RAW, "od_points.json"), "w"), ensure_ascii=False)
    print(len(signals), "signals,", len(pts), "sampling points")


if __name__ == "__main__":
    main()
