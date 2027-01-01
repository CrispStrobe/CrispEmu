// SPDX-License-Identifier: MPL-2.0
import {open, readFile, writeFile} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {createHash} from 'node:crypto'
import {bundledRetroFirmware} from './retro-firmware.js'
import {openD64, D64_LIMIT} from './d64.js'
import {createRetro, typingFramesPerKey, CPC_DISK_LIMIT, PRG_LIMIT} from './retro.js'

const {values} = parseArgs({options: {
  machine: {type: 'string'}, os: {type: 'string'}, basic: {type: 'string'},
  chars: {type: 'string'}, amsdos: {type: 'string'}, upper: {type: 'string', multiple: true},
  disk: {type: 'string'}, 'save-disk': {type: 'string'}, prg: {type: 'string'}, type: {type: 'string'},
  d64: {type: 'string'}, drive8: {type: 'string'}, 'new-d64': {type: 'string'}, 'copy-d64': {type: 'string'}, 'save-d64': {type: 'string'}, entry: {type: 'string'}, 'list-d64': {type: 'boolean'},
  'extract-prg': {type: 'string'}, frames: {type: 'string', default: '150'}, peek: {type: 'string', multiple: true},
  help: {type: 'boolean'}
}})
async function media(path, max) {
  if (path === undefined) return
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || !stat.size || stat.size > max) throw Error('Media must be a regular file of up to ' + max + ' bytes')
    const bytes = new Uint8Array(stat.size)
    for (let offset = 0; offset < bytes.length;) {
      const {bytesRead} = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw Error('Incomplete media read')
      offset += bytesRead
    }
    return bytes
  } finally { await file.close() }
}
function selectPrg(disk, entry) {
  if (entry === undefined && disk.entries.length === 1) return disk.readPrg(1)
  if (typeof entry !== 'string' || !/^[1-9]\d*$/.test(entry)) throw Error('Choose a PRG with --entry NUMBER')
  return disk.readPrg(Number(entry))
}
if (values.help) {
  console.log(`crispemu retro --machine cpc6128|c64
Uses bundled firmware by default. Local ROMs: --os FILE --basic FILE
CPC: [--amsdos FILE] [--upper SLOT:FILE]... [--disk IMAGE.DSK] [--save-disk COPY.DSK]
C64 local firmware: --chars FILE  (--os is the KERNAL)
C64 programs: [--prg PROGRAM.PRG | --d64 IMAGE.D64 --entry NUMBER]
     [--drive8 IMAGE.D64] mounts a read-only disk for LOAD and VERIFY
     [--new-d64 TITLE --save-d64 OUTPUT.D64] creates a writable disk for SAVE
     [--copy-d64 INPUT.D64 --save-d64 OUTPUT.D64] mounts a writable copy
List: --d64 IMAGE.D64 --list-d64
Extract: --d64 IMAGE.D64 --entry NUMBER --extract-prg OUTPUT.PRG
Both: [--frames 0–600] [--type TEXT] [--peek HEX]...`)
} else if (values['list-d64'] || values['extract-prg'] !== undefined) {
  if (!values.d64 || (values['list-d64'] && (values['extract-prg'] !== undefined || values.entry !== undefined)))
    throw Error('Choose --d64 with either --list-d64 or --extract-prg')
  const disk = openD64(await media(values.d64, D64_LIMIT))
  if (values['list-d64']) {
    console.log(JSON.stringify({title: disk.title, tracks: disk.tracks, entries: disk.entries}))
  } else {
    await writeFile(values['extract-prg'], selectPrg(disk, values.entry), {flag: 'wx'})
    console.log(JSON.stringify({savedPrg: values['extract-prg']}))
  }
} else {
  if (values.d64 !== undefined && (values.machine !== 'c64' || values.prg !== undefined))
    throw Error('Use --d64 on a C64 without --prg')
  const writesD64 = values['new-d64'] !== undefined || values['copy-d64'] !== undefined
  if ((values.drive8 !== undefined || writesD64) && values.machine !== 'c64')
    throw Error('Drive 8 requires a C64')
  if (writesD64 !== (values['save-d64'] !== undefined))
    throw Error('Use --save-d64 with either --new-d64 or --copy-d64')
  if (values.entry !== undefined && values.d64 === undefined) throw Error('--entry requires --d64')
  if (values['save-disk'] !== undefined && (values.machine !== 'cpc6128' || !values.disk))
    throw Error('--save-disk requires a CPC and --disk')
  const count = Number(values.frames)
  if (!/^\d+$/.test(values.frames) || count > 600) throw Error('Choose 0–600 frames')
  const addresses = values.peek || []
  if (addresses.length > 32 || addresses.some(addr => !/^[0-9a-f]{1,4}$/i.test(addr)))
    throw Error('Choose up to 32 hexadecimal addresses')
  if ((values.upper?.length || 0) > 15) throw Error('Choose at most 15 upper ROMs')
  const upper = []
  for (const entry of values.upper || []) {
    const match = /^(\d+):(.+)$/.exec(entry)
    if (!match) throw Error('Use SLOT:FILE for an upper ROM')
    upper.push({slot: Number(match[1]), bytes: await media(match[2], 16384)})
  }
  const prg = values.d64 ? selectPrg(openD64(await media(values.d64, D64_LIMIT)), values.entry) :
    await media(values.prg, PRG_LIMIT)
  const local = [values.os, values.basic, values.chars, values.amsdos, values.upper].some(value => value !== undefined)
  const firmware = local ? {
    os: await media(values.os, 16384), basic: await media(values.basic, 16384),
    chars: await media(values.chars, 4096), amsdos: await media(values.amsdos, 16384),
    upper, prg
  } : await bundledRetroFirmware(values.machine, readFile)
  const guest = await createRetro(values.machine, {
    ...firmware, disk: await media(values.disk, CPC_DISK_LIMIT), drive8: await media(values.drive8, D64_LIMIT),
    newDrive8: values['new-d64'], copyDrive8: await media(values['copy-d64'], D64_LIMIT)
  })
  try {
    if (!local && values.machine === 'c64') guest.loadProgram()
    guest.run(count)
    if (local || prg) guest.loadProgram(prg)
    if (values.type) {
      guest.type(values.type)
      for (let remaining = values.type.length * typingFramesPerKey(values.machine) + 30; remaining > 0; remaining -= 600) {
        guest.run(Math.min(remaining, 600))
      }
    }
    const savedDisk = values['save-disk']
    if (savedDisk !== undefined) await writeFile(savedDisk, guest.saveDisk(), {flag: 'wx'})
    const savedD64 = values['save-d64']
    if (savedD64 !== undefined) await writeFile(savedD64, guest.exportDrive8(), {flag: 'wx'})
    const {width, height, rgba} = guest.video()
    const bytes = addresses.map(addr => [addr, guest.peek(parseInt(addr, 16))])
    console.log(JSON.stringify({...guest.run(0), width, height, memory: Object.fromEntries(bytes), savedDisk, savedD64,
      videoSha256: createHash('sha256').update(rgba).digest('hex')}))
  } finally { guest.close() }
}
