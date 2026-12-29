// SPDX-License-Identifier: MPL-2.0
import {imageLimit, profiles} from './lab.js'
import {isWired} from './boards.js'
import {listings} from './trainers.js'
import {parseBytes} from './trace.js'

const get = id => document.getElementById(id)
const cpu = get('cpu'), bytes = get('bytes')
const hex = n => n.toString(16).toUpperCase().padStart(2, '0')
let worker, timer, version = 0
function busy(on) {
  get('reply').hidden = true
  get('step').disabled = get('run').disabled = on
  get('stop').disabled = !on
  if (!on) clearTimeout(timer)
}
function clear(message = 'Ready') {
  version++
  worker?.terminate()
  worker = null
  busy(false)
  get('registers').replaceChildren()
  get('bus-section').hidden = true
  get('bus').textContent = ''
  get('panel').value = ''
  get('status').value = message
  get('events').textContent = get('error').textContent = ''
}
function fail(message) {
  clear('Stopped')
  get('error').textContent = message
}
function show(state) {
  busy(false)
  if (state.error) return fail(state.error)
  get('error').textContent = state.fault || ''
  const decimal = state.id === 'cardiac'
  get('format').textContent = 'Registers · ' + (decimal ? 'decimal' : 'hex')
  get('panel').value = state.display || (state.segments ? 'Segment masks · ' + state.segments.map(hex).join(' ') : '')
  const serial = ['m6809', 'm68000'].includes(state.id) && ['ready', 'limit'].includes(state.reason)
  if (serial || (state.reason === 'waiting' && ['cardiac', 'microtronic'].includes(state.id))) {
    get('prompt').textContent = serial ? (state.id === 'm68000' ? 'UART' : 'ACIA') + ' byte (00–FF)' : decimal ? 'Input card (−999 to 999)' : 'Key (0–F)'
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
function execute(limit, input) {
  version++
  try {
    if (!Number.isInteger(limit) || limit < 0 || limit > 10000) throw Error('Choose 1–10000 steps')
    const message = {limit, input}
    if (!worker) {
      message.id = cpu.value
      if (isWired(cpu.value)) message.options = {
        phase: get('phase').checked, solver: get('solver').value,
        disconnect: get('disconnect').checked, hold: get('hold').valueAsNumber
      }
      message.bytes = listings[cpu.value] ? bytes.value : parseBytes(bytes.value, imageLimit(cpu.value))
      const active = worker = new Worker(new URL('./lab-worker.js', import.meta.url))
      active.onmessage = event => { if (worker === active) show(event.data) }
      active.onerror = event => { if (worker === active) fail(event.message || 'Worker failed') }
    }
    busy(true)
    get('status').value = 'Running…'
    timer = setTimeout(() => fail('Instruction deadline exceeded'), 15000)
    worker.postMessage(message)
  } catch (error) { fail(error.message) }
}
function example() {
  clear()
  const [, program, hint] = profiles[cpu.value]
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
  execute(get('limit').valueAsNumber, get('answer').value)
}
get('run').onclick = () => execute(get('limit').valueAsNumber || NaN)
get('step').onclick = () => execute(1)
get('stop').onclick = () => clear('Stopped')
get('reset').onclick = () => { clear(); execute(0) }
get('file').onchange = async event => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  clear('Reading…')
  const ticket = version
  try {
    if (!file.size || file.size > imageLimit(cpu.value)) throw Error('Choose a file of 1–' + imageLimit(cpu.value) + ' bytes')
    const data = new Uint8Array(await file.arrayBuffer())
    if (ticket !== version) return
    if (data.length !== file.size) throw Error('Incomplete read')
    bytes.value = listings[cpu.value] ? new TextDecoder('utf-8', {fatal: true}).decode(data) : Array.from(data, hex).join(' ')
    clear()
  } catch (error) { if (ticket === version) fail(error.message) }
}
window.addEventListener('pagehide', () => clear())
example()
