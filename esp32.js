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
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > 65536) throw Error('Choose 2–65536 bytes of ESP32 code')
  const [, entry, chip] = chips[id]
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
  const e = transfer(board, (ptr, len) => w.esp32sim_new(ptr, len, 1, 0))
  if (!e) throw Error(message || 'ESP32 board creation failed')
  const classic = id === 'esp32'
  const firmware = classic ? resetRom(bytes, entry) : image(bytes, entry, chip)
  const load = transfer(firmware, (ptr, len) => w.esp32sim_load(e, classic ? 0 : 3, ptr, len))
  if (load || w.esp32sim_boot(e, classic ? 0 : 1)) throw Error(message || 'ESP32 boot failed')

  const last = {}
  function drain() {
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
    read: () => ({cycles: w.esp32sim_cycles(e), retired: w.esp32sim_insns(e), clockHz, registers: {...last}})
  }
}
