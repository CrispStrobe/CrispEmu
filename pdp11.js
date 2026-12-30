// SPDX-License-Identifier: MPL-2.0
const capacity = 128
const entry = 0o1000
export const pdp11Profiles = {
  pdp11: ['PDP-11/45 · SIMH trace', 'C0 15 2A 00 1F 10 40 01 00 00',
    'Trace up to 128 instructions. Load little-endian words at octal 1000 (8 KiB max). Write 42 to RAM at octal 0500 and halt.']
}

// SIMH exposes a single command-file invocation. Capture the initial state
// and each instruction boundary once, then let the lab walk those snapshots.
async function capture(bytes) {
  const {default: create} = await import('./engines/pdp11/pdp11.mjs')
  const commands = ['set cpu 11/45']
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  for (let i = 0; i < bytes.length; i += 2)
    commands.push('deposit ' + (entry + i).toString(8) + ' ' + view.getUint16(i, true).toString(8))
  commands.push('deposit pc 1000')
  const examine = 'examine r0,r1,r2,r3,r4,r5,sp,pc,psw,500'
  commands.push(examine)
  for (let i = 0; i < capacity; i++) commands.push('step 1', examine)
  commands.push('quit', '')

  let output = ''
  function write(byte) {
    if (output.length >= 128 * 1024) throw Error('SIMH trace output limit reached')
    output += String.fromCharCode(byte)
  }
  const vm = await create({noInitialRun: true, stdin: () => null, stdout: write, stderr: write})
  vm.FS.writeFile('/trace.ini', commands.join('\n'))
  vm.callMain(['/trace.ini'])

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
  if (frames.length < 2 || frames[0].registers.pc !== entry) throw Error('SIMH failed to start the PDP-11 trace')
  return frames
}

export async function createPdp11(id, bytes, emit, options = {}) {
  if (id !== 'pdp11') throw Error('Unknown PDP-11 processor')
  if (!bytes.length || bytes.length > 8192 || bytes.length % 2) throw Error('Choose complete PDP-11 words up to 8192 bytes')
  const frames = await capture(bytes)
  let index = 0
  return {
    pc: () => frames[index].registers.pc,
    decode: () => frames[index].instruction ?? '',
    read: () => ({registers: {...frames[index].registers}, ram0500: frames[index].ram, traceLimit: capacity}),
    step() {
      const current = frames[index]
      const next = frames[index + 1]
      if (!next) throw Error('Incomplete SIMH trace')
      if (!['Step expired', 'HALT instruction', 'Wait state'].includes(next.status)) throw Error('SIMH ' + next.status)
      index++
      if (next.ram !== current.ram) emit('RAM 0500', next.ram)
      if (next.status === 'HALT instruction') return 'halted'
      if (next.status === 'Wait state') return 'waiting'
      if (index === capacity) return 'trace-end'
    }
  }
}
