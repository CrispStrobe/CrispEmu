// SPDX-License-Identifier: MPL-2.0
import {intelHex} from './intel-hex.js'

export const extra8052Profiles = {
  '8052': ['8052 · UART console', '74 2A F5 90 80 FE',
    'Write 42 to P1 and loop. The console also reports transmitted UART bytes and maps 32 KiB of external RAM.']
}

export async function create8052(id, bytes, emit, options = {}) {
  if (id !== '8052') throw Error('Unknown 8052 processor')
  if (bytes.length > 65536) throw Error('8052 code exceeds 65536 bytes')
  const {default: createCore} = await import('./engines/emu8052/core.mjs')
  const core = await createCore()
  core._emu_init_8052_console()
  const image = new TextEncoder().encode(intelHex(bytes))
  const ptr = core._malloc(image.length + 1)
  if (!ptr) throw Error('Cannot allocate 8052 program buffer')
  try {
    core.HEAPU8.set(image, ptr)
    core.HEAPU8[ptr + image.length] = 0
    if (core._emu_load_hex(ptr, image.length)) throw Error('8052 program load failed')
  } finally { core._free(ptr) }

  const uart = core._emu_serial_read_buf()
  const ringSize = 18 // serial_out length in the pinned emu8051-stc core
  let cursor = core._emu_serial_read_idx()
  let cycles = 0
  return {
    pc: () => core._emu_get_pc(),
    step() {
      const before = core._emu_get_sfr(0x90)
      for (let i = 0; i < 256; i++) {
        const executed = core._emu_tick()
        cycles++
        const end = core._emu_serial_read_idx()
        while (cursor !== end) {
          emit('UART', core.HEAPU8[uart + cursor])
          cursor = (cursor + 1) % ringSize
        }
        if (!executed) continue
        const after = core._emu_get_sfr(0x90)
        if (after !== before) emit('P1', after)
        return
      }
      throw Error('8052 did not execute an instruction within 256 ticks')
    },
    read: () => ({cycles, registers: {
      pc: core._emu_get_pc(), acc: core._emu_dbg_acc(), b: core._emu_dbg_b(),
      psw: core._emu_dbg_psw(), sp: core._emu_dbg_sp(), dptr: core._emu_dbg_dptr(),
      p1: core._emu_get_sfr(0x90), scon: core._emu_get_sfr(0x98)
    }})
  }
}
