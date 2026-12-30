// SPDX-License-Identifier: MPL-2.0
// USART channel -> RX vector number. UDRE and TX follow RX.
const small = {start: 0x100, ports: {B: 255, C: 0x7f, D: 255}, serial: {0: 18}}
const usb = {start: 0x100, ports: {B: 255, C: 0xc0, D: 255, E: 0x44, F: 0xf3}, serial: {1: 25}}
const mega1 = {start: 0x200, sram: 8192, serial: {0: 25, 1: 36},
  ports: {A: 255, B: 255, C: 255, D: 255, E: 255, F: 255, G: 0x3f}}
const mega0 = {...mega1, serial: {...mega1.serial, 2: 51, 3: 54},
  ports: {...mega1.ports, H: 255, J: 255, K: 255, L: 255}}
const chips = {
  atmega48:   {...small, name: 'ATmega48',   flash: 4096,   sram: 512, stride: 1},
  atmega88:   {...small, name: 'ATmega88',   flash: 8192,   sram: 1024, stride: 1},
  atmega168:  {...small, name: 'ATmega168',  flash: 16384,  sram: 1024, stride: 2},
  atmega328p: {...small, name: 'ATmega328P', flash: 32768,  sram: 2048, stride: 2},
  atmega16u4: {...usb, name: 'ATmega16U4', flash: 16384, sram: 1280},
  atmega32u4: {...usb, name: 'ATmega32U4', flash: 32768, sram: 2560},
  atmega640:  {...mega0, name: 'ATmega640', flash: 65536},
  atmega1280: {...mega0, name: 'ATmega1280', flash: 131072},
  atmega1281: {...mega1, name: 'ATmega1281', flash: 131072},
  atmega2560: {...mega0, name: 'ATmega2560', flash: 262144},
  atmega2561: {...mega1, name: 'ATmega2561', flash: 262144}
}

export const avrFlashSize = id => Object.hasOwn(chips, id) ? chips[id].flash : undefined

export const avrProfiles = Object.fromEntries(Object.entries(chips).map(([id, chip]) =>
  [id, [chip.name + ' · AVR8', '0F EF 04 B9 0A E2 05 B9 FF CF',
    'Load little-endian words at PC 0. Set DDRB, write 42 to PORTB and loop. Drive PB0=1 or queue a serial byte with RX=65.']]))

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

async function attachSerial(cpu, chip, addresses, emit) {
  const {AVRUSART, usart0Config} = await import('./engines/avr/usart.js')
  const channels = new Map()
  const stride = chip.stride ?? 2
  for (const [n, vector] of Object.entries(chip.serial)) {
    const config = {...usart0Config, rxCompleteInterrupt: vector * stride,
      dataRegisterEmptyInterrupt: (vector + 1) * stride, txCompleteInterrupt: (vector + 2) * stride}
    const offset = n === '3' ? 0x70 : 8 * n
    for (const key of ['UCSRA', 'UCSRB', 'UCSRC', 'UBRRL', 'UBRRH', 'UDR']) {
      config[key] += offset
      if (key !== 'UDR') addresses[key.slice(0, -1).toLowerCase() + n + key.at(-1).toLowerCase()] = config[key]
    }
    const {UCSRA, UCSRB, UDR} = config
    const uart = new AVRUSART(cpu, config, 16000000)
    const queue = []
    channels.set(n, {uart, queue})
    uart.UDRE.constant = true
    uart.onByteTransmit = value => emit('USART' + n, value & ((1 << uart.bitsPerChar) - 1))
    const write = cpu.writeHooks[UDR]
    cpu.writeHooks[UDR] = value => {
      if (uart.txEnable && (cpu.data[UCSRA] & 0x20)) write(value)
      return true
    }
    // Preserve read-only status on configuration writes. TXC clears on writing one.
    cpu.writeHooks[UCSRA] = (value, old) => {
      cpu.data[UCSRA] = (old & 0xfc) | (value & 3)
      cpu.clearInterruptByFlag(uart.TXC, value)
      return true
    }
    cpu.writeHooks[UCSRB] = value => {
      cpu.data[UCSRB] = value
      if (!uart.rxEnable) cpu.clearInterrupt(uart.RXC)
      for (const irq of [uart.RXC, uart.UDRE, uart.TXC]) cpu.updateInterruptEnable(irq, value)
      return true
    }
  }
  return {
    input(channel, value) {
      const target = channels.get(channel || channels.keys().next().value)
      if (!target || value > 255) throw Error('Choose an available USART and a decimal byte from 0 to 255')
      if (target.queue.length >= 256) throw Error('USART input queue full')
      target.queue.push(value)
    },
    pump() {
      for (const {uart, queue} of channels.values()) {
        // Host bytes wait for RXEN and for firmware to consume the previous byte.
        if (queue.length && !(cpu.data[uart.config.UCSRA] & 0x80) && uart.writeByte(queue[0])) queue.shift()
      }
    }
  }
}

function serviceClocks(cpu) {
  // Process all due peripheral events before selecting the highest-priority vector.
  if (!cpu.nextClockEvent || cpu.nextClockEvent.cycles > cpu.cycles) return
  const flags = cpu.SREG
  cpu.data[95] &= 0x7f
  do { cpu.tick() } while (cpu.nextClockEvent && cpu.nextClockEvent.cycles <= cpu.cycles)
  cpu.data[95] = flags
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
  const serial = await attachSerial(cpu, chips[id], addresses, emit)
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
      const rx = /^RX([0-3]?)=([0-9]{1,3})$/i.exec(value)
      if (rx) return serial.input(rx[1], Number(rx[2]))
      const match = /^P([A-Z])([0-7])=([01])$/i.exec(value)
      const letter = match?.[1].toUpperCase()
      if (!match || !(ports[letter] & (1 << match[2]))) throw Error('Use a pin such as PB0=1 or a serial byte such as RX=65')
      inputs[letter].setPin(Number(match[2]), match[3] === '1')
    },
    step() {
      const opcode = cpu.progMem[cpu.pc]
      avrInstruction(cpu)
      // JavaScript remainder can be negative after a backwards relative jump.
      if (cpu.pc < 0) cpu.pc += cpu.progMem.length
      serviceClocks(cpu)
      serial.pump()
      // SEI and RETI permit one more instruction before dispatch.
      if (opcode !== 0x9478 && opcode !== 0x9518 && cpu.interruptsEnabled && cpu.nextInterrupt >= 0) {
        cpu.tick()
        // avrInterrupt already charged two of the four or five entry cycles.
        cpu.cycles += cpu.pc22Bits ? 3 : 2
        serviceClocks(cpu)
      }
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
