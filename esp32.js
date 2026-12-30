// SPDX-License-Identifier: MPL-2.0
const chips = {
  esp32: ['ESP32', 0x40000400, 0],
  esp32c3: ['C3', 0x40380000, 5],
  esp32c5: ['C5', 0x40800000, 23],
  esp32c6: ['C6', 0x40800000, 13],
  esp32p4: ['P4', 0x4ff00000, 18],
  esp32s3: ['S3', 0x40380000, 9]
}

// Xtensa jumps over an inline UART0 address, then L32R, MOVI, S32I, J.
// RISC-V uses LUI, ADDI, SW and EBREAK. P4 has a different UART base.
const xtensa = uart => '06 01 00 00 ' + uart + ' 21 FF FF 32 A0 2A 32 62 00 06 FF FF'
const riscv = '13 05 A0 02 23 A0 A0 00 73 00 10 00'
export const esp32Profiles = Object.fromEntries(Object.entries(chips).map(([id, [name, entry]]) => {
  const classic = id === 'esp32'
  const uart = classic ? '00 00 F4 3F' : id === 'esp32s3' ? '00 00 00 60' : null
  return [id, [classic ? 'ESP32 · Xtensa LX6' : 'ESP32-' + name + (uart ? ' · Xtensa LX7' : ' · RISC-V'),
    uart ? xtensa(uart) : (id === 'esp32p4' ? 'B7 A0 0C 50 ' : 'B7 00 00 60 ') + riscv,
    (classic ? 'Raw reset ROM code at $' : 'Raw code at $') + entry.toString(16).toUpperCase() + '. Send 42 on UART0 and ' +
    (uart ? 'loop.' : 'stop on EBREAK.') + ' One cycle budget per step. Input accepts one UART0 byte in hex.']]
}))

// A single RAM segment for esp32sim's direct application loader. There is
// no ROM, second-stage bootloader, stack setup or framework startup here.
function image(bytes, entry, chip) {
  const size = (bytes.length + 3) & ~3
  const app = new Uint8Array((32 + size + 16) & ~15)
  const view = new DataView(app.buffer)
  app[0] = 0xe9
  app[1] = 1
  view.setUint32(4, entry, true)
  view.setUint16(12, chip, true)
  view.setUint32(24, entry, true)
  view.setUint32(28, size, true)
  app.set(bytes, 32)
  app[app.length - 1] = bytes.reduce((sum, byte) => sum ^ byte, 0xef)
  return app
}

// The classic ESP32 boots only from its ROM reset vector. Wrap the user's
// bytes in one read/execute PT_LOAD segment for esp32sim's ELF32 ROM loader.
// This supplies no Espressif firmware, bootloader or ROM service routines.
function resetRom(bytes, entry) {
  const offset = 52 + 32
  const elf = new Uint8Array(offset + bytes.length)
  const view = new DataView(elf.buffer)
  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1])
  view.setUint16(16, 2, true) // ET_EXEC
  view.setUint16(18, 94, true) // EM_XTENSA
  view.setUint32(20, 1, true)
  view.setUint32(24, entry, true)
  view.setUint32(28, 52, true)
  view.setUint16(40, 52, true)
  view.setUint16(42, 32, true)
  view.setUint16(44, 1, true)
  const segment = [1, offset, entry, entry, bytes.length, bytes.length, 5, 4]
  segment.forEach((value, i) => view.setUint32(52 + 4 * i, value, true))
  elf.set(bytes, offset)
  return elf
}

const MiB = 0x100000
const appOffset = 0x10000
export const ESP32_FLASH_LIMIT = 16 * MiB
export const ESP32_ROM_LIMIT = 4 * MiB

// Standalone app images use the first MiB. Whole flash dumps start at zero.
export function esp32ImageLimit(id, flash = false) {
  if (!Object.hasOwn(chips, id)) return undefined
  if (flash) return ESP32_FLASH_LIMIT
  return id === 'esp32' ? MiB : MiB - appOffset
}

// Validate against the file, before copying it into flash. The simulator
// parses a view extending to the end of flash, including erased bytes.
async function checkApp(bytes, chip, embedded = false) {
  if (bytes.length < 24 || bytes[0] !== 0xe9) throw Error('Expected an ESP-IDF application image (.bin)')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (view.getUint16(12, true) !== chip) throw Error('ESP image chip ID does not match the selected processor')
  const entry = view.getUint32(4, true), segments = bytes[1]
  if (!segments || segments > 16 || bytes[23] > 1) throw Error('Invalid ESP image header')
  let offset = 24, checksum = 0xef, containsEntry = false
  for (let i = 0; i < segments; i++) {
    if (offset + 8 > bytes.length) throw Error('Truncated ESP segment header')
    const address = view.getUint32(offset, true), length = view.getUint32(offset + 4, true)
    offset += 8
    if (length % 4 || offset + length > bytes.length || address + length > 0x100000000)
      throw Error('Invalid ESP segment length')
    if (address && entry >= address && entry < address + length) containsEntry = true
    for (const byte of bytes.subarray(offset, offset + length)) checksum ^= byte
    offset += length
  }
  if (!containsEntry || (chip !== 9 && entry % 2)) throw Error('Invalid ESP image entry point')
  const end = (offset + 16) & ~15
  const hash = bytes[23] === 1
  const size = end + (hash ? 32 : 0)
  if (bytes.length < size || (!embedded && bytes.length !== size)) throw Error('Truncated ESP image or unexpected trailing data')
  if (bytes[end - 1] !== checksum) throw Error('ESP image checksum mismatch')
  if (hash) {
    if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to verify ESP image SHA-256')
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.subarray(0, end)))
    if (!digest.every((byte, i) => byte === bytes[end + i])) throw Error('ESP image SHA-256 mismatch')
  }
  return {format: 'esp-app', entry, segments, hash}
}

