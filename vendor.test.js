// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {profiles} from './lab.js'
import {exportBench} from './vendor.js'

const pc = process.env.CW_PORTABLE_PC_PACKAGE || join(import.meta.dirname, 'pc-emulator')
const run = (cwd, ...args) => execFileSync(process.execPath, args, {cwd, encoding: 'utf8', timeout: 30000})

test('relocated CPU bench and ROM CLI run offline without node_modules', async t => {
  const root = await mkdtemp(join(tmpdir(), 'bench-'))
  t.after(() => rm(root, {recursive: true, force: true}))
  const target = join(root, 'export')
  const moved = join(root, 'new location')
  await exportBench(target)
  await rename(target, moved)
  assert.match(run(moved, 'smoke.js'), /Passed countdown/)
  const html = await readFile(join(moved, 'index.html'), 'utf8')
  assert.match(html, /cpu-cores\/demo\/index.html/)
  assert.doesNotMatch(html, /node_modules|pc-emulator|lab\.html/)
  await writeFile(join(root, 'demo.bin'), Uint8Array.of(0xa9, 42, 0x85, 16, 0xdb))
  const result = JSON.parse(run(moved, 'cpu-cores/cpu-run.js', '--cpu', 'w65c02',
    '--steps', '4', '--peek', '16', '../demo.bin'))
  assert.equal(result.memory[0].value, 42)
  assert.equal(result.steps, 3)
  const trace = JSON.parse(run(moved, 'trace-cli.js', '--watch', '0010', '../demo.bin'))
  assert.equal(trace.reason, 'write')
  assert.equal(trace.trace.at(-1).writes[0].value, 42)
  const previous = JSON.parse(run(moved, 'trace-cli.js', '--memory', '4000', '--at', '2'))
  assert.equal(previous.memory.bytes[0], 8)
  assert.equal(previous.steps, 26)
  assert.equal(previous.memory.step, 2)
  assert.equal(previous.selected.step, previous.memory.step)
  assert.equal(previous.selected.registers.x, 8)
  assert.equal(previous.registers.x, 0)
  const first = JSON.parse(run(moved, 'trace-cli.js', '--cpu', 'Z80', '--at', '1'))
  assert.equal(first.selected.registers.af >> 8, 8)
  assert.equal(first.selected.cycles, 7)
  assert.equal(first.memory, undefined)
  assert.doesNotMatch(await readFile(join(moved, 'trace.html'), 'utf8'), /node_modules/)
  await assert.rejects(exportBench(moved), {code: 'EEXIST'})
  assert.equal(await readFile(join(moved, 'index.html'), 'utf8'), html)
  const cpu = join(moved, 'cpu-cores')
  await writeFile(join(cpu, 'src/z80.js'), 'damaged')
  await assert.rejects(exportBench(target, {cpu}), /Modified package file cpu-cores\/src\/z80.js/)
  await assert.rejects(readFile(join(target, 'index.html')), {code: 'ENOENT'})
  await writeFile(join(cpu, 'SHA256SUMS'), 'untrusted')
  await assert.rejects(exportBench(target, {cpu}), /Unexpected package inventory/)
})

