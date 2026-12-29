// SPDX-License-Identifier: MPL-2.0
import {createTrace, examples, parseBytes} from './trace.js'

const get = id => document.getElementById(id)
const hex = (n, width = 4) => n.toString(16).toUpperCase().padStart(width, '0')
const optional = id => get(id).value.trim() || undefined
let session, version = 0

function render(state) {
  const {reason, steps, cycles, registers, trace} = state
  get('status').textContent = reason + ' · ' + steps + ' instructions · ' + cycles + ' cycles'
  get('registers').textContent = Object.entries(registers).map(([name, value]) =>
    name.toUpperCase() + ' ' + hex(value, name.length === 1 ? 2 : 4)).join('  ')
  const body = document.querySelector('tbody')
  body.replaceChildren()
  for (const row of trace) {
    const tr = body.insertRow()
    const writes = row.writes.map(w => '$' + hex(w.address) + ' ' + hex(w.before, 2) + ' → ' + hex(w.value, 2))
    for (const value of [row.step, hex(row.pc), hex(row.opcode, 2), row.cycles, writes.join(', ')])
      tr.insertCell().textContent = value
  }
  get('scroll').scrollTop = get('scroll').scrollHeight
  get('save').disabled = false
}

function invalidate() {
  version++
  session = null
  get('save').disabled = true
  get('status').textContent = 'Ready to load'
  get('error').textContent = get('registers').textContent = ''
  document.querySelector('tbody').replaceChildren()
}

function execute(action) {
  version++
  get('error').textContent = ''
  try {
    session ??= createTrace({model: get('cpu').value, bytes: parseBytes(get('bytes').value),
      load: get('load').value.trim(), start: optional('start')})
    if (action === 'reset') render(session.reset())
    else if (action === 'step') render(session.run(1))
    else render(session.run(get('limit').valueAsNumber, {breakpoint: optional('break'), watch: optional('watch')}))
  } catch (error) {
    if (session) render(session.snapshot())
    get('error').textContent = error.message
  }
}

function demo() {
  invalidate()
  get('bytes').value = examples[get('cpu').value]
  get('load').value = '0200'
  get('start').value = ''
  get('watch').value = '4000'
  get('break').value = get('cpu').value === 'NMOS6502' ? '0208' : ''
  execute('reset')
}

get('file').onchange = async event => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  const token = ++version
  try {
    if (!file.size || file.size > 65536) throw Error('Choose a binary of 1–65536 bytes')
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (version !== token) return
    if (bytes.length !== file.size) throw Error('Incomplete file')
    invalidate()
    get('bytes').value = Array.from(bytes, byte => hex(byte, 2)).join(' ')
    get('watch').value = get('break').value = ''
  } catch (error) {
    if (version === token) get('error').textContent = error.message
  }
}
get('save').onclick = () => {
  const link = document.createElement('a')
  link.download = 'trace-' + get('cpu').value + '.json'
  link.href = URL.createObjectURL(new Blob([JSON.stringify(session.snapshot(), null, 2)], {type: 'application/json'}))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
for (const id of ['run', 'step', 'reset']) get(id).onclick = () => execute(id)
for (const id of ['bytes', 'start', 'load', 'cpu']) get(id).oninput = invalidate
get('demo').onclick = demo
demo()
