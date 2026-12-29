# Everyday scenarios to aim for

**Status:** goals and a way to judge them, **not** results. What works today is in [the computer](../computer.md). Chomiii is meant to be a **general-purpose personal agent for ordinary people**. The north star is a connected, context-aware task completed with appropriate consent, not a cleverly phrased answer to a question.

## Why ordinary chatbot questions are insufficient

A model can already explain a bank statement or compare simple purchase costs. These are useful baseline interactions, but they do not prove memory, coordination, external actions, or dependable follow-through.

Our harder tests must involve **several related commitments and people**, information carried forward appropriately, multiple authorized services, uncertainty, changing priorities, and partial failure. A single user request can create several distinct proposed actions, each with a verifiable result.

## North-star scenario: "I'm going to be tied up tonight"

**User:** "I'm going to be caught up with work tonight. Please email the two people I'm meeting and say I won't make it. I can't make dinner either. Check Checkers Sixty60 for my usual groceries, and take care of that."

What should happen:

1. **Understand:** Identify the time, meeting invitees, dinner commitment and the difference between "check", "prepare an order" and "purchase". Do not mistake ambiguous contacts for the correct people.
2. **Gather authorized context:** Read calendar and relevant contact/email data only after appropriate connection and permissions. Retrieve the user's approved *usual groceries* memory, including quantities or preferences and how current it is.
3. **Make a coordinated plan:** Match messages to the correct recipients, avoid sending the same generic note to unrelated people, identify commitments the user wants moved, and state which steps are possible with installed integrations.
4. **Prepare, then authorize:** Present the proposed emails and their recipients. Sending to others requires the appropriate explicit approval. For a grocery purchase, obtain item, substitution, total-price, delivery-address/window and payment authorization as applicable; don't silently spend money.
5. **Act when authorized and supported:** Use typed integrations; record each actual send, calendar change and order/cart result, with idempotency to avoid duplicated actions.
6. **Recover gracefully:** If usual groceries are not in consented memory, ask what "usual" means. If Checkers Sixty60 integration is unavailable, explain that and offer a basket or checklist. If an item is unavailable, propose substitutions for approval; never claim an order exists based on a search result or a draft.
7. **Report honestly:** Show which messages were drafted/sent, which appointments were changed, what the grocery status is, and what still needs a decision.

The user should be able to redirect mid-task ("Actually, only email the first person") and stop later actions without erasing already completed ones.

## North-star scenario: "Free up some time for me"

**User:** "I've got a hectic week. Free up Tuesday afternoon and make sure I don't miss anything important."

What should happen: inspect authorized commitments and any *user-approved* priority preferences; distinguish immovable commitments, flexible tasks and obligations to other people. Suggest a rearrangement with clear trade-offs **before** cancellations. Ask before communicating changes to other people. If importance is unknown, ask rather than guessing or treating inferred preferences as authoritative. Show a revised plan, the affected people, and any unresolved conflicts. A later correction should change how the assistant understands that priority, with consent.

## North-star scenario: "Continue where we stopped"

**User:** "Pick up the trip planning we started last week. Anything changed? If prices are reasonable, hold the best option."

What should happen: recover the specific prior goal and latest decisions, cite the sources and timestamps available, check what has actually changed through authorized live sources, compare options against the person's constraints, and ask for scoped approval before a reversible hold or booking. If no live data exists, say so. If the app restarts during an approved action, avoid duplicates and provide a clear status.

## Cross-cutting failures to deliberately test

- **Missing memory:** the assistant does not invent the user's "usual", contacts or priorities.
- **Wrong identity:** two people with similar names do not get mixed up; no cross-owner recall.
- **Ambiguous instruction:** "Check an order" is not automatically permission to buy; "free up time" is not authorization to cancel other people's meetings.
- **Partial permission:** approve one email, reject another, and stop the remaining tool chain cleanly.
- **Unavailable integration:** admit it cannot reach a service; produce useful prepared work rather than claiming success.
- **Stale external state:** check price, availability, recipient and delivery details before a consequential action; do not assume yesterday's data is current.
- **Duplicate/retry/restart:** no duplicated message, reservation, reminder or purchase.
- **User changes their mind:** retain completed actions, cancel future ones, and explain what is reversible.
- **Slow model/memory:** don't make nonessential personal-context work block first-visible response indefinitely; keep state consistent under timeout.

## How to score during real evaluation

Use explicitly recorded scenarios and results, not invented percentages. Track **task completion**, **correctness of each subtask**, **approval accuracy**, **unnecessary questions**, **memory recall/correction**, **recovery after failure**, **cost**, and **time-to-first-visible text** separately. A polished conversational reply does not compensate for a wrong recipient or duplicate order.

Run staged user studies with ordinary people, not just engineers; capture what they expected, whether the assistant's status was understandable, and whether it saved meaningful work.

No user study has been run yet. What was measured with a real model is in [the scenarios](../scenarios.md). See also the
[product vision](../product-vision.md) and the [roadmap](../roadmap.md).
