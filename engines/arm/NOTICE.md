# ARM engines

* `cortex-m0-machine.js`, `stm32f0-board.js` and `chip-temperature.js` come from cw-board `480fa501c4a8438430a97411930e4108ddbc30c6`, under MPL-2.0 (see ../../LICENSE). The machine imports the vendored CortexM0Core directly to avoid constructing a temporary RP2040. The STM32 board credits register semantics to the Renode MIT models by Antmicro.
* `rp2040js/` contains the unmodified JavaScript dependency graph of `dist/esm/rp2040.js` from [rp2040js 1.3.3](https://github.com/wokwi/rp2040js), copyright 2021 Uri Shaked, MIT (see LICENSE-rp2040js).
