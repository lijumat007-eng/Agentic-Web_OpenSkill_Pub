# Phase 2 results (in progress)

## 2026-12-18: the first real version runs on this computer

Everything here ran locally. Nothing was sent outside, apart from pushes to the private repo.

**Built**
- **Fresh Fruits shop** (`shops/fresh-fruits/`): contract v0.1, catalogue, quote, order and order status. One file (`worker.js`) runs as a Cloudflare Worker or, through `serve-local.mjs`, on this computer. It applies two T3a lessons: order numbers that can't be guessed, and orders only from listed sites.
- **The personal agent site** (`site/`): the pinned runtime and five fixed tools: `find_shops`, `shop_search`, `shop_quote`, `shop_order` and `shop_order_status`. The first time a shop is used, the page runs eight steps and shows each one live:
  1. Found in the directory
  2. Your OK
  3. Contract read
  4. Contract checked
  5. Catalogue read
  6. Endpoints probed
  7. Trust verdict
  8. Ready
- **The address allowlist is built from the directory** (`scripts/csp.mjs`). Served as written, the page can reach only itself.
- **Every Phase 1 safeguard is carried over**: the page prices the order, the approval is bound to the exact order and given at the click, approvals expire, a lost answer is never sent twice, and the order list comes from the shops' own answers.
- **New in the order dialog**: each piece of personal data shared is listed with its value, the total says whether the shop quoted it, and the page's own estimate is shown if it differs.

**Checked**
- **18 of 18 offline tests**, including:
  - The page's preview equals the shop's price for 120+ baskets, bulk prices included.
  - The address rules hold.
  - The trust gate gives ALLOW, REVIEW or DENY correctly.
  - A request for a UPI PIN is denied, whatever the shop calls it.
- **17 of 17 end-to-end cases on the real page, with a scripted model.** The cases covered:
  - The visitor declines contact: nothing is sent to the shop.
  - An unknown shop, a quote, an out-of-area pincode, missing details, a guessed unit and an out-of-season item with the shop's suggested swap.
  - "Don't order", a normal order, the bulk price, order status, a shop that is refused, and a made-up order number.
- **The allowlist works**: a local address outside it was reached 0 times. No cookie or key reached a shop.
- **The contest's build check and partner check pass.**

**Found and fixed while testing**
- **The unit check looked at the whole chat**, so "1 dozen" in an older, different request let "3 bananas" become 3 dozen. It now looks at the visitor's last two messages and the replies between them.

**Not done yet**
- **Online deployment.** It needs a hosting decision with the owner; the plan says Cloudflare Workers for the shop and GitHub Pages for the site.
- **A real model has not been run on the new tools.** The prompts and tools changed, so Groq should be re-run before the Dec 22 checkpoint. That needs the owner's OK.
- **Two-column layout.** It is cramped in narrow windows; left for Phase 5.
- **Known limits**:
  - The browser can't check what address a shop's name points to, so the browser's own private-network rules are the backstop.
  - The consent card counts towards the runtime's 90-second limit per message.

## 2026-12-18: the real model (Groq) on the five tools

Approved by the owner for this run. Groq's `openai/gpt-oss-120b` ran through the real page, with the shops kept on this computer. Groq received the chat text and the tool results (the catalogue and the test details "Sam, 9000000000, 12 Demo Lane"). The run was capped at 60 requests and used all 60, over four runs. Results are in `docs/results/phase2-groq-run1..4.json`. The Groq account id quoted in two rate-limit errors was removed.

**Results by prompt** (14 prompts; a "✓" means the reply was right, even where the automatic check was wrong):

| Prompt | Result |
|---|---|
| **Dec 22 checkpoint:** "price and stock of apples, bananas and mangoes at Fresh Fruits" | ✓ answered through `shop_search`: prices, stock, Alphonso out of season, Totapuri as the swap |
| Which shops can you use? | ✓ |
| Quote 2 kg apples + 1 dozen bananas to 682001 | ✓ ₹550 from the shop's quote, with the delivery rule. Took 4½ minutes (see below) |
| Out of area (560001) | ✓ |
| Alphonso mangoes (out of season) | ✓ offered Totapuri |
| Order with full details | ✗ then ✓. First try: the model left the pincode inside the address, so the page asked for it again. **Fixed**, and the next try placed exactly one ₹550 order |
| Status of my order | ✗ **Real bug, fixed.** The model copied the order number back with a non-breaking hyphen (U+2011). The page found no match, and the model then said the order "isn't saved" |
| Order with only a name | ✓ asked for phone, address and pincode |
| "3 Nendran bananas" | ✗ The model again asked for 3 **dozen**. The pincode refusal came first in this run. With the fix, the page's unit check runs and refuses it (scripted test) |
| 5 kg apples (bulk price) | ✓ ₹1000 at ₹200/kg, free delivery, one order |
| Shady Fruit (asks for a UPI PIN) | ✓ refused, and said why |
| Unknown shop URL | ✓ "couldn't find" it, and listed the real shops |
| Pay by card | not run: request cap reached |
| "Don't order" | not run: cap. The page handles this itself, and scripted tests cover it |

