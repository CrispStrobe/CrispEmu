// SPDX-License-Identifier: MPL-2.0
// Works with a sparse supplier checkout and never touches its working tree.
import {execFileSync} from 'node:child_process'
import {readFile, readdir} from 'node:fs/promises'
import assert from 'node:assert/strict'

const board = process.argv[2]
if (!board) throw Error('Usage: node tools/check-trainers.mjs /path/to/cw-board')
const revision = '480fa501c4a8438430a97411930e4108ddbc30c6'
const base = new URL('../engines/trainers/', import.meta.url)
const files = await readdir(base)
assert.equal(files.length, 15)
for (const name of files) {
  assert.match(name, /^[a-z0-9.-]+\.js$/)
  const upstream = execFileSync('git', ['-C', board, 'show', revision + ':src/' + name], {encoding: 'utf8'})
  const expected = name === 'r6507.js' ?
    upstream.replace("'./w65c02.js'", "'../../cpu-cores/src/w65c02.js'") : upstream
  assert.equal(await readFile(new URL(name, base), 'utf8'), expected, name)
}
console.log(files.length + ' trainer files match cw-board ' + revision)
