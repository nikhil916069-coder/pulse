// Plivo helper. Run from pulse-server:
//   npm run plivo -- status   account balance and whether PLIVO_NUMBER belongs to the account (no call placed)
//   npm run plivo -- link     points PLIVO_NUMBER at Pulse (incoming calls go to <PUBLIC_URL>/plivo/inbound)
// Never prints the auth token.
const { config, features } = await import('../src/config.ts')
const { linkPlivoNumber, plivoStatus } = await import('../src/lib/plivo.ts')
const cmd = process.argv[2] ?? 'status'
if (!features.plivo()) { console.log('Plivo is not set up: add PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN and PLIVO_NUMBER to .env'); process.exit(1) }
try {
  if (cmd === 'link') {
    const r = await linkPlivoNumber()
    console.log(`Linked ${r.number} to Plivo application "Pulse" (${r.appId}).\nIncoming calls now go to ${r.answerUrl}`)
    if (/trycloudflare\.com|localhost/.test(config.publicUrl)) console.log('Note: this address changes when the tunnel restarts. Run "npm run plivo -- link" again after each restart.')
  } else {
    const s = await plivoStatus()
    console.log(`Plivo account OK. Credits: ${s.credits ?? '?'} (${s.type ?? '?'}). Number ${config.plivo.number}: ${s.ownsNumber ? 'on this account' : 'NOT found on this account'}`)
  }
  process.exit(0)
} catch (e) { console.log((e as Error).message); process.exit(1) }