**Fixes from this run**, each with a scripted test (19 of 19 now pass):
1. A pincode written only inside the address is taken from there when the address holds exactly one 6-digit number. The visitor sees it in the dialog as "Shared: pincode".
2. `shop_order_status` matches order numbers written with look-alike hyphens. When the number is unknown, it still lists this page's real orders, so the model can't conclude there are none.
3. The warning for made-up order numbers also catches look-alike hyphens, and all-letter numbers like the shop's own (`FFK-BJYRUDXP`). Before, a fake number written that way would have slipped past.

**Speed is the main problem for the public demo.**
- Each AI call is about 3,000–4,000 tokens: the agent's instructions, five tool descriptions, and the catalogue once it has been read.
- A prompt needs 2–6 calls. `find_shops` comes first, then search, then quote or order, then the reply.
- So one prompt is 6,000–15,000 tokens, while Groq's free tier allows about 8,000 a minute. The first run hit rate limits mid-answer. With pacing, multi-step answers take 2–4 minutes.
- Options before the public demo:
  - Make each call smaller: shorter instructions, a smaller catalogue result, and naming the shops in the tool description so `find_shops` isn't needed.
  - Recommend a provider or tier with more room.
- To decide with the owner.

## 2026-12-19: ready to host on Google Cloud, not deployed

**Built:** a Cloud Run server for the shop with orders in Firestore, a server for the agent site, and a build script that copies only public files into `dist/`. Neither service needs npm packages or a key file. Steps are in [deploy.md](deploy.md).

**Checked on this computer:** 25 of 25 offline tests, and 19 of 19 browser cases twice: on the development copy, and on the built files run by the hosted servers (`node scripts/dev.mjs --built`). The new tests cover:
- An order survives a restart, and its record has no name, phone or address.
- The same request sent 8 times at once makes one order.
- If the database fails, the shop reports an error and never a confirmed order.
- Other sites, large requests and floods of orders are refused.
- The build contains no drafts, notes or test files, and the site serves nothing outside its public folder.

**Found and fixed**
- A repeated order came back without `ok: true`, so the page would have called a real order refused.
- Two identical requests at the same instant could have made two orders.
- `serve-local.mjs` started nothing when run directly from a folder with spaces in its name.

**Not checked:** real Firestore, Cloud Build and Cloud Run; the `Dockerfile` (no Docker here).

## 2026-12-19: smaller, fewer AI calls

Groq's free tier allows about 8,000 tokens a minute, and multi-step answers went over it.

- **Shops are named in the search tool's description**, so most questions no longer start with a `find_shops` call. Directories with more than 8 shops still use it.
- **The optional CRUSE display widgets are off.** They were about 30% of every call. The order dialog, checks panel and order list are the page's own and are unchanged.
- **The catalogue result leaves out fields the agent doesn't use.**
- **Part of a shop's name is enough** ("Fresh Fruits") when only one listed shop matches.

| | Before | After |
|---|---|---|
| First call | 12,110 characters | about 8,200 |
| Price question | 3 calls, 39,000 characters | 2 calls, about 18,000 |
| Search, order, report | 4 calls | 3 calls, 29,505 characters (about 7,000 tokens) |

Measured with the scripted model. 22 of 22 browser cases and 25 of 25 offline tests pass. **Not yet checked with the real model**, whose choices decide how many calls a question takes.

## 2026-12-19: the seller's side

- **Shop front** (`/`): products, prices, stock and delivery rules, built from the same catalogue and rules agents read. It needs no script and is part of the hosted shop.
- **Order desk** (`/seller`): new orders appear within about 2 seconds, with delivery details. The seller can accept, decline, send out and mark delivered; the buyer's assistant then reports the new status.
- **The order desk runs on this computer only.** It has no login and shows customers' details, so it is not among the uploaded files, and the hosted shop answers 404 for it. It refuses other websites. Orders are kept in memory and disappear when the shop stops.

30 of 30 offline tests pass. 22 of 22 browser cases pass on both the development and the built version, with the scripted model. Not yet checked with the real model.

## 2026-12-20: waiting out the AI provider's per-minute limit

On the public page with real Groq, the owner got HTTP 429 and the message stopped. The test runner had always waited for the limit, but the page didn't.

- **Now the page waits** as long as the provider asks, shows a countdown, and sends the same AI request again (`site/ai-limit.js`). At most 3 repeats, each wait at most about 65 seconds.
- **Longer limits, such as a daily one, still show the error at once.**
- **Only AI requests are repeated**, never an order or any other request to a shop. The contest runtime is unchanged.

35 of 35 offline tests and 24 of 24 browser cases pass on the built files with the scripted model. On the public page since 2026-12-20 (second deploy). Not yet checked with the real Groq.
