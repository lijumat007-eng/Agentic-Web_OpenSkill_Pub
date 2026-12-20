# Phase 4 results

## 2026-12-20: latest runtime, a second agent, safety stops

On this computer only; not deployed.

**Runtime updated** from `c664b0f` to `588a6b1`, copied unmodified. It removes the visitor's key from provider error messages, refuses MCP redirects, sends no cookies for public files, and stops model calls when a message's 90 seconds run out. Time spent in a dialog doesn't count, but waiting for a free AI tier's per-minute limit does.

**Two agents**
- `shopping_agent` talks to the visitor and can order, after their click. `price_finder` compares all shops. It has three reading tools, no order tool, and can call no other agent.
- `shopping_agent` is told to send it only items, amounts and the pincode, never a name, phone or address. This is an instruction, not enforced in code.
- Text per AI call is the limit on a free tier. A search plus an order first went to 30,186 of 30,000 characters, so repeated wording was cut from the instructions: 29,844 now. A comparison over both agents uses 27,837. A comparison followed by an order in one message uses about 40,900, so a free tier will make it wait.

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

**Not tested:** both agents with a real model.
