# Phase 4 results

## 2026-12-20: latest runtime, a second agent, safety stops

On this computer only; not deployed.

**Runtime updated** from `c664b0f` to `588a6b1`, copied unmodified. It removes the visitor's key from provider error messages, refuses MCP redirects, sends no cookies for public files, and stops model calls when a message's 90 seconds run out. Time spent in a dialog doesn't count, but waiting for a free AI tier's per-minute limit does.

**Two agents**
- `shopping_agent` talks to the visitor and can order, after their click. `price_finder` compares all shops. It has three reading tools, no order tool, and can call no other agent.
- `shopping_agent` is told to send it only items, amounts and the pincode, never a name, phone or address. This is an instruction, not enforced in code.
- Text per AI call is the limit on a free tier. A search plus an order first went to 30,186 of 30,000 characters, so repeated wording was cut from the instructions: 29,844 now. A comparison over both agents uses 27,837. A comparison followed by an order in one message uses about 40,200, so a free tier will make it wait.

**Safety stops** ([tests/safety-stops.test.mjs](../tests/safety-stops.test.mjs), on the runtime itself, with every request answered locally)

| Problem | What happens |
|---|---|
| A network that names a missing agent, or has none | Never runs; the AI is never called |
| Two agents that call each other for ever | The 25th agent call is refused |
| An agent that only calls tools and never answers | Stopped at its step limit, with an error |
| A model that never answers | Cut off after 90 seconds |
| A partner site not on our allowed list | Never contacted, even if the visitor says yes |

**Gap found in the contest runtime:** it accepts two agents with the same name and runs the last one. We don't change the runtime; a test checks that our own names are unique.

**Tests, with the scripted model:** 97 of 97 offline and 51 of 51 in the browser on the built files. The judges' check passes on the upload files, run locally, and now counts two agents. Its own questions never reached `price_finder`; our tests do.

**Not tested here:** both agents with a real model; see below.

## 2026-12-21: both agents with Groq, on this computer

The owner asked two questions on the local page with their own Groq key (`openai/gpt-oss-120b`), against the local shops.

| Question | Agents used | AI calls | Shop calls | Time | Result |
|---|---|---|---|---|---|
| Price and stock of apples, bananas and mangoes at Fresh Fruits | `shopping_agent` only | 2 | 1 search | 5.4 s, 3.6 s of it the approval dialog | Correct prices, stock, mango swap and delivery rule |
| Cheapest shop for 2 kg apples and 1 dozen Nendran bananas to 682001 | `shopping_agent` → `price_finder` | 4 (2 each) | 1 quote over all shops | 10.1 s, 5.8 s of it the approval dialog and the shops | Fresh Fruits ₹550, cheapest; the page's table also shows Harbour Fruits ₹565 and Shady Fruit refused |

No waits for the free tier's limit, no time-outs, no errors. The chat answer for the second question named only the winner; the comparison table, built by the page from the shops' quotes, showed all three. No order was placed.

## 2026-12-21: online, and a fix from the owner's live test

Deployed as `openskill-agent-00005-v8z`; the judges' check passes on the live site with 2 agents.

The owner added Nila Fruits on the live page, then asked for green ginger. The answer was correct: none of the three live shops sells ginger. But the contact dialog named only Fresh Fruits and Harbour Fruits, so Nila looked left out. It wasn't: the dialog asks only about shops not yet allowed, and "Add and check" had already allowed Nila. The Cloud Run logs matched this: contracts, catalogues and endpoint checks only, no quote or order, and no errors besides a missing `favicon.ico`.

**Fix:** the dialog now ends with "Also used: Nila Fruits, which you already allowed." The added-shop browser test checks for it. Tests 97/97 offline, 51/51 in the browser. Deployed as `openskill-agent-00006-6wf`; the judges' check passes.
