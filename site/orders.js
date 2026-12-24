// The orders placed in this browser, so that a reload or the other shopping page doesn't forget
// them. Kept only here, for as long as the shops keep theirs: what was bought, where, and the
// order number. Never a name, phone number or address. No agent tool can write here.
const KEY = "openskill-orders-v1";
const KEEP_MS = 2 * 24 * 3600 * 1000;
const MOST = 20;

/** Something else on this site may have written there, so only a proper order counts. */
const isOrder = (o) => Boolean(o) && [o.shop, o.origin, o.request_id].every((v) => typeof v === "string")
  && (o.order_id === undefined || /^[A-Za-z0-9-]{1,40}$/.test(o.order_id)) && Array.isArray(o.lines) && o.lines.every(Boolean) && Number.isFinite(o.total);

export class OrderBook {
  /**
   * :param storage: Returns the Storage to use. It may throw, when the browser allows none;
   *   then the orders last as long as the page.
   * :param now: The clock.
   */
  constructor(storage, now = Date.now) {
    this.storage = storage;
    this.now = now;
    this.unsaved = null; // used instead of storage once a write fails
  }

  /**
   * :return: [{shop, origin, request_id, order_id?, lines, total, status_url?, at}], newest last.
   *   One without an order_id may or may not have reached the shop.
   */
  read() {
    let all = this.unsaved;
    if (!all) {
      try { all = JSON.parse(this.storage().getItem(KEY)); } catch { all = null; }
    }
    return (Array.isArray(all) ? all : []).filter((o) => isOrder(o) && this.now() - o.at < KEEP_MS);
  }

  add(order) { this.write([...this.read(), { ...order, at: this.now() }].slice(-MOST)); }

  clear() { this.write([]); }

  write(all) {
    this.unsaved = null;
    try { this.storage().setItem(KEY, JSON.stringify(all)); } catch { this.unsaved = all; }
  }
}
