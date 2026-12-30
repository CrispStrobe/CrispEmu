// SPDX-License-Identifier: MPL-2.0
const batchSize = 256
const entry = 0o1000
const bootstrap = 0o2002
export const RL02_BYTES = 10 * 1024 * 1024
// RL11 on the 18-bit Unibus, octal 174400–174406. Clear volume check
// with GET STATUS and poll ready. Read 128 words from sector 0 into
// octal 2000, wait for DMA, then copy the first word to R0 and RAM 0500.
export const rl02Demo = [
  'DF 15 0B 00 04 F9 DF 15 04 00 00 F9 DF 8B 00 F9 FD 80',
  'DF 15 00 04 02 F9 DF 15 00 00 04 F9 DF 15 80 FF 06 F9',
  'DF 15 0C 00 00 F9 DF 8B 00 F9 FD 80 C0 17 00 04 1F 10 40 01 00 00'
].join(' ')
export const pdp11Profiles = {
  pdp11: ['PDP-11/45 · SIMH', 'C0 15 2A 00 1F 10 40 01 00 00',
    'Continue in batches of 256–1024 instructions. Load little-endian words at octal 1000 (8 KiB max). Write 42 to RAM at octal 0500 and halt.']
}

// SIMH resets the processor on each callMain. Preserve the full machine in
// its native SAVE format, restoring into a fresh instance at each refill.
async function capture(count, bytes, checkpoint, disk, boot = false) {
  const {default: create} = await import('./engines/pdp11/pdp11.mjs')
  const commands = ['set cpu 11/45']
  if (disk) commands.push('set cpu u18', 'set rl0 rl02,noautosize')
  if (checkpoint) commands.push('restore /previous.sav')
  else {
    if (disk) commands.push('attach -r rl0 /rl02.dsk')
    if (boot) {
      // BOOT starts execution. Stop at SIMH's own RL11 bootstrap before
      // its first instruction so that the lab can step the loader too.
      // Bound the command independently of the breakpoint.
      commands.push('break ' + bootstrap.toString(8), 'set runlimit 100', 'boot rl0',
        'set norunlimit', 'nobreak all')
    } else {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
      for (let i = 0; i < bytes.length; i += 2)
        commands.push('deposit ' + (entry + i).toString(8) + ' ' + view.getUint16(i, true).toString(8))
      commands.push('deposit pc 1000')
    }
  }
  if (disk) commands.push('show rl0')
  const examine = (disk ? 'examine rl rlcs,rlba,rlda,rlmp\n' : '') + 'examine r0,r1,r2,r3,r4,r5,sp,pc,psw,500'
  commands.push(examine)
  for (let i = 0; i < count; i++) commands.push('step 1', examine)
  commands.push('save /next.sav', 'quit', '')

  let output = ''
  function write(byte) {
    if (output.length >= 512 * 1024) throw Error('SIMH output limit reached')
    output += String.fromCharCode(byte)
  }
  const vm = await create({noInitialRun: true, stdin: () => null, stdout: write, stderr: write})
  // SAVE references the attachment by name. Populate the same path before
  // RESTORE, and check the drive is still write-locked at every refill.
  if (disk) vm.FS.writeFile('/rl02.dsk', disk)
  if (checkpoint) vm.FS.writeFile('/previous.sav', checkpoint)
  vm.FS.writeFile('/trace.ini', commands.join('\n'))
  if (vm.callMain(['/trace.ini'])) throw Error('SIMH command script failed')
  if (disk && !/RL0\s+.*attached to \/rl02\.dsk, read only, on line\s+write locked, RL02/.test(output))
    throw Error('SIMH could not mount the RL02 image read-only')

  const frames = []
  let registers = {}, status, instruction
  for (const line of output.split(/\r?\n/)) {
    const stop = line.match(/^(.+), PC: [0-7]+(?: \((.*)\))?/)
    if (stop) {
      status = stop[1]
      instruction = stop[2]
    }
    const field = line.match(/^(R[0-5]|SP|PC|PSW|RLCS|RLBA|RLDA|RLMP|500):\s+([0-7]+)/)
    if (!field) continue
    const value = parseInt(field[2], 8)
    if (field[1] !== '500') {
      registers[field[1].toLowerCase()] = value
      continue
    }
    if (Object.keys(registers).length !== (disk ? 13 : 9) || (frames.length && !status)) throw Error('Incomplete SIMH register trace')
    if (!frames.length && boot) {
      if (status !== 'Breakpoint' || registers.pc !== bootstrap) throw Error('SIMH missed the RL02 bootstrap entry')
      status = undefined
    }
    frames.push({registers, status, instruction, ram: value})
    if (status && status !== 'Step expired') break
    registers = {}
    status = instruction = undefined
  }
  if (frames.length < 2 || (!checkpoint && !boot && frames[0].registers.pc !== entry))
    throw Error('SIMH failed to start the PDP-11 trace')
  if (frames.at(-1).status !== 'Step expired') return {frames}
  if (frames.length !== count + 1) throw Error('Incomplete SIMH batch')
  return {frames, save: vm.FS.readFile('/next.sav')}
}

