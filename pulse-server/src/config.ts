// Central config. Every value comes from environment variables (see .env.example).
const env = (k: string, d = '') => (process.env[k] ?? d).trim()

export const config = {
  port: Number(env('PORT', '8787')),
  nodeEnv: env('NODE_ENV', 'development'),
  /** Public HTTPS URL of this server — Twilio must reach it for voice webhooks (use ngrok/cloudflared in dev). */
  publicUrl: env('PUBLIC_URL', 'http://localhost:8787').replace(/\/$/, ''),
  corsOrigins: env('CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5190').split(',').map((s) => s.trim()).filter(Boolean),
  dbPath: env('DATABASE_PATH', './data/pulse.db'),

  jwtSecret: env('JWT_SECRET'),
  jwtTtlHours: Number(env('JWT_TTL_HOURS', '168')),

  anthropic: {
    apiKey: env('ANTHROPIC_API_KEY'),
    model: env('CLAUDE_MODEL', 'claude-opus-5-5'),
  },

  /** 'gemini' | 'claude' | 'auto' (auto = Gemini if GEMINI_API_KEY is set, else Claude if ANTHROPIC_API_KEY is set). */
  aiProvider: env('AI_PROVIDER', 'auto').toLowerCase(),

  gemini: {
    apiKey: env('GEMINI_API_KEY'),
    model: env('GEMINI_MODEL', 'gemini-2.5-flash'),
  },

  twilio: {
    accountSid: env('TWILIO_ACCOUNT_SID'),
    authToken: env('TWILIO_AUTH_TOKEN'),
    fromNumber: env('TWILIO_FROM_NUMBER'),
    validateSignature: env('TWILIO_VALIDATE_SIGNATURE', 'true') === 'true',
  },

  /** Which phone provider places real calls: 'auto' (Exotel if configured, else Twilio), 'exotel' or 'twilio'. */
  voiceProvider: env('VOICE_PROVIDER', 'auto').toLowerCase(),

  plivo: {
    authId: env('PLIVO_AUTH_ID'),
    authToken: env('PLIVO_AUTH_TOKEN'),
    /** The Plivo number used as caller ID, in international format (+91…). */
    number: env('PLIVO_NUMBER'),
  },
  exotel: {
    accountSid: env('EXOTEL_ACCOUNT_SID'),
    apiKey: env('EXOTEL_API_KEY'),
    apiToken: env('EXOTEL_API_TOKEN'),
    /** api.exotel.com (Singapore cluster) or api.in.exotel.com (Mumbai cluster) — see your Exotel dashboard. */
    subdomain: env('EXOTEL_SUBDOMAIN', 'api.exotel.com'),
    /** Your ExoPhone (virtual number) shown to the person you call. */
    callerId: env('EXOTEL_CALLER_ID'),
    /** ID of the App Bazaar flow that contains the Voicebot applet. */
    appId: env('EXOTEL_APP_ID'),
  },

  /** Gemini Live (native audio) model used for Exotel calls — it listens and speaks directly. */
  geminiLive: {
    model: env('GEMINI_LIVE_MODEL', 'gemini-2.5-flash-native-audio-latest'),
    voice: env('GEMINI_LIVE_VOICE', 'Kore'),
    maxCallSeconds: Number(env('MAX_CALL_SECONDS', '300')),
  },

  /** Sarvam AI voices (Bulbul TTS) and speech recognition (Saarika). When a key is set, calls use Sarvam's voice. */
  sarvam: {
    apiKey: env('SARVAM_API_KEY'),
    speaker: env('SARVAM_SPEAKER', 'priya'),
    language: env('SARVAM_LANGUAGE', 'en-IN'),
    ttsModel: env('SARVAM_TTS_MODEL', 'bulbul:v3'),
    sttModel: env('SARVAM_STT_MODEL', 'saarika:v2.5'),
    pace: Number(env('SARVAM_PACE', env('AGENT_SPEED', '1.15'))),
    /** Language model for the live agent: Sarvam's chat model answers fastest. Set LIVE_LLM=gemini to use Gemini instead. */
    chatModel: env('SARVAM_CHAT_MODEL', 'sarvam-105b'),
    liveLlm: env('LIVE_LLM', 'sarvam').toLowerCase(),
  },
  /** Cartesia Managed Agents: Cartesia listens (Ink), thinks (its managed model) and speaks (Sonic) in one connection. */
  /** Deepgram Voice Agent: Deepgram listens, a Deepgram-managed model thinks, Aura speaks, in one connection. */
  deepgram: {
    apiKey: env('DEEPGRAM_API_KEY'),
    speed: Number(env('DEEPGRAM_SPEED', env('AGENT_SPEED', '1.15'))),
    listenModel: env('DEEPGRAM_LISTEN_MODEL', 'nova-3'),
    thinkProvider: env('DEEPGRAM_THINK_PROVIDER', 'open_ai'),
    thinkModel: env('DEEPGRAM_THINK_MODEL', 'gpt-4o-mini'),
    voice: env('DEEPGRAM_VOICE', ''),
  },
  cartesia: {
    apiKey: env('CARTESIA_API_KEY'),
    speed: Number(env('CARTESIA_SPEED', env('AGENT_SPEED', '1.15'))),
    model: env('CARTESIA_MODEL', 'gpt-5.4-mini'),
    voice: env('CARTESIA_VOICE', ''),
  },
  /** Voice engine for streamed calls: 'auto' (Sarvam if its key is set, else Gemini Live), 'sarvam' or 'gemini-live'. */
  voiceEngine: env('VOICE_ENGINE', 'auto').toLowerCase(),

  whatsapp: {
    token: env('WHATSAPP_TOKEN'),
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
  },

  webhook: {
    url: env('OUTBOUND_WEBHOOK_URL'),
    secret: env('OUTBOUND_WEBHOOK_SECRET'),
  },

  /** Integration Hub: platform-level OAuth apps. Each user's own credentials live encrypted in the database, never here. */
  integrations: {
    googleClientId: env('GOOGLE_CLIENT_ID'),
    googleClientSecret: env('GOOGLE_CLIENT_SECRET'),
    /** Defaults to <PUBLIC_URL>/oauth/google/callback. Must be listed in the Google Cloud OAuth client exactly. */
    googleRedirectUri: env('GOOGLE_REDIRECT_URI'),
    salesforceClientId: env('SALESFORCE_CLIENT_ID'),
    salesforceClientSecret: env('SALESFORCE_CLIENT_SECRET'),
    salesforceLoginUrl: env('SALESFORCE_LOGIN_URL', 'https://login.salesforce.com').replace(/\/$/, ''),
    salesforceRedirectUri: env('SALESFORCE_REDIRECT_URI'),
  },

  calling: {
    startHour: Number(env('CALLING_START_HOUR', '10')),
    endHour: Number(env('CALLING_END_HOUR', '19')),
    timezone: env('CALLING_TIMEZONE', 'Asia/Kolkata'),
    maxConcurrent: Number(env('MAX_CONCURRENT_CALLS', '2')),
    maxTurns: Number(env('MAX_CALL_TURNS', '12')),
  },
}

