// SPDX-License-Identifier: MPL-2.0
// Usage: JSDOM_PATH=... node tools/check-retro-dom.mjs PORTABLE_DIRECTORY ROM_DIRECTORY
import assert from 'node:assert/strict'
import {diskWithByte, d64Fixture} from './retro-fixtures.mjs'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [bundle, roms] = process.argv.slice(2)
if (!bundle || !roms) throw Error('Provide the portable directory and Crispwright static ROM directory')
const {JSDOM} = createRequire(import.meta.url)(process.env.JSDOM_PATH || 'jsdom')
const dom = new JSDOM(readFileSync(join(bundle, 'retro.html'), 'utf8'), {url: 'http://localhost/retro.html?machine=c64'})
const {window} = dom
globalThis.window = window
globalThis.document = window.document
const fetchNetwork = globalThis.fetch
globalThis.fetch = (input, ...args) => input instanceof URL && input.protocol === 'file:' ?
  Promise.resolve(new Response(readFileSync(input))) : fetchNetwork(input, ...args)
globalThis.ImageData = class {
  constructor(pixels, width, height) {
    assert.equal(pixels.length, width * height * 4)
    this.pixels = pixels
  }
}
let timer, rendered, context
window.AudioContext = class {
  constructor() {
    context = this
    this.state = 'suspended'
    this.currentTime = 0
    this.sources = []
  }
  async resume() { this.state = 'running' }
  async close() { this.state = 'closed' }
  createGain() { return {gain: {}, connect() {}, disconnect() {}} }
  createBuffer(channels, count, rate) {
    assert.equal(channels, 1)
    assert.equal(rate, 44100)
    assert.ok(count > 0)
    return {duration: count / rate, copyToChannel(samples) { assert.equal(samples.length, count) }}
  }
  createBufferSource() {
    const source = {
      start(time) { this.time = time },
      stop() { this.stopped = true },
      connect() {}, disconnect() {}
    }
    this.sources.push(source)
    return source
  }
}
globalThis.setInterval = fn => { timer = fn; return 1 }
globalThis.clearInterval = () => { timer = undefined }
window.HTMLCanvasElement.prototype.getContext = () => ({putImageData(image) {
  rendered = image.pixels
}})
await import(pathToFileURL(resolve(bundle, 'retro-view.js')))
const $ = id => document.getElementById(id)
assert.equal($('machine').value, 'c64')
assert.equal($('machine-title').textContent, 'Commodore 64')
assert.equal($('setup').hidden, false)
$('media-toggle').click()
assert.equal($('media-panel').hidden, false)
assert.equal($('setup').hidden, true)
$('media-toggle').click()
assert.equal($('inspector').hidden, true)
function inputFile(id, name, bytes) {
  Object.defineProperty($(id), 'files', {configurable: true, value: [
    {name, size: bytes.length, arrayBuffer: async () => bytes.buffer}
  ]})
}
function media(id, name) {
  inputFile(id, name, Uint8Array.from(readFileSync(join(roms, name))))
}
function tick(count) {
  for (let frame = 0; frame < count; frame++) {
    assert.equal(typeof timer, 'function', $('error').textContent)
    timer()
  }
  assert.equal($('error').textContent, '')
}

for (const machine of ['cpc6128', 'c64']) {
  $('machine').value = machine
  $('machine').onchange()
  assert.equal($('firmware-source').value, 'bundled')
  assert.equal($('media').hidden, true)
  assert.equal($('load').disabled, true)
  await $('boot').onclick()
  assert.equal($('status').value, 'Running')
  assert.equal($('firmware-source').disabled, true)
  assert.equal($('retro-example').disabled, true)
  tick(60)
  assert.equal($('retro-example').disabled, false)
  const before = rendered
  $('retro-example').value = 'arithmetic'
  $('retro-example').onchange()
  tick(100)
  assert.notDeepEqual(rendered, before)
  $('stop').click()
  assert.equal($('retro-example').disabled, true)
  console.log(machine, 'bundled firmware boot and BASIC example passed')
}

$('firmware-source').value = 'local'
$('firmware-source').onchange()
assert.equal($('media').hidden, false)

