"""Builds earth/states.bin and earth/towns.bin from Natural Earth (public domain): what lights up where you have been.

    pip install pyshp shapely numpy
    python3 scripts/build-areas.py <folder for downloads>

Format, gzipped: for each area, a varint count of polygons; for each of those a count of rings; for each ring a count of
points, then zigzag varint steps of longitude and latitude in 1/500 degree, carrying on from the last point written.
"""
import collections, gzip, os, sys, urllib.request
import shapefile
from shapely import coverage_simplify, get_parts, make_valid, simplify, union_all
from shapely.geometry import shape
from shapely.geometry.polygon import orient

Q = 500
SOURCE = 'https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_%s.zip'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'earth')
# Where the data has councils or municipalities, use the size of place people would call a state or region.
MERGE = {'GBR': 'geonunit', **{a: 'region' for a in 'FRA ITA ESP SVN LVA AZE UGA PHL MKD BEL MLT'.split()}}


def read(name, folder):
    path = os.path.join(folder, name + '.zip')
    if not os.path.exists(path):
        urllib.request.urlretrieve(SOURCE % name, path)
    return shapefile.Reader(path).iterShapeRecords()


def write(name, areas):
    out, last = bytearray(), (0, 0)

    def varint(v):
        while v > 127:
            out.append(v & 127 | 128); v >>= 7
        out.append(v)
    n = 0
    for a in areas:
        polys = []
        for p in get_parts(a):
            if p.geom_type != 'Polygon' or p.is_empty:
                continue
            # The globe wants outlines clockwise.
            p, rings = orient(p, -1), []
            for k, r in enumerate([p.exterior, *p.interiors]):
                q = [(round(x * Q), round(y * Q)) for x, y in r.coords]
                q = [c for i, c in enumerate(q) if not i or c != q[i - 1]]
                # Rounding can fold a speck of an island flat or inside out. Drop those.
                turn = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(q, q[1:]))
                if len(q) >= 4 and (turn < -2 if k == 0 else turn > 2):
                    rings.append(q)
                elif k == 0:
                    break
            if rings:
                polys.append(rings)
        if not polys:
            continue
        varint(len(polys))
        for rings in polys:
            varint(len(rings))
            for q in rings:
                varint(len(q)); n += len(q)
                for c in q:
                    for i, j in zip(c, last):
                        d = i - j; varint(d * 2 if d >= 0 else -d * 2 - 1)
                    last = c
    data = gzip.compress(bytes(out), 9, mtime=0)
    with open(os.path.join(OUT, name + '.bin'), 'wb') as f:
        f.write(data)
    print(name, len(areas), 'areas,', n, 'points,', len(data) // 1000, 'kB')


if __name__ == '__main__':
    folder = sys.argv[1]
    groups = collections.defaultdict(list)
    for i, r in enumerate(read('admin_1_states_provinces', folder)):
        a, rec = r.record['adm0_a3'], r.record
        groups[(a, rec[MERGE[a]] if a in MERGE and rec[MERGE[a]] else i)].append(make_valid(shape(r.shape.__geo_interface__)))
    # Simplified together, so neighbours still share an edge.
    write('states', list(coverage_simplify([g[0] if len(g) == 1 else union_all(g) for g in groups.values()], 0.012)))
    write('towns', [simplify(make_valid(shape(r.shape.__geo_interface__)), 0.006) for r in read('urban_areas', folder) if r.record['area_sqkm'] > 6])
