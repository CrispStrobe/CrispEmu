// SPDX-License-Identifier: MPL-2.0
let session, v7
self.onmessage = async ({data}) => {
  if (data.v7) {
    try {
      if (data.v7 === 'boot') {
        const {createV7Console} = await import('./pdp11.js')
        v7 = await createV7Console(data.diskImage)
        self.postMessage({v7: v7.boot})
      } else if (data.v7 === 'save') {
        const disk = await v7.saveDisk()
        self.postMessage({v7Disk: disk}, [disk.buffer])
      } else {
        const result = await v7.command(data.command)
        self.postMessage({v7: result, command: data.command})
      }
    } catch (error) {
      self.postMessage({v7Error: error.message || String(error), ready: Boolean(v7)})
    }
    return
  }
  try {
    if (data.saveDisk) {
      const disk = session.saveDisk()
      self.postMessage({disk}, [disk.buffer])
      return
    }
    if (data.bytes !== undefined) {
      const {createLab} = await import('./lab.js')
      session = await createLab(data.id, data.bytes, data.options)
      if (data.id === 'pdp11') self.postMessage({initialized: true})
    }
    if (data.input !== undefined) {
      try { session.input(data.input) }
      catch (error) {
        self.postMessage({...session.snapshot(), fault: error.message})
        return
      }
    }
    try {
      self.postMessage(data.prompt ? session.runToPrompt(data.debug) : data.limit === 0 ? session.inspect(data.debug) : await session.runAsync(data.limit, data.debug))
    } catch (error) {
      self.postMessage({...session.snapshot(), fault: error.message})
    }
  } catch (error) { self.postMessage({error: error.message || String(error)}) }
}