for (const machine of ['cpc6128', 'c64']) {
  $('machine').value = machine
  $('machine').onchange()
  const cpc = machine === 'cpc6128'
  if (cpc) {
    media('os', 'cpc-open/cpc-firmware.rom')
    media('basic', 'cpc-open/crispbasic-cpc.rom')
    media('upper1', 'cpc-open/crispbasic-cpc-asm.rom')
    media('upper7', 'cpc-open/cpc-ext.rom')
  } else {
    media('os', 'c64-open/kernal.bin')
    media('basic', 'c64-open/basic.bin')
    media('chars', 'c64-open/chargen.bin')
    media('prg', 'c64-open/compact-c64.prg')
    const {image, program} = d64Fixture()
    inputFile('d64', 'programs.d64', image)
    await $('d64').onchange()
    assert.equal($('d64-entry').options.length, 2)
    assert.equal($('d64-load').disabled, true)
    assert.equal($('d64-export').disabled, false)
    let prgUrl
    const clickAnchor = window.HTMLAnchorElement.prototype.click
    window.HTMLAnchorElement.prototype.click = function() { prgUrl = this.href }
    try { $('d64-export').click() }
    finally { window.HTMLAnchorElement.prototype.click = clickAnchor }
    assert.deepEqual(new Uint8Array(await (await fetch(prgUrl)).arrayBuffer()), program)
    inputFile('d64', 'invalid.d64', new Uint8Array(512))
    await $('d64').onchange()
    assert.match($('error').textContent, /D64 image/)
    assert.equal($('d64-status').value, 'CRISPEMU · 2 PRG files · 2 other files')
  }
  await $('boot').onclick()
  assert.equal($('status').value, 'Running')
  assert.equal($('inspector').hidden, true)
  $('media-toggle').click()
  assert.equal($('media-panel').hidden, false)
  $('media-toggle').click()
  tick(150)
  assert.equal($('screen').width, cpc ? 768 : 392)
  assert.equal($('screen').height, 272)
  const before = rendered
  $('line').value = cpc ? 'PRINT 42' : 'print 42'
  $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
  tick(90)
  assert.notDeepEqual(rendered, before)
  await $('sound').onclick()
  assert.equal($('sound').getAttribute('aria-pressed'), 'true')
  tick(3)
  assert.ok(context.sources.length > 0)
  assert.equal(context.sources[0].time, 0.035)
  const screen = $('screen')
  $('joystick-port').value = cpc ? '1' : '2'
  $('joystick-port').onchange()
  assert.equal(screen.dispatchEvent(new window.KeyboardEvent('keydown', {key: ' ', cancelable: true})), false)
  assert.equal(screen.dispatchEvent(new window.KeyboardEvent('keyup', {key: ' ', cancelable: true})), false)
  const fire = $('joystick-pad').querySelector('[data-mask="16"]')
  fire.onpointerdown({pointerId: 1, preventDefault() {}})
  fire.onpointercancel({pointerId: 1})
  if (cpc) {
    inputFile('disk', 'new.dsk', diskWithByte(42))
    await $('disk').onchange()
    assert.equal($('disk-status').value, 'new.dsk')
    inputFile('disk', 'bad.dsk', new Uint8Array(512))
    await $('disk').onchange()
    assert.match($('error').textContent, /rejected/)
    assert.equal($('disk-status').value, 'new.dsk')
    let url
    const clickAnchor = window.HTMLAnchorElement.prototype.click
    window.HTMLAnchorElement.prototype.click = function() { url = this.href }
    try { $('save-disk').click() }
    finally { window.HTMLAnchorElement.prototype.click = clickAnchor }
    assert.equal($('status').value, 'Drive A image exported')
    assert.deepEqual(new Uint8Array(await (await fetch(url)).arrayBuffer()), diskWithByte(42))
    $('eject').click()
    assert.equal($('disk-status').value, 'Drive A empty')
  }
  $('pause').click()
  assert.ok(context.sources.every(source => source.stopped))
  assert.equal($('status').value, 'Paused')
  assert.equal(timer, undefined)
  if (!cpc) {
    await $('load').onclick()
    assert.equal($('status').value, 'PRG loaded')
    $('d64-entry').value = '1'
    $('d64-load').click()
    assert.equal($('status').value, 'RUN ME · PRG loaded')
  }
  $('pause').click()
  tick(1)
  if (!cpc) {
    $('drive8').click()
    assert.equal($('drive8').getAttribute('aria-pressed'), 'true')
    assert.equal($('status').value, 'Read-only drive 8 mounted')
    const beforeLoad = rendered
    $('line').value = 'load"$",8'
    $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
    tick(120)
    $('line').value = 'list'
    $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
    tick(90)
    assert.notDeepEqual(rendered, beforeLoad)
    $('drive8').click()
    assert.equal($('drive8').getAttribute('aria-pressed'), 'false')
    assert.equal($('status').value, 'Drive 8 unmounted')
    $('new-d64').click()
    assert.equal($('status').value, 'Blank writable drive 8 mounted')
    $('line').value = 'save"run me",8'
    $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
    tick(120)
    assert.equal($('status').value, 'RUN ME · saved to drive 8')
    assert.match($('d64-status').value, /1 PRG file · writable/)
    let url
    const clickAnchor = window.HTMLAnchorElement.prototype.click
    window.HTMLAnchorElement.prototype.click = function() { url = this.href }
    try { $('save-d64').click() }
    finally { window.HTMLAnchorElement.prototype.click = clickAnchor }
    const imageBytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
    assert.equal(imageBytes.byteLength, 174848)
    assert.match(String.fromCharCode(...imageBytes.subarray(0x16600, 0x16700)), /RUN ME/)
    $('drive8').click()
    $('copy-d64').click()
    assert.equal($('status').value, 'Writable drive 8 copy mounted')
    $('line').value = 'save"second",8'
    $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
    tick(120)
    assert.equal($('status').value, 'SECOND · saved to drive 8')
    assert.match($('d64-status').value, /2 PRG files · writable/)
    for (const command of ['open2,8,2,"notes,s,w"', 'print#2,"alpha"', 'close2']) {
      $('line').value = command
      $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
      tick(180)
    }
    assert.equal($('status').value, 'NOTES · saved to drive 8')
    assert.match($('d64-status').value, /2 PRG files · 1 other file · writable/)


  }
  $('stop').click()
  assert.equal(timer, undefined)
  assert.equal($('screen').hidden, true)
  assert.equal(context.state, 'closed')
  console.log(machine, 'boot, video, keyboard, input controls, audio and stop passed')
}
dom.window.close()
