// Browser side of the live voice demo: microphone → server (/agent/ws) → Sarvam live agent → speaker.
// Audio both ways is 16-bit mono PCM at 16 kHz; text events arrive as JSON.
import { useCallback, useEffect, useRef, useState } from 'react'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
// A relative API URL (site served by pulse-server itself) means the socket is on this same host.
const WS_BASE = API_URL.startsWith('/') ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}` : API_URL.replace(/^http/, 'ws').replace(/\/api$/, '')
const WS_URL = WS_BASE + '/agent/ws'
const RATE = 16000

// Collects microphone samples in ~100 ms blocks and hands them to the page as Float32 arrays.
const WORKLET = `class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0 }
  process(inputs) {
    const ch = inputs[0][0]
    if (ch) { this.buf.push(new Float32Array(ch)); this.n += ch.length }
    if (this.n >= 1600) { const out = new Float32Array(this.n); let o = 0; for (const b of this.buf) { out.set(b, o); o += b.length } this.port.postMessage(out, [out.buffer]); this.buf = []; this.n = 0 }
    return true
  }
}
registerProcessor('mic', Mic)`

export type LiveStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error'
export type LiveLine = { role: 'agent' | 'caller'; text: string }

export function useLiveAgent() {
  const [status, setStatus] = useState<LiveStatus>('idle')
  const [lines, setLines] = useState<LiveLine[]>([])
  const [speaking, setSpeaking] = useState(false)
  const [error, setError] = useState('')
  const [callId, setCallId] = useState<string | null>(null)
  const r = useRef<{ ws?: WebSocket; ctx?: AudioContext; stream?: MediaStream; playAt: number; sources: AudioBufferSourceNode[] }>({ playAt: 0, sources: [] })

  const stop = useCallback((next: LiveStatus = 'ended') => {
    const s = r.current
    s.ws?.close(); s.stream?.getTracks().forEach((t) => t.stop()); s.sources.forEach((x) => { try { x.stop() } catch { /* done */ } })
    void s.ctx?.close().catch(() => {})
    r.current = { playAt: 0, sources: [] }
    setSpeaking(false)
    setStatus((cur) => (cur === 'error' ? cur : next))
  }, [])

  const start = useCallback(async (agentId?: string, test?: { token: string; inbound?: boolean }) => {
    if (!API_URL) { setError('The live demo needs the backend running.'); setStatus('error'); return }
    setError(''); setLines([]); setCallId(null); setStatus('connecting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      const ctx = new AudioContext({ sampleRate: RATE })
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })))
      const mic = new AudioWorkletNode(ctx, 'mic')
      ctx.createMediaStreamSource(stream).connect(mic)
      const ws = new WebSocket(test ? `${WS_URL}?mode=test` : agentId ? `${WS_URL}?agent=${encodeURIComponent(agentId)}` : WS_URL)
      if (test) ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: test.token, agent: agentId, inbound: test.inbound === true }))
      ws.binaryType = 'arraybuffer'
      r.current = { ws, ctx, stream, playAt: 0, sources: [] }

      mic.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (ws.readyState !== WebSocket.OPEN) return
        const f = e.data, pcm = new Int16Array(f.length)
        for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 0x7fff
        ws.send(pcm.buffer)
      }
      ws.onmessage = (e) => {
        const s = r.current
        if (e.data instanceof ArrayBuffer) {
          if (!s.ctx) return
          const pcm = new Int16Array(e.data), buf = s.ctx.createBuffer(1, pcm.length, RATE), ch = buf.getChannelData(0)
          for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000
          const src = s.ctx.createBufferSource()
          src.buffer = buf; src.connect(s.ctx.destination)
          s.playAt = Math.max(s.playAt, s.ctx.currentTime + 0.05)
          src.start(s.playAt); s.playAt += buf.duration
          s.sources.push(src); setSpeaking(true)
          src.onended = () => { s.sources = s.sources.filter((x) => x !== src); if (!s.sources.length) setSpeaking(false) }
          return
        }
        const m = JSON.parse(String(e.data))
        if (m.type === 'ready') { setStatus('live'); if (m.callId) setCallId(m.callId) }
        else if (m.type === 'transcript') setLines((l) => [...l, { role: m.role, text: m.text }].slice(-40))
        else if (m.type === 'clear') { s.sources.forEach((x) => { try { x.stop() } catch { /* done */ } }); s.sources = []; s.playAt = 0; setSpeaking(false) }
        else if (m.type === 'end') { if (/not set up|Sign in|not found/.test(m.reason ?? '')) { setError(m.reason); setStatus('error') } }
      }
      ws.onerror = () => { setError('Could not reach the voice server. If Pulse was restarted, its web address changed: open the new address, or reload this page.'); setStatus('error') }
      ws.onclose = () => stop('ended')
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Allow microphone access to talk to the agent.' : 'Could not start the microphone.')
      setStatus('error'); stop('error')
    }
  }, [stop])

  useEffect(() => () => stop('idle'), [stop])
  return { status, lines, speaking, error, callId, start, stop: () => stop('ended') }
}
