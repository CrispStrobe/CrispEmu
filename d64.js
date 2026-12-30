// SPDX-License-Identifier: MPL-2.0
// D64 images are sector dumps. See VICE manual §17.5.
export const D64_LIMIT = 206114
const tracksForSize = new Map([
  [174848, 35], [175531, 35], [196608, 40],
  [197376, 40], [205312, 42], [206114, 42]
])
const sectorsOnTrack = track => track <= 17 ? 21 : track <= 24 ? 19 : track <= 30 ? 18 : 17

function stripPadding(bytes) {
  let end = bytes.length
  while (end && bytes[end - 1] === 0xa0) end--
  return bytes.subarray(0, end)
}

function diskName(bytes) {
  return Array.from(stripPadding(bytes), value =>
    value >= 32 && value <= 126 ? String.fromCharCode(value) :
      '[' + value.toString(16).toUpperCase().padStart(2, '0') + ']'
  ).join('')
}

export function openD64(input) {
  const tracks = input instanceof Uint8Array && tracksForSize.get(input.length)
  if (!tracks) throw Error('Choose a 35-, 40- or 42-track D64 image')
  const bytes = Uint8Array.from(input)
  const offsets = [0, 0]
  for (let track = 1; track <= tracks; track++) offsets.push(offsets[track] + sectorsOnTrack(track))
  const sectorBytes = offsets[tracks + 1] * 256
  function sector(track, index) {
    if (track < 1 || track > tracks || index >= sectorsOnTrack(track))
      throw Error('Invalid D64 sector ' + track + '/' + index)
    const block = offsets[track] + index
    if (bytes.length > sectorBytes && bytes[sectorBytes + block] !== 1)
      throw Error('D64 error map marks sector ' + track + '/' + index + ' unreadable')
    return bytes.subarray(block * 256, (block + 1) * 256)
  }

  const titleBytes = stripPadding(sector(18, 0).subarray(0x90, 0xa0))
  const title = diskName(titleBytes)
  const directory = new Set([0])
  const programs = []
  let track = 18, index = 1
  while (track) {
    if (track !== 18 || directory.has(index)) throw Error('Invalid D64 directory chain')
    const data = sector(track, index)
    directory.add(index)
    for (let offset = 0; offset < 256; offset += 32) {
      // Only closed PRGs are complete programs available to the loader.
      if ((data[offset + 2] & 0x8f) !== 0x82) continue
      programs.push({
        number: programs.length + 1,
        name: diskName(data.subarray(offset + 5, offset + 21)),
        nameBytes: stripPadding(data.subarray(offset + 5, offset + 21)),
        blocks: data[offset + 30] | data[offset + 31] << 8,
        track: data[offset + 3],
        index: data[offset + 4]
      })
    }
    track = data[0]
    index = data[1]
  }

  return {
    title,
    tracks,
    entries: programs.map(({number, name, blocks}) => ({number, name, blocks})),
    findPrg(pattern) {
      if (!(pattern instanceof Uint8Array) || !pattern.length) return undefined
      return programs.find(({nameBytes}) => {
        for (let i = 0; i < pattern.length; i++) {
          const key = pattern[i]
          if (key === 42) return true
          if (i >= nameBytes.length || (key !== 63 && key !== nameBytes[i])) return false
        }
        return pattern.length === nameBytes.length
      })?.number
    },
    directoryPrg(address) {
      if (!Number.isInteger(address) || address < 0 || address >= 65536) throw Error('Invalid directory load address')
      const program = [address & 255, address >> 8]
      const text = new TextEncoder()
      function line(number, label) {
        const data = text.encode(label)
        const next = address + program.length - 2 + data.length + 5
        if (next + 2 > 65536) throw Error('Directory exceeds C64 memory')
        program.push(next & 255, next >> 8, number & 255, number >> 8, ...data, 0)
      }
      line(0, '"' + title.replaceAll('"', '?') + '"')
      for (const {name, blocks} of programs) line(blocks, ' "' + name.replaceAll('"', '?') + '" PRG')
      program.push(0, 0)
      return Uint8Array.from(program)
    },
    readPrg(number) {
      if (!Number.isInteger(number) || number < 1 || number > programs.length)
        throw Error('Choose a PRG entry from this disk')
      const file = programs[number - 1]
      const chunks = []
      const visited = new Set()
      let {track, index} = file
      let length = 0
      while (track) {
        const key = track * 256 + index
        if (visited.has(key) || (track === 18 && directory.has(index)))
          throw Error('Invalid D64 file chain')
        visited.add(key)
        const data = sector(track, index)
        track = data[0]
        index = data[1]
        if (!track && !index) throw Error('Invalid D64 final sector length')
        const chunk = track ? data.subarray(2) : data.subarray(2, index + 1)
        chunks.push(chunk)
        length += chunk.length
      }
      if (length < 3) throw Error('D64 PRG has no load address or payload')
      const prg = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) {
        prg.set(chunk, offset)
        offset += chunk.length
      }
      return prg
    }
  }
}