// The reset vector is fixed by the chip, independent of the ELF header.
// Load only PT_LOAD bytes, ignoring debug and symbol sections.
function checkRom(bytes, id) {
  const xtensa = id === 'esp32' || id === 'esp32s3'
  const entry = xtensa ? 0x40000400 : id === 'esp32p4' ? 0x4fc00000 : 0x40000000
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u16 = at => view.getUint16(at, true), u32 = at => view.getUint32(at, true)
  if (bytes.length < 52 || u32(0) !== 0x464c457f || bytes[4] !== 1 || bytes[5] !== 1 ||
      bytes[6] !== 1 || u16(16) !== 2 || u16(18) !== (xtensa ? 94 : 243) || u32(20) !== 1 || u16(40) !== 52)
    throw Error('Expected a little-endian ' + (xtensa ? 'Xtensa' : 'RISC-V') + ' ELF32 ROM executable')
  const offset = u32(28), count = u16(44)
  if (offset < 52 || u16(42) !== 32 || !count || offset + 32 * count > bytes.length)
    throw Error('Invalid ROM ELF program table')
  let segments = 0, reset = false, total = 0
  for (let i = 0; i < count; i++) {
    const at = offset + i * 32
    if (u32(at) !== 1) continue
    const address = u32(at + 8), size = u32(at + 16), memSize = u32(at + 20)
    total += size
    if (size > memSize || address + memSize > 0x100000000 || u32(at + 12) + size > 0x100000000 ||
        u32(at + 4) + size > bytes.length || total > 0x100000) throw Error('Invalid ROM ELF load segment')
    if ((u32(at + 24) & 1) && address <= entry && entry + 2 <= address + size) reset = true
    segments++
  }
  if (!reset || u32(24) !== entry) throw Error('ROM ELF must start at the executable $' + entry.toString(16).toUpperCase() + ' reset vector')
  view.setUint32(32, 0, true)
  bytes.fill(0, 46, 52)
  return {format: xtensa ? 'xtensa-rom-elf' : 'riscv-rom-elf', entry, segments}
}

async function prepareBoot(id, bytes, options) {
  const [, entry, chip] = chips[id]
  const classic = id === 'esp32'
  if (options.flash !== undefined && typeof options.flash !== 'boolean') throw Error('Expected boolean flash option')
  if (options.flash && !options.firmware) throw Error('Whole flash requires firmware mode')
  if (!options.flash && options.rom !== undefined) throw Error('An extra ROM requires a whole flash image')
  const limit = options.firmware ? esp32ImageLimit(id, options.flash) : 65536
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > limit)
    throw Error('Choose 2–' + limit + ' bytes of ESP32 code')
  if (!options.firmware) {
    return classic ? {rom: resetRom(bytes, entry)} : {app: image(bytes, entry, chip)}
  }
  const data = Uint8Array.from(bytes)
  if (!options.flash) {
    return classic ? {rom: data, firmware: checkRom(data, id)} : {app: data, firmware: await checkApp(data, chip)}
  }

  const flashMiB = 2 ** Math.ceil(Math.log2(Math.max(1, data.length / MiB)))
  const details = {format: 'esp-flash', bytes: data.length, flashMiB}
  if (options.rom !== undefined) {
    if (!(options.rom instanceof Uint8Array) || options.rom.length > ESP32_ROM_LIMIT)
      throw Error('Choose a reset ROM ELF of up to 4 MiB')
    const rom = Uint8Array.from(options.rom)
    const reset = checkRom(rom, id)
    return {rom, flash: data, flashMiB, firmware: {...reset, ...details, boot: 'rom'}}
  }
  if (classic) throw Error('Classic ESP32 flash boot requires a reset ROM ELF')
  // Direct application boot always uses 0x10000. No partition-table or OTA
  // selection is performed. Keep the other partitions in simulated flash.
  if (data[appOffset] !== 0xe9) throw Error('Expected an ESP application at flash offset $10000 or a reset ROM ELF')
  const app = await checkApp(data.subarray(appOffset), chip, true)
  return {flash: data, flashMiB, firmware: {...app, ...details, boot: 'app', offset: appOffset}}
}

