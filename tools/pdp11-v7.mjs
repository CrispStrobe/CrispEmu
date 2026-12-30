// SPDX-License-Identifier: MPL-2.0
// Qualify the unmodified unix_v7_rl.dsk from the UNIX V7 RL02 kit.
// Usage: node tools/pdp11-v7.mjs /path/to/unix_v7_rl.dsk
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile, stat} from 'node:fs/promises'
import {isMainThread, Worker, workerData} from 'node:worker_threads'
import {createV7Console, RL02_BYTES} from '../pdp11.js'

const imageHash = '235426852d2fdc2b7b3432f46bb2174d579a6e730f84d66f1464a2ae564a1c81'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

if (isMainThread) {
  if (process.argv.length !== 3) throw Error('Usage: node tools/pdp11-v7.mjs /path/to/unix_v7_rl.dsk')
  const worker = new Worker(new URL(import.meta.url), {workerData: process.argv[2]})
  const timer = setTimeout(() => {
    worker.terminate()
    console.error('UNIX V7 qualification deadline exceeded')
    process.exitCode = 1
  }, 120000)
  worker.once('exit', code => {
    clearTimeout(timer)
    if (code) process.exitCode = code
  })
} else {
  const size = await stat(workerData)
  if (!size.isFile() || size.size !== RL02_BYTES) throw Error('Expected a raw 10 MiB RL02 image')
  const image = await readFile(workerData)
  assert.equal(sha256(image), imageHash, 'Expected the original unix_v7_rl.dsk')
  const session = await createV7Console(image)
  const coldBoot = session.boot
  assert.match(coldBoot.output, /mem = [0-9]+\n# stty -echo erase '\^H' kill '\^U'\n# $/)
  const command = 'cd /bin; ls /rl2unix'
  const first = await session.command(command)
  assert.equal(first.exitCode, 0)
  assert.equal(first.output, '/rl2unix')
  // An accidental reboot between commands would return to /.
  const resume = 'pwd; echo "V7 # ready"'
  const second = await session.command(resume)
  assert.equal(second.exitCode, 0)
  assert.equal(second.output, '/bin\nV7 # ready')
  await session.command('echo saved > /crispemu-probe')
  const saved = await session.saveDisk()
  const reopened = await createV7Console(saved)
  const file = await reopened.command('cat /crispemu-probe')
  assert.equal(file.output, 'saved')
  assert.equal(file.exitCode, 0)
  assert.equal(sha256(image), imageHash, 'Source image changed')
  console.log(JSON.stringify({node: process.version, platform: process.platform, arch: process.arch,
    imageHash, coldBoot, roundTrip: file.output, restores: [{command, ...first}, {command: resume, ...second}]}, null, 2))
}
