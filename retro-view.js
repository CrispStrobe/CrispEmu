// SPDX-License-Identifier: MPL-2.0
import {createRetro, keyCode, CPC_DISK_LIMIT, PRG_LIMIT} from './retro.js'

const get = id => document.getElementById(id)
const machine = get('machine'), screen = get('screen')
const status = get('status'), error = get('error')
const media = get('media'), pause = get('pause')
let guest, timer, launch = 0
function stop(message) {
  launch++
  clearInterval(timer)
  timer = undefined
  guest?.close()
  guest = undefined
  media.disabled = get('boot').disabled = false
  get('stop').disabled = pause.disabled = get('fullscreen').disabled = true
  screen.hidden = get('typing').hidden = get('load').hidden = true
  pause.textContent = 'Pause'
  status.value = message
}
function failed(cause) {
  stop('Stopped')
  error.textContent = cause.message
}
async function file(name, limit = 16384) {
  const selected = get(name).files[0]
  if (!selected) return undefined
  if (!selected.size || selected.size > limit) throw Error(name + ' requires up to ' + limit + ' bytes')
  const data = await selected.arrayBuffer()
  if (data.byteLength !== selected.size) throw Error('Incomplete read for ' + name)
  return new Uint8Array(data)
}
function tick() {
  try {
    guest.run()
    const {width, height, rgba} = guest.video()
    if (screen.width !== width || screen.height !== height) {
      screen.width = width
      screen.height = height
      screen.style.aspectRatio = machine.value === 'c64' ? width / height : width / (height * 2)
    }
    screen.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0)
  } catch (cause) { failed(cause) }
}
get('boot').onclick = async () => {
  stop('Loading ROMs…')
  const ticket = launch
  const id = machine.value
  error.textContent = ''
  media.disabled = get('boot').disabled = true
  get('stop').disabled = false
  try {
    const os = await file('os')
    const basic = await file('basic')
    const upper = []
    if (id === 'cpc6128') {
      for (const slot of [1, 7]) {
        const bytes = await file('upper' + slot)
        if (bytes) upper.push({slot, bytes})
      }
    }
    const prg = id === 'c64' ? await file('prg', PRG_LIMIT) : undefined
    const options = id === 'c64' ? {os, basic, chars: await file('chars', 4096), prg} :
      {os, basic, upper, amsdos: await file('amsdos'), disk: await file('disk', CPC_DISK_LIMIT)}
    if (ticket !== launch) return
    const loaded = await createRetro(id, options)
    if (ticket !== launch) { loaded.close(); return }
    guest = loaded
    pause.disabled = get('fullscreen').disabled = false
    get('load').hidden = !prg
    screen.hidden = get('typing').hidden = false
    status.value = 'Running'
    screen.focus()
    timer = setInterval(tick, 20)
  } catch (cause) { if (ticket === launch) failed(cause) }
}
machine.onchange = () => {
  stop('Supply ROM files to boot.')
  error.textContent = ''
  get('os-label').textContent = machine.value === 'c64' ? 'KERNAL ROM' : 'OS ROM'
  get('cpc').hidden = machine.value !== 'cpc6128'
  get('c64').hidden = machine.value !== 'c64'
}
pause.onclick = () => {
  if (!guest) return
  if (timer !== undefined) {
    clearInterval(timer)
    timer = undefined
    pause.textContent = 'Resume'
    status.value = 'Paused'
  } else {
    timer = setInterval(tick, 20)
    pause.textContent = 'Pause'
    status.value = 'Running'
    screen.focus()
  }
}
get('stop').onclick = () => stop('Stopped')
get('load').onclick = () => {
  try {
    guest?.loadProgram()
    get('load').hidden = true
    status.value = 'PRG loaded'
  } catch (cause) { error.textContent = cause.message }
}
get('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement === screen) await document.exitFullscreen()
    else await screen.requestFullscreen()
    screen.focus()
  } catch (cause) { error.textContent = cause.message }
}
screen.onkeydown = event => {
  if (!guest || event.altKey || event.ctrlKey || event.metaKey || keyCode(machine.value, event.key) === null) return
  event.preventDefault()
  try { guest.type([event.key]) }
  catch (cause) { error.textContent = cause.message }
}
get('typing').onsubmit = event => {
  event.preventDefault()
  const input = get('line')
  try {
    guest?.type(input.value + '\n')
    input.value = ''
    error.textContent = ''
  } catch (cause) { error.textContent = cause.message }
}
window.addEventListener('pagehide', () => stop('Stopped'))
