import { forward } from '../_proxy'

// /agent/* (live voice WebSocket) → pulse-server (see functions/_proxy.ts)
export const onRequest = forward
