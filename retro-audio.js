// SPDX-License-Identifier: MPL-2.0
export function createRetroAudio(context) {
  const sources = new Set()
  const gain = context.createGain()
  gain.gain.value = 0.25
  gain.connect(context.destination)
  let nextTime = 0
  function stop() {
    for (const source of sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    sources.clear()
    nextTime = 0
  }
  return {
    stop,
    close() {
      stop()
      gain.disconnect()
      return context.close()
    },
    push(samples, rate) {
      if (context.state !== 'running') return
      const now = context.currentTime
      // Recover from underflow without piling up old audio after a slow frame.
      if (nextTime <= now) nextTime = now + 0.035
      if (nextTime > now + 0.12) return
      const buffer = context.createBuffer(1, samples.length, rate)
      buffer.copyToChannel(samples, 0)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      sources.add(source)
      source.onended = () => {
        source.disconnect()
        sources.delete(source)
      }
      source.start(nextTime)
      nextTime += buffer.duration
    }
  }
}
