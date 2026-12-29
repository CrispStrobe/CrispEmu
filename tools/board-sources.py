# SPDX-License-Identifier: MPL-2.0
"""Check or refresh the pinned browser modules without changing the supplier."""
import argparse
import posixpath
import re
import subprocess
from pathlib import Path

REV = '480fa501c4a8438430a97411930e4108ddbc30c6'
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'engines/board'
ENTRY = ['m6809-trainer', 'devices/bus-memory',
         'experimental/harris-80c286-boot-cpu', 'experimental/harris-80c286-memory-board',
         'experimental/i80386dx-memory-board']
IMPORT = re.compile(r"""(?:from\s+|import\s*\(?\s*)['"](\.[^'"]+\.m?js)['"]""")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('board')
parser.add_argument('--write', action='store_true')
args = parser.parse_args()
seen = {}
sources = {}


def resolve(name):
    if name in seen:
        return seen[name]
    if name.startswith(('/', '../')):
        raise ValueError(name)
    raw = subprocess.check_output(['git', '-C', args.board, 'show', REV + ':src/' + name])
    for folder in ('pc-emulator/src', 'cpu-cores/src', 'engines/trainers', 'engines'):
        existing = ROOT / folder / name
        if existing.is_file():
            if raw != existing.read_bytes():
                raise ValueError('Different versions of ' + name)
            seen[name] = existing
            return existing
    path = seen[name] = OUT / name

    def redirect(match):
        other = resolve(posixpath.normpath(posixpath.join(posixpath.dirname(name), match[1])))
        if OUT in other.parents:
            return match[0]
        return match[0].replace(match[1], posixpath.relpath(other, path.parent))

    sources[path] = IMPORT.sub(redirect, raw.decode()).encode()
    return path


for stem in ENTRY:
    resolve(stem + '.js')
for path, data in sources.items():
    if args.write:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    if path.read_bytes() != data:
        raise ValueError('Source drift in ' + str(path))
if set(OUT.rglob('*.js')) != set(sources):
    raise ValueError('Unexpected modules in ' + str(OUT))
print(len(sources), 'modules match', REV, 'with', len(seen) - len(sources), 'shared imports')
