// SPDX-License-Identifier: MPL-2.0
const small = {B: 255, C: 0x7f, D: 255}
const chips = {
  atmega48:   {name: 'ATmega48',   flash: 4096,   sram: 512,  start: 0x100, ports: small, stride: 1},
  atmega88:   {name: 'ATmega88',   flash: 8192,   sram: 1024, start: 0x100, ports: small, stride: 1},
  atmega168:  {name: 'ATmega168',  flash: 16384,  sram: 1024, start: 0x100, ports: small, stride: 2},
  atmega328p: {name: 'ATmega328P', flash: 32768,  sram: 2048, start: 0x100, ports: small, stride: 2},
  atmega32u4: {name: 'ATmega32U4', flash: 32768,  sram: 2560, start: 0x100,
    ports: {B: 255, C: 0xc0, D: 255, E: 0x44, F: 0xf3}},
  atmega2560: {name: 'ATmega2560', flash: 262144, sram: 8192, start: 0x200,
    ports: {A: 255, B: 255, C: 255, D: 255, E: 255, F: 255, G: 0x3f, H: 255, J: 255, K: 255, L: 255}}
}

export const avrFlashSize = id => Object.hasOwn(chips, id) ? chips[id].flash : undefined

export const avrProfiles = Object.fromEntries(Object.entries(chips).map(([id, chip]) =>
  [id, [chip.name + ' · AVR8', '0F EF 04 B9 0A E2 05 B9 FF CF',
    'Load little-endian words at PC 0. Set DDRB, write 42 to PORTB and loop. Drive inputs with PB0=1 or PB0=0.']]))

// AVR8js supplies two-word interrupt vectors. The 48 and 88 use one word.
function interruptPort(config, stride) {
  const {pinChange, externalInterrupts} = config
  return {...config,
    pinChange: {...pinChange, pinChangeInterrupt: pinChange.pinChangeInterrupt / 2 * stride},
    externalInterrupts: externalInterrupts.map(i => i && {...i, interrupt: i.interrupt / 2 * stride})}
}

async function attachTimers(cpu, stride, addresses) {
  const {AVRTimer, timer0Config, timer1Config, timer2Config} = await import('./engines/avr/timer.js')
  return [timer0Config, timer1Config, timer2Config].map((source, i) => {
    const config = {...source}
    for (const key of ['captureInterrupt', 'compAInterrupt', 'compBInterrupt', 'ovfInterrupt'])
      config[key] = source[key] / 2 * stride
    addresses['tifr' + i] = config.TIFR
    addresses['timsk' + i] = config.TIMSK
    const timer = new AVRTimer(cpu, config)
    // Clearing one flag must preserve all other pending flags.
    const clear = cpu.writeHooks[config.TIFR]
    cpu.writeHooks[config.TIFR] = value => {
      const flags = cpu.data[config.TIFR]
      clear(value)
      cpu.data[config.TIFR] = flags & ~value
      return true
    }
    return timer
  })
}

export async function createAvr(id, bytes, emit, options) {
  if (!Object.hasOwn(chips, id)) throw Error('Unknown AVR')
  const {flash, sram, start, ports, stride} = chips[id]
  if (bytes.length > flash) throw Error('Program exceeds ' + flash + ' bytes of flash')
  if (!bytes.length || bytes.length % 2) throw Error('Use complete 16-bit AVR words')
  const {CPU} = await import('./engines/avr/cpu.js')
  const {avrInstruction} = await import('./engines/avr/instruction.js')
  const gpio = await import('./engines/avr/gpio.js')
  // AVR8js reserves 256 bytes. Include any additional extended I/O before SRAM.
  const cpu = new CPU(new Uint16Array(flash / 2).fill(0xffff), start + sram - 0x100)
  cpu.progBytes.set(bytes)
  const addresses = {}
  const inputs = {}
  for (const [letter, mask] of Object.entries(ports)) {
    const config = gpio['port' + letter + 'Config']
    const {PIN, DDR, PORT} = config
    const port = new gpio.AVRIOPort(cpu, stride ? interruptPort(config, stride) :
      {PIN, DDR, PORT, externalInterrupts: []})
    inputs[letter] = port
    // PCMSK selects individual pins. PCICR enables each interrupt group.
    if (stride) delete cpu.writeHooks[config.pinChange.PCMSK]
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
  const timers = stride ? await attachTimers(cpu, stride, addresses) : []
  if (stride) {
    const {PCICR, PCIFR} = gpio.PCINT0
    Object.assign(addresses, {pcicr: PCICR, pcifr: PCIFR, eimsk: gpio.INT0.EIMSK, eifr: gpio.INT0.EIFR})
    cpu.writeHooks[PCICR] = value => {
      for (const port of cpu.gpioPorts) cpu.updateInterruptEnable(port.PCINT, value)
    }
  }
  return {
    pc: () => cpu.pc, memory: () => cpu.data,
    input(value) {
      const match = /^P([A-Z])([0-7])=([01])$/i.exec(value)
      const letter = match?.[1].toUpperCase()
      if (!match || !(ports[letter] & (1 << match[2]))) throw Error('Use an available AVR pin, e.g. PB0=1 or PB0=0')
      inputs[letter].setPin(Number(match[2]), match[3] === '1')
    },
    step() {
      avrInstruction(cpu)
      // JavaScript remainder can be negative after a backwards relative jump.
      if (cpu.pc < 0) cpu.pc += cpu.progMem.length
      // AVR8js services one clock event per tick. Multiple counters may be due.
      do { cpu.tick() } while (cpu.nextClockEvent && cpu.nextClockEvent.cycles <= cpu.cycles)
    },
    read() {
      const registers = {pc: cpu.pc, sp: cpu.SP, sreg: cpu.SREG}
      for (let i = 0; i < 32; i++) registers['r' + i] = cpu.data[i]
      for (const [name, address] of Object.entries(addresses)) registers[name] = cpu.data[address]
      timers.forEach((timer, i) => {
        registers['tcnt' + i] = timer.tcntUpdated ? timer.tcntNext : timer.debugTCNT
      })
      return {cycles: cpu.cycles, flash, sram, registers}
    }
  }
}
