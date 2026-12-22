// One-time approval links. A link stands for one exact basket at one shop, at one total. It can
// be decided once, by the buyer, within ten minutes. The basket is kept here and never in the
// link, so changing a link only makes it unknown. No name, phone or address is ever stored.
import { randomBytes, randomUUID } from "node:crypto";

export const LINK_MINUTES = 10;
export const KEEP_SECONDS = 24 * 3600; // so an assistant can still ask what happened
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** A store for this computer and for tests, with the same three calls as firestoreStore(). */
export function memoryStore() {
  const kept = new Map();
  return {
    get: async (key) => (kept.has(key) ? JSON.parse(kept.get(key)) : null),
    create: async (key, value) => !kept.has(key) && Boolean(kept.set(key, JSON.stringify(value))),
    drop: async (key) => { kept.delete(key); },
  };
}

export class Links {
  /** :param db: {get, create}; create() must be false when the key already exists. */
  constructor(db, now = Date.now) {
    this.db = db;
    this.now = now;
  }

  /** :param order: {shop, origin, items, pincode, lines, delivery_fee, total}. :return: {token, expires_at}. */
  async prepare(order) {
    const token = randomBytes(24).toString("base64url");
    const expires_at = new Date(this.now() + LINK_MINUTES * 60000).toISOString();
    if (!await this.db.create(`link:${token}`, { ...order, request_id: randomUUID(), expires_at })) throw new Error("The link could not be made. Try again.");
    return { token, expires_at };
  }

  /** :return: {state, link}, where state is unknown, waiting, expired, approved or declined. */
  async read(token) {
    const link = TOKEN.test(token) ? await this.db.get(`link:${token}`) : null;
    if (!link) return { state: "unknown" };
    const decided = await this.db.get(`decision:${token}`);
    if (decided) return { state: decided.decision, link };
    return { state: this.now() < Date.parse(link.expires_at) ? "waiting" : "expired", link };
  }

  /**
   * Record the buyer's one decision. Of two clicks at the same moment, only one wins.
   *
   * :param decision: "approved" or "declined".
   * :return: {ok: true, request_id?} or {ok: false, state}.
   */
  async decide(token, decision) {
    if (!["approved", "declined"].includes(decision)) return { ok: false, state: "unknown" };
    const { state, link } = await this.read(token);
    if (state !== "waiting") return { ok: false, state };
    if (!await this.db.create(`decision:${token}`, { decision, at: new Date(this.now()).toISOString() })) return { ok: false, state: (await this.read(token)).state };
    return { ok: true, ...(decision === "approved" ? { request_id: link.request_id } : {}) };
  }
}
