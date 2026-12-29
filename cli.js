// SPDX-License-Identifier: MPL-2.0
import {countdown} from './countdown.js'

try {
  const [value = '8', ...extra] = process.argv.slice(2)
  if (extra.length) throw Error('Usage: node cli.js [count]')
  console.log(JSON.stringify(countdown(Number(value))))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
