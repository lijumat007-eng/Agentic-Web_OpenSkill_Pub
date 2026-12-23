# Phase 7 results: Harbour's own agent

## 2026-12-23: does a third agent fit?

**Yes, if our own instructions lose their repeats first.** Measured on throwaway copies on this computer, with the scripted model. Nothing in the project changed yet, and no real AI was used.

The limit is 30,000 characters over the AI calls of one message (a free tier's tokens per minute). Characters, with the local addresses:

| Version | Search and order | Compare (two agents) | Advice from Harbour |
|---|---|---|---|
| Today | 29,832 | under 30,000 (tested) | – |
| Adviser called by `price_finder` | 30,000 | 28,875 | 33,004 ❌ |
| Adviser called by `shopping_agent` | 31,212 ❌ | – | 30,787 ❌ |
| **The same, with repeats removed** | **29,673** | **27,737** | **29,248** |

With the live web addresses, which are longer, the last row is 29,892, 27,843 and 29,247. The same sum for today's live version gives 30,051 for a search and order, slightly over: a free tier may make it wait. The trim fixes that too.

**What the draft showed**
- The contest runtime loads Harbour's agent from Harbour's own address after the visitor's OK, runs it in the visitor's browser, and gives it only the request. No runtime change.
- The adviser is one AI call of about 1,500 characters: its instructions hold Harbour's catalogue, and it has no tools.
- Declining the adviser leaves the rest of the conversation working.
- The 49 existing browser tests that were run pass on the trimmed draft. Offline, 133 of 134 pass; the other counts the agent's tools and must change from 5 to 6.

**Repeats to remove** (515 characters per AI call; the adviser adds about 460)

| Where | What goes | Still said in |
|---|---|---|
| Instructions | Quantities follow unit and step | The order tool; the shop refuses with the reason |
| Instructions | Never ask to confirm in chat (own line) | Shortened, inside the ordering rule |
| Instructions | "(per kg, per dozen, per piece)"; "the shop takes no payment"; "Delivery is not a fixed price" | The same rules, without the extra words |
| Order tool | Give only the visitor's details; item id and pincode descriptions | The ordering rule; the fields' own names |
| Order status tool | When to use it; can't change an order; the second half of the order number's description | The instructions |

**Still over the limit:** asking for advice and then, within the same minute, for a search and order. As with a comparison followed by an order today, a free tier makes the visitor wait, and the page says so.

**To solve while building**
1. The first time, the runtime reads the linked site's files *before* its own question to the visitor. Our page must ask first, as it does for shops.
2. The runtime remembers the link in the browser and then stops asking our page for it. Our contract check must run every time, not only the first.
3. The visitor saw two questions for one shop (adviser, then prices). One is enough.

**Not known yet:** whether a real AI follows the shorter instructions as well, and whether its advice is any good. The owner's Groq try decides that, before Dec 31.
