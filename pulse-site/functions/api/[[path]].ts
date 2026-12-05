import { forward } from '../_proxy'

// /api/* → pulse-server (see functions/_proxy.ts)
export const onRequest = forward
