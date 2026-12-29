// SPDX-License-Identifier: MPL-2.0
import {W65C02, NMOS6502, Z80} from '@crispstrobe/cpu-cores'

const models = {W65C02, NMOS6502, Z80}
const start = 0x0200
const output = 0x4000

export function countdown(count = 8) {
  if (!Number.isInteger(count) || count < 1 || count > 255) {
    throw new RangeError('Choose a starting byte from 1 to 255')
  }

  return Object.entries(models).map(([model, Core]) => {
    // Load the counter, write it to $4000, decrement and repeat until zero.
    const program = Core === Z80
      ? [0x3e, count, 0x32, 0, 0x40, 0x3d, 0x20, 0xfa] // LD A / LD (nn),A / DEC A / JR NZ
      : [0xa2, count, 0x8e, 0, 0x40, 0xca, 0xd0, 0xfa] // LDX / STX / DEX / BNE
    const ram = new Uint8Array(65536)
    ram.set(program, start)
    const writes = []
    const cpu = new Core({
      read(address) { return ram[address] },
      write(address, byte) {
        ram[address] = byte
        if (address === output) writes.push(byte)
      }
    })
    cpu.pc = start
    const end = start + program.length
    let steps = 0
    while (cpu.pc !== end) {
      if (steps >= 1 + 3 * count) throw Error(model + ' exceeded its step budget')
      cpu.step()
      steps++
    }
    return {model, steps, cycles: cpu.cycles, pc: cpu.pc, writes}
  })
}
