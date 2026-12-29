// SPDX-License-Identifier: MPL-2.0
import {createHash} from 'node:crypto'
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
// Pinned to cw-board 803521f57f8afc0df9914810d8ebcf356425d839.
// Nothing inside an input directory decides which inventory is trusted.
const pins = {
  'cpu-cores': '955b3168603a98a7ea46470ab52fc1d50c9ab829c856afaa419dfc0ad8708f1c',
  'pc-emulator': '32cad5644ea633b9aebab230101a653cbaeeebeff3aac0191092066ab9bd84c5'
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

export async function exportBench(target, {cpu = join(root, 'node_modules/@crispstrobe/cpu-cores'), pc} = {}) {
  const files = new Map()
  await collect(files, 'cpu-cores', cpu)
  if (pc) await collect(files, 'pc-emulator', pc)
  for (const file of ['LICENSE', 'cli.js', 'smoke.js', 'view.js', 'countdown.js', 'index.html', 'trace.html', 'trace.js', 'trace-view.js', 'trace-cli.js']) {
    let source = await readFile(join(root, file), 'utf8')
    if (file === 'countdown.js' || file === 'trace.js') source = source.replace("'@crispstrobe/cpu-cores'", "'./cpu-cores/index.js'")
    if (file.endsWith('.html')) source = source.replace(/<script type="importmap">[^]*?<\/script>/, '')
    if (file === 'index.html') {
      source = source.replace('<h1>Countdown</h1>', `<h1>Countdown</h1>
<nav><a href="./cpu-cores/demo/index.html">CPU ROM runner</a>${pc ?
    ' · <a href="./pc-emulator/player/index.html">386 PC player</a>' : ''}</nav>`)
    }
    files.set(file, source)
  }
  files.set('package.json', '{"type":"module","private":true,"license":"MPL-2.0"}\n')
  files.set('README.md', `# Portable CPU bench

Run \`node smoke.js\` and \`node cli.js 8\` here with Node 22 or newer.
Open Instruction trace or run \`node trace-cli.js --help\` for binary programs.
Select a trace step to inspect earlier RAM or try node trace-cli.js --memory 4000 --at 2.
Start \`python3 -m http.server 8000 --bind 127.0.0.1\` in this folder and
open http://127.0.0.1:8000/ for the browser controls. Stop with Ctrl+C.

Run \`node cpu-cores/cpu-run.js --help\` for the ROM CLI.
${pc ? 'Run \`node pc-emulator/scripts/pc-run.mjs --help\` for the 386 CLI.\n' : ''}
Keep each package directory with its own license texts, notices, sources
and inventory. The bench itself uses MPL-2.0. Supply your own guest media.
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
