// SPDX-License-Identifier: MPL-2.0
import {countdown} from './countdown.js'

const select = selector => document.querySelector(selector)
const cursor = select('#cursor')
let runs

function render() {
  const index = cursor.valueAsNumber - 1
  select('#position').value = cursor.value + ' of ' + cursor.max
  const body = select('tbody')
  body.replaceChildren()
  for (const {model, steps, cycles, writes} of runs) {
    const row = body.insertRow()
    for (const value of [model, steps, cycles, writes[index]]) {
      row.insertCell().textContent = value
    }
  }
  const bits = runs[0].writes[index].toString(2).padStart(8, '0')
  select('#bits').replaceChildren(...Array.from(bits, bit => {
    const lamp = document.createElement('span')
    lamp.textContent = bit
    if (bit === '1') lamp.className = 'on'
    return lamp
  }))
}

function run() {
  try {
    const count = select('#count').valueAsNumber
    runs = countdown(count)
    if (!runs.every(({writes}) => writes.length === count &&
        writes.every((byte, i) => byte === count - i))) {
      throw Error('Unexpected output trace')
    }
    cursor.max = count
    cursor.value = 1
    cursor.disabled = count === 1
    render()
    select('#status').textContent = 'All three output traces match the countdown.'
  } catch (error) {
    select('#status').textContent = error.message
    cursor.disabled = true
    for (const node of document.querySelectorAll('tbody, #position, #bits')) node.replaceChildren()
  }
}

select('form').onsubmit = event => {
  event.preventDefault()
  run()
}
cursor.oninput = render
run()
