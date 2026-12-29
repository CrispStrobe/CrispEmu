// SPDX-License-Identifier: MPL-2.0
import {address, createTrace, examples, parseBytes} from './trace.js'

const get = id => document.getElementById(id)
const hex = (n, width = 4) => n.toString(16).toUpperCase().padStart(width, '0')
const optional = id => get(id).value.trim() || undefined
let session, current, page, selected, version = 0
const timeline = get('timeline')
const locationField = get('location')
const follow = get('follow')

function inspect(step = timeline.valueAsNumber) {
  if (!session || !current) return
  const {steps, trace} = current
  timeline.value = step
  selected = session.stateAt(step)
  get('position').value = 'Step ' + step + ' / ' + steps + ' · ' + selected.cycles + ' cycles'
  get('earlier').disabled = step === steps - trace.length
  get('later').disabled = step === steps
  const panel = get('registers')
  panel.replaceChildren()
  function show(values, changes, format) {
    for (const [name, value] of Object.entries(values)) {
      const field = document.createElement('span')
      field.textContent = name.toUpperCase() + ' ' + format(value, name)
      if (changes.includes(name)) {
        field.className = 'changed'
        field.title = 'Changed at step ' + step
      }
      panel.append(field, '  ')
    }
  }
  show(selected.registers, selected.changed, (value, name) => hex(value, name.length === 1 ? 2 : 4))
  panel.append('\n')
  show(selected.flags, selected.changedFlags, String)
  get('live').disabled = step === steps
  for (const row of document.querySelectorAll('tbody tr')) {
    if (Number(row.dataset.step) === step) row.setAttribute('aria-current', 'step')
    else row.removeAttribute('aria-current')
  }
  get('dump').replaceChildren()
  get('memory-error').textContent = ''
  page = undefined
  try {
    if (follow.value === 'watch' && optional('watch')) locationField.value = hex(address(optional('watch')))
    if (follow.value === 'pc') locationField.value = hex(selected.registers.pc)
    if (follow.value === 'stack') locationField.value = hex(selected.stack)
    page = session.memory(locationField.value.trim(), step)
  } catch (error) {
    get('memory-error').textContent = error.message
  }
  get('save').disabled = !page
  get('prev').disabled = !page || page.base === 0
  get('next').disabled = !page || page.base === 0xffc0
  if (!page) return
  const width = window.innerWidth < 650 ? 8 : 16
  const written = new Set(page.writes.map(write => write.address))
  for (let i = 0; i < page.bytes.length; i += width) {
    const row = document.createElement('div')
    row.textContent = hex(page.base + i) + '  '
    const part = page.bytes.slice(i, i + width)
    part.forEach((value, offset) => {
      const at = page.base + i + offset
      const cell = document.createElement('span')
      cell.title = '$' + hex(at) + ' = ' + value
      cell.textContent = hex(value, 2)
      if (written.has(at)) cell.classList.add('written')
      if (at === page.focus) cell.classList.add('focus')
      row.append(cell)
    })
    row.append('  ' + part.map(n => n >= 32 && n <= 126 ? String.fromCharCode(n) : '.').join(''))
    get('dump').append(row)
  }
}

timeline.oninput = () => inspect()
get('earlier').onclick = () => inspect(selected.step - 1)
get('later').onclick = () => inspect(selected.step + 1)
get('live').onclick = () => inspect(current.steps)
get('watch').oninput = follow.onchange = () => inspect()
locationField.oninput = () => {
  follow.value = 'fixed'
  inspect()
}
for (const [id, delta] of [['prev', -64], ['next', 64]]) {
  get(id).onclick = () => {
    locationField.value = hex(page.base + delta)
    follow.value = 'fixed'
    inspect()
  }
}
window.addEventListener('resize', () => inspect())

function render(state) {
  current = state
  const {reason, steps, cycles, trace} = state
  get('status').textContent = reason + ' · ' + steps + ' instructions · ' + cycles + ' cycles'
  const body = document.querySelector('tbody')
  body.replaceChildren()
  for (const row of trace) {
    const tr = body.insertRow()
    tr.dataset.step = row.step
    const button = document.createElement('button')
    button.textContent = row.step
    button.title = 'Inspect RAM after step ' + row.step
    button.onclick = () => inspect(row.step)
    tr.insertCell().append(button)
    const writes = row.writes.map(w => '$' + hex(w.address) + ' ' + hex(w.before, 2) + ' → ' + hex(w.value, 2))
    for (const value of [hex(row.pc), hex(row.opcode, 2), row.cycles, writes.join(', ')])
      tr.insertCell().textContent = value
  }
  get('scroll').scrollTop = get('scroll').scrollHeight
  get('memory').hidden = false
  timeline.min = steps - trace.length
  timeline.max = steps
  timeline.disabled = !trace.length
  inspect(steps)
}

function invalidate() {
  version++
  session = current = page = selected = null
  get('memory').hidden = true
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
  follow.value = 'watch'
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
    follow.value = 'pc'
    get('watch').value = get('break').value = ''
  } catch (error) {
    if (version === token) get('error').textContent = error.message
  }
}
get('save').onclick = () => {
  const link = document.createElement('a')
  link.download = 'trace-' + get('cpu').value + '.json'
  link.href = URL.createObjectURL(new Blob([JSON.stringify({...current, selected, memory: page}, null, 2)], {type: 'application/json'}))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
for (const id of ['run', 'step', 'reset']) get(id).onclick = () => execute(id)
for (const id of ['bytes', 'start', 'load', 'cpu']) get(id).oninput = invalidate
get('demo').onclick = demo
demo()
