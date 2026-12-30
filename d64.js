// SPDX-License-Identifier: MPL-2.0
// D64 images are sector dumps. See VICE manual §17.5.
export const D64_LIMIT = 206114
const tracksForSize = new Map([
  [174848, 35], [175531, 35], [196608, 40],
  [197376, 40], [205312, 42], [206114, 42]
])
const sectorsOnTrack = track => track <= 17 ? 21 : track <= 24 ? 19 : track <= 30 ? 18 : 17

function diskName(bytes) {
  let end = bytes.length
  while (end && bytes[end - 1] === 0xa0) end--
  return Array.from(bytes.subarray(0, end), value =>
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

  const title = diskName(sector(18, 0).subarray(0x90, 0xa0))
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
