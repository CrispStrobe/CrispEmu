// SPDX-License-Identifier: MPL-2.0
const specs = {
  cpc6128: {id: 1, os: 16384, basic: 16384},
  c64: {id: 2, os: 8192, basic: 8192, chars: 4096}
}
export const CPC_DISK_LIMIT = 2 * 1024 * 1024
export const PRG_LIMIT = 65537
const palFrameUs = 20000
const specialKeys = new Map(Object.entries({
  Enter: 13, Backspace: 1, Delete: 1, ArrowLeft: 8, ArrowRight: 9,
  ArrowDown: 10, ArrowUp: 11, Home: 12, Escape: 3
}))
export function keyCode(machine, key) {
  if (machine === 'c64' && key === 'PageUp') return 255
  if (specialKeys.has(key)) return specialKeys.get(key)
  if (typeof key !== 'string' || !/^[ -~]$/.test(key)) return null
  if (machine === 'c64' && /^[a-z]$/i.test(key))
    return (key === key.toLowerCase() ? key.toUpperCase() : key.toLowerCase()).charCodeAt(0)
  return key.charCodeAt(0)
}

export async function createRetro(machine, {os, basic, chars, amsdos, upper = [], disk, prg} = {}) {
  if (!Object.hasOwn(specs, machine)) throw Error('Choose cpc6128 or c64')
  const spec = specs[machine]
  const cpc = machine === 'cpc6128'
  function exact(bytes, size, name) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== size) throw Error(name + ' requires ' + size + ' bytes')
  }
  exact(os, spec.os, cpc ? 'CPC OS ROM' : 'C64 KERNAL')
  exact(basic, spec.basic, 'BASIC ROM')
  if (!cpc) exact(chars, spec.chars, 'C64 character ROM')
  if (!Array.isArray(upper) || upper.length > 15) throw Error('Supply up to 15 CPC upper ROMs')
  if (cpc ? chars || prg : amsdos || disk || upper.length) throw Error('Choose media for the selected machine')
  if (amsdos) exact(amsdos, 16384, 'AMSDOS ROM')
  const slots = new Set(amsdos ? [7] : [])
  for (const {slot, bytes} of upper) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 15 || slots.has(slot)) throw Error('Choose distinct upper ROM slots 1–15')
    exact(bytes, 16384, 'Upper ROM')
    slots.add(slot)
  }
  if (disk && (!(disk instanceof Uint8Array) || disk.length < 256 || disk.length > CPC_DISK_LIMIT))
    throw Error('Choose a CPC DSK of 256 bytes to 2 MiB')
  if (prg) {
    if (!(prg instanceof Uint8Array) || prg.length < 3 || prg.length > PRG_LIMIT)
      throw Error('Choose a C64 PRG with a load address and a payload')
    if ((prg[0] | prg[1] << 8) + prg.length - 2 > 65536) throw Error('PRG exceeds C64 memory')
  }

  const {default: create} = await import('./engines/chips/bw-chips.mjs')
  const core = await create()
  function withMedia(parts, apply) {
    const allocations = []
    try {
      for (const bytes of parts) {
        if (!bytes) { allocations.push([0, 0]); continue }
        const pointer = core._malloc(bytes.length)
        if (!pointer) throw Error('Emulator allocation failed')
        allocations.push([pointer, bytes.length])
        core.HEAPU8.set(bytes, pointer)
      }
      return apply(...allocations.flat())
    } finally {
      for (const [pointer] of allocations) if (pointer) core._free(pointer)
    }
  }

  let handle = withMedia([os, basic, cpc ? amsdos : chars], (...parts) => core._bw_create(spec.id, ...parts, 44100))
  if (!handle) throw Error(core.UTF8ToString(core._bw_last_error()) || 'Machine ROMs could not be loaded')
  const close = () => {
    if (!handle) return
    core._bw_destroy(handle)
    handle = 0
  }
  try {
    for (const {slot, bytes} of upper) {
      if (!withMedia([bytes], (ptr, size) => core._bw_cpc_set_upper_rom(handle, slot, ptr, size)))
        throw Error('Could not install upper ROM slot ' + slot)
    }
    if (disk && !withMedia([disk], (ptr, size) => core._bw_cpc_insert_disc(handle, ptr, size)))
      throw Error('CPC rejected the disk image')
  } catch (error) {
    close()
    throw error
  }

  let frames = 0, cycles = 0, held = null, gap = false, unloadedPrg = prg
  const queue = []
  function requireOpen() {
    if (!handle) throw Error('Machine session is closed')
  }
  function loadProgram() {
    requireOpen()
    if (!unloadedPrg) return
    if (!withMedia([unloadedPrg], (ptr, size) => core._bw_quickload(handle, ptr, size, 0)))
      throw Error('C64 rejected the PRG')
    unloadedPrg = undefined
  }
  function key(code, pressed) {
    if (code === 255) core._bw_c64_restore(handle, Number(pressed))
    else if (pressed) core._bw_key_down(handle, code)
    else core._bw_key_up(handle, code)
  }
  return {
    close,
    loadProgram,
    type(keys) {
      requireOpen()
      if ((typeof keys !== 'string' && !Array.isArray(keys)) || keys.length + queue.length > 256)
        throw Error('Key queue limit is 256')
      if (typeof keys === 'string') keys = Array.from(keys, ch => ch === '\n' || ch === '\r' ? 'Enter' : ch)
      const codes = keys.map(value => keyCode(machine, value))
      if (codes.includes(null)) throw Error('Unsupported key')
      queue.push(...codes)
    },
    run(count = 1) {
      requireOpen()
      if (!Number.isInteger(count) || count < 0 || count > 600) throw Error('Run 0–600 frames at a time')
      for (let i = 0; i < count; i++) {
        if (held !== null) {
          key(held, false)
          held = null
          gap = true
        } else if (gap) gap = false
        else if (queue.length) {
          held = queue.shift()
          key(held, true)
        }
        cycles += core._bw_exec(handle, palFrameUs)
        core._bw_audio_clear(handle)
        frames++
      }
      return {machine, frames, cycles, pc: core._bw_cpu_reg(handle, 0), pendingKeys: queue.length}
    },
    peek(address) {
      requireOpen()
      if (!Number.isInteger(address) || address < 0 || address > 65535) throw Error('Address outside 64 KiB')
      return core._bw_mem_read(handle, address)
    },
    video() {
      requireOpen()
      const width = core._bw_screen_width(handle)
      const height = core._bw_screen_height(handle)
      const ptr = core._bw_rgba(handle)
      return {width, height, rgba: new Uint8ClampedArray(core.HEAPU8.subarray(ptr, ptr + width * height * 4))}
    }
  }
}
