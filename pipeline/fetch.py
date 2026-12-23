"""Download the open map data that By Heart is built from.

Source: Overture Maps Foundation public S3 bucket (no account, no key, no cost).
Streets, bridges, signals, land and water in it come from OpenStreetMap (ODbL).

Usage:  python pipeline/fetch.py            # everything the build needs
        python pipeline/fetch.py places/place buildings/building
"""
import os
import sys
import time

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
# Central Bengaluru and its suburbs: west, south, east, north.
BBOX = (77.48, 12.85, 77.74, 13.08)
RAW = os.path.join(os.path.dirname(__file__), "raw")
DEFAULT = [
    "transportation/segment",
    "transportation/connector",
    "places/place",
    "base/infrastructure",
    "base/water",
    "base/land_use",
    "base/land",
    "buildings/building",
    "divisions/division",
]


def s3():
    kw = dict(anonymous=True, region="us-west-2", request_timeout=60, connect_timeout=20)
    if os.environ.get("HTTPS_PROXY"):
        kw["proxy_options"] = os.environ["HTTPS_PROXY"]
    if os.environ.get("AWS_CA_BUNDLE"):
        kw["tls_ca_file_path"] = os.environ["AWS_CA_BUNDLE"]
    return fs.S3FileSystem(**kw)


def get(theme, typ):
    w, s, e, n = BBOX
    d = ds.dataset(
        f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={typ}/",
        filesystem=s3(),
        format="parquet",
    )
    f = (
        (pc.field("bbox", "xmin") < e)
        & (pc.field("bbox", "xmax") > w)
        & (pc.field("bbox", "ymin") < n)
        & (pc.field("bbox", "ymax") > s)
    )
    t0 = time.time()
    table = d.to_table(filter=f)
    os.makedirs(RAW, exist_ok=True)
    out = os.path.join(RAW, f"{theme}_{typ}.parquet")
    pq.write_table(table, out)
    print(f"{theme}/{typ}: {table.num_rows} rows, {os.path.getsize(out)/1e6:.1f} MB, {time.time()-t0:.0f}s", flush=True)


if __name__ == "__main__":
    for item in sys.argv[1:] or DEFAULT:
        theme, typ = item.split("/")
        for attempt in range(3):
            try:
                get(theme, typ)
                break
            except OSError as err:
                print("retry", item, str(err)[:200], flush=True)
                time.sleep(4)
        else:
            sys.exit(f"could not download {item}")
