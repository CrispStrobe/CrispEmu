// SPDX-License-Identifier: MPL-2.0
// Check a local Crispwright checkout with its locked dependencies installed.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const [appPath, boardPath, exportPath] = process.argv.slice(2)
if (!appPath || !boardPath) throw Error('Usage: node tools/check-shared-cpm.mjs CRISPWRIGHT CW_BOARD_GIT [PORTABLE_EXPORT]')
const emu = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const portable = exportPath ? resolve(exportPath) : emu
const {createLab} = await import(pathToFileURL(join(portable, 'lab.js')))
const app = resolve(appPath)
const lib = join(app, 'overlay/scratch-gui/src/lib')
const fromApp = path => import(pathToFileURL(join(lib, path)))
const appRequire = createRequire(join(app, 'package.json'))
const boardSrc = dirname(appRequire.resolve('cw-board/z80-machine.js'))
const pins = JSON.parse(readFileSync(join(app, 'vendor-pins.json'), 'utf8'))
const pin = pins['cw-board']
assert.match(pin, /^[a-f0-9]{40}$/)
const upstream = path => execFileSync('git', ['-C', boardPath, 'show', pin + ':' + path])
const pending = ['z80-machine.js', 'cpm-system.js', 'z80-disasm.js']
const compared = new Set()
while (pending.length) {
  const name = pending.pop()
  if (compared.has(name)) continue
  const expected = upstream('src/' + name)
  const local = ['cpm-system.js', 'z80-disasm.js'].includes(name) ? 'engines/computers/' : 'pc-emulator/src/'
  assert.deepEqual(readFileSync(join(portable, local, name)), expected, 'CrispEmu ' + name)
  assert.deepEqual(readFileSync(join(boardSrc, name)), expected, 'Crispwright ' + name)
  for (const [, dependency] of expected.toString().matchAll(/(?:from\s+|import\s*\(\s*)['"]\.\/([^'"]+)['"]/g)) {
    pending.push(dependency)
  }
  compared.add(name)
}
console.log('Shared cw-board revision', pin, 'matched across', compared.size, 'runtime modules')

const rom = name => new Uint8Array(readFileSync(join(app, 'overlay/scratch-gui/static/roms', name)))
const bios = upstream('roms/cpm/bios.bin')
assert.deepEqual(Buffer.from(rom('cpm-bios.bin')), bios)
assert.deepEqual(readFileSync(join(portable, 'engines/computers/bios.bin')), bios)
const system = rom('cpm22-64k.bin')
const {runCpmCom} = await fromApp('bw-machines/run-machine.js')
const {lessonMachines} = await fromApp('bw-machines/lessons.js')
const {createDebugRunner} = await fromApp('bw-debug/debug-runner.js')
const {reopenCpmDrive} = await fromApp('bw-machines/cpm-drive-image.js')

// BDOS 1 reads and echoes a key, BDOS 2 prints '!', then RET returns to CCP.
const {assembleZ80} = await import(pathToFileURL(join(boardSrc, 'z80-assemble.js')))
const {bytes: program} = assembleZ80(`
    ld c, 1
    call 5
    ld e, 33
    ld c, 2
    call 5
    ret
`, {origin: 0x100})
const config = lessonMachines('en').find(row => row.config.id === 'lesson-cpm-z80').config
const {detail} = await runCpmCom(config, program, {controllerConsole: true, dispatch() {}})
assert.equal(detail.profile, 'cpm-system')
assert.equal(detail.machineView, 'controller')

let callback, runner
globalThis.document = {baseURI: 'http://localhost/'}
globalThis.requestAnimationFrame = fn => { callback = fn; return 1 }
globalThis.cancelAnimationFrame = () => { callback = null }
globalThis.fetch = async url => new Response(rom(new URL(url).pathname.split('/').at(-1)))

async function attach(bootMedia) {
  runner?.destroy()
  runner = createDebugRunner({targetKind: 'z80', bootMedia})
  await runner.start({paused: true})
  assert.equal(runner.state().phase, 'paused', runner.state().message)
  return runner
}
function pumpUntil(predicate, description) {
  for (let frame = 0; frame < 300 && !predicate(); frame++) {
    assert.ok(callback, description + ' · frame scheduler stopped')
    callback()
  }
  assert.ok(predicate(), description)
}
const output = () => (runner.state().serialOutput || []).join('\n')
const atPrompt = () => /A>\s*$/.test(output())

try {
  await attach(detail)
  runner.resume()
  assert.equal(runner.toggleAddressBreakpoint(0x100), true)
  pumpUntil(() => runner.state().phase === 'paused', 'program entry breakpoint')
  assert.equal(runner.state().session.why?.cause, 'breakpoint')
  runner.toggleAddressBreakpoint(0x100)
  runner.sendSerial('Q')
  runner.resume()
  pumpUntil(() => /Q!/.test(output()) && atPrompt(), 'Controller key reached the program')
  runner.sendSerial('REN CHECK.COM=' + detail.cpmLaunch + '.COM\r')
  pumpUntil(() => /REN CHECK\.COM=/.test(output()) && atPrompt(), 'CP/M renamed its program')
  const saved = runner.cpmDrive.capture()

  const standalone = await createLab('cpm64k', program, {diskImage: saved})
  assert.match(standalone.runToPrompt().display, /A>$/)
  standalone.input('CHECK')
  const stop = standalone.runToPrompt({breakpoint: '100'})
  assert.equal(stop.reason, 'breakpoint')
  assert.equal(stop.registers.pc, 0x100)
  standalone.input('R')
  assert.match(standalone.runToPrompt().display, /R!/)
  standalone.input('REN ROUND.COM=CHECK.COM')
  assert.match(standalone.runToPrompt().display, /A>$/)

  await reopenCpmDrive(new File([standalone.saveDisk()], 'roundtrip.img'), {
    read: runner.cpmDrive.read, isCurrent: () => true, boot: attach, detail
  })
  runner.resume()
  pumpUntil(atPrompt, 'reopened disk reached CP/M prompt')
  runner.sendSerial('ROUND\rS')
  pumpUntil(() => /S!/.test(output()) && atPrompt(), 'reopened program and Controller key')
  console.log('Code launch, Controller input, debugger breakpoints and two-way CP/M drive exchange passed')
} finally {
  runner?.destroy()
}
