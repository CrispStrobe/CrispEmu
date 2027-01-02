// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {createI80386Target} from './pc-emulator/src/i80386-target.js'
import {serve} from './crispemu.js'

test('launcher routes CPU and PC commands from another working directory', () => {
  const run = (...args) => execFileSync(process.execPath, [import.meta.dirname + '/crispemu.js', ...args],
    {cwd: import.meta.dirname + '/tools', timeout: 30000, encoding: 'utf8'})
  assert.equal(JSON.parse(run('countdown', '8')).length, 3)
  assert.equal(JSON.parse(run('trace', '--cpu', 'Z80', '--at', '24')).selected.flags.Z, 1)
  assert.match(run('rom', '--help'), /bw-cpu-run/)
  assert.equal(run('pc', '--demo', '--guest-ms', '8', '--serial-in', '4:88'), '386 demo ready\r\nX')
})

test('loopback GUI serves the players and WASM without exposing project files', async t => {
  const server = await serve(0)
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  for (const path of ['', 'pc.html', 'app.css', 'countdown.html', 'session-layout.js', 'trace.html', 'lab.html', 'lab-worker.js', 'engines/stc/emu8051.wasm', 'cpu-cores/demo/index.html', 'pc-emulator/player/index.html']) {
    const page = await fetch(url + path)
    assert.equal(page.status, 200, path)
    if (path.endsWith('.html')) assert.match(page.headers.get('content-type'), /text\/html/)
  }
  for (const path of ['firmware/cpc/cpc-firmware.rom', 'firmware/pc/cga-bars.rom', 'firmware/pc/pdos86/flop360.img', 'firmware/c64/compact-c64.prg']) {
    const rom = await fetch(url + path)
    assert.equal(rom.status, 200)
    assert.equal(rom.headers.get('content-type'), 'application/octet-stream')
  }
  const wasm = await fetch(url + 'pc-emulator/wasm/i80386-ram-bridge.wasm')
  assert.equal(wasm.headers.get('content-type'), 'application/wasm')
  await WebAssembly.compileStreaming(wasm)
  for (const path of ['.git/config', 'package.json', 'crispemu.js', 'tools/node-sums.txt'])
    assert.equal((await fetch(url + path)).status, 404)
  await assert.rejects(serve(-1))
})

test('NES library entry serves the player, emulator and original cartridge', async t => {
  const server = await serve(0)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/'
  assert.match(await (await fetch(base)).text(), /href="\.\/crispnes\/web\/player\.html"/)
  const page = await fetch(base + 'crispnes/web/player.html')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<canvas id="screen"/)
  for (const file of ['player.mjs', 'session.mjs', 'player.css']) {
    assert.equal((await fetch(base + 'crispnes/web/' + file)).status, 200)
  }
  const wasm = await fetch(base + 'crispnes/dist/web/crispnes.wasm')
  await WebAssembly.compileStreaming(wasm)
  const rom = await fetch(base + 'crispnes/tests/demo_rom/crispnes_demo.nes')
  assert.equal(rom.headers.get('content-type'), 'application/octet-stream')
  const {openCartridge} = await import('./crispnes/web/session.mjs')
  const running = await openCartridge(new Uint8Array(await rom.arrayBuffer()))
  try {
    for (let frame = 0; frame < 10; frame++) running.step()
    assert.ok(running.pixels().some((value, i) => i % 4 !== 3 && value > 0))
  } finally {
    running.close()
  }
})

test('library C64 engine links serve two independent cores and the open ROM set', async t => {
  const server = await serve(0)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/'
  const library = await (await fetch(base)).text()
  assert.match(library, /href="\.\/crispc64\/web\/player\.html"/)
  assert.match(library, /href="\.\/retro\.html\?machine=c64"/)
  await WebAssembly.compileStreaming(await fetch(base + 'crispc64/dist/web/crispc64.wasm'))
  for (const [file, size] of [['basic.bin', 8192], ['kernal.bin', 8192], ['chargen.bin', 4096]]) {
    const response = await fetch(base + 'crispc64/roms/' + file)
    assert.equal(response.status, 200)
    assert.equal((await response.arrayBuffer()).byteLength, size)
  }
  assert.equal((await fetch(base + 'crispnes/web/vendor/jsnes/jsnes.min.js')).status, 200)
})

test('local GUI serves the lab adapters and their dependency graphs', async t => {
  const server = await serve(0)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/'
  const visited = new Set()
  async function visit(url) {
    if (visited.has(url)) return
    visited.add(url)
    const result = await fetch(url)
    assert.equal(result.status, 200, url)
    assert.match(result.headers.get('content-type'), /javascript/)
    for (const [, path] of (await result.text()).matchAll(/(?:from\s+|import\()['"](\.[^'"]+\.m?js)['"]/g)) {
      await visit(new URL(path, url).href)
    }
  }
  await visit(base + 'lab.js')
  assert.ok(visited.has(base + 'cpu-cores/src/w65c02.js'))
  assert.ok(visited.has(base + 'engines/trainers/i8155.js'))
})

test('the bundled PDOS BIOS delivers AT keyboard interrupts to the BIOS key buffer', async () => {
  const {adapter, target} = await createI80386Target({})
  try {
    adapter.loadBiosRom(await readFile(new URL('./firmware/pc/pdos86/at-bios.rom', import.meta.url)))
    adapter.machine.reset()
    adapter.advanceNs(200_000_000)
    assert.equal(target.keyIn(0x20), true)
    adapter.advanceNs(140_000_000)
    assert.equal(target.readMem('mem', 0x41c, 1)[0], 0x20)
    assert.equal(target.readMem('mem', 0x41e, 1)[0], 'd'.charCodeAt(0))
  } finally { target.destroy?.() }
})
