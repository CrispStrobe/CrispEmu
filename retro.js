// SPDX-License-Identifier: MPL-2.0
import {createC64Drive8} from './engines/chips/c64-drive8.mjs'
import {checkCpcDisk, createCpcDrive} from './engines/chips/cpc-drive.mjs'
export {CPC_DISK_LIMIT} from './engines/chips/cpc-drive.mjs'

const specs = {
  cpc6128: {id: 1, os: 16384, basic: 16384},
  c64: {id: 2, os: 8192, basic: 8192, chars: 4096}
}
export const PRG_LIMIT = 65537
export const RETRO_SAMPLE_RATE = 44100
export const joystickBits = Object.freeze({ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, ' ': 16})
const palFrameUs = 20000
const specialKeys = new Map(Object.entries({
  Enter: 13, Backspace: 1, Delete: 1, ArrowLeft: 8, ArrowRight: 9,
  ArrowDown: 10, ArrowUp: 11, Home: 12, Escape: 3
}))
// Allow the guest editor to scan modified keys and process display scrolling.
const typingTiming = {c64: {hold: 3, gap: 3}, cpc6128: {hold: 2, gap: 3}}
export function typingFramesPerKey(machine) {
  const {hold, gap} = typingTiming[machine]
  return hold + gap + 1 // The release frame precedes the gap.
}
export function keyCode(machine, key) {
  if (machine === 'c64' && key === 'PageUp') return 255
  if (specialKeys.has(key)) return specialKeys.get(key)
  if (typeof key !== 'string' || !/^[ -~]$/.test(key)) return null
  if (machine === 'c64' && /^[a-z]$/i.test(key))
    return (key === key.toLowerCase() ? key.toUpperCase() : key.toLowerCase()).charCodeAt(0)
  return key.charCodeAt(0)
}

