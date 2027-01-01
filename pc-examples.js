// SPDX-License-Identifier: MPL-2.0
import {createI80386DemoRom} from './pc-emulator/src/i80386-demo-rom.js'
import {setExampleRomLoader} from './pc-emulator/player/player.js'

const selector = document.getElementById('pc-example')

function useExample() {
  const name = selector.value
  if (name === 'keyboard') {
    setExampleRomLoader(createI80386DemoRom)
    return
  }
  setExampleRomLoader(async signal => {
    const response = await fetch(new URL('./firmware/pc/' + name + '.rom', import.meta.url), {signal})
    if (!response.ok) throw Error('Could not read the bundled example ROM')
    const rom = new Uint8Array(await response.arrayBuffer())
    if (rom.length !== 65536) throw Error('The bundled example ROM is incomplete')
    return rom
  })
}

selector.addEventListener('change', useExample)
useExample()
