// SPDX-License-Identifier: MPL-2.0
import {createI80386DemoRom} from './pc-emulator/src/i80386-demo-rom.js'
import {setExampleMediaLoader} from './pc-emulator/player/player.js'

const selector = document.getElementById('pc-example')
const hint = document.getElementById('pc-example-hint')

async function readMedia(file, size, signal) {
  const response = await fetch(new URL('./firmware/pc/' + file, import.meta.url), {signal})
  if (!response.ok) throw Error('Could not read bundled media ' + file)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length !== size) throw Error('Bundled media is incomplete: ' + file)
  return bytes
}

function useExample() {
  const name = selector.value
  hint.hidden = name !== 'pdos86'
  if (name === 'keyboard') {
    setExampleMediaLoader(() => ({media: {bios: createI80386DemoRom()}}))
    return
  }
  if (name === 'pdos86') {
    setExampleMediaLoader(async signal => {
      const [bios, floppy] = await Promise.all([
        readMedia('pdos86/at-bios.rom', 65536, signal),
        readMedia('pdos86/flop360.img', 368640, signal)
      ])
      return {media: {bios, floppy}, floppyName: 'PDOS/86', label: 'PDOS/86', speed: '4'}
    })
    return
  }
  setExampleMediaLoader(async signal => ({media: {bios: await readMedia(name + '.rom', 65536, signal)}}))
}

selector.addEventListener('change', useExample)
useExample()
