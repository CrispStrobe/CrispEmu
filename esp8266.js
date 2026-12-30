// SPDX-License-Identifier: MPL-2.0
const base = 0x40100000
export const espProfiles = {
  esp8266: ['ESP8266 · LX106', '06 01 00 00 00 03 00 60 31 FF FF 22 A0 2A 22 63 00 06 FF FF',
    'Raw Xtensa code in IRAM at $40100000. Load GPIO_OUT from a literal pool, write 42 and loop. No boot ROM.']
}

export async function createEsp(id, bytes, emit) {
  if (id !== 'esp8266' || !bytes.length || bytes.length > 32768) throw Error('Use 1–32768 bytes of ESP8266 IRAM code')
  const {ESP8266} = await import('./engines/esp8266/esp8266.js')
  const chip = new ESP8266({flashSizeMB: 1})
  const cpu = chip.cores[0]
  chip.iram.data.set(bytes)
  cpu.PC = base
  cpu.unknownInstruction = cpu.unimplemented = opcode => { throw Error('Unsupported Xtensa opcode ' + opcode.toString(16)) }
  cpu.exception = cause => { throw Error('Xtensa exception ' + cause) }
  chip.uart[0].onTX = value => emit('UART0', value)
  let gpio = chip.gpio.readRegister(0)
  return {
    pc: () => cpu.PC, memory: () => chip.iram.data.subarray(0, 32768), memoryBase: base,
    step() {
      if (cpu.PC < base || cpu.PC >= base + 32768) throw Error('PC outside ESP8266 IRAM')
      chip.step()
      const next = chip.gpio.readRegister(0)
      if (gpio !== next) emit('GPIO_OUT', gpio = next)
      if (!cpu.enabled) return 'halted'
    },
    read: () => ({cycles: chip.cycles, registers: {pc: cpu.PC, gpio,
      ...Object.fromEntries(Array.from({length: 16}, (_, i) => ['a' + i, cpu.AR(i)]))}})
  }
}
