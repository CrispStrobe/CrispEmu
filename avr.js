// SPDX-License-Identifier: MPL-2.0
// USART channel -> RX vector number. UDRE and TX follow RX.
const small = {start: 0x100, ports: {B: 255, C: 0x7f, D: 255}, serial: {0: 18}}
const usb = {u4: true, start: 0x100, ports: {B: 255, C: 0xc0, D: 255, E: 0x44, F: 0xf3}, serial: {1: 25}}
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
function interruptPort(gpio, letter, chip) {
  const config = gpio['port' + letter + 'Config']
  const {pinChange, externalInterrupts} = config
  if (chip.stride) {
    return {...config,
      pinChange: {...pinChange, pinChangeInterrupt: pinChange.pinChangeInterrupt / 2 * chip.stride},
      externalInterrupts: externalInterrupts.map(i => i && {...i, interrupt: i.interrupt / 2 * chip.stride})}
  }

  // U4 and large Mega parts have INT0..3 on PD0..3. EICRB describes
  // INT4..7 on PE4..7, of which only INT6 exists on U4.
  const port = {...config, pinChange: undefined, externalInterrupts: []}
  if (letter === 'B') port.pinChange = {...gpio.PCINT0, pinChangeInterrupt: 18}
  // DS40002211A §14: PE0 is PCINT8. On 100-pin parts PJ0..6
  // complete that same group, and PK0..7 form the third group.
  if (!chip.u4 && letter === 'E') port.pinChange = {...gpio.PCINT1, pinChangeInterrupt: 20, mask: 1}
  if (letter === 'J') port.pinChange = {...gpio.PCINT1, pinChangeInterrupt: 20, mask: 0x7f, offset: 1}
  if (letter === 'K') port.pinChange = {...gpio.PCINT2, pinChangeInterrupt: 22}
  const indices = letter === 'D' ? [0, 1, 2, 3] :
    letter === 'E' ? (chip.u4 ? [6] : [4, 5, 6, 7]) : []
  for (const index of indices) {
    port.externalInterrupts[index] = {...gpio.INT0, index, interrupt: (index + 1) * 2,
      EICR: index < 4 ? 0x69 : 0x6a, iscOffset: (index % 4) * 2}
  }
  return port
}

function attachPinChanges(cpu, gpio, addresses) {
  const {PCICR, PCIFR} = gpio.PCINT0
  const groups = new Map()
  let enables = 0
  for (const port of cpu.gpioPorts) {
    if (!port.PCINT) continue
    const {PCIE, PCMSK} = port.portConfig.pinChange
    // A group shared between ports has one interrupt vector and enable.
    groups.set(PCIE, port.PCINT)
    enables |= port.PCINT.enableMask
    addresses['pcmsk' + PCIE] = PCMSK
    // AVR8js also updates interrupt enables on PCMSK writes. Only PCICR
    // controls dispatch. A mask change must leave pending flags alone.
    delete cpu.writeHooks[PCMSK]
  }
  Object.assign(addresses, {pcicr: PCICR, pcifr: PCIFR, eimsk: gpio.INT0.EIMSK, eifr: gpio.INT0.EIFR})
  cpu.writeHooks[PCICR] = value => {
    cpu.data[PCICR] = value & enables
    for (const source of groups.values()) cpu.updateInterruptEnable(source, value)
    return true
  }
  // SBI and CBI affect just the addressed bit even in write-one-to-clear
  // registers. Do not feed the other bits read by the core back as writes.
  for (const address of [PCIFR, gpio.INT0.EIFR]) {
    const write = cpu.writeHooks[address]
    cpu.writeHooks[address] = (value, old, addr, mask) => write(value & mask)
  }
}

