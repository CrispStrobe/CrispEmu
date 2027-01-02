// SPDX-License-Identifier: MPL-2.0
// Usage: node tools/check-pdos86.mjs [PORTABLE_DIRECTORY]
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = pathToFileURL(resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url))) + '/')
const load = name => import(new URL('pc-emulator/' + name, root))
const {createI80386Target} = await load('src/i80386-target.js')
const {applyMedia} = await load('src/machine-media.js')
const {pcTextBytes} = await load('player/keyboard.js')
const {target, adapter} = await createI80386Target({floppyWriteProtected: true})
const readMedia = name => readFile(new URL('firmware/pc/pdos86/' + name, root))
const {errors} = applyMedia({target, adapter}, {
  bios: await readMedia('at-bios.rom'), floppy: await readMedia('flop360.img')
}, {kind: 'i80386'})
assert.deepEqual(errors, [])
adapter.machine.reset()

function screen() {
  const bytes = target.readMem('mem', 0xb8000, 4000)
  return Array.from({length: 25}, (_, row) => {
    const cells = Array.from({length: 80}, (_, col) => bytes[row * 160 + col * 2])
    return String.fromCharCode(...cells).replace(/[^ -~]/g, ' ').trimEnd()
  }).join('\n').trimEnd()
}
const prompt = 'A:\\]'
function wait(predicate, label, seconds) {
  for (let tick = 0; tick < seconds * 2; tick++) {
    adapter.advanceNs(500_000_000)
    const display = screen()
    if (display.endsWith(prompt) && predicate.test(display)) return
  }
  assert.fail(label + ' failed after ' + seconds + ' seconds of guest time\n' + screen())
}
function command(line, expected) {
  for (const byte of pcTextBytes(line, true)) {
    assert.ok(target.keyIn(byte), 'Guest keyboard rejected ' + byte)
    adapter.advanceNs(50_000_000)
  }
  wait(expected, line, 10)
}

try {
  wait(/Welcome to PCOMM/, 'PDOS/86 boot', 110)
  console.log('PCOMM after ' + (Number(adapter.timeNs()) / 1e9).toFixed(1) + ' guest seconds')
  command('dir', /README[.]TXT +728/i)
  command('type readme.txt', /start bringing across components of UC386/i)
  console.log('DIR and TYPE README.TXT passed via the 386 keyboard and CGA console')
} finally {
  target.destroy?.()
}