export async function createRetro(machine, {os, basic, chars, amsdos, upper = [], disk, prg, drive8, newDrive8, copyDrive8} = {}) {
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
  const drive8Sources = [drive8, newDrive8, copyDrive8].filter(source => source !== undefined).length
  if (cpc ? chars || prg || drive8Sources : amsdos || disk || upper.length)
    throw Error('Choose media for the selected machine')
  if (drive8Sources > 1) throw Error('Choose one drive 8 disk')
  if (amsdos) exact(amsdos, 16384, 'AMSDOS ROM')
  const slots = new Set(amsdos ? [7] : [])
  for (const {slot, bytes} of upper) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 15 || slots.has(slot)) throw Error('Choose distinct upper ROM slots 1–15')
    exact(bytes, 16384, 'Upper ROM')
    slots.add(slot)
  }
  if (disk !== undefined) checkCpcDisk(disk)
  function checkProgram(bytes) {
    if (cpc) throw Error('PRG loading requires a C64')
    if (!(bytes instanceof Uint8Array) || bytes.length < 3 || bytes.length > PRG_LIMIT)
      throw Error('Choose a C64 PRG with a load address and a payload')
    if ((bytes[0] | bytes[1] << 8) + bytes.length - 2 > 65536) throw Error('PRG exceeds C64 memory')
  }
  if (prg !== undefined) checkProgram(prg)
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

  const roms = [os, basic, cpc ? amsdos : chars]
  let handle = withMedia(roms, (...parts) => core._bw_create(spec.id, ...parts, RETRO_SAMPLE_RATE))
  if (!handle) throw Error(core.UTF8ToString(core._bw_last_error()) || 'Machine ROMs could not be loaded')
  const drive = cpc ? undefined : createC64Drive8(core, handle)
  const diskDrive = cpc ? createCpcDrive(core, handle) : undefined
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
    if (disk) diskDrive.mountDisk(disk)
    if (copyDrive8 !== undefined) drive.mountDrive8(copyDrive8, {writable: true})
    if (newDrive8 !== undefined) drive.newDrive8(newDrive8)
    if (drive8 !== undefined) drive.mountDrive8(drive8)
  } catch (error) {
    close()
    throw error
  }

  const timing = typingTiming[machine]
  let frames = 0, cycles = 0, held = null, hold = 0, gap = 0, unloadedPrg = prg?.slice()
  const queue = []
  const joystick = [0, 0]
  function requireOpen() {
    if (!handle) throw Error('Machine session is closed')
  }
  function loadProgram(bytes) {
    requireOpen()
    const program = bytes ?? unloadedPrg
    if (program === undefined) return
    checkProgram(program)
    if (!withMedia([program], (ptr, size) => core._bw_quickload(handle, ptr, size, 0)))
      throw Error('C64 rejected the PRG')
    if (bytes === undefined) unloadedPrg = undefined
  }
  function key(code, pressed) {
    if (code === 255) core._bw_c64_restore(handle, Number(pressed))
    else if (pressed) core._bw_key_down(handle, code)
    else core._bw_key_up(handle, code)
  }
  function requireC64() {
    requireOpen()
    if (cpc) throw Error('Drive 8 requires a C64')
  }
  return {
    close,
    loadProgram,
    mountDrive8(bytes, options) {
      requireC64()
      drive.mountDrive8(bytes, options)
    },
    newDrive8(title) {
      requireC64()
      drive.newDrive8(title)
    },
    exportDrive8() {
      requireC64()
      return drive.exportDrive8()
    },
    mountDisk(bytes) {
      requireOpen()
      if (!cpc) throw Error('Disk mounting requires a CPC')
      diskDrive.mountDisk(bytes)
    },
    saveDisk() {
      requireOpen()
      if (!cpc) throw Error('Disk export requires a CPC')
      return diskDrive.saveDisk()
    },
    ejectDisk() {
      requireOpen()
      if (!cpc) throw Error('Disk mounting requires a CPC')
      diskDrive.ejectDisk()
    },
    setJoystick(port, mask) {
      requireOpen()
      if (port !== 1 && (cpc || port !== 2)) throw Error('Joystick port unavailable')
      if (!Number.isInteger(mask) || mask < 0 || mask > 31) throw Error('Joystick mask must be 0–31')
      joystick[port - 1] = mask
      core._bw_joystick(handle, ...joystick)
    },
    type(keys) {
      requireOpen()
      if ((typeof keys !== 'string' && !Array.isArray(keys)) || keys.length + queue.length > 256)
        throw Error('Key queue limit is 256')
      if (typeof keys === 'string') keys = Array.from(keys, ch => ch === '\n' || ch === '\r' ? 'Enter' : ch)
      const codes = keys.map(value => keyCode(machine, value))
      if (codes.includes(null)) throw Error('Unsupported key')
      queue.push(...codes)
    },
    run(count = 1, {onAudio} = {}) {
      requireOpen()
      if (!Number.isInteger(count) || count < 0 || count > 600) throw Error('Run 0–600 frames at a time')
      for (let i = 0; i < count; i++) {
        if (hold) hold--
        else if (held !== null) {
          key(held, false)
          held = null
          gap = timing.gap
        } else if (gap) gap--
        else if (queue.length) {
          held = queue.shift()
          key(held, true)
          hold = timing.hold - 1
        }
        cycles += core._bw_exec(handle, palFrameUs)
        drive?.servicePending()
        const sampleCount = onAudio ? core._bw_audio_count(handle) : 0
        const pointer = sampleCount ? core._bw_audio_ptr(handle) >>> 2 : 0
        const samples = sampleCount ? core.HEAPF32.slice(pointer, pointer + sampleCount) : undefined
        core._bw_audio_clear(handle)
        frames++
        if (samples) onAudio(samples, RETRO_SAMPLE_RATE)
      }
      return {machine, frames, cycles, pc: core._bw_cpu_reg(handle, 0), pendingKeys: queue.length,
        ...drive?.state()}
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
