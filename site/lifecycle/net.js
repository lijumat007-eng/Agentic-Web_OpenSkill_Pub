// Every request this page makes to a shop goes through here.
const BASE = { mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" };

/**
 * Call a path on a shop's own origin and read its JSON.
 *
 * :param origin: The shop's origin.
 * :param path: A path from its contract.
 * :param options.init: Extra fetch options (method, body, headers).
 * :param options.timeoutMs: How long to wait.
 * :param options.maxChars: Largest response accepted.
 * :param options.signal: The runtime's own abort signal, if any.
 * :return: The parsed body.
 * :raises Error: When the path leaves the shop, the call fails or the body is not JSON.
 */
export async function shopJson(origin, path, { init = {}, timeoutMs = 8000, maxChars = 200000, signal } = {}) {
  const url = new URL(path, origin);
  if (!/^\/(?!\/)[^\s\\]*$/.test(path) || url.origin !== origin) throw new Error("Refused: that address is outside the shop's own site.");
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, { ...BASE, ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const text = await response.text();
  if (text.length > maxChars) throw new Error("The shop's answer is too large.");
  if (!response.ok) throw new Error(`The shop answered HTTP ${response.status}.`);
  try { return JSON.parse(text); } catch { throw new Error("The shop's answer is not JSON."); }
}

/**
 * Ask the browser whether this page may call an endpoint, without sending any data:
 * an OPTIONS request needs the shop's CORS approval first, exactly like the real call.
 *
 * :return: True when the browser allowed the call.
 */
export async function canCall(origin, path) {
  try {
    const url = new URL(path, origin);
    if (url.origin !== origin) return false;
    await fetch(url, { ...BASE, method: "OPTIONS", signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
}
