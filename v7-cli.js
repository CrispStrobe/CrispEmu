// SPDX-License-Identifier: MPL-2.0
import {open, writeFile} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {Worker, parentPort, workerData} from 'node:worker_threads'
import {createV7Console, RL02_BYTES, validateV7Command} from './pdp11.js'

async function readMedia(path) {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== RL02_BYTES) throw Error('Expected a raw 10 MiB UNIX V7 RL02 image')
    const disk = new Uint8Array(RL02_BYTES)
    for (let offset = 0; offset < disk.length;) {
      const {bytesRead} = await file.read(disk, offset, disk.length - offset, offset)
      if (!bytesRead) throw Error('Incomplete UNIX V7 image')
      offset += bytesRead
    }
    return disk
  } finally { await file.close() }
}

function main() {
  const {values} = parseArgs({options: {
    disk: {type: 'string'}, 'save-disk': {type: 'string'}, command: {type: 'string', multiple: true}, help: {type: 'boolean', short: 'h'}
  }})
  if (values.help) {
    console.log(`crispemu v7 --disk unix_v7_rl.dsk [--command 'cd /bin' --command 'pwd'] [--save-disk snapshot.dsk]
Boot UNIX V7 on a private copy of a raw 10 MiB RL02 image.
Run up to 16 shell commands of 1–128 printable ASCII characters each.
JSON includes console output, guest exit codes and elapsed milliseconds.
Use --save-disk to sync and export a new disk image. The original stays unchanged.`)
    return
  }
  if (!values.disk) throw Error('Specify --disk unix_v7_rl.dsk')
  const commands = values.command ?? []
  if (commands.length > 16) throw Error('Use at most 16 V7 commands')
  for (const command of commands) validateV7Command(command)
  const worker = new Worker(new URL(import.meta.url), {workerData: {disk: values.disk, commands, saveDisk: Boolean(values['save-disk'])}})
  const timer = setTimeout(() => {
    worker.terminate()
    console.error('UNIX V7 session exceeded 120 seconds')
    process.exitCode = 1
  }, 120000)
  worker.once('exit', code => {
    clearTimeout(timer)
    if (code) process.exitCode = 1
  })
  worker.once('error', error => {
    console.error(error.message)
    process.exitCode = 1
  })
  worker.once('message', async ({disk, ...result}) => {
    if (disk) {
      try { await writeFile(values['save-disk'], disk, {flag: 'wx'}) }
      catch (error) {
        console.error(error.message)
        process.exitCode = 1
        return
      }
      result.savedDisk = values['save-disk']
    }
    console.log(JSON.stringify(result))
    for (const command of result.commands) {
      if (command.exitCode) process.exitCode = command.exitCode
    }
  })
}

if (parentPort) {
  const guest = await createV7Console(await readMedia(workerData.disk))
  const commands = []
  for (const command of workerData.commands) commands.push({command, ...await guest.command(command)})
  const disk = workerData.saveDisk ? await guest.saveDisk() : undefined
  parentPort.postMessage({boot: guest.boot, commands, disk}, disk ? [disk.buffer] : [])
} else {
  try { main() }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
