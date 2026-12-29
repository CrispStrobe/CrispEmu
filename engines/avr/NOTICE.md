# AVR8js

These modules come from the local cw-board supplier package
`avr8js@0.21.1-bw.1` (MIT, see LICENSE), based on
[AVR8js](https://github.com/wokwi/avr8js) by Uri Shaked and contributors.
Copy `dist/esm/cpu/{cpu,instruction,interrupt}.js` and
`dist/esm/peripherals/gpio.js` here. The sole edit adds the explicit
`.js` extension to the interrupt import in cpu.js for native ES modules.

The lab models the shared AVR instruction core, chip-specific SRAM and flash
sizes, and GPIO register banks. Geometry and GPIO masks follow avr-libc
headers iom48, iom88, iom168, iomx8, iom328p, iom32u4, iom2560 and iomxx0_1.
PC counts words. Events report PORT latch changes, including pull-up requests
on inputs. PIN reads reflect driven outputs with undriven inputs low.
No package wiring, alternate pin functions, fuses, interrupts, timers, EEPROM,
USB or other peripherals are attached. The common decoder does not enforce
each model's opcode subset or trap every unsupported instruction.
