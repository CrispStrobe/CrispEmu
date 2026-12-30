// SPDX-License-Identifier: MPL-2.0
import {open, writeFile} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {createHash} from 'node:crypto'
import {createRetro, CPC_DISK_LIMIT, PRG_LIMIT} from './retro.js'

const {values} = parseArgs({options: {
  machine: {type: 'string'}, os: {type: 'string'}, basic: {type: 'string'},
  chars: {type: 'string'}, amsdos: {type: 'string'}, upper: {type: 'string', multiple: true},
  disk: {type: 'string'}, 'save-disk': {type: 'string'}, prg: {type: 'string'}, type: {type: 'string'},
  frames: {type: 'string', default: '150'}, peek: {type: 'string', multiple: true},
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
if (values.help) {
  console.log(`crispemu retro --machine cpc6128|c64 --os FILE --basic FILE
CPC: [--amsdos FILE] [--upper SLOT:FILE]... [--disk IMAGE.DSK] [--save-disk COPY.DSK]
C64: --chars FILE [--prg PROGRAM.PRG]  (--os is the KERNAL)
Both: [--frames 0–600] [--type TEXT] [--peek HEX]...`)
} else {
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
  const guest = await createRetro(values.machine, {
    os: await media(values.os, 16384), basic: await media(values.basic, 16384),
    chars: await media(values.chars, 4096), amsdos: await media(values.amsdos, 16384),
    upper, disk: await media(values.disk, CPC_DISK_LIMIT), prg: await media(values.prg, PRG_LIMIT)
  })
  try {
    guest.run(count)
    guest.loadProgram()
    if (values.type) {
      guest.type(values.type)
      for (let remaining = values.type.length * 3 + 30; remaining > 0; remaining -= 600) {
        guest.run(Math.min(remaining, 600))
      }
    }
    const savedDisk = values['save-disk']
    if (savedDisk !== undefined) await writeFile(savedDisk, guest.saveDisk(), {flag: 'wx'})
    const {width, height, rgba} = guest.video()
    const bytes = addresses.map(addr => [addr, guest.peek(parseInt(addr, 16))])
    console.log(JSON.stringify({...guest.run(0), width, height, memory: Object.fromEntries(bytes), savedDisk,
      videoSha256: createHash('sha256').update(rgba).digest('hex')}))
  } finally { guest.close() }
}
