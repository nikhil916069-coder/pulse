# Incoming calls

A customer rings a business's number and that business's AI agent answers. The agent:

- answers from the business's own knowledge base
- books, moves or cancels appointments
- records complaints and callback requests
- hands the call to a person when needed

Incoming calls reuse the outbound pipeline: the same Twilio/Exotel audio stream, voice bridge, voice engines, recorder and summaries. Each agent runs on its own engine only, never mixed: Sarvam (Sarvam speech-to-text, Sarvam 105B, Bulbul voice) or Gemini Live.

## How a call flows

```
customer ──rings──▶ business number (Twilio / Exotel)
                    │ POST /twilio/inbound         (Twilio signature checked)
                    │ /exotel/stream-url           (call confirmed with Exotel's API)
                    ▼
        phone_numbers: number → account (user_id) → the account's agent
                    │ new calls row: direction = inbound, to_number = caller, business_number = number called
                    ▼
        audio stream ⇄ voice bridge ⇄ agent engine (Sarvam or Gemini Live)
                    │ prompt = business knowledge base + services + booking rules
                    │ tools: check_availability, book_appointment, find_my_bookings,
                    │        reschedule_appointment, cancel_appointment, create_request, transfer_to_human
                    ▼
        call ends → summary by the same engine (intent, outcome, requirement, needs a person)
                  → outcome checked against facts (a booking only counts if one was saved)
                  → caller saved as a CRM lead, owner alerted, webhook sent
```

## Tenant isolation

- **Number assignment:** only an admin can assign a number (Admin, then Phone numbers), so no account can claim another business's number.
- **Agent ownership:** the agent answering a number must belong to the number's account. Otherwise the caller hears a busy tone.
- **Server-side scoping:** every tool reads the account from the call record on the server, never from what the AI says. Knowledge, services, bookings and requests are all scoped to that account.
- **Caller's own bookings:** a caller can see and change only bookings made with the number they are calling from.

## Setting up a business

1. **Admin:** go to Admin, then Phone numbers, and assign the number to the business's account email.
2. **Business owner:** go to Incoming calls, then Your business number, and choose the agent that answers.
3. **Business owner:** in Business info, fill in about, hours, locations, policies and FAQ, add services with prices, and set appointment hours.
4. **Business owner (optional):** give the agent a transfer number so callers can reach a person. Without one, the agent takes a callback request instead.
5. **Test it in the browser:** open the agent, choose "A customer calls you" and talk to it.

## Connecting the number at the provider

The Admin Phone numbers page shows the exact URLs for the current server address.

- **Twilio:** in Phone Numbers, open the number. Under "A call comes in", choose Webhook with HTTP POST and enter `<PUBLIC_URL>/twilio/inbound`. Optionally, set "Call status changes" to `<PUBLIC_URL>/twilio/inbound-status`.
- **Exotel:** in the ExoPhone's flow, add a Voicebot applet with the dynamic URL `<PUBLIC_URL>/exotel/stream-url`.

The free quick tunnel changes address on every restart. Update these URLs at the provider when it does, or use a named tunnel (see HOSTING.md).

### Twilio trial accounts

- A trial plays a short Twilio notice before your agent answers.
- Only phone numbers verified in the Twilio console can call in.
- Transfers can only ring verified numbers.

Upgrading the Twilio account removes these limits.

## Hand-over to a person (Twilio)

1. The agent says it is connecting the caller, then calls `transfer_to_human`.
2. Once its last words have played, the server redirects the live call to `/twilio/transfer/:id`. That rings the agent's transfer number for 25 seconds, showing the business number as caller ID.
3. If nobody answers, or Twilio refuses the transfer, the team gets a callback request and an alert.
4. No third voice ever speaks on the call; failures end with a hang-up or busy tone.

## Customer confirmations

Booking, reschedule and cancellation messages go to the customer:

- by WhatsApp, when `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set
- otherwise by SMS from the Twilio number, when `TWILIO_SMS=true`

A Twilio trial can text verified numbers only.

## Owner alerts

The owner is alerted in the app, by WhatsApp to the account's phone (if WhatsApp is set up) and through the webhook for:

- new, moved and cancelled bookings
- complaints and callback requests
- missed calls when no agent is assigned
- calls that need a follow-up

## What is not connected yet

- **Order tracking:** there is no order system, so order-status questions become follow-up requests for the team.
- **Transfers on Exotel:** not wired yet. Exotel calls take a callback request instead.
