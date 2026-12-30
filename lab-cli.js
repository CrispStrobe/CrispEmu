// SPDX-License-Identifier: MPL-2.0
import {parseArgs} from 'node:util'
import {RL02_BYTES, rl02Demo} from './pdp11.js'
import {CPM_DISK_SIZE} from './engines/computers/cpm-system.js'
import {open, writeFile} from 'node:fs/promises'
import {Worker, workerData, parentPort} from 'node:worker_threads'
import {inputPrompt, imageLimit, profiles, createLab} from './lab.js'
import {parseBytes} from './trace.js'

async function read(path, maxBytes = 65536) {
  const file = await open(path)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !stat.size || stat.size > maxBytes) throw Error('Expected a file of 1–' + maxBytes + ' bytes')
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
    firmware: {type: 'boolean'}, watch: {type: 'string'}, disk: {type: 'string'}, 'save-disk': {type: 'string'},
    prompt: {type: 'boolean'}, system: {type: 'string'}, break: {type: 'string'}, memory: {type: 'string'}, history: {type: 'boolean'}, uncached: {type: 'boolean'},
    phase: {type: 'boolean'}, disconnect: {type: 'boolean'}, solver: {type: 'string'}, hold: {type: 'string'},
    listing: {type: 'string'}, input: {type: 'string', multiple: true}, hex: {type: 'string'}, help: {type: 'boolean'}
  }})
  if (values.help) {
    console.log('crispemu lab [--cpu ID] [--steps 1-10000] [--break HEX,...] [--watch HEX] [--memory HEX] [--history] [--uncached] [--system CCPBDOS.bin] [--disk drive.dsk|rl02.img] [--firmware] [--save-disk new.dsk] [--prompt] [--input VALUE]... [--solver compiled|reference] [--phase] [--disconnect] [--hold TICKS] [--listing FILE | --hex "bytes" | binary]\n' + Object.keys(profiles).join(' '))
    return
  }
  const id = values.cpu.toLowerCase()
  if (!Object.hasOwn(profiles, id)) throw Error('Unknown processor. Try lab --help')
  if (positionals.length + Number(values.hex !== undefined) + Number(values.listing !== undefined) > 1) throw Error('Choose one program')
  const pdpDisk = id === 'pdp11' && Boolean(values.disk)
  if (values.firmware && !positionals.length) throw Error('Supply an ESP32 firmware file')
  const maxBytes = imageLimit(id, values.firmware)
  if (pdpDisk && values['save-disk']) throw Error('RL02 media are read-only')
  if (values.disk && !pdpDisk && (positionals.length || values.hex !== undefined || values.listing !== undefined))
    throw Error('Mount a saved disk or provide a new program, not both')
  if (values['save-disk'] && !values.system && !values.disk) throw Error('No CP/M disk mounted')
  const bytes = values.listing !== undefined ?
    new TextDecoder('utf-8', {fatal: true}).decode(await read(values.listing)) :
    positionals.length ? await read(positionals[0], maxBytes) : parseBytes(values.hex ?? (pdpDisk ? rl02Demo : profiles[id][1]), maxBytes)
  const {phase, disconnect, solver, hold} = values
  const debug = {watch: values.watch, breakpoint: values.break, memory: values.memory, history: values.history}
  const options = {firmware: values.firmware, diskImage: values.disk ? await read(values.disk, pdpDisk ? RL02_BYTES : CPM_DISK_SIZE) : undefined,
    system: values.system ? await read(values.system, 5683) : undefined, decodeCache: !values.uncached, phase, disconnect, solver, hold: hold == null ? undefined : Number(hold)}
  const worker = new Worker(new URL(import.meta.url), {workerData: {id, bytes, options, debug, saveDisk: Boolean(values['save-disk']), prompt: values.prompt, inputs: values.input || [], limit: Number(values.steps)}})
  const timeout = setTimeout(() => {
    worker.terminate()
    console.error('Instruction deadline exceeded')
    process.exitCode = 1
  }, id === 'pdp11' ? 45000 : 15000)
  worker.once('exit', () => clearTimeout(timeout))
  worker.once('error', error => { console.error(error.message); process.exitCode = 1 })
  worker.on('message', async ({result, disk, initialized}) => {
    // SIMH may need a second instance to restore the next batch. Grant
    // its execution deadline only after the first snapshot is available.
    if (initialized) return timeout.refresh()
    if (disk) {
      try { await writeFile(values['save-disk'], disk, {flag: 'wx'}) }
      catch (error) { console.error(error.message); process.exitCode = 1; return }
    }
    console.log(JSON.stringify(result))
    if (result.fault || result.reason === 'fault') process.exitCode = 1
  })
}

if (parentPort) {
  const session = await createLab(workerData.id, workerData.bytes, workerData.options)
  if (workerData.id === 'pdp11') parentPort.postMessage({initialized: true})
  function finish(result) {
    const disk = workerData.saveDisk && !result.fault ? session.saveDisk() : undefined
    parentPort.postMessage({result, disk})
  }
  if (workerData.prompt) {
    if (workerData.inputs.length > 16) throw Error('Use up to 16 CP/M commands')
    let state = session.runToPrompt(workerData.debug)
    for (const command of workerData.inputs) {
      if (state.fault || state.reason !== 'limit') break
      session.input(command)
      state = session.runToPrompt(workerData.debug)
    }
    finish(state)
  } else {
    if (inputPrompt(workerData.id) && workerData.inputs.length) {
      if (workerData.inputs.length > 1) throw Error('Supply one initial input')
      session.input(workerData.inputs.shift())
    }
    let state = await session.runAsync(workerData.limit, workerData.debug)
    for (const value of workerData.inputs) {
      if (state.steps >= workerData.limit) throw Error('Step limit reached before input')
      session.input(value)
      state = await session.runAsync(workerData.limit - state.steps, workerData.debug)
    }
    if (state.video) delete state.video.rgba
    finish(state)
  }
} else await main()