export const features = {
  claude: () => Boolean(config.anthropic.apiKey),
  gemini: () => Boolean(config.gemini.apiKey),
  cartesia: () => Boolean(config.cartesia.apiKey),
  deepgram: () => Boolean(config.deepgram.apiKey),
  twilio: () => Boolean(config.twilio.accountSid && config.twilio.authToken && config.twilio.fromNumber),
  plivo: () => Boolean(config.plivo.authId && config.plivo.authToken && config.plivo.number),
  exotel: () => Boolean(config.exotel.accountSid && config.exotel.apiKey && config.exotel.apiToken && config.exotel.callerId && config.exotel.appId),
  whatsapp: () => Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId),
  webhook: () => Boolean(config.webhook.url),
}

export function assertConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    if (config.nodeEnv === 'production') throw new Error('JWT_SECRET must be set to at least 32 characters in production.')
    console.warn('[config] JWT_SECRET missing or short — using an insecure development secret. Set it in .env.')
    config.jwtSecret = 'dev-only-insecure-secret-change-me-0000000000'
  }
}

/** Which AI provider handles calls and summaries right now. */
export function aiProvider(): 'gemini' | 'claude' | 'none' {
  const want = config.aiProvider
  if (want === 'gemini') return features.gemini() ? 'gemini' : 'none'
  if (want === 'claude') return features.claude() ? 'claude' : 'none'
  return features.gemini() ? 'gemini' : features.claude() ? 'claude' : 'none'
}

/** Which provider places real calls right now. */
export function voiceProvider(): 'exotel' | 'twilio' | 'plivo' | 'simulation' {
  const want = config.voiceProvider
  if (want === 'plivo') return features.plivo() ? 'plivo' : 'simulation'
  if (want === 'exotel') return features.exotel() ? 'exotel' : 'simulation'
  if (want === 'twilio') return features.twilio() ? 'twilio' : 'simulation'
  return features.exotel() ? 'exotel' : features.twilio() ? 'twilio' : features.plivo() ? 'plivo' : 'simulation'
}
