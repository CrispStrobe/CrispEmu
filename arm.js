// SPDX-License-Identifier: MPL-2.0
// Vector words, then Thumb loads/stores to RCC, GPIOA MODER and GPIOA ODR.
// The word-aligned literal pool at +28 differs between the two STM32 buses.
const thumb = '09 00 00 08 04 49 05 4A 0A 60 05 49 05 4A 0A 60 2A 20 48 61 00 BE 00 BF'
const demo = 'Flash vectors first at $08000000. Enable GPIOA, set PA0–7 to output, write 42 to ODR and stop on BKPT.'
export const armProfiles = {
  stm32f030: ['STM32F030 · Cortex-M0', '00 10 00 20 ' + thumb + ' 14 10 02 40 14 00 02 00 00 00 00 48 55 55 00 00', demo],
  stm32g030: ['STM32G030 · Cortex-M0+', '00 20 00 20 ' + thumb + ' 34 10 02 40 01 00 00 00 00 00 00 50 55 55 00 00', demo],
  rp2040: ['RP2040 · Cortex-M0+', '01 49 2A 20 08 60 00 BE 10 00 00 D0',
    'Single core, raw Thumb in SRAM at $20000000. Write 42 to the SIO GPIO_OUT latch and stop on BKPT.']
}

async function stm32(g0, bytes, emit) {
  const flashBytes = (g0 ? 64 : 16) * 1024
  if (bytes.length > flashBytes) throw Error('Flash exceeds ' + flashBytes + ' bytes')
  if (bytes.length < 8) throw Error('STM32 image needs SP and reset vectors')
  const vectors = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const reset = vectors.getUint32(4, true)
  const offset = reset >= 0x08000000 ? reset - 0x08000000 : reset
  if (!(reset & 1) || offset >= bytes.length) throw Error('Expected a Thumb reset vector inside the image')
  const {CortexM0Machine} = await import('./engines/arm/cortex-m0-machine.js')
  const {attachStm32F0, attachStm32G0} = await import('./engines/arm/stm32f0-board.js')
  const m = new CortexM0Machine({flashBytes, sramBytes: g0 ? 8192 : 4096})
  const attach = g0 ? attachStm32G0 : attachStm32F0
  const {gpioA, gpioB, gpioC, rcc} = attach(m, {onSerialByte: value => emit('USART1', value)})
  m.flash.fill(255)
  m.loadFirmware(bytes)
  return {
    sram: m.sram, core: m.core, bus: m.bus,
    outputs: {'GPIOA ODR': () => gpioA.odr, 'GPIOB ODR': () => gpioB.odr, 'GPIOC ODR': () => gpioC.odr},
    clock: () => m.clockHz,
    tick(ns) {
      const bad = m.unmapped[0]
      if (bad) throw Error('Unmapped access at $' + bad.addr.toString(16))
      if (rcc.gatedAccesses.length) throw Error(rcc.gatedAccesses[0])
      m.tickNs(ns)
    }
  }
}

async function rp2040(bytes, emit) {
  const {RP2040} = await import('./engines/arm/rp2040js/rp2040.js')
  const rp = new RP2040()
  rp.sram.set(bytes)
  rp.core.PC = 0x20000000
  rp.core.SP = 0x20000000 + rp.sram.length
  rp.uart.forEach((uart, i) => { uart.onByte = value => emit('UART' + i, value) })
  // Upstream PIO uses a host timer that would keep running after a lab stop.
  for (const pio of rp.pio) pio.run = () => { throw Error('Asynchronous PIO unavailable in single-step mode') }
  return {
    sram: rp.sram, core: rp.core, bus: rp, outputs: {'SIO GPIO_OUT': () => rp.sio.gpioValue},
    clock: () => rp.clkSys, tick: ns => rp.clock.tick(ns)
  }
}

export async function createArm(id, bytes, emit, options = {}) {
  if (!Object.hasOwn(armProfiles, id)) throw Error('Unknown ARM processor')
  if (id === 'rp2040' && bytes.length < 2) throw Error('Expected a Thumb instruction')
  const {sram, core, bus, outputs, clock, tick} = id === 'rp2040' ? await rp2040(bytes, emit) :
    await stm32(id === 'stm32g030', bytes, emit)
  const fault = (name, message) => { throw Error(name + ' ' + message) }
  bus.logger = {debug() {}, info() {}, warn: fault, error: fault}
  let halted = false
  bus.onBreak = () => {
    // rp2040js routes BKPT and both undefined instruction encodings here.
    if (bus.readUint16(core.PC - 2) >>> 8 !== 0xbe) throw Error('Undefined Thumb instruction')
    halted = true
  }
  const watched = Object.entries(outputs).map(([port, read]) => ({port, read, last: read()}))
  return {
    pc: () => core.PC, memory: () => sram, memoryBase: 0x20000000,
    step() {
      const hz = clock()
      tick(core.executeInstruction() * 1e9 / hz)
      for (const latch of watched) {
        const value = latch.read()
        if (value !== latch.last) emit(latch.port, value)
        latch.last = value
      }
      if (halted) return 'halted'
      if (core.waiting) return 'waiting'
    },
    read: () => ({cycles: core.cycles, clockHz: clock(), registers: {
      ...Object.fromEntries(Array.from(core.registers.subarray(0, 13), (v, i) => ['r' + i, v])),
      sp: core.SP, lr: core.LR, pc: core.PC, xpsr: core.xPSR >>> 0
    }})
  }
}
