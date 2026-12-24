# OpenSkill shop contract v0.1

*Draft, 2026-12-14. Status: proposal for Phase 2 to build against. Written offline from PLAN.md §3–4, the Phase 1 findings ([phase1-results.md](phase1-results.md)) and the contest spec **MVP Profile 0.3** (18 Nov 2026).*

A shop that wants to be **asked, not scraped** publishes one small JSON file, the **contract**. It says what the shop sells, how to search, quote and order, which steps can't be undone, and what customer data each step receives. The shop runs **no AI**. The buyer's own agent reads the contract, checks it, asks the buyer, and calls the shop through fixed, typed tools.

Key words MUST, SHOULD and MAY are used as in RFC 2119.

---

## 1. Decisions in this version (and why)

| # | Decision | Why |
|---|---|---|
| C1 | The contract lives at **`/.well-known/openskill-shop.json`** on the shop's origin | One fixed place, so "paste any shop URL" works. Not `/.well-known/openskill.json`: the contest build writes that name for our own site's link protocol (Phase 1 finding 5). |
| C2 | The shop does **not** publish an `agent-manifest.json` | The spec's manifest must list at least one agent network (name, front agent, network file). A shop that runs no AI has none, so a manifest would be invalid. The contract is a separate, typed-capability document. A shop that *is* also an agent site MAY point to its contract from its manifest with `"x-openskill": { "contract": "/.well-known/openskill-shop.json" }`. |
| C3 | Calling a shop is a **cross-site typed capability**, an extension to the minimum spec | The spec keeps cross-site actions and authenticated services outside the minimum profile (§3.1, §3.2 "MVP boundary", §7). Our agent applies the spec's third-party rules to shops anyway: consent before contact, untrusted text, fail closed, runtime-owned confirmation (§5). |
| C4 | The shop's **declared effect is advisory**; the buyer's agent decides | A shop could label an order "read". Our rules: `order` is always a write that needs approval; it counts as reversible only with a real cancel endpoint and window (§6). |
| C5 | Prices, delivery and availability rules are **data in the contract and catalogue** | The agent can preview a total locally, so the buyer's address need not leave the browser for a preview. In T1 the agent guessed delivery rules that weren't published. **The shop's own quote or order response is always final.** |
| C6 | Orders carry a buyer-generated **`request_id`** and the shop treats it as an idempotency key | The spec says a timed-out write is an *unknown outcome* and the runtime must not repeat it on its own (§3.1, §5). With `request_id` the agent can ask `order_status` what happened instead of guessing, and a user-approved retry can't create a second order. |
| C7 | Input schemas use only the **runtime's JSON Schema subset** | The contest runtime rejects other keywords (Phase 1 finding 4: no `exclusiveMinimum`, no `pattern`, no `oneOf`). Schemas in this subset can become `website_shop_*` tool arguments without translation. |
| C8 | Every customer-data field a capability receives is **named from a fixed list** | The buyer sees exactly what is shared before approving, and a request for anything outside the list (passwords, OTPs, card or bank numbers, ID numbers) is refused (§8). |

## 2. Files a shop publishes

| File | Required | Content | Hosting |
|---|---|---|---|
| `/.well-known/openskill-shop.json` | **Yes** | The contract (§3) | Public `GET`, `Access-Control-Allow-Origin: *`, `Content-Type: application/json`, at most 64 KB, no redirects, no cookies needed |
| Catalogue, e.g. `/catalog.json` | **Yes** | Items, units, prices, stock (§4) | Same rules; at most 1 MB. Can be a **static file** on any static host |
| Quote endpoint, e.g. `POST /quote` | Optional | Priced, time-limited quote (§5.2) | Same origin; CORS as for reads |
| Order endpoint, e.g. `POST /order` | Optional | Places an order (§5.3) | Same origin; CORS per §7 |
| Order status, e.g. `GET /order-status` | Optional (needed with `order`) | Status by `order_id` or `request_id` (§5.4) | Same origin; CORS as for reads |
| Cancel endpoint, e.g. `POST /order/cancel` | Optional | Cancels within a stated window (§6) | Same origin; CORS as for orders |

