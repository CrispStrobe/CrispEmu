// SPDX-License-Identifier: MPL-2.0
const batchSize = 256
const entry = 0o1000
export const pdp11Profiles = {
  pdp11: ['PDP-11/45 · SIMH', 'C0 15 2A 00 1F 10 40 01 00 00',
    'Continue in batches of 256–1024 instructions. Load little-endian words at octal 1000 (8 KiB max). Write 42 to RAM at octal 0500 and halt.']
}

// SIMH resets the processor on each callMain. Preserve the full machine in
// its native SAVE format, restoring into a fresh instance at each refill.
async function capture(count, bytes, checkpoint) {
  const {default: create} = await import('./engines/pdp11/pdp11.mjs')
  const commands = ['set cpu 11/45']
  if (checkpoint) commands.push('restore /previous.sav')
  else {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    for (let i = 0; i < bytes.length; i += 2)
      commands.push('deposit ' + (entry + i).toString(8) + ' ' + view.getUint16(i, true).toString(8))
    commands.push('deposit pc 1000')
  }
  const examine = 'examine r0,r1,r2,r3,r4,r5,sp,pc,psw,500'
  commands.push(examine)
  for (let i = 0; i < count; i++) commands.push('step 1', examine)
  commands.push('save /next.sav', 'quit', '')

  let output = ''
  function write(byte) {
    if (output.length >= 512 * 1024) throw Error('SIMH output limit reached')
    output += String.fromCharCode(byte)
  }
  const vm = await create({noInitialRun: true, stdin: () => null, stdout: write, stderr: write})
  if (checkpoint) vm.FS.writeFile('/previous.sav', checkpoint)
  vm.FS.writeFile('/trace.ini', commands.join('\n'))
  if (vm.callMain(['/trace.ini'])) throw Error('SIMH command script failed')

  const frames = []
  let registers = {}, status, instruction
  for (const line of output.split(/\r?\n/)) {
    const stop = line.match(/^(.+), PC: [0-7]+(?: \((.*)\))?/)
    if (stop) {
      status = stop[1]
      instruction = stop[2]
    }
    const field = line.match(/^(R[0-5]|SP|PC|PSW|500):\s+([0-7]+)/)
    if (!field) continue
    const value = parseInt(field[2], 8)
    if (field[1] !== '500') {
      registers[field[1].toLowerCase()] = value
      continue
    }
    if (Object.keys(registers).length !== 9 || (frames.length && !status)) throw Error('Incomplete SIMH register trace')
    frames.push({registers, status, instruction, ram: value})
    if (status && status !== 'Step expired') break
    registers = {}
    status = instruction = undefined
  }
  if (frames.length < 2 || (!checkpoint && frames[0].registers.pc !== entry))
    throw Error('SIMH failed to start the PDP-11 trace')
  if (frames.at(-1).status !== 'Step expired') return {frames}
  if (frames.length !== count + 1) throw Error('Incomplete SIMH batch')
  return {frames, save: vm.FS.readFile('/next.sav')}
}

export async function createPdp11(id, bytes, emit, options = {}) {
  if (id !== 'pdp11') throw Error('Unknown PDP-11 processor')
  if (!bytes.length || bytes.length > 8192 || bytes.length % 2) throw Error('Choose complete PDP-11 words up to 8192 bytes')
  let {frames, save} = await capture(batchSize, bytes)
  let index = 0, offset = 0
  return {
    pc: () => frames[index].registers.pc,
    decode: () => frames[index].instruction ?? '',
    read: () => ({registers: {...frames[index].registers}, ram0500: frames[index].ram,
      bufferedUntil: offset + frames.length - 1}),
    needsBatch: () => index === frames.length - 1 && Boolean(save),
    async prepareRun(limit) {
      // Only one refill per request. A breakpoint may leave a partial batch
      // unread, so retain every unconsumed frame and discard only past steps.
      const remaining = frames.length - index - 1
      if (!save || limit <= remaining) return
      const count = Math.max(batchSize, Math.min(1024, limit - remaining))
      const next = await capture(count, null, save)
      const prior = frames.at(-1)
      const restored = next.frames[0]
      if (prior.ram !== restored.ram ||
          Object.keys(prior.registers).some(name => prior.registers[name] !== restored.registers[name]))
        throw Error('SIMH restored state does not match the previous batch')
      offset += index
      frames = frames.slice(index).concat(next.frames.slice(1))
      save = next.save
      index = 0
    },
    step() {
      const current = frames[index]
      const next = frames[index + 1]
      if (!next) throw Error('No buffered PDP-11 step. Call prepareRun to continue.')
      if (!['Step expired', 'HALT instruction', 'Wait state'].includes(next.status)) throw Error('SIMH ' + next.status)
      index++
      if (next.ram !== current.ram) emit('RAM 0500', next.ram)
      if (next.status === 'HALT instruction') return 'halted'
      if (next.status === 'Wait state') return 'waiting'
    }
  }
}
