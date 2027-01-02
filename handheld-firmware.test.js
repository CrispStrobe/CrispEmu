// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {parseIntelHex} from './intel-hex.js'
import {serve} from './crispemu.js'

const packages = ['CrispNES', 'CrispC64']
const slotStart = 0x28000

for (const name of packages) {
  const relative = './' + name.toLowerCase() + '/dist/'
  const asset = path => readFile(new URL(relative + path, import.meta.url))

  test(name + ' nRF52833 Intel HEX carries the pinned binary below the cartridge slot', async () => {
    const stem = 'microbit_v2/' + name + '_MicrobitV2_EF08282'
    const records = (await asset(stem + '.hex')).toString('ascii').trim().split(/\r?\n/)
    const binary = await asset(stem + '.bin')
    assert.ok(binary.length < slotStart)
    assert.equal(binary.readUInt32LE(0), 0x20020000)
    const reset = binary.readUInt32LE(4)
    assert.ok((reset & 1) && (reset >>> 1) * 2 < binary.length)
    const startRecord = records.find(line => line.slice(7, 9) === '03')
    if (startRecord) {
      const row = Buffer.from(startRecord.slice(1), 'hex')
      assert.equal(row.length, 9)
      assert.equal(row.reduce((total, byte) => total + byte) & 255, 0)
      assert.equal(row.readUInt16BE(4) * 16 + row.readUInt16BE(6), reset)
    }
    const dataRecords = records.filter(line => line !== startRecord)
    const image = parseIntelHex(dataRecords.join('\n'), slotStart)
    assert.deepEqual(Buffer.from(image), binary)
  })

  test(name + ' UF2 targets SAMD51 application flash', async () => {
    const image = await asset('pybadge/' + name + '_PyBadge.uf2')
    assert.equal(image.length % 512, 0)
    assert.ok(image.length)
    const count = image.length / 512
    let previousEnd = 0x4000
    for (let i = 0; i < count; i++) {
      const offset = i * 512
      const word = at => image.readUInt32LE(offset + at)
      assert.equal(word(0), 0x0a324655)
      assert.equal(word(4), 0x9e5d5157)
      assert.equal(word(8), 0x2000)
      assert.equal(word(20), i)
      assert.equal(word(24), count)
      assert.equal(word(28), 0x55114460)
      assert.equal(word(508), 0x0ab16f30)
      assert.ok(word(16) > 0 && word(16) <= 476)
      assert.ok(word(12) >= previousEnd)
      previousEnd = word(12) + word(16)
      assert.ok(previousEnd <= 0x80000)
    }
  })
}

test('the loopback machine library downloads all four exact firmware files', async t => {
  const server = await serve(0)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/'
  const library = await (await fetch(base)).text()
  for (const name of packages) {
    for (const filename of ['microbit_v2/' + name + '_MicrobitV2_EF08282.hex', 'pybadge/' + name + '_PyBadge.uf2']) {
      const path = name.toLowerCase() + '/dist/' + filename
      assert.ok(library.includes('download href="./' + path + '"'))
      const firmware = await fetch(base + path)
      assert.equal(firmware.status, 200)
      assert.deepEqual(Buffer.from(await firmware.arrayBuffer()), await readFile(new URL(path, import.meta.url)))
    }
  }
})