// Writable media starts from a standard 35-track disk created by the player.
// Existing images can contain alternate BAM formats or metadata we do not edit.
export function createD64(title = 'CRISPEMU') {
  if (typeof title !== 'string' || !/^[ -~]{1,16}$/.test(title))
    throw Error('Use 1–16 printable ASCII characters for the disk title')
  const offsets = [0, 0]
  for (let track = 1; track <= 35; track++)
    offsets.push(offsets[track] + sectorsOnTrack(track) * 256)
  const bam = offsets[18]
  let image = new Uint8Array(offsets[36])
  image.set([18, 1, 0x41, 0], bam)
  image.fill(0xa0, bam + 0x90, bam + 0xab)
  image.set(new TextEncoder().encode(title.toUpperCase()), bam + 0x90)
  image.set([0x30, 0x31, 0xa0, 0x32, 0x41], bam + 0xa2)
  image.set([0, 0xff], bam + 256)
  function bitmap(track, sector) {
    return bam + track * 4 + 1 + (sector >> 3)
  }
  function allocate(bytes, track, sector) {
    bytes[bam + track * 4]--
    bytes[bitmap(track, sector)] &= ~(1 << (sector & 7))
  }
  function free(bytes, track, sector) {
    return bytes[bitmap(track, sector)] & (1 << (sector & 7))
  }
  for (let track = 1; track <= 35; track++) {
    image[bam + track * 4] = sectorsOnTrack(track)
    for (let sector = 0; sector < sectorsOnTrack(track); sector++)
      image[bitmap(track, sector)] |= 1 << (sector & 7)
  }
  allocate(image, 18, 0)
  allocate(image, 18, 1)

  return {
    snapshot() { return image.slice() },
    savePrg(name, program) {
      if (!(name instanceof Uint8Array) || name.length < 1 || name.length > 16 ||
          name.some(byte => byte < 0x20 || (byte >= 0x7f && byte <= 0xa0) || ',:*?"$@'.includes(String.fromCharCode(byte))))
        throw Error('Use a filename of 1–16 characters without wildcards or DOS syntax')
      if (!(program instanceof Uint8Array) || program.length < 3 || program.length > 65537)
        throw Error('Invalid PRG length')
      const address = program[0] | program[1] << 8
      if (address + program.length - 2 > 65536) throw Error('PRG exceeds C64 memory')
      const next = image.slice()
      let slot = 0, directorySector = 1
      while (true) {
        const base = bam + directorySector * 256
        for (let off = base; off < base + 256; off += 32) {
          if (next[off + 2] === 0) {
            if (!slot) slot = off
          } else {
            const stored = stripPadding(next.subarray(off + 5, off + 21))
            if (stored.length === name.length && stored.every((byte, i) => byte === name[i]))
              throw Error('File already exists')
          }
        }
        if (!next[base]) {
          if (slot) break
          const extra = directorySector + 1
          if (extra >= sectorsOnTrack(18)) throw Error('D64 directory is full')
          next.set([18, extra], base)
          allocate(next, 18, extra)
          slot = bam + extra * 256
          next.set([0, 0xff], slot)
          break
        }
        directorySector = next[base + 1]
      }
      const blocks = []
      const needed = Math.ceil(program.length / 254)
      for (let track = 1; track <= 35 && blocks.length < needed; track++) {
        if (track === 18) continue
        for (let sector = 0; sector < sectorsOnTrack(track) && blocks.length < needed; sector++) {
          if (!free(next, track, sector)) continue
          allocate(next, track, sector)
          blocks.push([track, sector])
        }
      }
      if (blocks.length !== needed) throw Error('D64 disk is full')
      for (let i = 0; i < blocks.length; i++) {
        const [track, sector] = blocks[i]
        const base = offsets[track] + sector * 256
        const part = program.subarray(i * 254, (i + 1) * 254)
        next.set(blocks[i + 1] ?? [0, part.length + 1], base)
        next.set(part, base + 2)
      }
      next.set([0x82, ...blocks[0]], slot + 2)
      next.fill(0xa0, slot + 5, slot + 21)
      next.set(name, slot + 5)
      next.set([needed & 255, needed >> 8], slot + 30)
      image = next
    }
  }
}
