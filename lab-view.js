// SPDX-License-Identifier: MPL-2.0
import {profiles} from './lab.js'
import {parseBytes} from './trace.js'

const get = id => document.getElementById(id)
const cpu = get('cpu'), bytes = get('bytes')
const hex = n => n.toString(16).toUpperCase().padStart(2, '0')
let worker, timer, version = 0
function busy(on) {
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
  const stats = [state.reason, state.steps === 1 ? '1 step' : state.steps + ' steps']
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
    b.textContent = hex(value)
    code.append(name.toUpperCase() + ' ', b)
    get('registers').append(code)
  }
  const out = get('events')
  out.textContent = state.events.map(e => '#' + e.step + '  ' + e.port + '  $' + hex(e.value) + '  (' + e.value + ')').join('\n') || 'No output yet'
  out.scrollTop = out.scrollHeight
}
function execute(limit) {
  version++
  try {
    if (!Number.isInteger(limit) || limit < 0 || limit > 10000) throw Error('Choose 1–10000 steps')
    const message = {limit}
    if (!worker) {
      message.id = cpu.value
      message.bytes = parseBytes(bytes.value)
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
  bytes.value = program
  get('hint').textContent = hint
}
for (const [id, [label]] of Object.entries(profiles)) cpu.add(new Option(label, id))
const requested = location.hash.slice(1).toLowerCase()
cpu.value = Object.hasOwn(profiles, requested) ? requested : 'i8085'
cpu.onchange = get('example').onclick = example
bytes.oninput = () => clear()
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
    if (!file.size || file.size > 65536) throw Error('Choose a binary of 1–65536 bytes')
    const data = new Uint8Array(await file.arrayBuffer())
    if (ticket !== version) return
    if (data.length !== file.size) throw Error('Incomplete read')
    bytes.value = Array.from(data, hex).join(' ')
    clear()
  } catch (error) { if (ticket === version) fail(error.message) }
}
window.addEventListener('pagehide', () => clear())
example()
