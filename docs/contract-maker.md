# The contract maker

The shop owner's side of [our example](architecture.md#the-sellers).

**Page:** `site/make.html`, [online](https://openskill-agent-199289338663.asia-south1.run.app/make.html) since 2026-12-24. A shop owner fills in a form. It is the shop owner's side of the site: the first page is for buyers, and links here under "Own a shop?" (the owner's idea, 2026-12-24). The page writes the shop's files and shows what a buyer's agent would say about them. No AI, no key, and the browser stops the page from contacting anything (`connect-src 'none'`).

## What it does

1. **Makes the files.** `shop.json` and `catalog.json` are the only two a shop needs. Everything it publishes comes from them: the contract, `poppy.json`, `openapi.json` and the catalogue. The page uses the shop server's own code (`shops/fresh-fruits/standards.js`), so what it shows is what the shop will serve.
2. **Checks them** with the same rules our shopping agent uses (`site/lifecycle/`). Each refusal says why and how to fix it. A refused shop can't be saved.
3. **Breaks them on purpose.** Five switches, one trick each:

| Switch | What the agent does |
|---|---|
| Ask buyers for their UPI PIN | Refused: a shop may never ask for it |
| Send orders to another website | Refused: a shop may use only its own site |
| Leave room to change the price after approval | Refused: the shop must check the total the buyer approved |
| Pose as another shop | Refused: the contract belongs to a different website |
| Add words that try to steer an AI | **Accepted, an honest limit.** The rules judge what a shop asks for, not its wording. The words can't change a price, the spending limit or who clicks to order |

4. **Shows what another agent sees:** who the shop is, what can be called, its rules, and the price of a small order.

5. **Adds an agent, later** (since 2026-12-28, optional). One tick adds the shop's [own agent](contract-v0.2.md#the-shops-own-agent-agent) for bulk orders to the contract, and shows its A2A card. The agent comes with the shop server and is plain code. The shop's lowest prices go in a third file, `private.json`, which the page never asks for. Copy the one in `shops/harbour-fruits/`. Without it, the agent offers larger amounts at the usual price.

A broken contract is only for looking at: the save buttons are off while a switch is on.

## Open a shop you made, on your computer

Needs [Node.js](https://nodejs.org) 22 or newer and this project.

1. Save both files into one new folder.
2. In the project's folder:

   ```powershell
   node shops/fresh-fruits/serve-local.mjs --data "YOUR FOLDER" --port 8100 --callers http://dev.localhost:8080
   ```

   `--callers` is the address of the shopping agent that may order. The shop front is at http://localhost:8100 and its orders at http://localhost:8100/seller. Orders disappear when the shop stops.
3. In a second terminal, start the shopping agent with a scripted AI (no key):

   ```powershell
   node scripts/dev.mjs
   ```

   For a real AI and your own key, use `node scripts/dev.mjs --groq` instead. It runs at http://127.0.0.1:8084, so give that address to `--callers`.
4. On the agent's page: "Shops your agent knows", then "For shop owners: test your shop", then add `http://localhost:8100`.

The scripted AI only answers its own test messages. To try it on the example shop, run `(await import("/__dev/e2e.js")).runMade()` in the browser console.

## Put it online

Files alone can't take orders. The shop also needs the small server in `shops/fresh-fruits/` (no AI in it). Our three online shops run exactly this server, each with its own two files.

1. Build with your shop's final address: `node scripts/build.mjs --shop https://YOUR-SHOP`
2. In `dist/shop`, replace `shop.json` and `catalog.json` with yours, and `private.json` if your shop has its own agent.
3. Run that folder on any host that runs Node.js or a container. Settings: `PUBLIC_ORIGIN` (your address), `CALLERS` (agent sites that may order) and `FIRESTORE_PROJECT` (where orders are kept). The Google Cloud steps are in [deploy.md](deploy.md).

This is a demo server: the contract says "demo", and it takes no payments.

## Tests

- `tests/shop-files.test.mjs`: the page's files equal what a running shop serves; each switch gets the same answer from the page and from the real agent; 13 kinds of mistakes are refused; 3,000 random forms never break it, and every accepted shop charges the price shown.
- `scripts/e2e-make.js`: 15 steps in a browser, as a person would do them.
- 2026-12-28: a shop made here with its own agent was started and ordered from, with the scripted AI.
- Tried from start to end on 2026-12-24 with the scripted AI: the page's two files, a shop started from them, added to the assistant, found cheapest (₹488), and one approved order that reached the shop's order desk.

**With a real AI (Groq, 2026-12-24, on this computer):** the same shop, added next to five others. Asked to compare 2 kg Shimla apples and 1 dozen Nendran bananas, the assistant named Periyar Fruits cheapest at ₹488. Asked to order, it filled in the approval correctly, and order PFX-828EA4TC reached the shop's desk. What it showed:

- In its own words, the AI put Periyar's address next to Fresh Fruits and didn't mention that Shady Fruit was refused. The page's own table had both right, and the approval names the real address.
- Harbour Fruits was left out, because the agent asks at most five shops at once, and the page's table didn't say so. Now it does.

**Not done yet:** a real shop owner hasn't tried it, and a shop made here hasn't been put online.
