# AVR8js

These modules come from the local cw-board supplier package
`avr8js@0.21.1-bw.1` (MIT, see LICENSE), based on
[AVR8js](https://github.com/wokwi/avr8js) by Uri Shaked and contributors.
Copy `dist/esm/cpu/{cpu,instruction,interrupt}.js` and
`dist/esm/peripherals/{gpio,timer}.js` here. The only edits add explicit
`.js` extensions to the interrupt import in cpu.js and the GPIO import in
timer.js for native ES modules.

The lab models the shared AVR instruction core, chip-specific SRAM and flash
sizes, and GPIO register banks. Geometry, vector spacing and GPIO masks follow
avr-libc headers iom48, iom88, iom168, iomx8, iom328p, iom32u4, iom2560 and
iomxx0_1. PC counts words. Events report PORT value changes including timer
output overrides and pull-up requests. PIN reads reflect driven outputs or
external input levels. An input starts low and retains its latest level
(e.g. `PB0=1`) until replaced. Pull-up resistors are not simulated.

ATmega48, 88, 168 and 328P also use AVR8js timers 0, 1 and 2, pin-change
interrupts and INT0/INT1. The adapter adjusts interrupt vector spacing,
separates PCICR enables from PCMSK pin selection, and preserves unrelated
timer flags on write-one-to-clear. Timing follows AVR8js instruction
boundaries. Interrupt latency and simultaneous event ordering are approximate.
Timer input capture and asynchronous operation are outside the model.
ATmega32U4 and 2560 use GPIO without timers or interrupt sources.

No package wiring, fuses, EEPROM, USB or other peripherals are attached.
The common decoder does not enforce each model's opcode subset or trap every
unsupported instruction.
