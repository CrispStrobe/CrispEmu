// SPDX-License-Identifier: MPL-2.0
import {RL02_BYTES, rl02Demo, validateV7Command} from './pdp11.js'
import {CPM_DISK_SIZE} from './engines/computers/cpm-system.js'
import {hexFileLimit} from './intel-hex.js'
import {ESP32_ROM_LIMIT} from './esp32.js'
import {loadIntelHex, acceptsIntelHex, inputPrompt, imageLimit, profiles} from './lab.js'
import {isWired} from './boards.js'
import {listings} from './trainers.js'
import {parseBytes} from './trace.js'

const get = id => document.getElementById(id)
const cpu = get('cpu'), bytes = get('bytes')
const hex = n => n.toString(16).toUpperCase().padStart(2, '0')
let system, diskImage, extra, flash, rom, worker, timer, version = 0
let v7Ready = false
function v7Controls(running) {
  get('v7-start').disabled = running
  get('v7-stop').disabled = !worker
  get('v7-save').disabled = get('v7-command').disabled = get('v7-send').disabled = running || !v7Ready
}
function showMediaMode() {
  const console = get('v7-mode').checked
  get('v7-console').hidden = !console
  get('step-controls').hidden = get('step-results').hidden = console
  get('boot').disabled = console
  get('file').disabled = console || get('boot').checked
  v7Controls(false)
}
function busy(on) {
  get('reply').hidden = true
  get('step').disabled = get('run').disabled = on
  get('stop').disabled = !on
  get('prompt-run').disabled = get('inspect').disabled = on
  get('save-disk').disabled = on || !worker || !(system || diskImage)
  if (!on) clearTimeout(timer)
}
function clear(message = 'Ready') {
  version++
  worker?.terminate()
  worker = null
  v7Ready = false
  v7Controls(false)
  busy(false)
  get('registers').replaceChildren()
  get('bus-section').hidden = true
  get('bus').textContent = ''
  get('screen').hidden = true
  get('inspection').textContent = ''
  get('panel').value = ''
  get('status').value = message
  get('events').textContent = get('error').textContent = ''
}
function fail(message) {
  clear('Stopped')
  get('error').textContent = message
}
function startDeadline() {
  clearTimeout(timer)
  timer = setTimeout(() => fail('Instruction deadline exceeded'), cpu.value === 'pdp11' ? 45000 : 15000)
}
function downloadDisk(disk, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([disk], {type: 'application/octet-stream'}))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function show(state) {
  if (state.initialized) {
    get('status').value = 'SIMH ready · running…'
    startDeadline()
    return
  }
  if (!state.disk) busy(false)
  if (state.error) return fail(state.error)
  if (state.disk) {
    downloadDisk(state.disk, 'drive-a.dsk')
    return
  }
  get('error').textContent = state.fault || ''
  const decimal = state.id === 'cardiac'
  get('format').textContent = 'Registers · ' + (decimal ? 'decimal' : 'hex')
  get('panel').value = state.display || (state.segments ? 'Segment masks · ' + state.segments.map(hex).join(' ') : '')
  const screen = get('screen')
  screen.hidden = !state.video
  if (state.video) {
    const {width, height, rgba} = state.video
    screen.width = width
    screen.height = height
    screen.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0)
  }
  const lines = []
  if (state.change) lines.push('Watch $' + hex(state.change.address) + '  $' + hex(state.change.before) + ' → $' + hex(state.change.after))
  if (state.instruction) lines.push('Next  ' + state.instruction)
  if (state.memory) lines.push(state.memory.space + ' $' + hex(state.memory.start) + '  ' + state.memory.bytes.map(hex).join(' '))
  if (state.history) lines.push('PC  ' + state.history.map(hex).join(' → '))
  get('inspection').textContent = lines.join('\n')
  const wake = (state.id === 'i8085' && state.reason === 'halted') ||
    (state.id === 'cdp1802' && state.reason === 'waiting')
  const serial = (wake || ['ready', 'limit', 'breakpoint', 'watchpoint'].includes(state.reason)) && inputPrompt(state.id)
  if (serial || (state.reason === 'waiting' && ['cardiac', 'microtronic'].includes(state.id))) {
    get('prompt').textContent = serial || (decimal ? 'Input card (−999 to 999)' : 'Key (0–F)')
    get('reply').hidden = false
    get('answer').value = ''
    if (!serial) get('answer').focus()
  }
  const stats = [state.reason, state.steps === 1 ? '1 step' : state.steps + ' steps']
  if (state.transfers) {
    stats.push(state.ticks + ' ' + state.unit)
    get('bus-section').hidden = false
    const bus = get('bus')
    bus.textContent = state.transfers.map(t =>
      '#' + t.tick + '  ' + t.kind + '  $' + hex(t.address) + '  ' + t.width + ' B' +
      (t.value == null ? '' : '  $' + hex(t.value)) + (t.waits ? '  waits ' + t.waits : '')
    ).join('\n') || 'No completed transfers'
    bus.scrollTop = bus.scrollHeight
  }
  if (state.boot) stats.push('Boot · ' + state.boot.toUpperCase())
  if (state.firmware) stats.push(state.firmware.format + (state.firmware.boot ? ' · ' + state.firmware.boot : '') + ' · entry $' + hex(state.firmware.entry))
  if (state.bufferedUntil != null) stats.push('Buffered to step ' + state.bufferedUntil)
  if (state.cycles != null) stats.push(state.cycles + ' cycles')
  if (state.retired != null) stats.push(state.retired + ' retired')
  if (state.flash) stats.push(state.flash / 1024 + ' KiB code')
  if (state.timing) stats.push(state.timing.predicted + ' predicted, ' + state.timing.fellBack + ' fallback')
  get('status').value = stats.join(' · ')
  get('registers').replaceChildren()
  for (const [name, value] of Object.entries(state.registers)) {
    if (typeof value !== 'number') continue
    const code = document.createElement('code')
    const b = document.createElement('b')
    b.textContent = decimal ? value : hex(value)
    code.append(name.toUpperCase() + ' ', b)
    get('registers').append(code)
  }
  const out = get('events')
  out.textContent = state.events.map(e => '#' + e.step + '  ' + e.port + (decimal ? '  ' + e.value : '  $' + hex(e.value) + '  (' + e.value + ')')).join('\n') || 'No output yet'
  out.scrollTop = out.scrollHeight
}
function execute(limit, input, prompt = false) {
  version++
  try {
    if (!Number.isInteger(limit) || limit < 0 || limit > 10000) throw Error('Choose 1–10000 steps')
    const message = {limit, input, prompt, debug: {watch: get('watch').value.trim(), breakpoint: get('breakpoint').value.trim(),
      memory: get('memory').value.trim(), history: get('history').checked}}
    if (!worker) {
      message.id = cpu.value
      if (system || diskImage) message.options = {system, diskImage}
      if (isWired(cpu.value)) message.options = {
        phase: get('phase').checked, solver: get('solver').value,
        disconnect: get('disconnect').checked, hold: get('hold').valueAsNumber
      }
      const firmware = extra && cpu.value.startsWith('esp32')
      const boot = cpu.value === 'pdp11' && get('boot').checked
      if (extra) message.options = firmware ? {firmware: true, flash, rom} : {diskImage: extra, boot}
      if (boot) message.bytes = null
      else if (firmware) message.bytes = extra
      else if (diskImage) message.bytes = parseBytes(profiles.cpm64k[1])
      else message.bytes = listings[cpu.value] ? bytes.value : parseBytes(bytes.value, imageLimit(cpu.value))
      const active = worker = new Worker(new URL('./lab-worker.js', import.meta.url))
      active.onmessage = event => { if (worker === active) show(event.data) }
      active.onerror = event => { if (worker === active) fail(event.message || 'Worker failed') }
    }
    busy(true)
    get('status').value = message.id === 'pdp11' ? 'Starting SIMH…' : 'Running…'
    startDeadline()
    worker.postMessage(message)
  } catch (error) { fail(error.message) }
}
function example() {
  clear()
  const [, program, hint] = profiles[cpu.value]
  get('watch').value = get('breakpoint').value = get('memory').value = ''
  get('history').checked = false
  get('history').disabled = get('breakpoint').disabled = cpu.value.startsWith('esp32')
  get('memory').disabled = Boolean(listings[cpu.value])
  get('prompt-run').hidden = true
  resetExtra()
  showMediaMode()
  diskImage = system = undefined
  get('flash-label').hidden = !cpu.value.startsWith('esp32')
  get('ihex-label').hidden = !acceptsIntelHex(cpu.value)
  get('extra-media').hidden = cpu.value !== 'pdp11' && !cpu.value.startsWith('esp32')
  get('extra-label').textContent = cpu.value === 'pdp11' ? 'Read-only RL02 disk' :
    cpu.value === 'esp32' ? 'Xtensa ROM ELF' : 'ESP application BIN'
  get('extra-status').textContent = ''
  get('eject').hidden = true
  bytes.parentElement.hidden = false
  get('media').textContent = 'Supply a system to build a new disk or mount an existing CP/M disk.'
  bytes.disabled = get('file').disabled = false
  get('disk').value = ''
  get('system').value = ''
  get('system-label').hidden = cpu.value !== 'cpm64k'
  get('wiring').hidden = !isWired(cpu.value)
  get('phase').checked = get('disconnect').checked = false
  get('hold').value = '0'
  const listing = listings[cpu.value]
  get('program-label').textContent = listing ? 'Program listing' : 'Program · hex bytes'
  get('open-label').textContent = listing ? 'Open listing' : 'Open binary'
  bytes.rows = listing ? 5 : 2
  bytes.value = listing || program
  get('hint').textContent = hint
}
for (const [id, [label]] of Object.entries(profiles)) cpu.add(new Option(label, id))
const requested = location.hash.slice(1).toLowerCase()
cpu.value = Object.hasOwn(profiles, requested) ? requested : 'i8085'
cpu.onchange = get('example').onclick = example
bytes.oninput = () => clear()
for (const name of ['phase', 'disconnect', 'solver', 'hold']) get(name).oninput = () => clear()
get('reply').onsubmit = event => {
  event.preventDefault()
  execute(get('limit').valueAsNumber, get('answer').value, Boolean(system || diskImage))
}
get('inspect').onclick = () => execute(0)
get('run').onclick = () => execute(get('limit').valueAsNumber || NaN)
get('step').onclick = () => execute(1)
get('stop').onclick = () => clear('Stopped')
get('reset').onclick = () => { clear(); execute(0) }
get('prompt-run').onclick = () => execute(10000, undefined, true)
get('save-disk').onclick = () => worker?.postMessage({saveDisk: true})
for (const name of ['system', 'disk']) get(name).onchange = async event => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  const mount = name === 'disk'
  const ticket = ++version
  try {
    if (mount ? file.size !== CPM_DISK_SIZE : ![5632, 5683].includes(file.size))
      throw Error(mount ? 'Expected a ' + CPM_DISK_SIZE + ' byte drive image' : 'Expected a 5632 or 5683 byte CCP+BDOS image')
    const data = new Uint8Array(await file.arrayBuffer())
    if (ticket !== version) return
    if (data.length !== file.size) throw Error('Incomplete file')
    system = mount ? undefined : data
    diskImage = mount ? data : undefined
    bytes.disabled = get('file').disabled = mount
    get('media').textContent = (mount ? 'Mounted ' : 'New drive with LAB.COM using ') + file.name +
      '. Save before resetting or leaving this machine. Reset reloads the original image.'
    get('prompt-run').hidden = false
    get('limit').value = 10000
    clear(mount ? 'Drive A ready' : 'System image ready')
  } catch (error) {
    if (ticket === version) get('error').textContent = error.message
  }
}
function resetExtra() {
  extra = rom = undefined
  flash = get('boot').checked = get('v7-mode').checked = false
  get('v7-label').hidden = get('rom-label').hidden = get('boot-label').hidden = true
  get('v7-output').textContent = ''
  get('v7-command').value = ''
}
function updateBoot() {
  const boot = get('boot').checked
  bytes.parentElement.hidden = get('file').disabled = boot
  get('hint').textContent = boot ? 'Boot RL0 from sector zero. Uncheck to resume using the editor.' :
    'RL0 mounted. The disk example reads sector zero and copies its first word to R0 and RAM 0500.'
  clear()
  showMediaMode()
}
get('boot').onchange = updateBoot
get('v7-mode').onchange = () => {
  get('v7-output').textContent = ''
  get('v7-command').value = ''
  updateBoot()
  if (get('v7-mode').checked) {
    get('hint').textContent = 'Boot a UNIX V7 RL02 image. Guest changes last until the session stops.'
  }
}