export async function createPdp11(id, bytes, emit, options = {}) {
  if (id !== 'pdp11') throw Error('Unknown PDP-11 processor')
  const {diskImage, boot = false} = options
  if (boot && !diskImage) throw Error('Boot requires an RL02 disk image')
  if (!boot && (!bytes.length || bytes.length > 8192 || bytes.length % 2)) throw Error('Choose complete PDP-11 words up to 8192 bytes')
  if (diskImage !== undefined && (!(diskImage instanceof Uint8Array) || diskImage.length !== RL02_BYTES))
    throw Error('Expected a ' + RL02_BYTES + ' byte raw RL02 disk image')
  const disk = diskImage && Uint8Array.from(diskImage)
  let {frames, save} = await capture(batchSize, bytes, null, disk, boot)
  let index = 0, offset = 0
  return {
    // During disk boot the original image is RL0, not an empty program.
    fileImage: boot ? disk : undefined,
    pc: () => frames[index].registers.pc,
    decode: () => frames[index].instruction ?? '',
    read: () => ({registers: {...frames[index].registers}, ram0500: frames[index].ram, ...(boot && {boot: 'rl0'}),
      bufferedUntil: offset + frames.length - 1}),
    needsBatch: () => index === frames.length - 1 && Boolean(save),
    async prepareRun(limit) {
      // Only one refill per request. A breakpoint may leave a partial batch
      // unread, so retain every unconsumed frame and discard only past steps.
      const remaining = frames.length - index - 1
      if (!save || limit <= remaining) return
      const count = Math.max(batchSize, Math.min(1024, limit - remaining))
      const next = await capture(count, null, save, disk)
      const prior = frames.at(-1)
      const restored = next.frames[0]
      if (prior.ram !== restored.ram ||
          Object.keys(prior.registers).some(name => prior.registers[name] !== restored.registers[name]))
        throw Error('SIMH restored state does not match the previous batch')
      offset += index
      frames = frames.slice(index).concat(next.frames.slice(1))
      save = next.save
      index = 0
    },
    step() {
      const current = frames[index]
      const next = frames[index + 1]
      if (!next) throw Error('No buffered PDP-11 step. Call prepareRun to continue.')
      if (!['Step expired', 'HALT instruction', 'Wait state'].includes(next.status)) throw Error('SIMH ' + next.status)
      index++
      if (next.ram !== current.ram) emit('RAM 0500', next.ram)
      if (next.status === 'HALT instruction') return 'halted'
      if (next.status === 'Wait state') return 'waiting'
    }
  }
}

export function validateV7Command(line) {
  if (typeof line !== 'string' || !line.trim() || !/^[ -~]{1,128}$/.test(line))
    throw Error('Enter one V7 shell command of up to 128 printable ASCII characters')
}

