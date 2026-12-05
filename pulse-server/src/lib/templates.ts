// Ready-made agents a customer can add in one tap: Gemini Live agents for each main Indian language.
// They run on Gemini Live only (Gemini listens, thinks and speaks). Sarvam is never used for them.
export type AgentTemplate = {
  key: string; name: string; language: string; languageName: string; engine: 'gemini'; voice: string
  about: string; greeting: (name: string, business: string) => string
}

export const TEMPLATES: AgentTemplate[] = [
  { key: 'gunnybhai', name: 'Gunnybhai', language: 'en-IN', languageName: 'Hinglish', engine: 'gemini', voice: 'Puck', about: 'Friendly elder-brother style, Hindi and English mixed',
    greeting: (n, b) => `Namaste ji, main ${n} bol raha hoon ${b} se. Ek minute baat kar sakte hain?` },
  { key: 'aisha', name: 'Aisha', language: 'en-IN', languageName: 'English', engine: 'gemini', voice: 'Kore', about: 'Polished Indian English for business calls',
    greeting: (n, b) => `Hello, this is ${n} from ${b}. Is this a good time to talk for a minute?` },
  { key: 'arjun', name: 'Arjun', language: 'hi-IN', languageName: 'Hindi', engine: 'gemini', voice: 'Charon', about: 'Clear, respectful Hindi',
    greeting: (n, b) => `नमस्ते, मैं ${b} से ${n} बोल रहा हूँ। क्या अभी एक मिनट बात कर सकते हैं?` },
  { key: 'kavin', name: 'Kavin', language: 'ta-IN', languageName: 'Tamil', engine: 'gemini', voice: 'Fenrir', about: 'Warm, everyday Tamil',
    greeting: (n, b) => `வணக்கம், நான் ${b}-லிருந்து ${n} பேசுகிறேன். இப்போ ஒரு நிமிடம் பேசலாமா?` },
  { key: 'lakshmi', name: 'Lakshmi', language: 'te-IN', languageName: 'Telugu', engine: 'gemini', voice: 'Aoede', about: 'Calm, friendly Telugu',
    greeting: (n, b) => `నమస్కారం, నేను ${b} నుండి ${n} మాట్లాడుతున్నాను. ఇప్పుడు ఒక్క నిమిషం మాట్లాడవచ్చా?` },
  { key: 'ananya', name: 'Ananya', language: 'kn-IN', languageName: 'Kannada', engine: 'gemini', voice: 'Leda', about: 'Bright, simple Kannada',
    greeting: (n, b) => `ನಮಸ್ಕಾರ, ನಾನು ${b} ಇಂದ ${n} ಮಾತಾಡ್ತಿದ್ದೀನಿ. ಈಗ ಒಂದು ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?` },
  { key: 'meenu', name: 'Meenu', language: 'ml-IN', languageName: 'Malayalam', engine: 'gemini', voice: 'Zephyr', about: 'Gentle, clear Malayalam',
    greeting: (n, b) => `നമസ്കാരം, ഞാൻ ${b}-ൽ നിന്ന് ${n} ആണ് വിളിക്കുന്നത്. ഇപ്പോൾ ഒരു മിനിറ്റ് സംസാരിക്കാമോ?` },
  { key: 'sai', name: 'Sai', language: 'mr-IN', languageName: 'Marathi', engine: 'gemini', voice: 'Orus', about: 'Relaxed, friendly Marathi',
    greeting: (n, b) => `नमस्कार, मी ${b} मधून ${n} बोलतोय. आत्ता एक मिनिट बोलू शकतो का?` },
  { key: 'riya', name: 'Riya', language: 'bn-IN', languageName: 'Bengali', engine: 'gemini', voice: 'Kore', about: 'Soft, polite Bengali',
    greeting: (n, b) => `নমস্কার, আমি ${b} থেকে ${n} বলছি। এখন এক মিনিট কথা বলা যাবে?` },
  { key: 'hetal', name: 'Hetal', language: 'gu-IN', languageName: 'Gujarati', engine: 'gemini', voice: 'Aoede', about: 'Warm, business-like Gujarati',
    greeting: (n, b) => `નમસ્તે, હું ${b} તરફથી ${n} બોલું છું. શું હમણાં એક મિનિટ વાત કરી શકીએ?` },
  { key: 'gurpreet', name: 'Gurpreet', language: 'pa-IN', languageName: 'Punjabi', engine: 'gemini', voice: 'Fenrir', about: 'Energetic, friendly Punjabi',
    greeting: (n, b) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਮੈਂ ${b} ਤੋਂ ${n} ਬੋਲ ਰਿਹਾ ਹਾਂ। ਕੀ ਹੁਣ ਇੱਕ ਮਿੰਟ ਗੱਲ ਕਰ ਸਕਦੇ ਹਾਂ?` },
]
