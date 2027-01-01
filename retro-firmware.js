// SPDX-License-Identifier: MPL-2.0
const defaultFiles = {
  c64: ['kernal.bin', 'chargen.bin', 'compact-c64.prg'],
  cpc6128: ['cpc-firmware.rom', 'compact-cpc-slot0.rom', 'compact-cpc-slot1.rom', 'compact-cpc-slot2.rom', 'cpc-ext.rom']
}

export const retroExamples = Object.freeze({
  arithmetic: 'PRINT 6*7',
  strings: 'PRINT "HELLO FROM CRISPEMU"',
  functions: 'PRINT ABS(-42)',
  squares: 'FOR I=1 TO 5:PRINT I*I:NEXT I',
  tiles: 'PRINT "TILES ACROSS":INPUT N:PRINT N*7',
  fibonacci: 'A=0:B=1:FOR I=1 TO 8:PRINT A:C=A+B:A=B:B=C:NEXT I'
})

async function fetchFirmware(url) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Could not read bundled firmware ' + url.pathname.split('/').at(-1))
  return new Uint8Array(await response.arrayBuffer())
}

export async function bundledRetroFirmware(machine, read = fetchFirmware) {
  if (!Object.hasOwn(defaultFiles, machine)) throw Error('Choose a supported firmware profile')
  const directory = machine === 'c64' ? 'c64' : 'cpc'
  const files = await Promise.all(defaultFiles[machine].map(name =>
    read(new URL('./firmware/' + directory + '/' + name, import.meta.url))))
  if (machine === 'cpc6128') {
    const [os, basic, slot1, slot2, slot7] = files
    return {os, basic, upper: [{slot: 1, bytes: slot1}, {slot: 2, bytes: slot2}, {slot: 7, bytes: slot7}]}
  }
  const [kernal, chars, prg] = files
  const os = Uint8Array.from(kernal)
  // Pascual's KERNAL boots its paired BASIC at $E08A. Use the documented
  // cold-start vector at $A000 for the bundled clean-room interpreter.
  if (os[0x1d04] !== 0x4c || os[0x1d05] !== 0x8a || os[0x1d06] !== 0xe0)
    throw Error('Bundled C64 KERNAL does not match the boot profile')
  os.set([0x6c, 0x00, 0xa0], 0x1d04)
  const basic = new Uint8Array(8192)
  // Cold and warm vectors point to the loader. Call the pinned Compact
  // PRG entry at $0814 and restart it if the program returns.
  basic.set([0x04, 0xa0, 0x04, 0xa0, 0x20, 0x14, 0x08, 0x4c, 0x04, 0xa0])
  return {os, basic, chars, prg}
}