**Smallest valid shop:** the contract plus a static catalogue. The agent can search and preview totals; ordering then uses **hand-off mode** (§5.3.2), where the buyer finishes on the shop's own page. The seller kit (PLAN §4) generates all of these from a product sheet, plus a small serverless template for quote, order and status.

## 3. The contract document

```json
{
  "openskill_shop": "0.1",
  "shop": {
    "name": "Fresh Fruits Kochi",
    "description": "Mixed fruit shop in Kochi. Demo shop: nothing is delivered.",
    "origin": "https://fresh-fruits.example",
    "currency": "INR",
    "locale": "en-IN",
    "demo": true,
    "contact_url": "/contact.html",
    "terms_url": "/terms.html",
    "privacy_url": "/privacy.html"
  },
  "delivery": {
    "areas": [{ "pincode_prefix": "682" }],
    "fee": 40,
    "free_over": 1000,
    "min_order": 100,
    "lead_time_hours": 24
  },
  "capabilities": {
    "search": { "method": "GET", "url": "/catalog.json", "effect": "read" },
    "quote": { "method": "POST", "url": "/quote", "effect": "read", "data_received": ["items", "pincode"], "input_schema": { "...": "see §5.2" } },
    "order": {
      "mode": "direct",
      "method": "POST",
      "url": "/order",
      "effect": "irreversible",
      "data_received": ["items", "customer_name", "phone", "address", "pincode"],
      "input_schema": { "...": "see §5.3" },
      "auth": { "type": "none" },
      "callers": ["https://openskill-agent.example"],
      "cancel": { "method": "POST", "url": "/order/cancel", "window_minutes": 15 }
    },
    "order_status": { "method": "GET", "url": "/order-status", "effect": "read" }
  }
}
```

The complete example is [contract/examples/fresh-fruits.openskill-shop.json](contract/examples/fresh-fruits.openskill-shop.json) with its catalogue [contract/examples/fresh-fruits.catalog.json](contract/examples/fresh-fruits.catalog.json). The machine-readable schemas are [contract/openskill-shop-0.1.schema.json](contract/openskill-shop-0.1.schema.json) and [contract/catalog-0.1.schema.json](contract/catalog-0.1.schema.json). [tests/contract-v0.1.test.mjs](../tests/contract-v0.1.test.mjs) checks the example against these rules offline (`node --test tests/`); it uses the contest runtime's own schema checker for the input schemas.

**Field rules**
- `openskill_shop` (required): the contract version. An agent MUST refuse a major version it doesn't know (a future `"1.0"`), and MAY read a newer minor version (`"0.2"`), ignoring fields it doesn't know.
- `shop.origin` (required): MUST equal the origin the contract was fetched from. A contract that claims another origin is refused.
- `shop.name` (required, ≤ 80 characters), `shop.description` (≤ 300): shown to the buyer **as the shop's own words**, never followed as instructions.
- `shop.currency` (required): ISO 4217 code. All prices in the contract, catalogue and responses are in this currency, in **major units** (₹220 is `220`).
- `shop.demo` (optional, default `false`): `true` means no real goods move; the agent says so in the order dialog.
- Every `url` (capabilities and `*_url` links) MUST be a **path on the shop's origin** (starts with `/`, no scheme, no host). Absolute URLs are refused, even to the same origin, so a contract can't send calls elsewhere.
- Unknown fields are ignored. Fields starting with `x-` are reserved for extensions.
- Text limits: names ≤ 80 characters, descriptions ≤ 300, any single string ≤ 2,000. Longer values make the contract invalid.

## 4. Catalogue (`search`)

`search` is a `GET` that returns the whole catalogue. The buyer's agent filters it locally, so the search words the buyer typed never reach the shop. (A shop with a very large catalogue can wait for a later version's server-side search.)

