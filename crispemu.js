#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {pathToFileURL} from 'node:url'

const routes = new Map([
  ['lab', './lab-cli.js'], ['v7', './v7-cli.js'], ['retro', './retro-cli.js'], ['countdown', './cli.js'], ['trace', './trace-cli.js'],
  ['rom', './cpu-cores/cpu-run.js'], ['pc', './pc-emulator/scripts/pc-run.mjs']
])
const types = new Map(Object.entries({
  '.bin': 'application/octet-stream', '.uf2': 'application/octet-stream',
  '.hex': 'text/plain; charset=utf-8', '.rom': 'application/octet-stream', '.nes': 'application/octet-stream', '.prg': 'application/octet-stream', '.img': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.md': 'text/plain; charset=utf-8', '.asm': 'text/plain; charset=utf-8', '': 'text/plain; charset=utf-8'
}))

export async function serve(port = 8000) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Expected port 0–65535')
  const files = new Set(['index.html', 'pc.html', 'pc-examples.js', 'app.css', 'countdown.html', 'session-layout.js', 'trace.html', 'view.js', 'countdown.js', 'trace.js', 'trace-view.js', 'LICENSE', 'lab.html', 'lab.js', 'retro.html', 'retro-view.js', 'retro-firmware.js', 'd64.js', 'retro-audio.js', 'retro.js', 'lab-worker.js', 'lab-view.js', 'trainers.js', 'boards.js', 'esp32.js', 'computers.js', 'pdp11.js', 'intel-hex.js', 'debugger.js', 'avr.js', 'arm.js', 'emu8052.js', 'm68k.js', 'esp8266.js'])
  for (const dir of ['cpu-cores', 'pc-emulator', 'engines', 'firmware', 'crispnes', 'crispc64']) {
    let list
    try { list = await readFile(new URL(dir + '/SHA256SUMS', import.meta.url), 'utf8') }
    catch (error) {
      if (dir !== 'cpu-cores' && error.code === 'ENOENT') continue
      throw error
    }
    for (const line of list.trimEnd().split('\n')) {
      const file = line.slice(66)
      if (/^[A-Za-z0-9._/-]+$/.test(file) && !file.includes('..')) files.add(dir + '/' + file)
    }
  }
  const server = createServer(async (req, res) => {
    const file = req.url.split('?')[0].slice(1) || 'index.html'
    const type = types.get(extname(file))
    if (req.headers.host !== '127.0.0.1:' + server.address().port ||
        !['GET', 'HEAD'].includes(req.method) || !type || !files.has(file)) {
      res.writeHead(404).end()
      return
    }
    try {
      const data = await readFile(new URL(file, import.meta.url))
      res.writeHead(200, {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'})
      res.end(data)
    } catch { res.writeHead(404).end() }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

async function main([command = 'gui', ...args]) {
  if (command === 'gui') {
    if (args.length > 1 || (args.length && !/^\d+$/.test(args[0]))) throw Error('Usage: crispemu gui [port]')
    const server = await serve(args.length ? Number(args[0]) : 8000)
    console.log('Open http://127.0.0.1:' + server.address().port + '/  (Ctrl+C to stop)')
  } else if (routes.has(command)) {
    process.argv.splice(2, 1)
    await import(routes.get(command))
  } else if (['--help', '-h', 'help'].includes(command)) {
    console.log('CrispEmu\n  gui [port]       Serve the workbench on loopback\n  countdown [1-255] Compare three CPUs\n  trace --help     Trace instructions and inspect memory\n  lab --help       Additional CPU profiles (complete package)\n  v7 --help        Boot UNIX V7 on PDP-11 (complete package)\n  retro --help     Boot CPC and C64 with bundled or local ROMs\n  rom --help       Run an 8-bit binary\n  pc --help        Run the optional 386 PC')
  } else throw Error('Unknown command. Try crispemu --help')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
