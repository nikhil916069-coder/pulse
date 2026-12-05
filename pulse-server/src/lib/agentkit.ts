// What each client agent knows and can do on a call: its instructions, tools and tool runner.
// Agents with knowledge = 'getpros' use the GetPros.ai pack (lib/getpros.ts); every other agent is a
// generic lead-qualification agent that can check and book counselling/meeting slots (lib/bookings.ts).
import { q } from '../db.ts'
import { agentProfile, type AgentRow, type CallRow } from './calls.ts'
import { genericPhonePrompt } from './prompts.ts'
import { getprosPrompt, getprosTools, runGetprosTool } from './getpros.ts'
import { bookingTools, runBookingTool, todayLine } from './bookings.ts'

export type ToolDecl = { name: string; description: string; parameters: unknown }

export function agentKit(agent: AgentRow) {
  if (agent.knowledge === 'getpros') {
    return {
      prompt: getprosPrompt(),
      tools: getprosTools as ToolDecl[],
      runTool: (name: string, args: Record<string, unknown>, callId: string | null) => runGetprosTool(name, args, callId),
    }
  }
  const prompt = genericPhonePrompt(agentProfile(agent))
    .replace('everything you write is read aloud by text-to-speech', 'the caller hears your voice, so write exactly what you would say')
    + `\n\nBooking a meeting:\n- ${todayLine()}\n- When the caller wants a meeting, ask for their name and a day and time that suits them. Use check_availability, then book_session once they agree.\n- Never say something is booked unless book_session returned booked: true.`
  return {
    prompt,
    tools: bookingTools as ToolDecl[],
    runTool: (name: string, args: Record<string, unknown>, callId: string | null) => {
      const call = (callId ? q.get<CallRow>('SELECT * FROM calls WHERE id = ?', callId) : undefined)
        ?? ({ id: null, user_id: agent.user_id, agent_id: agent.id, to_number: 'website demo' } as unknown as CallRow)
      return runBookingTool(call, name, args)
    },
  }
}