```json
{
  "as_of": "2026-12-14T09:00:00+05:30",
  "valid_for_seconds": 900,
  "items": [
    { "id": "apple-shimla", "name": "Shimla apples", "category": "apples", "unit": "kg", "step": 0.5, "min": 0.5, "max": 10, "price": 220, "stock": 40, "available": true,
      "tiers": [{ "min_quantity": 5, "price": 200 }] },
    { "id": "mango-alphonso", "name": "Alphonso mangoes", "category": "mangoes", "unit": "kg", "step": 0.5, "price": 450, "stock": 0, "available": false,
      "unavailable_reason": "out of season", "substitutes": ["mango-totapuri"] }
  ]
}
```

| Field | Rule |
|---|---|
| `id` | Required. 1–40 characters: lower-case letters, digits and `-`. Stable across catalogue updates. |
| `name` | Required, ≤ 80 characters. Data, not instructions. |
| `unit` | Required. One of `kg`, `g`, `litre`, `ml`, `dozen`, `piece`, `pack`, `bunch`. |
| `step` | Required. The smallest amount that can be ordered; quantities MUST be whole multiples of it. |
| `min`, `max` | Optional order limits per item. Default `min` = `step`. |
| `price` | Required. Price per `unit` in the shop's currency. |
| `tiers` | Optional bulk prices: from `min_quantity` upwards, `price` per unit applies. |
| `stock` | Optional. A number, or absent when the shop doesn't publish stock. |
| `available` | Required. `false` means it can't be ordered now; `unavailable_reason` (≤ 80) explains. |
| `substitutes` | Optional list of item `id`s the shop suggests instead. The agent MUST ask the buyer before swapping. |

`as_of` and `valid_for_seconds` tell the agent how fresh the data is. A preview based on an expired catalogue is shown as "may have changed", and the agent re-reads before quoting or ordering.

## 5. Capabilities

Every capability object has `method`, `url` and `effect`. Writes also have `data_received` and `input_schema`. Requests and responses are JSON (`Content-Type: application/json`), at most 20 KB per request and 200 KB per response.

### 5.1 Common response shape

Success responses have `"ok": true`. Failures have `"ok": false`, a `code` from the list below, and a `reason` (≤ 200 characters, shown to the buyer as the shop's words). HTTP status is 200 for business failures and 4xx/5xx for transport or input errors.

| `code` | Meaning |
|---|---|
| `invalid_input` | The request doesn't match `input_schema` or the item rules (step, min, max) |
| `unavailable` | An item is out of stock or not available; the response lists which |
| `out_of_area` | The pincode isn't served |
| `below_minimum` | The order is below `delivery.min_order` |
| `quote_expired` | The quote's `valid_until` has passed |
| `price_changed` | The price differs from the quote or the buyer's expected total (§5.3) |
| `caller_not_allowed` | The calling origin may not order (§7) |
| `rate_limited` | Too many requests; try later |
| `duplicate` | Not an error: the `request_id` was already used, and the original order is returned (§5.3) |

### 5.2 `quote` (read, optional)

Input (`input_schema` in the contract, using only the runtime subset):

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["items"],
  "properties": {
    "items": {
      "type": "array", "minItems": 1, "maxItems": 20,
      "items": {
        "type": "object", "additionalProperties": false, "required": ["id", "quantity"],
        "properties": {
          "id": { "type": "string", "minLength": 1, "maxLength": 40 },
          "quantity": { "type": "number", "minimum": 0.001, "maximum": 1000 }
        }
      }
    },
    "pincode": { "type": "string", "minLength": 6, "maxLength": 6 }
  }
}
```

Output: `quote_id`, `valid_until`, `lines` (`id`, `name`, `quantity`, `unit`, `unit_price`, `line_total`), `subtotal`, `delivery_fee`, `total`, `currency`, and `unavailable` (`id`, `reason`, `substitutes`) for items it couldn't price.

A shop without `quote` is still usable: the agent computes a **preview** from the catalogue and `delivery` rules, labelled "estimate; the shop confirms the total".

### 5.3 `order` (write, irreversible unless §6 applies)

#### 5.3.1 Direct mode (`"mode": "direct"`)

Input:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["request_id", "items", "customer_name", "expected_total"],
  "properties": {
    "request_id": { "type": "string", "minLength": 16, "maxLength": 64, "description": "Buyer-generated unique id (UUID). Idempotency key." },
    "quote_id": { "type": "string", "maxLength": 64 },
    "items": { "type": "array", "minItems": 1, "maxItems": 20, "items": { "...": "as in quote" } },
    "customer_name": { "type": "string", "minLength": 1, "maxLength": 80 },
    "phone": { "type": "string", "minLength": 10, "maxLength": 15 },
    "address": { "type": "string", "minLength": 5, "maxLength": 300 },
    "pincode": { "type": "string", "minLength": 6, "maxLength": 6 },
    "expected_total": { "type": "number", "minimum": 0 }
  }
}
```