test('complete export carries every inventoried file and boots the 386 CLI', async t => {
  const root = await mkdtemp(join(tmpdir(), 'bench-'))
  t.after(() => rm(root, {recursive: true, force: true}))
  const target = join(root, 'all')
  await exportBench(target, {pc})
  const sums = await readFile(join(target, 'SHA256SUMS'), 'utf8')
  for (const line of sums.trimEnd().split('\n')) {
    const [expected, path] = line.split('  ')
    const data = await readFile(join(target, path))
    assert.equal(createHash('sha256').update(data).digest('hex'), expected, path)
  }
  assert.match(await readFile(join(target, 'index.html'), 'utf8'), /href="\.\/pc.html"/)
  assert.match(sums, /crispnes\/web\/player.html/)
  assert.match(sums, /crispnes\/dist\/microbit_v2\/CrispNES_MicrobitV2_EF08282.hex/)
  assert.match(sums, /crispc64\/dist\/microbit_v2\/CrispC64_MicrobitV2_EF08282.hex/)
  assert.match(sums, /crispnes\/dist\/pybadge\/CrispNES_PyBadge.uf2/)
  assert.match(sums, /crispc64\/dist\/pybadge\/CrispC64_PyBadge.uf2/)
  assert.match(sums, /crispnes\/tests\/demo_rom\/crispnes_demo.nes/)
  assert.match(sums, /firmware\/c64\/compact-c64.prg/)
  assert.match(sums, /firmware\/cpc\/compact-cpc-slot2.rom/)
  assert.match(sums, /firmware\/pc\/pdos86\/flop360\.img/)
  assert.match(sums, /firmware\/pc\/pdos86\/at-bios\.rom/)
  assert.doesNotMatch(sums, /firmware\/c64\/basic.bin|firmware\/cpc\/crispbasic-cpc.rom/)
  for (const [machine, width] of [['cpc6128', 768], ['c64', 392]]) {
    const boot = JSON.parse(run(target, 'crispemu.js', 'retro', '--machine', machine))
    assert.equal(boot.width, width)
    assert.equal(boot.frames, 150)
  }
  const pcWorkspace = await readFile(join(target, 'pc.html'), 'utf8')
  assert.match(pcWorkspace, /pc-examples\.js/)
  const controlIds = html => [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
  const workspaceIds = new Set(controlIds(pcWorkspace))
  assert.equal(workspaceIds.size, controlIds(pcWorkspace).length)
  const upstreamPlayer = await readFile(join(target, 'pc-emulator/player/index.html'), 'utf8')
  for (const id of controlIds(upstreamPlayer)) assert.ok(workspaceIds.has(id), id)
  assert.match(await readFile(join(target, 'LAB.md'), 'utf8'), /Run to A>/)
  const paused = JSON.parse(run(target, 'crispemu.js', 'lab', '--cpu', 'i8085',
    '--break', '2', '--memory', '0', '--history'))
  assert.equal(paused.reason, 'breakpoint')
  assert.equal(paused.memory.bytes[1], 42)
  assert.deepEqual(paused.history, [0])
  for (const id of Object.keys(profiles)) {
    const result = JSON.parse(run(target, 'crispemu.js', 'lab', '--cpu', id, '--steps', '8'))
    assert.equal(result.id, id)
    assert.ok(result.events.some(e => e.value === (['tms1600', 'microtronic'].includes(id) ? 10 : 42)), id)
  }
  await writeFile(join(root, 'cards.txt'), '004\n504\n900')
  const cards = JSON.parse(run(target, 'crispemu.js', 'lab', '--cpu', 'cardiac',
    '--listing', '../cards.txt', '--input=-29'))
  assert.equal(cards.events[0].value, -29)
  assert.equal(cards.reason, 'halted')
  const keys = JSON.parse(run(target, 'crispemu.js', 'lab', '--cpu', 'microtronic',
    '--hex', '0F F0 0F E0 0F 00', '--input', 'D'))
  assert.equal(keys.events[0].value, 13)
  assert.equal(run(target, 'crispemu.js', 'pc', '--bios', 'firmware/pc/register-math.rom',
    '--guest-ms', '8'), '386 register math: 12345678h * 3\r\n369D0368\r\n')
  for (const [file, ...key] of [['cga.ppm'], ['cga-key.ppm', '--key', '6:30']])
    run(target, 'crispemu.js', 'pc', '--bios', 'firmware/pc/cga-bars.rom',
      '--guest-ms', '12', '--screen', file, ...key)
  const palette = async file => {
    const ppm = await readFile(join(target, file))
    const header = 'P6\n720 400\n255\n'
    assert.equal(ppm.subarray(0, header.length).toString(), header)
    return Array.from({length: 16}, (_, band) => {
      const offset = header.length + (80 * 720 + 20 + band * 45) * 3
      return ppm.subarray(offset, offset + 3).toString('hex')
    })
  }
  const colors = await palette('cga.ppm')
  assert.equal(new Set(colors).size, 16)
  assert.deepEqual(await palette('cga-key.ppm'), [...colors.slice(1), colors[0]])
  assert.equal(run(target, 'pc-emulator/scripts/pc-run.mjs', '--demo', '--guest-ms', '8',
    '--serial-in', '4:88'), '386 demo ready\r\nX')
})
