# AVR8js

These modules come from the local cw-board supplier package
`avr8js@0.21.1-bw.1` (MIT, see LICENSE), based on
[AVR8js](https://github.com/wokwi/avr8js) by Uri Shaked and contributors.
Copy `dist/esm/cpu/{cpu,instruction,interrupt}.js` and
`dist/esm/peripherals/{gpio,timer,usart}.js` here. The only edits add explicit
`.js` extensions to the interrupt import in cpu.js and the GPIO import in
timer.js for native ES modules.

The lab models the shared AVR instruction core, chip-specific SRAM and flash
sizes, and GPIO register banks. Geometry, vector spacing and GPIO masks follow
avr-libc headers iom48, iom88, iom168, iomx8, iom328p, iom16u4, iom32u4,
iom640, iom1280, iom1281, iom2560, iom2561 and iomxx0_1. PC counts words. Events report PORT value changes including timer
output overrides and pull-up requests. PIN reads reflect driven outputs or
external input levels. An input starts low and retains its latest level
(e.g. `PB0=1`) until replaced. Pull-up resistors are not simulated.

ATmega48, 88, 168 and 328P also use AVR8js timers 0, 1 and 2, pin-change
interrupts and INT0/INT1. The adapter adjusts interrupt vector spacing,
separates PCICR enables from PCMSK pin selection, and preserves unrelated
timer flags on write-one-to-clear. Timing follows AVR8js instruction
boundaries. Interrupt latency and simultaneous event ordering are approximate.
Timer input capture and asynchronous operation are outside the model.
16U4 and 32U4 expose timers 0, 1 and 3, INT0–3 and INT6. High-speed
Timer4 is absent. 640, 1280, 1281, 2560 and 2561 expose timers 0–5
and INT0–7. The U4 and large Mega parts support PORTB pin-change interrupts.
The large Mega parts also support PE0. On 640, 1280 and 2560 this extends
to PJ0–6 and PK0–7. See Microchip DS40002211A, sections 14 and 15.
All profiles service due clock events before choosing an interrupt vector,
allow one instruction after SEI and RETI, and account for four interrupt
entry cycles (five for three-byte return addresses).

## Serial input and output

Use `RX=65` to queue a decimal byte on the first USART or `RX1=65` for
a specific channel. Each host queue holds 256 waiting bytes and pauses
until RXEN is set and firmware has read any previous byte. Reading the
register snapshot leaves RXC and the data register untouched.

| ATmega | USARTs |
| --- | --- |
| 48, 88, 168, 328P | 0 |
| 16U4, 32U4 | 1 |
| 640, 1280, 2560 | 0, 1, 2, 3 |
| 1281, 2561 | 0, 1 |

A USART event such as `USART0` records a write accepted with TXEN and
UDRE set. AVR8js schedules receive and transmit completion in CPU cycles
using UBRR, U2X and frame format. The nominal 16 MHz clock only affects
the supplier's baud rate conversion. The adapter preserves read-only
status bits, implements TXC write-one-to-clear, and keeps UDRE pending
until serviced. This is asynchronous byte I/O with one outstanding TX
frame per channel. Physical pin routing, double buffering, framing errors,
overrun, synchronous clocking and ninth-bit payloads are outside the model.

No package wiring, fuses, EEPROM, USB or other peripherals are attached.
The common decoder does not enforce each model's opcode subset or trap every
unsupported instruction.