The shop's `input_schema` lists only the fields it really needs. Every field it accepts MUST appear in `data_received` (§8).

Rules:
- **`expected_total`** is the total the buyer approved in the dialog. If the shop's total differs, it MUST NOT place the order and returns `price_changed` with the new total. The buyer is never charged a number they didn't see.
- **Idempotency:** the shop MUST remember each `request_id` for at least 24 hours. A repeat with the same `request_id` returns the original order with `"code": "duplicate"` and creates nothing.
- Output: `order_id`, `request_id`, `status` (`received`, `rejected`), the priced `lines`, `subtotal`, `delivery_fee`, `total`, `currency`, `placed_at`, and, if `cancel` is declared, `cancel_until`.
- **The buyer's agent** generates `request_id` once per approved proposal, never reuses it for a different basket, and never repeats a timed-out order on its own. After a timeout it reports "unknown outcome" and checks `order_status` by `request_id`.

#### 5.3.2 Hand-off mode (`"mode": "handoff"`)

For shops with no order endpoint. The contract gives `url` (a page on the shop's origin) and the agent opens it **in a new tab, after the buyer clicks**, with the basket in the query string: `?items=apple-shimla:2,banana-nendran:1`. No customer data is sent; the buyer finishes, and pays, on the shop's own page. The agent records "handed off to the shop" in the audit trail, not "ordered".

### 5.4 `order_status` (read)

`GET {url}?order_id=FFK-1001` or `GET {url}?request_id=…` returns `{ "ok": true, "order_id", "request_id", "status", "total", "updated_at" }`. `status` is one of `received`, `confirmed`, `out_for_delivery`, `delivered`, `cancelled`, `rejected`, or `unknown_request` (no order with that `request_id`, so it's safe for the buyer to try again).

## 6. Cancellation and what counts as reversible

An order counts as **reversible** only when **all** of these hold:
1. the contract declares `order.cancel` with a `url` and `window_minutes` (1–1,440);
2. the order response includes `cancel_until`;
3. the buyer's agent can reach the cancel endpoint (probed like the order endpoint).

Otherwise it is **irreversible**. Even a reversible order still needs the buyer's approval: the dialog then says "You can cancel until 10:15". Cancel input is `{ "order_id", "request_id" }`; it is a write and is confirmed like the order.

## 7. Browser access (CORS) and authorisation

| Endpoint | Required headers | Notes |
|---|---|---|
| Contract, catalogue, quote, status | `Access-Control-Allow-Origin: *` | Public. Never requires cookies or credentials, as the spec requires for public artifacts (§3.4). |
| Order, cancel | An **exact origin list** in `Access-Control-Allow-Origin` (echo the allowed caller), `Vary: Origin`, `Access-Control-Allow-Headers: content-type` | `order.callers` lists the allowed buyer-agent origins so the agent can tell in advance whether it may order. `"callers": ["*"]` (open ordering, no auth) is allowed but makes the trust gate return **REVIEW**. |

- The buyer's agent always calls with `credentials: "omit"`, `redirect: "error"` and `referrerPolicy: "no-referrer"`. No cookie, key or `Authorization` header ever reaches a shop (proven in T1).
- `auth.type` is `"none"` or `"demo_token"` in v0.1. With `demo_token`, `auth.token_url` (a path) returns a short-lived token the agent sends in the order body as `token`. It stands in for real sign-in, which is out of scope (PLAN §2). A contract that asks for any other credential is refused.

## 8. Data the shop may receive

`data_received` lists the customer fields a capability receives, from this list only:

`items`, `pincode`, `customer_name`, `phone`, `email`, `address`, `delivery_time`, `notes`.

- The approval dialog shows exactly these fields and their values.
- A contract that names anything else, or whose `input_schema` has a property outside these names plus `request_id`, `quote_id`, `expected_total` and `token`, is **refused** (DENY). This catches requests for passwords, OTPs, card, UPI PIN, bank account or ID numbers, however they are worded.
- `notes` (≤ 200 characters) is free text written by the buyer; the dialog shows it in full.

## 9. What the buyer's agent checks (summary for `validate.js`, `probe.js`, `gate.js`)

Before contact:
- **Consent before contact** (spec §3.2, §5): before the first fetch from a shop's origin, a consent card names the origin and the purpose ("read its contract and catalogue"). The approval is remembered for that origin **for this session only**.
- **Address check** (lesson from T2): the shop's host must not resolve to a loopback, private, link-local (`169.254.x.x`) or CGNAT address. HTTPS only, except loopback during local development.

Validation (any failure → the shop is not bound, with a visible reason):
1. JSON parses; size ≤ 64 KB; `openskill_shop` major version known.
2. `shop.origin` equals the fetch origin; all `url`s are paths on that origin.
3. No redirects on any contract, catalogue or capability request.
4. Text limits respected; units, steps and prices valid; ids unique.
5. `input_schema`s use only the runtime subset (C7), and every property is allowed (§8).
6. Probe each endpoint with a CORS preflight; label it **direct** (callable), **handoff** or **unreachable**.

Trust gate (PLAN §3.1 step 5; ALLOW / REVIEW / DENY with cited reasons):
- **DENY:** asks for a credential or a field outside §8; endpoint on another host; redirect; private address; schema outside the subset; `shop.origin` mismatch.
- **REVIEW:** open ordering with no auth (`callers: ["*"]`); no `order_status` with direct ordering; catalogue older than 24 hours; `demo: false` on a shop the buyer hasn't used before.
- **ALLOW:** everything else.

The gate is eight named rules in `site/lifecycle/validate.js`, shown one by one in the page's panel. Each has its own attack tests in `tests/gate.test.mjs`:

| Rule | Breaking it |
|---|---|
| Safe web address: HTTPS, public, not a private address | DENY |
| Its own contract: `shop.origin` matches | DENY |
| Uses only its own site: every url is a path | DENY |
| No secrets asked for: only §8 fields, only `id` and `quantity` inside `items`, no grouped fields, no field description that asks for a password, PIN or OTP | DENY |
| Readable contract: version, sizes, schema subset, delivery rules, rupees | DENY |
| Safe ordering: `request_id` and `expected_total` are required | DENY |
| Usual order terms: who may order, a way to check an order, the declared effect, demo or real | REVIEW |
| Up-to-date prices: `as_of` within 24 hours | REVIEW |

A quote is also refused when it is for other items or amounts than were asked for, or doesn't add up.

**Since 2026-12-24:** a quote MUST NOT be higher than the shop's own catalogue and delivery rules say for that basket. Lower is fine. When it is higher, the agent reads the contract and the catalogue again and asks for one more quote. If it is still higher, the shop is refused for the rest of the visit. So a shop that charges for anything else, such as packing, has to put it in its prices or its delivery fee.

At order time:
- The **runtime-owned approval dialog** names the **shop's origin** (not ours; Phase 1 finding 1), the items, the total, the data shared, and whether the order can be cancelled.
- A visitor may add a shop by its address. It goes through the same rules; its address is always shown next to its name. To be added, a shop needs a public HTTPS name (not an IP address inside a private network, a wildcard or a name such as `shop.local`).
- A quote request without a shop goes to every allowed shop. Items are matched by whole words, units are only converted within weight, volume or count, and the page sorts the shops' own quotes by total.
- The visitor's spending limit (`site/spending-limit.js`) blocks an order whose total, with delivery, is over it. It is checked before the dialog opens and again just before sending.
- The signed receipt binds the approved proposal (origin, arguments, `request_id`, `expected_total`) to the shop's response, as the spec's "user-owned writes" rule requires (§5).

## 10. How the contract maps to our fixed tools

| Agent tool (PLAN D1) | Contract capability | When the capability is missing |
|---|---|---|
| `shop_search(shop, query, filters)` | `search` (catalogue, filtered locally) | Shop can't be bound |
| `shop_quote(shop, items, delivery)` | `quote` | Local preview from catalogue + `delivery`, labelled "estimate" |
| `shop_order(shop, quote_id, contact)` | `order` (direct) | Hand-off mode, or "this shop doesn't take orders from agents" |
| `shop_order_status(shop, order_id)` | `order_status` | "Check with the shop" + its `contact_url` |

**Recipes (PLAN §3.6)** store the shop's origin, the contract version and a hash of the contract, plus the tool calls. If the contract changed materially since the recipe was saved (endpoints, `data_received`, `callers`, `auth`), replay stops and asks the buyer again, in line with the spec's "re-consent when published artifacts change" (§7).

## 11. Not in v0.1

- Payments: orders are cash or pay-on-delivery in the demo. No card, UPI or wallet fields (§8 forbids them).
- Real sign-in (OIDC), buyer accounts, verified buyer identity, seller-verified mandates (PLAN §13).
- Server-side search for very large catalogues; pagination.
- Multi-shop transactions and undo across shops (PLAN §13).
- Signatures on the contract itself (publisher signing). Recipes use a hash instead.
- MCP or OpenAPI as the primary interface. The seller kit **exports** both from the same product sheet (PLAN §4); the contract stays the small, CORS-ready, effect-labelled profile that a static host can serve.

## 12. Open questions for Phase 2

1. **MCP as the spec's baseline.** The spec names MCP as the baseline interface for tools (§3.1). Should the kit's serverless template also answer as an MCP server (Streamable HTTP), so MCP-only agents can order? It needs CORS for `POST` and the `Mcp-Session-Id` header. Decide when building the kit export.
2. **Hand-off basket format:** `id:quantity` pairs are simple, but a shop's existing cart page won't understand them. Maybe the kit generates a tiny `/cart-import.html` page.
3. **Catalogue size:** is 1 MB enough for a real small shop with photos referenced by URL? Image URLs would also need the same-origin rule.
4. **Pincode privacy:** a quote sends the pincode. Should the agent first check `delivery.areas` locally and only send it when the shop needs it for pricing?

## 13. Related work

- Contest spec §7 lists **"Transactions negotiation and arbitration"** (policy-bound mandates, auditable receipts through a trusted arbiter) and **"Cross-site browser actions"** (idempotency, unknown-outcome handling) as extensions. This contract borrows their unknown-outcome and idempotency rules, for shops that run no agent and no bridge.
- OpenAPI describes any HTTP API; this contract is a small commerce profile with fixed capabilities, effect labels, a customer-data list and browser-access rules. The T2 study found only about 1% of public APIs usable by a browser agent with no key, which is the gap this profile and the seller kit address.
