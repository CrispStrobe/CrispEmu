// SPDX-License-Identifier: MPL-2.0
export const m68kProfiles = {
  m68000: ['Motorola 68000', '00 20 00 00 00 00 00 08 70 2A 13 C0 00 F0 00 02 60 FE',
    'Big-endian ROM at $000000 with initial SP and PC vectors. Write 42 to UART $F00002 and loop. Each step requests one cycle and finishes the current instruction or idle slice.']
}

export async function createM68k(id, bytes, emit, options = {}) {
  if (id !== 'm68000') throw Error('Unknown 68000 profile')
  const {createM68kMachine} = await import('./engines/m68k/m68k-machine.js')
  const {default: createCpu} = await import('./engines/m68k/musashi.mjs')
  const machine = await createM68kMachine(createCpu, {rom: bytes, onSerial: value => emit('UART', value)})
  // Musashi bills reset separately. A one-cycle budget consumes the pending
  // reset without running the first opcode, then stops at instruction boundaries.
  let cycles = machine.runFor(1)
  return {
    input(value) {
      if (!/^[0-9a-f]{2}$/i.test(value)) throw Error('Enter one hexadecimal serial byte')
      if (!machine.sendSerial(parseInt(value, 16))) throw Error('UART input is full')
    },
    step() {
      cycles += machine.runFor(1)
    },
    read() {
      const {d, a, pc, sr} = machine.registers()
      const registers = {pc, sr}
      for (let i = 0; i < 8; i++) {
        registers['d' + i] = d[i]
        registers['a' + i] = a[i]
      }
      return {cycles, registers}
    }
  }
}