// Timer numbers, registers and vector numbers follow avr-libc iomxx0_1
// and iom16u4/iom32u4. Output maps follow cw-board src/avr-chips.js.
function timerConfigs(chip, gpio, {timer0Config, timer1Config, timer2Config}) {
  if (chip.stride) {
    return [timer0Config, timer1Config, timer2Config].map(source => {
      const config = {...source}
      for (const key of ['captureInterrupt', 'compAInterrupt', 'compBInterrupt', 'ovfInterrupt'])
        config[key] = source[key] / 2 * chip.stride
      return config
    })
  }
  const {u4} = chip
  const port = letter => chip.ports[letter] ? gpio['port' + letter + 'Config'].PORT : 0
  function wide(number, base, vector, letter, pin) {
    // Only OC3A is routed to a pin on U4, though all three channels can interrupt.
    const extraPins = u4 && number === 3 ? 0 : port(letter)
    return {...timer1Config, TIFR: 0x35 + number, TIMSK: 0x6e + number,
      TCCRA: base, TCCRB: base + 1, TCCRC: base + 2, TCNT: base + 4, ICR: base + 6,
      OCRA: base + 8, OCRB: base + 10, OCRC: base + 12, OCFC: 8, OCIEC: 8,
      captureInterrupt: vector * 2, compAInterrupt: (vector + 1) * 2,
      compBInterrupt: (vector + 2) * 2, compCInterrupt: (vector + 3) * 2,
      ovfInterrupt: (vector + 4) * 2,
      compPortA: port(letter), compPinA: pin,
      compPortB: extraPins, compPinB: pin + 1,
      compPortC: extraPins, compPinC: pin + 2,
      externalClockPort: number === 1 ? port('D') : 0, externalClockPin: 6}
  }
  const timers = [
    {...timer0Config, compAInterrupt: 42, compBInterrupt: 44, ovfInterrupt: 46,
      compPortA: port('B'), compPinA: 7, compPortB: port(u4 ? 'D' : 'G'), compPinB: u4 ? 0 : 5,
      externalClockPin: 7},
    wide(1, 0x80, 16, 'B', 5)
  ]
  if (u4) {
    // Timer2 is absent. High-speed Timer4 has a different register layout.
    timers[3] = wide(3, 0x90, 31, 'C', 6)
  } else {
    timers.push({...timer2Config, compAInterrupt: 26, compBInterrupt: 28, ovfInterrupt: 30,
      compPinA: 4, compPortB: port('H'), compPinB: 6},
      wide(3, 0x90, 31, 'E', 3), wide(4, 0xa0, 41, 'H', 3), wide(5, 0x120, 46, 'L', 3))
  }
  return timers
}

async function attachTimers(cpu, chip, gpio, addresses) {
  const supplier = await import('./engines/avr/timer.js')
  return timerConfigs(chip, gpio, supplier).map((config, i) => {
    addresses['tifr' + i] = config.TIFR
    addresses['timsk' + i] = config.TIMSK
    const timer = new supplier.AVRTimer(cpu, config)
    // The supplier's enable and flag hooks omit compare C. Handle all
    // supported channels together and preserve unrelated flags on writes.
    const sources = [timer.OVF, timer.OCFA, timer.OCFB]
    if (config.OCRC) sources.push(timer.OCFC)
    cpu.writeHooks[config.TIMSK] = value => {
      for (const source of sources) cpu.updateInterruptEnable(source, value)
    }
    cpu.writeHooks[config.TIFR] = (value, old, addr, mask) => {
      for (const source of sources) cpu.clearInterruptByFlag(source, value & mask)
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
  const chip = chips[id]
  const {flash, sram, start, ports} = chip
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
    const config = interruptPort(gpio, letter, chip)
    const {PIN, DDR, PORT} = config
    const port = new gpio.AVRIOPort(cpu, config)
    inputs[letter] = port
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
  const serial = await attachSerial(cpu, chip, addresses, emit)
  const timers = await attachTimers(cpu, chip, gpio, addresses)
  attachPinChanges(cpu, gpio, addresses)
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
