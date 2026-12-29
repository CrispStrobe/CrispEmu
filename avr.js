// SPDX-License-Identifier: MPL-2.0
const small = {B: 255, C: 0x7f, D: 255}
const chips = {
  atmega48:   {name: 'ATmega48',   flash: 4096,   sram: 512,  start: 0x100, ports: small},
  atmega88:   {name: 'ATmega88',   flash: 8192,   sram: 1024, start: 0x100, ports: small},
  atmega168:  {name: 'ATmega168',  flash: 16384,  sram: 1024, start: 0x100, ports: small},
  atmega328p: {name: 'ATmega328P', flash: 32768,  sram: 2048, start: 0x100, ports: small},
  atmega32u4: {name: 'ATmega32U4', flash: 32768,  sram: 2560, start: 0x100,
    ports: {B: 255, C: 0xc0, D: 255, E: 0x44, F: 0xf3}},
  atmega2560: {name: 'ATmega2560', flash: 262144, sram: 8192, start: 0x200,
    ports: {A: 255, B: 255, C: 255, D: 255, E: 255, F: 255, G: 0x3f, H: 255, J: 255, K: 255, L: 255}}
}

export const avrFlashSize = id => Object.hasOwn(chips, id) ? chips[id].flash : undefined

export const avrProfiles = Object.fromEntries(Object.entries(chips).map(([id, chip]) =>
  [id, [chip.name + ' · AVR8', '0F EF 04 B9 0A E2 05 B9 FF CF',
    'Load little-endian words at PC 0. Set DDRB, write 42 to PORTB and loop. CPU and GPIO only.']]))

export async function createAvr(id, bytes, emit, options) {
  if (!Object.hasOwn(chips, id)) throw Error('Unknown AVR')
  const {flash, sram, start, ports} = chips[id]
  if (bytes.length > flash) throw Error('Program exceeds ' + flash + ' bytes of flash')
  if (!bytes.length || bytes.length % 2) throw Error('Use complete 16-bit AVR words')
  const {CPU} = await import('./engines/avr/cpu.js')
  const {avrInstruction} = await import('./engines/avr/instruction.js')
  const gpio = await import('./engines/avr/gpio.js')
  // AVR8js reserves 256 bytes. Include any additional extended I/O before SRAM.
  const cpu = new CPU(new Uint16Array(flash / 2).fill(0xffff), start + sram - 0x100)
  cpu.progBytes.set(bytes)
  const addresses = {}
  for (const [letter, mask] of Object.entries(ports)) {
    const {PIN, DDR, PORT} = gpio['port' + letter + 'Config']
    const port = new gpio.AVRIOPort(cpu, {PIN, DDR, PORT, externalInterrupts: []})
    port.addListener((value, previous) => {
      if (value !== previous) emit('PORT' + letter, value)
    })
    for (const [name, address] of Object.entries({PIN, DDR, PORT})) {
      addresses[(name + letter).toLowerCase()] = address
      if (mask === 255) continue
      const write = cpu.writeHooks[address]
      cpu.writeHooks[address] = (value, ...args) => write(value & mask, ...args)
    }
  }
  return {
    step() {
      avrInstruction(cpu)
      // JavaScript remainder can be negative after a backwards relative jump.
      if (cpu.pc < 0) cpu.pc += cpu.progMem.length
      cpu.tick()
    },
    read() {
      const registers = {pc: cpu.pc, sp: cpu.SP, sreg: cpu.SREG}
      for (let i = 0; i < 32; i++) registers['r' + i] = cpu.data[i]
      for (const [name, address] of Object.entries(addresses)) registers[name] = cpu.data[address]
      return {cycles: cpu.cycles, flash, sram, registers}
    }
  }
}
