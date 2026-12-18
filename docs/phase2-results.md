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
