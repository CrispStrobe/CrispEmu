// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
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
  for (const path of ['firmware/cpc/cpc-firmware.rom', 'firmware/pc/cga-bars.rom', 'firmware/c64/compact-c64.prg']) {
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
