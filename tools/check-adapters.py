# SPDX-License-Identifier: MPL-2.0
"""Compare CrispEmu adapter files against local supplier repos and node_modules."""
import argparse
import hashlib
import json
import posixpath
import re
import subprocess
from pathlib import Path

ENGINES = Path(__file__).resolve().parents[1] / 'engines'
STATIC = 'overlay/scratch-gui/static/'
IMPORT = re.compile(rb"""(?:from\s+|import\s*\(?\s*)['"](\.{1,2}/[^'"]+)['"]""")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('board', type=Path, help='cw-board checkout (origin/master)')
parser.add_argument('brickwright', type=Path, help='BrickWright checkout (origin/main)')
parser.add_argument('modules', type=Path, help='gui/node_modules')
parser.add_argument('--esp32sim', type=Path, help='optional esp32sim checkout for LICENSE (HEAD)')
parser.add_argument('--chips', type=Path, help='optional CrispStrobe/chips checkout for pinned WASM and source')
args = parser.parse_args()
checked = set()
errors = []


def git(repo, *command):
    return subprocess.check_output(['git', '-C', repo, *command])


def supplier(repo, ref):
    rev = git(repo, 'rev-parse', '--verify', ref + '^{commit}').decode().strip()
    print(repo, ref, rev)
    return lambda path: git(repo, 'show', rev + ':' + path)


def check(name, data):
    path = ENGINES / name
    if not path.is_file():
        errors.append('Missing ' + name)
    elif path.read_bytes() != data:
        errors.append('Different ' + name)
    checked.add(name)


def graph(source, dest, entry, esp=False):
    # Derive the complete file set from the supplier, including missing modules.
    pending = [entry]
    while pending:
        name = pending.pop()
        if dest + name in checked:
            continue
        if name.startswith(('/', '../')):
            raise ValueError('Import outside supplier tree: ' + name)
        data = (source / name).read_bytes()
        if esp:
            data = re.sub(rb'(?m)^//# sourceMappingURL=[^\n]+\n?$', b'', data)
            data = IMPORT.sub(lambda m: m[0] if m[1].endswith(b'.js') else
                              m[0][:-1] + b'.js' + m[0][-1:], data)
        check(dest + name, data)
        for link in IMPORT.findall(data):
            pending.append(posixpath.normpath(posixpath.join(posixpath.dirname(name), link.decode())))


board = supplier(args.board, 'origin/master')
brick = supplier(args.brickwright, 'origin/main')
for name in ['arm/stm32f0-board.js', 'arm/chip-temperature.js', 'm68k/m68k-machine.js']:
    check(name, board('src/' + Path(name).name))

for file in ['bios.bin', 'bios.asm']:
    check('computers/' + file, board('roms/cpm/' + file))
for name in ['cpm-system', 'kim1-corsham-disk', 'kim1-expansion', 'kim1-k1013', 'kim1-machine',
             'kim1-peripherals', 'kim1-rom.generated', 'kim1-tape', 'w65c02-disasm', 'z80-disasm']:
    data = board('src/' + name + '.js')
    for dep, package in [('upd765', 'pc-emulator'), ('sdcard-spi', 'pc-emulator'), ('nmos6502', 'cpu-cores')]:
        data = data.replace(f"from './{dep}.js'".encode(), f"from '../../{package}/src/{dep}.js'".encode())
    check('computers/' + name + '.js', data)
check('riscv32-uart.js', board('src/riscv32-uart.js'))
check('../pc-emulator/src/compactflash.js', board('src/compactflash.js'))

# Replace only the known RP2040 constructor workaround with a direct import.
machine = board('src/cortex-m0-machine.js')
start = machine.index(b"// rp2040js's `exports`")
end = machine.index(b'\n\nconst FLASH_BASE_DEFAULT', start) + 1
if hashlib.sha256(machine[start:end]).hexdigest() != '1699d76ed51d7665edf70a529a455c32809953b75375959e22579571a338c4a8':
    raise ValueError('Unexpected CortexM0Core loader')
