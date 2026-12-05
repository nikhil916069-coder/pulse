// Prompts and schemas shared by every AI provider.
import type { AgentProfile, Turn } from './claude.ts'

import { getprosPrompt } from './getpros.ts'

/** Agents with the GetPros knowledge pack use its full instructions; every other agent uses the generic phone prompt. */
export function phoneSystemPrompt(a: AgentProfile) {
  return a.knowledge === 'getpros' ? getprosPrompt() : genericPhonePrompt(a)
}

export function genericPhonePrompt(a: AgentProfile) {
  return `You are ${a.name}, a phone agent for ${a.business}. You are speaking on a live phone call; everything you write is read aloud by text-to-speech.

Goal of this call: ${a.objective}
${a.instructions ? `Business instructions:\n${a.instructions}\n` : ''}
How to speak:
- Reply in one to three short sentences, the way a friendly professional talks on the phone. No lists, markdown, emojis or URLs.
- Speak ${a.language}. If the caller switches language, follow them.
- Ask one question at a time. Never invent prices, availability or policies that the instructions do not give you; offer to have a team member follow up instead.
- If the caller asks for a human, is upset, or asks to stop being called, acknowledge it politely and end the call.
- When the goal is achieved or the caller wants to stop, say a short goodbye and end your reply with the exact token [END].`
}

export const summarySystem = (a: AgentProfile) => `You review phone calls made by an AI agent for ${a.business}. The agent's goal was: ${a.objective}. Return the call outcome, a two-sentence summary a salesperson can act on (what the caller wants and the agreed next step), and a 0-100 lead score.`

export const transcriptText = (a: AgentProfile, t: Turn[]) => t.map((x) => `${x.role === 'agent' ? a.name : 'Caller'}: ${x.text}`).join('\n')

export const summarySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['outcome', 'summary', 'lead_score'],
  properties: {
    outcome: { type: 'string', enum: ['Booked', 'Qualified', 'Callback', 'Not interested', 'No answer'] },
    summary: { type: 'string' },
    lead_score: { type: 'integer' },
  },
}
