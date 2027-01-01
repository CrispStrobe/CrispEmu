// SPDX-License-Identifier: MPL-2.0
import {createRetro, keyCode, joystickBits, CPC_DISK_LIMIT, PRG_LIMIT} from './retro.js'
import {openD64, D64_LIMIT} from './d64.js'
import {createRetroAudio} from './retro-audio.js'
import {showInspector} from './session-layout.js'
import {bundledRetroFirmware, retroExamples} from './retro-firmware.js'

const get = id => document.getElementById(id)
const machine = get('machine'), screen = get('screen')
const status = get('status'), error = get('error')
const media = get('media'), pause = get('pause')
const firmwareSource = get('firmware-source'), example = get('retro-example')
const program = get('prg'), loadProgram = get('load')
const soundButton = get('sound')
const port = get('joystick-port')
const buttons = new Map()
const keys = new Map()
let guest, timer, sound, openingSound, diskMounted = false
let bundledWarmup = 0
let launch = 0, diskRequest = 0, d64Request = 0
let catalog, d64Image, drive8Attached = false
let writableMounted = false, writableSnapshot, saveSequence = 0
function updateD64() {
  const hasPrograms = Boolean(catalog?.entries.length)
  get('d64-entries').hidden = !catalog
  get('d64-program').hidden = !hasPrograms
  get('new-d64').disabled = !guest
  get('copy-d64').disabled = !guest || !d64Image || writableMounted
  get('save-d64').disabled = !writableSnapshot
  get('d64-load').disabled = !hasPrograms || !guest
  get('drive8').disabled = !catalog || !guest
  get('drive8').textContent = drive8Attached ? 'Unmount drive 8' : 'Mount as drive 8'
  get('drive8').setAttribute('aria-pressed', String(drive8Attached))
  get('d64-export').disabled = !hasPrograms
}
function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function joystickPort() {
  return Number(port.value) || (machine.value === 'c64' ? 2 : 1)
}
function updateJoystick() {
  if (!guest) return
  let mask = 0
  for (const bit of [...buttons.values(), ...keys.values()]) mask |= bit
  guest.setJoystick(joystickPort(), mask)
}
function releaseJoystick() {
  buttons.clear()
  keys.clear()
  if (!guest) return
  guest.setJoystick(1, 0)
  if (machine.value === 'c64') guest.setJoystick(2, 0)
}
function updateSound() {
  soundButton.disabled = !guest || Boolean(openingSound)
  soundButton.textContent = sound ? 'Mute sound' : 'Enable sound'
  soundButton.setAttribute('aria-pressed', String(Boolean(sound)))
}
function closeSound() {
  sound?.close().catch(() => {})
  openingSound?.close().catch(() => {})
  sound = openingSound = undefined
  updateSound()
}
function updateDrive(name = '') {
  get('save-disk').disabled = get('eject').disabled = !guest || !diskMounted
  get('disk-status').value = name
}
function updateProgram() {
  loadProgram.disabled = !guest || machine.value !== 'c64' || program.files.length === 0
}
function stop(message) {
  launch++
  diskRequest++
  buttons.clear()
  keys.clear()
  clearInterval(timer)
  timer = undefined
  guest?.close()
  guest = undefined
  drive8Attached = writableMounted = false
  saveSequence = 0
  diskMounted = false
  updateD64()
  updateDrive()
  closeSound()
  firmwareSource.disabled = media.disabled = get('boot').disabled = get('disk').disabled = false
  bundledWarmup = 0
  example.disabled = true
  example.value = ''
  updateProgram()
  get('stop').disabled = pause.disabled = get('fullscreen').disabled = true
  screen.hidden = get('joystick').hidden = get('typing').hidden = true
  pause.textContent = 'Pause'
  if (catalog) showCatalog(catalog, d64Image)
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
    const {drive8Save} = guest.run(1, {onAudio: sound?.push})
    if (bundledWarmup && --bundledWarmup === 0) example.disabled = false
    if (drive8Save && drive8Save.sequence !== saveSequence) {
      saveSequence = drive8Save.sequence
      if (drive8Save.error) {
        error.textContent = drive8Save.error
      } else {
        writableSnapshot = guest.exportDrive8()
        showCatalog(openD64(writableSnapshot), writableSnapshot)
        const operation = {RENAME: 'renamed', COPY: 'copied', SCRATCH: 'scratched', FORMAT: 'formatted', VALIDATE: 'validated'}
        status.value = drive8Save.filename + ' · ' + (operation[drive8Save.type] ? operation[drive8Save.type] + ' on drive 8' : 'saved to drive 8')
        error.textContent = ''
      }
    }
    const {width, height, rgba} = guest.video()
    if (screen.width !== width || screen.height !== height) {
      screen.width = width
      screen.height = height
      screen.style.aspectRatio = machine.value === 'c64' ? width / height : width / (height * 2)
    }
    screen.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0)
  } catch (cause) { failed(cause) }
}
async function localFirmware(id) {
  const os = await file('os')
  const basic = await file('basic')
  if (id === 'c64') return {os, basic, chars: await file('chars', 4096)}
  const upper = []
  for (const slot of [1, 7]) {
    const bytes = await file('upper' + slot)
    if (bytes) upper.push({slot, bytes})
  }
  return {os, basic, upper, amsdos: await file('amsdos')}
}
get('boot').onclick = async () => {
  stop('Loading ROMs…')
  const ticket = launch
  const id = machine.value
  const bundled = firmwareSource.value === 'bundled'
  error.textContent = ''
  firmwareSource.disabled = media.disabled = get('boot').disabled = get('disk').disabled = true
  get('stop').disabled = false
  try {
    const options = bundled ? await bundledRetroFirmware(id) : await localFirmware(id)
    if (id === 'cpc6128') options.disk = await file('disk', CPC_DISK_LIMIT)
    if (ticket !== launch) return
    const loaded = await createRetro(id, options)
    if (ticket !== launch) { loaded.close(); return }
    guest = loaded
    if (bundled) {
      if (id === 'c64') guest.loadProgram()
      bundledWarmup = 60
    }
    updateProgram()
    updateD64()
    get('disk').disabled = false
    pause.disabled = get('fullscreen').disabled = false
    updateSound()
    diskMounted = Boolean(options.disk)
    updateDrive(diskMounted ? get('disk').files[0].name : '')
    port.value = '0'
    port.options[2].hidden = id !== 'c64'
    screen.hidden = get('joystick').hidden = get('typing').hidden = false
    status.value = 'Running'
    showInspector()
    screen.focus()
    timer = setInterval(tick, 20)
  } catch (cause) { if (ticket === launch) failed(cause) }
}
function readyStatus() {
  const local = firmwareSource.value === 'local'
  media.hidden = !local
  status.value = local ? 'Choose local ROM files to boot.' : 'Ready to boot with bundled firmware.'
}
firmwareSource.onchange = () => {
  readyStatus()
  error.textContent = ''
}
machine.onchange = () => {
  stop('')
  readyStatus()
  error.textContent = ''
  get('machine-title').textContent = machine.selectedOptions[0].textContent
  showInspector('setup')
  get('os-label').textContent = machine.value === 'c64' ? 'KERNAL ROM' : 'OS ROM'
  get('drive').hidden = get('cpc').hidden = machine.value !== 'cpc6128'
  get('d64-controls').hidden = get('c64').hidden = machine.value !== 'c64'
  d64Request++
  catalog = d64Image = writableSnapshot = undefined
  get('d64').value = ''
  get('d64-status').value = ''
  updateD64()
}
pause.onclick = () => {
  if (!guest) return
  if (timer !== undefined) {
    clearInterval(timer)
    timer = undefined
    sound?.stop()
    releaseJoystick()
    pause.textContent = 'Resume'
    status.value = 'Paused'
  } else {
    timer = setInterval(tick, 20)
    pause.textContent = 'Pause'
    status.value = 'Running'
    showInspector()
    screen.focus()
  }
}
get('stop').onclick = () => stop('Stopped')
soundButton.onclick = async () => {
  if (sound) { closeSound(); return }
  if (!guest || openingSound) return
  const AudioContext = window.AudioContext || window.webkitAudioContext
  if (!AudioContext) { error.textContent = 'Web Audio is unavailable'; return }
  const ticket = launch
  try {
    const context = new AudioContext()
    const candidate = openingSound = createRetroAudio(context)
    updateSound()
    await context.resume()
    if (launch !== ticket || openingSound !== candidate) return
    sound = candidate
    openingSound = undefined
    updateSound()
    error.textContent = ''
  } catch (cause) {
    if (launch !== ticket) return
    closeSound()
    error.textContent = cause.message
  }
}
get('disk').onchange = async () => {
  if (!guest || machine.value !== 'cpc6128' || !get('disk').files[0]) return
  const active = guest
  const ticket = ++diskRequest
  const name = get('disk').files[0].name
  try {
    const disk = await file('disk', CPC_DISK_LIMIT)
    if (guest !== active || ticket !== diskRequest) return
    active.mountDisk(disk)
    diskMounted = true
    updateDrive(name)
    error.textContent = ''
  } catch (cause) {
    if (guest === active && ticket === diskRequest) {
      get('disk').value = ''
      error.textContent = cause.message
    }
  }
}
get('save-disk').onclick = () => {
  if (!guest || !diskMounted) return
  try {
    const disk = guest.saveDisk()
    download(disk, 'cpc-drive-a.dsk')
    status.value = 'Drive A image exported'
    error.textContent = ''
  } catch (cause) { error.textContent = cause.message }
}
function showCatalog(disk, bytes) {
  const select = get('d64-entry')
  const selected = select.value
  select.replaceChildren()
  for (const {number, name, blocks} of disk.entries) {
    const option = document.createElement('option')
    option.value = number
    option.textContent = number + ' · ' + (name || 'Untitled') + ' · ' + blocks + ' blocks'
    select.append(option)
  }
  if (disk.entries.some(entry => String(entry.number) === selected)) select.value = selected
  catalog = disk
  d64Image = bytes
  const prgFiles = disk.entries.length
  const otherFiles = disk.fileCount - prgFiles
  get('d64-status').value = (disk.title || 'D64') + ' · ' + prgFiles +
    (prgFiles === 1 ? ' PRG file' : ' PRG files') +
    (otherFiles ? ' · ' + otherFiles + (otherFiles === 1 ? ' other file' : ' other files') : '') +
    (writableMounted ? ' · writable' : '')
  updateD64()
}
function mountWritable(create, message) {
  if (!guest || machine.value !== 'c64') return
  try {
    create()
    d64Request++
    writableMounted = drive8Attached = true
    saveSequence = 0
    writableSnapshot = guest.exportDrive8()
    get('d64').value = ''
    showCatalog(openD64(writableSnapshot), writableSnapshot)
    status.value = message
    error.textContent = ''
    screen.focus()
  } catch (cause) { error.textContent = cause.message }
}
get('new-d64').onclick = () => mountWritable(() => guest.newDrive8(), 'Blank writable drive 8 mounted')
get('copy-d64').onclick = () => mountWritable(
  () => guest.mountDrive8(d64Image, {writable: true}),
  'Writable drive 8 copy mounted'
)
get('save-d64').onclick = () => {
  if (!writableSnapshot) return
  download(writableSnapshot, 'c64-drive-8.d64')
  status.value = 'Drive 8 image exported'
}
get('d64').onchange = async () => {
  if (!get('d64').files[0] || machine.value !== 'c64') return
  const ticket = ++d64Request
  try {
    const bytes = await file('d64', D64_LIMIT)
    if (ticket !== d64Request) return
    const disk = openD64(bytes)
    if (drive8Attached) guest.mountDrive8(bytes)
    writableMounted = false
    saveSequence = 0
    showCatalog(disk, bytes)
    error.textContent = ''
    updateD64()
  } catch (cause) {
    if (ticket === d64Request) {
      get('d64').value = ''
      error.textContent = cause.message
    }
  }
}
function selectedPrg() {
  if (!catalog?.entries.length) throw Error('Open a D64 containing a PRG')
  const number = Number(get('d64-entry').value)
  return {bytes: catalog.readPrg(number), name: catalog.entries[number - 1].name}
}
get('d64-export').onclick = () => {
  try {
    const {bytes, name} = selectedPrg()
    const safeName = name.replace(/[^a-z0-9_-]+/gi, '_') || 'program'
    download(bytes, safeName + '.prg')
    error.textContent = ''
  } catch (cause) { error.textContent = cause.message }
}
get('drive8').onclick = () => {
  if (!guest || !d64Image || machine.value !== 'c64') return
  try {
    guest.mountDrive8(drive8Attached ? undefined : d64Image)
    drive8Attached = !drive8Attached
    writableMounted = false
    saveSequence = 0
    showCatalog(catalog, d64Image)
    status.value = drive8Attached ? 'Read-only drive 8 mounted' : 'Drive 8 unmounted'
    error.textContent = ''
    screen.focus()
  } catch (cause) { error.textContent = cause.message }
}
get('d64-load').onclick = () => {
  if (!guest || machine.value !== 'c64') return
  try {
    const {bytes, name} = selectedPrg()
    guest.loadProgram(bytes)
    status.value = (name || 'Program') + ' · PRG loaded'
    error.textContent = ''
  } catch (cause) { error.textContent = cause.message }
}
get('eject').onclick = () => {
  if (!guest || !diskMounted || machine.value !== 'cpc6128') return
  diskRequest++
  guest.ejectDisk()
  diskMounted = false
  get('disk').value = ''
  updateDrive('Drive A empty')
  error.textContent = ''
}
port.onchange = () => {
  releaseJoystick()
  screen.focus()
}
for (const button of get('joystick-pad').querySelectorAll('button')) {
  button.onpointerdown = event => {
    if (!guest) return
    event.preventDefault()
    button.setPointerCapture?.(event.pointerId)
    buttons.set(event.pointerId, Number(button.dataset.mask))
    updateJoystick()
  }
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = event => {
    buttons.delete(event.pointerId)
    updateJoystick()
  }
}
program.onchange = updateProgram
loadProgram.onclick = async () => {
  const session = guest
  if (!session) return
  try {
    const bytes = await file('prg', PRG_LIMIT)
    if (!bytes || guest !== session) return
    session.loadProgram(bytes)
    status.value = 'PRG loaded'
    error.textContent = ''
    showInspector()
    screen.focus()
  } catch (cause) {
    if (guest === session) error.textContent = cause.message
  }
}
example.onchange = () => {
  if (example.disabled || !Object.hasOwn(retroExamples, example.value)) return
  try {
    guest.type(retroExamples[example.value] + '\n')
    error.textContent = ''
    screen.focus()
  } catch (cause) { error.textContent = cause.message }
  example.value = ''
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
  if (port.value !== '0' && Object.hasOwn(joystickBits, event.key)) {
    keys.set(event.key, joystickBits[event.key])
    updateJoystick()
    return
  }
  try { guest.type([event.key]) }
  catch (cause) { error.textContent = cause.message }
}
screen.onkeyup = event => {
  if (!keys.delete(event.key)) return
  event.preventDefault()
  updateJoystick()
}
screen.onblur = () => {
  keys.clear()
  updateJoystick()
}
window.addEventListener('blur', releaseJoystick)
get('typing').onsubmit = event => {
  event.preventDefault()
  const input = get('line')
  try {
    guest?.type(input.value + '\n')
    input.value = ''
    error.textContent = ''
  } catch (cause) { error.textContent = cause.message }
}
const requestedMachine = new URLSearchParams(window.location.search).get('machine')
if (Array.from(machine.options).some(option => option.value === requestedMachine)) {
  machine.value = requestedMachine
  machine.onchange()
}

window.addEventListener('pagehide', () => {
  d64Request++
  stop('Stopped')
})
