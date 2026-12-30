// SPDX-License-Identifier: MPL-2.0
// Usage: JSDOM_PATH=... node tools/check-retro-dom.mjs PORTABLE_DIRECTORY ROM_DIRECTORY
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [bundle, roms] = process.argv.slice(2)
if (!bundle || !roms) throw Error('Provide the portable directory and Crispwright static ROM directory')
const {JSDOM} = createRequire(import.meta.url)(process.env.JSDOM_PATH || 'jsdom')
const dom = new JSDOM(readFileSync(join(bundle, 'retro.html'), 'utf8'))
const {window} = dom
globalThis.window = window
globalThis.document = window.document
globalThis.ImageData = class {
  constructor(pixels, width, height) {
    assert.equal(pixels.length, width * height * 4)
    this.pixels = pixels
  }
}
let timer, rendered
globalThis.setInterval = fn => { timer = fn; return 1 }
globalThis.clearInterval = () => { timer = undefined }
window.HTMLCanvasElement.prototype.getContext = () => ({putImageData(image) {
  rendered = image.pixels
}})
await import(pathToFileURL(resolve(bundle, 'retro-view.js')))
const $ = id => document.getElementById(id)
function media(id, name) {
  const bytes = Uint8Array.from(readFileSync(join(roms, name)))
  Object.defineProperty($(id), 'files', {configurable: true, value: [
    {size: bytes.length, arrayBuffer: async () => bytes.buffer}
  ]})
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
  }
  await $('boot').onclick()
  assert.equal($('status').value, 'Running')
  tick(150)
  assert.equal($('screen').width, cpc ? 768 : 392)
  assert.equal($('screen').height, 272)
  const before = rendered
  $('line').value = cpc ? 'PRINT 42' : 'print 42'
  $('typing').dispatchEvent(new window.Event('submit', {cancelable: true}))
  tick(90)
  assert.notDeepEqual(rendered, before)
  $('pause').click()
  assert.equal($('status').value, 'Paused')
  assert.equal(timer, undefined)
  if (!cpc) {
    $('load').click()
    assert.equal($('status').value, 'PRG loaded')
  }
  $('pause').click()
  tick(1)
  $('stop').click()
  assert.equal(timer, undefined)
  assert.equal($('screen').hidden, true)
  console.log(machine, 'boot, video, keyboard, pause and stop passed')
}
dom.window.close()