// UNIX V7 needs a writable system disk. Run only on a private copy and
// checkpoint the shell at its prompt. Each command runs in a fresh SIMH
// instance, with the previous disk and SAVE committed together on success.
// Call this in a worker with a wall-clock deadline, like the stepping API.
export async function createV7Console(diskImage) {
  if (!(diskImage instanceof Uint8Array) || diskImage.length !== RL02_BYTES)
    throw Error('Expected a ' + RL02_BYTES + ' byte UNIX V7 RL02 image')
  let disk = Uint8Array.from(diskImage)
  let checkpoint, busy = false

  async function run(command, verify) {
    const start = performance.now()
    const {default: create} = await import('./engines/pdp11/pdp11.mjs')
    const token = 'V7' + crypto.getRandomValues(new Uint32Array(2)).join('')
    const lines = ['set cpu 11/45', 'set cpu u18', 'set rl0 rl02,noautosize']
    const limit = 'set runlimit 30000000'
    let transcript = ''
    const write = byte => {
      if (transcript.length >= 128 * 1024) throw Error('V7 console output limit exceeded')
      transcript += String.fromCharCode(byte)
    }
    const vm = await create({noInitialRun: true, stdin: () => null, stdout: write, stderr: write})
    const script = (path, commands) => vm.FS.writeFile(path, commands.join('\n') + '\n')
    vm.FS.writeFile('/rl02.dsk', disk)
    script('/save.ini', ['set norunlimit', 'save /next.sav', 'quit'])
    const prompt = 'expect "# " do /save.ini'
    if (!checkpoint) {
      // The boot block and the secondary loader have different prompts.
      script('/tty.ini', [prompt, 'send "stty -echo erase \'^H\' kill \'^U\'\\r"', 'go'])
      lines.push('attach rl0 /rl02.dsk', limit, 'expect "@" send "boot\\r"; go',
        'expect ": " send "rl(0,0)rl2unix\\r"; go', 'expect "# " do /tty.ini', 'boot rl0')
    } else {
      vm.FS.writeFile('/previous.sav', checkpoint)
      // Do not mistake "# " in command output for a prompt. Wait for the
      // shell's status line first. Hex escapes keep guest text out of SIMH
      // command parsing, including quotes and percent substitutions.
      script('/status.ini', [prompt, 'go'])
      const input = command + '; echo ' + token + '-$?\r'
      const encoded = Array.from(input, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
      lines.push('restore /previous.sav', limit, 'echo ' + token, 'expect "' + token + '-" do /status.ini',
        'send "' + encoded + '"', 'go')
    }
    script('/console.ini', [...lines, 'quit'])
    const begin = performance.now()
    const rc = vm.callMain(['/console.ini'])
    const simhMs = Math.round(performance.now() - begin)
    const text = transcript.replace(/\r\n|\n\r|\r/g, '\n')
    if (rc || !vm.FS.analyzePath('/next.sav').exists || !text.endsWith('# Goodbye\n'))
      throw Error('V7 did not return to the shell prompt: ' + text.slice(-200).trim())
    let output, exitCode
    if (!checkpoint) {
      const first = text.indexOf('@boot\n')
      if (first < 0 || !text.includes('rl(0,0)rl2unix')) throw Error('Unexpected V7 boot sequence')
      output = text.slice(first, -'Goodbye\n'.length)
    } else {
      const marker = token + '\n'
      const first = text.indexOf(marker)
      const status = text.match(new RegExp(token + '-([0-9]{1,3})\\n# Goodbye\\n$'))
      if (first < 0 || !status || Number(status[1]) > 255) throw Error('Missing V7 command status')
      output = text.slice(first + marker.length, status.index).replace(/\n$/, '')
      exitCode = Number(status[1])
    }
    verify?.({output, exitCode})
    const nextDisk = vm.FS.readFile('/rl02.dsk')
    const nextSave = vm.FS.readFile('/next.sav')
    if (nextDisk.length !== RL02_BYTES || !nextSave.length) throw Error('Incomplete V7 checkpoint')
    disk = nextDisk
    checkpoint = nextSave
    return {output, exitCode, elapsedMs: Math.round(performance.now() - start), simhMs,
      checkpointBytes: checkpoint.length}
  }

  return {
    boot: await run(),
    async command(line) {
      if (busy) throw Error('A V7 command is already running')
      validateV7Command(line)
      busy = true
      try { return await run(line) } finally { busy = false }
    },
    async saveDisk() {
      if (busy) throw Error('A V7 command is already running')
      busy = true
      try {
        // V7 sync schedules delayed block writes. Give the RL controller
        // time to drain them before copying its disk. The kit's sync leaves
        // a return value of 64, so require a quiet sync and successful sleep.
        await run('/bin/sync; s=$?; /bin/sleep 2; echo $s:$?', ({output}) => {
          if (!/^(0|64):0$/.test(output)) throw Error('V7 could not sync the disk for export')
        })
        return disk.slice()
      } finally { busy = false }
    }
  }
}
