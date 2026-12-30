// SPDX-License-Identifier: MPL-2.0
import {copyD64, createD64, openD64, sequentialOutputName} from './d64.js'

const specs = {
  cpc6128: {id: 1, os: 16384, basic: 16384},
  c64: {id: 2, os: 8192, basic: 8192, chars: 4096}
}
export const CPC_DISK_LIMIT = 80 * 2 * 12 * 512
export const PRG_LIMIT = 65537
export const RETRO_SAMPLE_RATE = 44100
export const joystickBits = Object.freeze({ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, ' ': 16})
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
  function checkDisk(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length <= 256 || bytes.length > CPC_DISK_LIMIT)
      throw Error('Choose a CPC DSK of 257–' + CPC_DISK_LIMIT + ' bytes')
  }
  if (disk !== undefined) checkDisk(disk)
  function checkProgram(bytes) {
    if (cpc) throw Error('PRG loading requires a C64')
    if (!(bytes instanceof Uint8Array) || bytes.length < 3 || bytes.length > PRG_LIMIT)
      throw Error('Choose a C64 PRG with a load address and a payload')
    if ((bytes[0] | bytes[1] << 8) + bytes.length - 2 > 65536) throw Error('PRG exceeds C64 memory')
  }
  if (prg !== undefined) checkProgram(prg)
  let writable = copyDrive8 !== undefined ? copyD64(copyDrive8) :
    newDrive8 !== undefined ? createD64(newDrive8) : undefined
  let c64Disk = writable ? openD64(writable.snapshot()) : drive8 === undefined ? undefined : openD64(drive8)
  let lastLoad, lastSave, lastOpen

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
  function insert(handle, pointer, size) {
    if (!core._bw_cpc_insert_disc(handle, pointer, size)) throw Error('CPC rejected the disk image')
  }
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
    if (disk) withMedia([disk], (ptr, size) => insert(handle, ptr, size))
    if (c64Disk) core._bw_c64_drive8_load(handle, 1)
  } catch (error) {
    close()
    throw error
  }

  let frames = 0, cycles = 0, held = null, gap = false, unloadedPrg = prg?.slice()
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
  const peek = addr => core._bw_mem_read(handle, addr)
  function driveFilename() {
    // SETNAM's documented C64 KERNAL workspace.
    const length = peek(0xb7)
    const nameAddress = peek(0xbb) | (peek(0xbc) << 8)
    return Uint8Array.from({length}, (_, i) => peek((nameAddress + i) & 65535))
  }
  function finishDriveLoad() {
    const verify = core._bw_cpu_reg(handle, 3) === 1
    const name = driveFilename()
    const filename = String.fromCharCode(...name)
    const requestedAddress = core._bw_cpu_reg(handle, 4) | core._bw_cpu_reg(handle, 5) << 8
    try {
      if (!name.length) {
        core._bw_c64_load_result(handle, 0, 0, 0, 8)
        lastLoad = {filename, error: 'Missing filename'}
        return
      }
      const directory = filename.startsWith('$')
      const entry = directory ? undefined : c64Disk.findPrg(name)
      if (!directory && entry === undefined) throw Error('File not found')
      const relocated = peek(0xb9) === 0
      const program = directory
        ? c64Disk.directoryPrg(relocated ? requestedAddress : 0x0801, filename)
        : c64Disk.readPrg(entry)
      const address = relocated ? requestedAddress : program[0] | program[1] << 8
      const payload = program.subarray(2)
      const result = withMedia([payload], (ptr, size) => core._bw_c64_load_result(handle, ptr, size, address, 0))
      if (!result)
        throw Error('Program exceeds C64 memory')
      lastLoad = {filename, address, bytes: payload.length, ...(verify ? {verified: result === 1} : {})}
    } catch (error) {
      core._bw_c64_load_result(handle, 0, 0, 0, 4)
      lastLoad = {filename, error: error.message}
    }
  }

  function finishDriveSave() {
    const name = driveFilename()
    const filename = String.fromCharCode(...name)
    const sequence = (lastSave?.sequence ?? 0) + 1
    let errorCode = 5
    try {
      if (!name.length) {
        errorCode = 8
        throw Error('Missing filename')
      }
      if (!writable) throw Error('Mounted image is read-only')
      const ramStart = core._bw_ram_ptr(handle)
      const zp = core._bw_cpu_reg(handle, 3)
      const start = peek(zp) | peek((zp + 1) & 255) << 8
      const end = core._bw_cpu_reg(handle, 4) | core._bw_cpu_reg(handle, 5) << 8
      if (end <= start) throw Error('SAVE needs a nonempty memory range')
      if (c64Disk.hasFile(name)) {
        errorCode = 2
        throw Error('File already exists')
      }
      const program = new Uint8Array(end - start + 2)
      program.set([start & 255, start >> 8])
      program.set(core.HEAPU8.subarray(ramStart + start, ramStart + end), 2)
      writable.savePrg(name, program)
      c64Disk = openD64(writable.snapshot())
      lastSave = {filename, sequence, address: start, bytes: end - start}
      core._bw_c64_save_result(handle, 0)
    } catch (error) {
      lastSave = {filename, sequence, error: error.message}
      core._bw_c64_save_result(handle, errorCode)
    }
  }

  function finishDriveOpen() {
    const filename = String.fromCharCode(...driveFilename())
    const secondary = peek(0xb9)
    let bytes, output, error = 0, detail
    if (secondary === 1 || secondary >= 15) {
      error = 7
      detail = 'Use a sequential data channel on drive 8'
    } else {
      try {
        output = sequentialOutputName(filename)
        if (output && !writable) {
          error = 7
          detail = 'Mounted image is read-only'
        } else if (output && c64Disk.hasFile(output)) {
          error = 2
          detail = 'File already exists'
        } else if (!output) {
          bytes = c64Disk.readSequential(filename)
          if (!bytes) {
            error = 4
            detail = 'Sequential file not found'
          }
        }
      } catch (cause) {
        error = 4
        detail = cause.message
      }
    }
    let result
    try {
      if (output && !error) {
        result = withMedia([output], (ptr, size) => core._bw_c64_open_writer(handle, ptr, size))
      } else {
        result = withMedia([bytes?.length ? bytes : undefined],
          (ptr, size) => core._bw_c64_open_result(handle, ptr, size, error))
      }
    } catch (cause) {
      error = 5
      detail = cause.message
      result = core._bw_c64_open_result(handle, 0, 0, error)
    }
    const logicalFile = peek(0xb8)
    if (!result) {
      lastOpen = output ? {filename, logicalFile, mode: 'write'} : {filename, logicalFile, bytes: bytes.length}
      return
    }
    const reasons = {1: 'Too many open files', 2: 'File or channel already open', 6: 'Invalid logical file'}
    lastOpen = {filename, logicalFile, error: result === error ? detail : reasons[result] ?? 'Could not open file'}
  }

  function finishDriveClose() {
    const nameAddress = core._bw_c64_close_name(handle) >>> 0
    const paddedName = core.HEAPU8.subarray(nameAddress, nameAddress + 17)
    const name = paddedName.subarray(0, paddedName.indexOf(0))
    const filename = String.fromCharCode(...name)
    const sequence = (lastSave?.sequence ?? 0) + 1
    try {
      const length = core._bw_c64_close_size(handle)
      if (length < 0) throw Error('Sequential file exceeded the output buffer')
      const dataAddress = core._bw_c64_close_data(handle) >>> 0
      writable.saveSequential(name, core.HEAPU8.subarray(dataAddress, dataAddress + length))
      c64Disk = openD64(writable.snapshot())
      lastSave = {filename, sequence, bytes: length, type: 'SEQ'}
      core._bw_c64_close_result(handle, 0)
    } catch (error) {
      lastSave = {filename, sequence, error: error.message, type: 'SEQ'}
      core._bw_c64_close_result(handle, 5)
    }
  }

  function key(code, pressed) {
    if (code === 255) core._bw_c64_restore(handle, Number(pressed))
    else if (pressed) core._bw_key_down(handle, code)
    else core._bw_key_up(handle, code)
  }
  function setDrive8(catalog, writer) {
    c64Disk = catalog
    writable = writer
    lastLoad = lastSave = lastOpen = undefined
    core._bw_c64_drive8_load(handle, c64Disk ? 1 : 0)
  }
  function requireC64() {
    requireOpen()
    if (cpc) throw Error('Drive 8 requires a C64')
  }
  return {
    close,
    loadProgram,
    mountDrive8(bytes, {writable: writeCopy = false} = {}) {
      requireC64()
      if (writeCopy) {
        const writer = copyD64(bytes)
        setDrive8(openD64(writer.snapshot()), writer)
      } else {
        setDrive8(bytes === undefined ? undefined : openD64(bytes))
      }
    },
    newDrive8(title) {
      requireC64()
      const writer = createD64(title)
      setDrive8(openD64(writer.snapshot()), writer)
    },
    exportDrive8() {
      requireOpen()
      if (!writable) throw Error('Mount a writable drive 8 disk first')
      return writable.snapshot()
    },
    mountDisk(bytes) {
      requireOpen()
      if (!cpc) throw Error('Disk mounting requires a CPC')
      checkDisk(bytes)
      withMedia([bytes], (ptr, size) => insert(handle, ptr, size))
    },
    saveDisk() {
      requireOpen()
      if (!cpc) throw Error('Disk export requires a CPC')
      const size = core._bw_cpc_copy_disc(handle, 0, 0)
      if (size < 0) throw Error('Wait for the CPC drive transfer to finish')
      if (!size) throw Error('Mount a disk in drive A first')
      const pointer = core._malloc(size)
      if (!pointer) throw Error('Disk export allocation failed')
      try {
        if (core._bw_cpc_copy_disc(handle, pointer, size) !== size) throw Error('Disk changed during export')
        return core.HEAPU8.slice(pointer, pointer + size)
      } finally { core._free(pointer) }
    },
    ejectDisk() {
      requireOpen()
      if (!cpc) throw Error('Disk mounting requires a CPC')
      core._bw_cpc_remove_disc(handle)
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
        if (c64Disk && core._bw_c64_load_pending(handle)) finishDriveLoad()
        if (c64Disk && core._bw_c64_save_pending(handle)) finishDriveSave()
        if (c64Disk && core._bw_c64_open_pending(handle)) finishDriveOpen()
        if (c64Disk && core._bw_c64_close_pending(handle)) finishDriveClose()
        const sampleCount = onAudio ? core._bw_audio_count(handle) : 0
        const pointer = sampleCount ? core._bw_audio_ptr(handle) >>> 2 : 0
        const samples = sampleCount ? core.HEAPF32.slice(pointer, pointer + sampleCount) : undefined
        core._bw_audio_clear(handle)
        frames++
        if (samples) onAudio(samples, RETRO_SAMPLE_RATE)
      }
      return {machine, frames, cycles, pc: core._bw_cpu_reg(handle, 0), pendingKeys: queue.length,
        ...(lastLoad ? {drive8: {...lastLoad}} : {}),
        ...(lastSave ? {drive8Save: {...lastSave}} : {}),
        ...(lastOpen ? {drive8Open: {...lastOpen}} : {})}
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
