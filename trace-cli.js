// SPDX-License-Identifier: MPL-2.0
import {open} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {createTrace, examples, parseBytes} from './trace.js'

async function readProgram(path) {
  const file = await open(path)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !stat.size || stat.size > 65536) throw Error('Expected a binary file of 1–65536 bytes')
    const bytes = new Uint8Array(stat.size)
    let offset = 0
    while (offset < stat.size) {
      const {bytesRead} = await file.read(bytes, offset, stat.size - offset, offset)
      if (!bytesRead) throw Error('Incomplete file')
      offset += bytesRead
    }
    return bytes
  } finally { await file.close() }
}

try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {
    cpu: {type: 'string', default: 'W65C02'}, steps: {type: 'string', default: '100'},
    load: {type: 'string'}, start: {type: 'string'}, break: {type: 'string'}, watch: {type: 'string'},
    memory: {type: 'string'}, at: {type: 'string'}, help: {type: 'boolean'}
  }})
  if (values.help) console.log('node trace-cli.js [--cpu W65C02|NMOS6502|Z80] [--load HEX] [--start HEX] [--steps N] [--break HEX] [--watch HEX] [--memory HEX] [--at STEP] [program.bin]')
  else {
    if (positionals.length > 1 || !Object.hasOwn(examples, values.cpu)) throw Error('Check CPU and file arguments with --help')
    const bytes = positionals.length ? await readProgram(positionals[0]) : parseBytes(examples[values.cpu])
    const session = createTrace({model: values.cpu, bytes, load: values.load, start: values.start})
    if (values.at !== undefined && !/^\d+$/.test(values.at))
      throw Error('Use --at with a decimal step')
    const result = session.run(Number(values.steps), {breakpoint: values.break, watch: values.watch})
    const step = values.at === undefined ? result.steps : Number(values.at)
    result.selected = session.stateAt(step)
    if (values.memory !== undefined) result.memory = session.memory(values.memory, step)
    console.log(JSON.stringify(result))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