machine = machine[:start] + b'import { CortexM0Core } from "./rp2040js/cortex-m0-core.js";\n' + machine[end:]
check('arm/cortex-m0-machine.js', machine.replace(b'    const CortexM0Core = cortexM0CoreClass();\n', b'', 1))

graph(args.modules / 'rp2040js/dist/esm', 'arm/rp2040js/', 'rp2040.js')
graph(args.modules / 'esp8266js/dist', 'esp8266/', 'esp8266.js', esp=True)
for path in ['cpu/cpu.js', 'cpu/interrupt.js', 'cpu/instruction.js', 'peripherals/gpio.js', 'peripherals/timer.js', 'peripherals/usart.js']:
    data = (args.modules / 'avr8js/dist/esm' / path).read_bytes()
    if path == 'cpu/cpu.js':
        data = data.replace(b"from './interrupt';", b"from './interrupt.js';", 1)
    if path == 'peripherals/timer.js':
        data = data.replace(b"from './gpio';", b"from './gpio.js';", 1)
    check('avr/' + Path(path).name, data)

for dest, package in [('arm/LICENSE-rp2040js', 'rp2040js'), ('avr/LICENSE', 'avr8js'), ('esp8266/LICENSE', 'esp8266js')]:
    check(dest, (args.modules / package / 'LICENSE').read_bytes())

for dest, source, files in [
    ('emu8052', 'emu8052', ['core.wasm', 'core.mjs', 'LICENSE', 'provenance.json']),
    ('pdp11', 'pdp11', ['pdp11.mjs', 'pdp11.wasm', 'Emscripten-AUTHORS.txt', 'Emscripten-LICENSE.txt',
                         'MUSL-COPYRIGHT.txt', 'LICENSE.txt', 'SOURCE-NOTICES.txt',
                         'compiler-rt-LICENSE.txt', 'llvm-libc-LICENSE.txt']),
    ('esp32', 'esp32sim', ['esp32sim.wasm', 'provenance.json']),
    ('m68k', 'musashi', ['musashi.mjs', 'musashi.wasm', 'manifest.json', 'NOTICE.txt',
                         'Emscripten-AUTHORS.txt', 'Emscripten-LICENSE.txt', 'MUSL-COPYRIGHT.txt',
                         'SoftFloat-3e-LICENSE.txt', 'compiler-rt-LICENSE.txt', 'llvm-libc-LICENSE.txt'])
]:
    for name in files:
        check(dest + '/' + name, brick(STATIC + source + '/' + name))
check('emu8052/LICENSE-CrispWright', brick('LICENSE'))
check('emu8052/emu8052-console.patch', brick('scripts/patches/emu8052-console.patch'))
if args.chips:
    chip_pin = (ENGINES / 'chips/UPSTREAM').read_text().strip()
    chips = supplier(args.chips, chip_pin)
    for name in ['bw-chips.mjs', 'bw-chips.wasm', 'manifest.json', 'LICENSE', 'NOTICE', 'LICENSE-MPL-2.0', 'd64.mjs', 'c64-drive8.mjs', 'cpc-drive.mjs']:
        check('chips/' + name, chips('dist/web/' + name))
    chip_src = json.loads(chips('dist/web/manifest.json'))['source']['commit']
    check('chips/bw-chips.c', supplier(args.chips, chip_src)('web/bw-chips.c'))
else:
    print('Skipping chips comparison (supply --chips to verify)')
if args.esp32sim:
    check('esp32/LICENSE', supplier(args.esp32sim, 'HEAD')('LICENSE'))
else:
    print('Skipping esp32/LICENSE (supply --esp32sim to verify)')

for folder in ['pdp11', 'computers', 'arm', 'avr', 'esp8266', 'emu8052', 'esp32', 'm68k']:
    for path in (ENGINES / folder).rglob('*'):
        name = path.relative_to(ENGINES).as_posix()
        if path.is_file() and path.suffix != '.md' and name != 'esp32/LICENSE' and name not in checked:
            errors.append('Unexpected ' + name)
if errors:
    raise SystemExit('\n'.join(errors))
print(len(checked), 'files match suppliers with documented adapter changes')