function appendV7(text) {
  const output = get('v7-output')
  const transcript = output.textContent + text
  output.textContent = transcript.length <= 96000 ? transcript : '…\n' + transcript.slice(-96000)
  output.scrollTop = output.scrollHeight
}

function sendV7(request) {
  version++
  get('error').textContent = ''
  get('status').value = request.v7 === 'boot' ? 'Booting UNIX V7…' : request.v7 === 'save' ? 'Syncing RL02 disk…' : 'Running command…'
  v7Controls(true)
  clearTimeout(timer)
  timer = setTimeout(() => fail('UNIX V7 operation exceeded 120 seconds. Boot to start a new session.'), 120000)
  worker.postMessage(request)
}

get('v7-start').onclick = () => {
  if (!extra || cpu.value !== 'pdp11' || !get('v7-mode').checked) return
  clear()
  get('v7-output').textContent = ''
  get('v7-command').value = ''
  const active = worker = new Worker(new URL('./lab-worker.js', import.meta.url))
  active.onmessage = ({data}) => {
    if (worker !== active) return
    clearTimeout(timer)
    if (data.v7Error && !data.ready) return fail(data.v7Error)
    v7Ready = true
    v7Controls(false)
    if (data.v7Error) {
      get('error').textContent = data.v7Error
      get('status').value = 'Restored previous UNIX V7 prompt'
      appendV7(data.v7Error + '\n# ')
      return
    }
    if (data.v7Disk) {
      downloadDisk(data.v7Disk, 'unix-v7-rl02.dsk')
      get('status').value = 'RL02 disk image exported'
      return
    }
    const result = data.v7
    appendV7(data.command === undefined ? result.output : (result.output ? result.output + '\n' : '') + '# ')
    get('status').value = (data.command === undefined ? 'Boot' : 'Exit ' + result.exitCode) + ' · ' + result.elapsedMs + ' ms'
    get('v7-command').focus()
  }
  active.onerror = event => { if (worker === active) fail(event.message || 'UNIX V7 worker failed') }
  sendV7({v7: 'boot', diskImage: extra})
}
get('v7-save').onclick = () => {
  if (v7Ready && !get('v7-save').disabled) sendV7({v7: 'save'})
}
get('v7-stop').onclick = () => clear('UNIX V7 session stopped')
get('v7-form').onsubmit = event => {
  event.preventDefault()
  const input = get('v7-command')
  if (!v7Ready || input.disabled) return
  try { validateV7Command(input.value) }
  catch (error) { get('error').textContent = error.message; return }
  const command = input.value
  appendV7(command + '\n')
  input.value = ''
  sendV7({v7: 'command', command})
}
get('eject').onclick = () => {
  if (cpu.value === 'pdp11' && bytes.value === rl02Demo) bytes.value = profiles.pdp11[1]
  resetExtra()
  showMediaMode()
  bytes.parentElement.hidden = get('file').disabled = false
  get('eject').hidden = true
  get('extra-status').textContent = ''
  get('hint').textContent = profiles[cpu.value][2]
  clear()
}
for (const name of ['extra-file', 'flash', 'rom']) get(name).onchange = async event => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  const ticket = ++version
  const pdp = cpu.value === 'pdp11'
  try {
    if (pdp && file.size !== RL02_BYTES) throw Error('Expected a ' + RL02_BYTES + ' byte RL02 image')
    if (!pdp) {
      const max = name === 'rom' ? ESP32_ROM_LIMIT : imageLimit(cpu.value, true, name === 'flash')
      if (!file.size || file.size > max) throw Error('Expected 1–' + max + ' bytes')
    }
    const data = new Uint8Array(await file.arrayBuffer())
    if (ticket !== version) return
    if (data.length !== file.size) throw Error('Incomplete file')
    if (name === 'rom') {
      if (!flash) throw Error('Select a combined flash image first')
      rom = data
      get('hint').textContent = 'Boot via ' + file.name + ' with the selected flash image.'
      clear()
      return
    }
    resetExtra()
    extra = data
    flash = name === 'flash'
    get('rom-label').hidden = !flash
    get('v7-label').hidden = get('boot-label').hidden = !pdp
    if (pdp && bytes.value === profiles.pdp11[1]) bytes.value = rl02Demo
    bytes.parentElement.hidden = get('file').disabled = !pdp
    get('extra-status').textContent = file.name
    get('eject').hidden = false
    if (pdp) return updateBoot()
    get('hint').textContent = !flash ? 'Direct firmware entry without vendor ROM services. Unload to restore your raw code.' :
      cpu.value === 'esp32' ? 'Select a reset ROM ELF to start classic ESP32 flash.' :
        'Run the application at offset $10000 or select a reset ROM ELF.'
    clear()
  } catch (error) {
    if (ticket === version) get('error').textContent = error.message
  }
}
for (const name of ['file', 'ihex']) get(name).onchange = async event => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  const ticket = ++version
  try {
    const limit = name === 'ihex' ? hexFileLimit : imageLimit(cpu.value)
    if (!file.size || file.size > limit) throw Error('Choose a file of 1–' + limit + ' bytes')
    let data = new Uint8Array(await file.arrayBuffer())
    if (ticket !== version) return
    if (data.length !== file.size) throw Error('Incomplete read')
    if (name === 'ihex') data = loadIntelHex(cpu.value, new TextDecoder('utf-8', {fatal: true}).decode(data))
    bytes.value = listings[cpu.value] ? new TextDecoder('utf-8', {fatal: true}).decode(data) : Array.from(data, hex).join(' ')
    clear()
  } catch (error) { if (ticket === version) get('error').textContent = error.message }
}
window.addEventListener('pagehide', () => clear())
example()