let compiled
async function compileEngine() {
  const url = new URL('./engines/esp32/esp32sim.wasm', import.meta.url)
  if (url.protocol === 'file:') return WebAssembly.compile(await (await import('node:fs/promises')).readFile(url))
  const response = await fetch(url)
  if (!response.ok) throw Error('Cannot load esp32sim (' + response.status + ')')
  return WebAssembly.compile(await response.arrayBuffer())
}

export async function createEsp32(id, bytes, emit, options = {}) {
  if (!Object.hasOwn(chips, id)) throw Error('Unknown ESP32 processor')
  const {rom, app, flash, flashMiB = 1, firmware} = await prepareBoot(id, bytes, options)
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let message = ''
  const text = (ptr, len) => decoder.decode(new Uint8Array(w.memory.buffer, ptr, len))
  // Share compiled code only. Every lab owns its WebAssembly memory and
  // simulator state, including the module-wide timing configuration.
  const module = await (compiled ??= compileEngine().catch(error => {
    compiled = undefined
    throw error
  }))
  const {exports: w} = await WebAssembly.instantiate(module, {env: {
    host_log(ptr, len) { message = text(ptr, len) }
  }})
  function transfer(data, use) {
    const ptr = w.esp32sim_alloc(data.length)
    if (!ptr) throw Error('Cannot allocate ESP32 input buffer')
    try {
      new Uint8Array(w.memory.buffer).set(data, ptr)
      return use(ptr, data.length)
    } finally { w.esp32sim_free(ptr, data.length) }
  }
  // The simulator's unqualified bare board ("none") is the S3.
  const board = encoder.encode(id === 'esp32s3' ? 'none' : id)
  const e = transfer(board, (ptr, len) => w.esp32sim_new(ptr, len, flashMiB, 0))
  if (!e) throw Error(message || 'ESP32 board creation failed')
  const gpio = id === 'esp32c3'
  if (gpio && w.esp32sim_bw_board_enable(e)) throw Error(message || 'ESP32-C3 GPIO bridge failed')
  for (const [kind, data] of [[0, rom], [3, app], [5, flash]]) {
    if (!data) continue
    message = ''
    if (transfer(data, (ptr, len) => w.esp32sim_load(e, kind, ptr, len)))
      throw Error(message || 'ESP32 image load failed')
  }
  message = ''
  if (w.esp32sim_boot(e, rom ? 0 : 1)) throw Error(message || 'ESP32 boot failed')

  const last = {}
  function drain() {
    if (gpio) {
      // The supplier bridge packs each change as u64 cycle, u8 pin, u8
      // level and two reserved bytes. The lab timestamps events by step.
      const size = w.esp32sim_bw_gpio_take(e)
      if (size % 12) throw Error('Incomplete ESP32-C3 GPIO record')
      if (size) {
        const records = new Uint8Array(w.memory.buffer, w.esp32sim_bw_gpio_ptr(e), size)
        for (let i = 0; i < size; i += 12) {
          const pin = records[i + 8], level = Number(Boolean(records[i + 9]))
          last['gpio' + pin] = level
          emit('GPIO' + pin, level)
        }
      }
      // UART bytes continue to come from the normal lossless serial events.
      // Consume the duplicate board queues so they cannot grow across runs.
      w.esp32sim_bw_uart_tx_take(e)
      w.esp32sim_bw_rmt_take(e)
      w.esp32sim_bw_spi_take(e)
    }
    const count = w.esp32sim_out_take(e)
    for (let i = 0; i < count; i++) {
      if (w.esp32sim_out_kind(e, i) !== 1) continue
      const event = JSON.parse(text(w.esp32sim_out_ptr(e, i), w.esp32sim_out_len(e, i)))
      if (event.t === 'board' && event.chip !== id) throw Error('Unexpected ESP32 model ' + event.chip)
      if (event.t !== 'serial' || !/^uart\d+$/.test(event.src)) continue
      // Binary serial data carries a lossless hex field alongside UTF-8.
      const data = event.hex ? event.hex.match(/../g).map(pair => parseInt(pair, 16)) : encoder.encode(event.data)
      for (const byte of data) {
        last[event.src] = byte
        emit(event.src.toUpperCase(), byte)
      }
    }
  }
  drain()
  const clockHz = w.esp32sim_cpu_hz(e)
  return {
    input(value) {
      if (!/^[0-9a-f]{2}$/i.test(value)) throw Error('Enter one hexadecimal UART0 byte')
      message = ''
      const byte = Uint8Array.of(parseInt(value, 16))
      const status = transfer(byte, (ptr, len) => w.esp32sim_bw_uart_rx(e, 0, ptr, len))
      if (status) throw Error(message || 'UART0 input failed')
    },
    step() {
      message = ''
      const stop = w.esp32sim_run(e, 1, w.esp32sim_cycles(e) * 1000 / clockHz)
      drain()
      if (stop === 3) return 'halted'
      if (stop) throw Error(message || 'ESP32 simulator stop ' + stop)
    },
    read: () => ({...(firmware && {firmware: {...firmware}}), cycles: w.esp32sim_cycles(e), retired: w.esp32sim_insns(e), clockHz, registers: {...last}})
  }
}
