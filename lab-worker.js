// SPDX-License-Identifier: MPL-2.0
let session
self.onmessage = async ({data}) => {
  try {
    if (data.bytes !== undefined) {
      const {createLab} = await import('./lab.js')
      session = await createLab(data.id, data.bytes, data.options)
    }
    if (data.input !== undefined) {
      try { session.input(data.input) }
      catch (error) {
        self.postMessage({...session.snapshot(), fault: error.message})
        return
      }
    }
    self.postMessage(data.limit === 0 ? session.snapshot() : session.run(data.limit))
  } catch (error) { self.postMessage({error: error.message || String(error)}) }
}
