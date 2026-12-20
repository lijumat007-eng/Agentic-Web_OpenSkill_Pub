// The visitor's spending limit: the most one order may cost, delivery included. The page
// enforces it twice, before the order dialog opens and again just before sending. It only
// ever blocks; it never replaces the dialog. No agent tool can read or change it.
const KEY = "openskill-spending-limit-v1";
export const MAX_LIMIT = 1_000_000;

export class SpendingLimit {
  /** :param storage: Returns the Storage to use. It may throw, when the browser allows none. */
  constructor(storage) {
    this.storage = storage;
    // Used instead of storage once a write fails. "" means no limit.
    this.unsaved = null;
  }

  /**
   * :return: {amount: null} without a limit, {amount} in whole rupees, or
   *   {amount: 0, broken: true} for a saved value that can't be read: then every order is
   *   blocked until the visitor sets the limit again.
   */
  read() {
    let raw = this.unsaved;
    if (raw === null) {
      try { raw = this.storage().getItem(KEY); } catch { raw = null; }
    }
    if (raw === null || raw === "") return { amount: null };
    const amount = /^[1-9]\d{0,6}$/.test(raw) ? Number(raw) : NaN;
    return amount <= MAX_LIMIT ? { amount } : { amount: 0, broken: true };
  }

  /**
   * Set or remove the limit. Only the visitor's own controls call this.
   *
   * :param amount: Whole rupees from 1 to MAX_LIMIT, or null for no limit.
   * :return: False, with nothing changed, when the amount can't be used.
   */
  save(amount) {
    if (amount !== null && !(Number.isInteger(amount) && amount >= 1 && amount <= MAX_LIMIT)) return false;
    const raw = amount === null ? "" : String(amount);
    this.unsaved = null;
    try {
      if (raw) this.storage().setItem(KEY, raw);
      else this.storage().removeItem(KEY);
    } catch {
      this.unsaved = raw;
    }
    return true;
  }

  /**
   * Why an order may not go ahead.
   *
   * :param total: The order's total in rupees, delivery included.
   * :return: "" when it may, otherwise the reason in plain words.
   */
  problem(total) {
    const { amount, broken } = this.read();
    if (broken) return "The saved spending limit can't be read, so no order can be placed until it is set again.";
    // Written so that a total that isn't a number is blocked too.
    if (amount === null || total <= amount) return "";
    return `This order comes to ₹${total} with delivery, which is over the visitor's spending limit of ₹${amount}.`;
  }
}

export const spendingLimit = new SpendingLimit(() => window.localStorage);
