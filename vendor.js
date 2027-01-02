// SPDX-License-Identifier: MPL-2.0
import {createHash} from 'node:crypto'
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
// CPU and base PC packages pinned to cw-board 803521f57f8afc0df9914810d8ebcf356425d839.
// The local PC player hook is recorded in pc-emulator/NOTICE.md.
// Additional engines are documented in engines/NOTICE.md.
// Nothing inside an input directory decides which inventory is trusted.
const pins = {
  'crispc64': '034a1645704f99b46ad773fa72820c19cc0cbf7d8036aea064a4706566247bb6',
  'crispnes': '53563e1a2f1093009135adc534dd079031f4fd95bb0ee7e71c50cc2dee3c9b0d',
  'firmware': '89f809d2c6bb6b4dfca98560e715d3263878f22f8ddff35cd32b8be41d87e570',
  'engines': 'f3c5b136402f7ec4e0dcc0f446da9aad77b731f3987ccd3d1d8c579497fbb844',
  'cpu-cores': '955b3168603a98a7ea46470ab52fc1d50c9ab829c856afaa419dfc0ad8708f1c',
  'pc-emulator': '82c6dd09808b8d2047bfde4649de04ebdc6d0eca65e90e25981388ea5dc89133'
}
const digest = data => createHash('sha256').update(data).digest('hex')

async function collect(files, name, directory) {
  const sums = await readFile(join(directory, 'SHA256SUMS'))
  if (digest(sums) !== pins[name]) throw Error('Unexpected package inventory for ' + name)
  files.set(name + '/SHA256SUMS', sums)
  for (const line of sums.toString().trimEnd().split('\n')) {
    const [expected, path] = line.split('  ')
    const data = await readFile(join(directory, path))
    if (digest(data) !== expected) throw Error('Modified package file ' + name + '/' + path)
    files.set(name + '/' + path, data)
  }
}

export async function exportBench(target, {cpu = join(root, 'cpu-cores'), pc} = {}) {
  const files = new Map()
  await collect(files, 'cpu-cores', cpu)
  if (pc) {
    await collect(files, 'pc-emulator', pc)
    await collect(files, 'engines', join(root, 'engines'))
    await collect(files, 'firmware', join(root, 'firmware'))
    await collect(files, 'crispnes', join(root, 'crispnes'))
    await collect(files, 'crispc64', join(root, 'crispc64'))
    files.set('MACHINES.md', await readFile(join(root, 'MACHINES.md')))
    const guide = await readFile(join(root, 'README.md'), 'utf8')
    files.set('LAB.md', guide.slice(guide.indexOf('## Processor lab'), guide.indexOf('## Countdown')))
    for (const file of ['pc.html', 'pc-examples.js', 'session-layout.js', 'lab.html', 'lab.js', 'retro.html', 'retro.js', 'retro-view.js', 'retro-firmware.js', 'd64.js', 'retro-audio.js', 'retro-cli.js', 'lab-cli.js', 'v7-cli.js', 'lab-worker.js', 'lab-view.js', 'trainers.js', 'boards.js', 'esp32.js', 'computers.js', 'pdp11.js', 'intel-hex.js', 'debugger.js', 'avr.js', 'arm.js', 'emu8052.js', 'm68k.js', 'esp8266.js'])
      files.set(file, await readFile(join(root, file)))
  }
  for (const file of ['LICENSE', 'cli.js', 'smoke.js', 'view.js', 'countdown.js', 'index.html', 'app.css', 'countdown.html', 'trace.html', 'trace.js', 'trace-view.js', 'trace-cli.js', 'crispemu.js']) {
    let source = await readFile(join(root, file), 'utf8')
    if (!pc && file === 'index.html') source = source
      .replace(/<!-- complete:([a-z]+) -->[\s\S]*?<!-- \/complete:\1 -->/g, '')
      .replace(/Open a machine to boot firmware, mount a disk, or run a built-in demo\./,
        'Open a processor tool to run a binary or inspect a program.')
    files.set(file, source)
  }
  files.set('package.json', JSON.stringify({type: 'module', private: true, license: 'MPL-2.0',
    version: JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version}) + '\n')
  files.set('README.md', `# CrispEmu

Run \`node smoke.js\` and \`node cli.js 8\` here with Node 22 or newer.
Open Instruction trace or run \`node trace-cli.js --help\` for binary programs.
Select a trace step to inspect earlier RAM or try node trace-cli.js --memory 4000 --at 2.
Start node crispemu.js gui in this folder and
open http://127.0.0.1:8000/ for the browser controls. Stop with Ctrl+C.

Run \`node cpu-cores/cpu-run.js --help\` for the ROM CLI.
${pc ? 'See LAB.md for debugger and computer examples and MACHINES.md for limits. Run node crispemu.js lab --help for all processor IDs.\nRun \`node pc-emulator/scripts/pc-run.mjs --help\` for the 386 CLI. See firmware/README.md for the bundled C64 and CPC firmware.\n' : ''}
Keep each package directory with its own license texts, notices, sources
and inventory. The bench itself uses MPL-2.0.
`)
  files.set('SHA256SUMS', [...files.keys()].sort().map(path =>
    digest(files.get(path)) + '  ' + path + '\n').join(''))
  // Exclusive creation keeps an existing project safe even on failure.
  await mkdir(target)
  try {
    for (const [path, data] of files) {
      const file = join(target, path)
      await mkdir(dirname(file), {recursive: true})
      await writeFile(file, data, {flag: 'wx'})
    }
  } catch (error) {
    await rm(target, {recursive: true, force: true})
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [target, pc, ...extra] = process.argv.slice(2)
  if (!target || extra.length) throw Error('Usage: node vendor.js NEW_DIRECTORY [PC_PACKAGE_DIRECTORY]')
  await exportBench(target, {pc})
}
