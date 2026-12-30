"""Builds public/earth: NASA Blue Marble (public domain) as one flat world map plus 256 close-up tiles.

  pip install pillow numpy && python scripts/build-earth.py <download cache folder>
"""
import sys, math, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

Z, CHUNK = 6, 1024
URL = "https://s3.amazonaws.com/com.modestmaps.bluemarble/{z}-r{y}-c{x}.jpg"
cache = Path(sys.argv[1]); cache.mkdir(parents=True, exist_ok=True)
out = Path(__file__).parent.parent / "public" / "earth"; out.mkdir(parents=True, exist_ok=True)

missing = []

def fetch(z, y, x):
    f = cache / f"{z}-{y}-{x}.jpg"
    if not f.exists():
        for attempt in range(5):
            try:
                data = urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=30).read()
                f.write_bytes(data)
                break
            except urllib.error.HTTPError as e:
                if e.code in (403, 404):  # S3 says 403 for an object that does not exist
                    return None
                if attempt == 4: raise
            except OSError:
                if attempt == 4: raise
    return Image.open(f).convert("RGB")

def tile(z, y, x):
    """A tile, or the matching quarter of its parent where the set has a hole."""
    im = fetch(z, y, x)
    if im is None:
        if z == Z: missing.append((y, x))
        px, py = (x % 2) * 128, (y % 2) * 128
        im = tile(z - 1, y // 2, x // 2).crop((px, py, px + 128, py + 128)).resize((256, 256), Image.BICUBIC)
    return im

def get(yx):
    return *yx, np.asarray(tile(Z, *yx))

n = 2 ** Z
world = np.zeros((n * 256, n * 256, 3), np.uint8)
with ThreadPoolExecutor(32) as pool:
    for y, x, a in pool.map(get, [(y, x) for y in range(n) for x in range(n)]):
        world[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = a

size = n * 256
for y in range(size // CHUNK):
    for x in range(size // CHUNK):
        Image.fromarray(world[y * CHUNK:(y + 1) * CHUNK, x * CHUNK:(x + 1) * CHUNK]).save(out / f"{y}-{x}.jpg", quality=80, optimize=True, progressive=True)

# Mercator to equirectangular for the whole-globe texture.
small = np.asarray(Image.fromarray(world).resize((8192, 8192), Image.LANCZOS))
W, H = 4096, 2048
lat = (0.5 - (np.arange(H * 2) + 0.5) / (H * 2)) * math.pi
lat = np.clip(lat, -1.4844, 1.4844)
v = np.clip((1 - np.log(np.tan(lat) + 1 / np.cos(lat)) / math.pi) / 2 * 8192, 0, 8191).astype(int)
Image.fromarray(small[v]).resize((W, H), Image.LANCZOS).save(out / "world.jpg", quality=84, optimize=True, progressive=True)

print(len(missing), "holes filled from the level above:", missing[:20])
