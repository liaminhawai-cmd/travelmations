"""Builds earth/roads.bin and earth/rails.bin from Natural Earth (public domain), for working out routes in the browser.

    pip install pyshp shapely scipy numpy
    python3 scripts/build-network.py <folder for downloads>

Format, gzipped: for each line, one byte of class, a varint count of points, then zigzag varint steps of longitude
and latitude in 1/500 degree. Steps carry on from the last point of the line before. Lines meet where points are equal.
"""
import collections, gzip, os, sys, urllib.request
import numpy as np, shapefile
from scipy.spatial import cKDTree
from shapely import LineString, STRtree, get_coordinates, intersection

Q, TOLERANCE, BRIDGE = 500, 0.004, 0.035
SOURCE = 'https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_%s.zip'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'earth')


def kind(name, r):
    """0 fast, 1 ordinary, 2 minor, 3 ferry."""
    if 'ferry' in (r['featurecla'] or '').lower() or 'Ferry' in str(r.as_dict().get('type', '')):
        return 3
    if name == 'roads':
        return {'Major Highway': 0, 'Beltway': 0, 'Bypass': 0, 'Secondary Highway': 1, 'Road': 1}.get(r['type'], 0 if r['expressway'] else 2)
    return 0 if r['mult_track'] == 1 or r['category'] == 1 else 1


def simplify(p, keep):
    """Douglas-Peucker, on whole-number points, with fixed ends."""
    if len(p) < 3:
        return p
    a, b = np.array(p[0], float), np.array(p[-1], float)
    m, d = np.array(p[1:-1], float), b - a
    n = d @ d
    t = np.clip(((m - a) @ d) / n, 0, 1) if n else np.zeros(len(m))
    off = np.hypot(*(m - a - np.outer(t, d)).T)
    i = int(off.argmax())
    if off[i] <= keep:
        return [p[0], p[-1]]
    return simplify(p[:i + 2], keep)[:-1] + simplify(p[i + 1:], keep)


def build(name, folder):
    path = os.path.join(folder, name + '.zip')
    if not os.path.exists(path):
        urllib.request.urlretrieve(SOURCE % name, path)
    lines, kinds = [], []
    for s in shapefile.Reader(path).iterShapeRecords():
        cuts = list(s.shape.parts) + [len(s.shape.points)]
        for a, b in zip(cuts, cuts[1:]):
            if b - a > 1:
                lines.append(LineString(s.shape.points[a:b])); kinds.append(kind(name, s.record))
    # Where lines cross without sharing a point, give them one.
    extra = collections.defaultdict(list)
    left, right = STRtree(lines).query(lines, predicate='intersects')
    for i, j in zip(left, right):
        if i < j and kinds[i] != 3 and kinds[j] != 3:
            for x, y in get_coordinates(intersection(lines[i], lines[j]))[:6]:
                extra[i].append((x, y)); extra[j].append((x, y))
    snap = lambda p: (round(p[0] * Q), round(p[1] * Q))
    points = []
    for i, l in enumerate(lines):
        c = list(l.coords)
        if extra[i]:
            from shapely import Point
            own = [(l.project(Point(p)), p) for p in c[1:-1]] + [(l.project(Point(p)), p) for p in extra[i]]
            c = [c[0]] + [p for _, p in sorted(own)] + [c[-1]]
        q = [snap(p) for p in c]
        points.append([p for k, p in enumerate(q) if not k or p != q[k - 1]])
    # Loose ends are tied to the nearest other line, since the lines were drawn sheet by sheet.
    used = collections.Counter(p for l in points for p in set(l))
    every = np.array(sorted(used)); owner = collections.defaultdict(set)
    for i, l in enumerate(points):
        for p in l:
            owner[p].add(i)
    tree, joints, ties = cKDTree(every), set(), []
    for i, l in enumerate(points):
        for end in {l[0], l[-1]}:
            if used[end] > 1:
                continue
            for k in tree.query_ball_point(end, BRIDGE * Q, return_sorted=False, workers=1) and sorted(tree.query_ball_point(end, BRIDGE * Q), key=lambda k: np.hypot(*(every[k] - end))):
                p = tuple(int(v) for v in every[k])
                if i not in owner[p]:
                    ties.append((1, [end, p])); joints.add(p); break
    nodes = {p for p, n in used.items() if n > 1} | joints | {e for l in points if l for e in (l[0], l[-1])}
    done, seen = list(ties), set()
    for l, k in zip(points, kinds):
        start = 0
        for i in range(1, len(l)):
            if l[i] in nodes or i == len(l) - 1:
                part = simplify(l[start:i + 1], TOLERANCE * Q); start = i
                key = tuple(min(part, part[::-1]))
                if len(part) > 1 and key not in seen:
                    seen.add(key); done.append((k, part))
    done.sort(key=lambda e: (e[1][0][0] // (4 * Q), e[1][0][1]))
    out, last = bytearray(), (0, 0)

    def varint(v):
        while v > 127:
            out.append(v & 127 | 128); v >>= 7
        out.append(v)
    for k, part in done:
        out.append(k); varint(len(part))
        for p in part:
            for a, b in zip(p, last):
                d = a - b; varint(d * 2 if d >= 0 else -d * 2 - 1)
            last = p
    data = gzip.compress(bytes(out), 9, mtime=0)
    with open(os.path.join(OUT, name.replace('railroads', 'rails') + '.bin'), 'wb') as f:
        f.write(data)
    print(name, len(lines), 'lines in,', len(done), 'out,', sum(len(p) for _, p in done), 'points,', len(ties), 'ties,', len(data) // 1000, 'kB')


if __name__ == '__main__':
    sys.setrecursionlimit(10000)
    build(sys.argv[2] if len(sys.argv) > 2 else 'roads', sys.argv[1])
    if len(sys.argv) < 3:
        build('railroads', sys.argv[1])
