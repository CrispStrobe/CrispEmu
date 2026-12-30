// SPDX-License-Identifier: MPL-2.0
let session
self.onmessage = async ({data}) => {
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
