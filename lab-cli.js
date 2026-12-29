// SPDX-License-Identifier: MPL-2.0
import {parseArgs} from 'node:util'
import {open} from 'node:fs/promises'
import {Worker, workerData, parentPort} from 'node:worker_threads'
import {profiles, createLab} from './lab.js'
import {parseBytes} from './trace.js'

async function read(path) {
  const file = await open(path)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !stat.size || stat.size > 65536) throw Error('Expected a file of 1–65536 bytes')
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

async function main() {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {
    cpu: {type: 'string', default: 'i8085'}, steps: {type: 'string', default: '100'},
    listing: {type: 'string'}, input: {type: 'string', multiple: true}, hex: {type: 'string'}, help: {type: 'boolean'}
  }})
  if (values.help) {
    console.log('crispemu lab [--cpu ID] [--steps 1-10000] [--input VALUE]... [--listing FILE | --hex "bytes" | binary]\n' + Object.keys(profiles).join(' '))
    return
  }
  const id = values.cpu.toLowerCase()
  if (!Object.hasOwn(profiles, id)) throw Error('Unknown processor. Try lab --help')
  if (positionals.length + Number(values.hex !== undefined) + Number(values.listing !== undefined) > 1) throw Error('Choose one program')
  const bytes = values.listing !== undefined ?
    new TextDecoder('utf-8', {fatal: true}).decode(await read(values.listing)) :
    positionals.length ? await read(positionals[0]) : parseBytes(values.hex ?? profiles[id][1])
  const worker = new Worker(new URL(import.meta.url), {workerData: {id, bytes, inputs: values.input || [], limit: Number(values.steps)}})
  const timeout = setTimeout(() => {
    worker.terminate()
    console.error('Instruction deadline exceeded')
    process.exitCode = 1
  }, 15000)
  worker.once('exit', () => clearTimeout(timeout))
  worker.once('error', error => { console.error(error.message); process.exitCode = 1 })
  worker.once('message', result => {
    console.log(JSON.stringify(result))
    if (result.reason === 'fault') process.exitCode = 1
  })
}

if (parentPort) {
  const session = await createLab(workerData.id, workerData.bytes)
  let state = session.run(workerData.limit)
  for (const value of workerData.inputs) {
    if (state.steps >= workerData.limit) throw Error('Step limit reached before input')
    session.input(value)
    state = session.run(workerData.limit - state.steps)
  }
  parentPort.postMessage(state)
} else await main()
