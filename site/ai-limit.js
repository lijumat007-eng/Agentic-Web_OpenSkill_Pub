// Waits out an AI provider's per-minute limit instead of failing the visitor's message.
// A 429 means the provider did not run the request, so sending the same one again can't
// repeat anything; tools run on this page, between requests. Headers (the key) are passed
// on unread.
const LONGEST_MS = 65_000; // a per-minute limit clears within this; a daily one doesn't
const BUSY_MS = 8_000; // for "retry shortly", which names no time
const TRIES = 4;

/** The milliseconds until the provider would answer again, or null when it doesn't say. */
function askedMs(text, header) {
  if (/RequestsPerDay/.test(text)) return Infinity; // Google names a short wait here that doesn't help
  const said = String(text).match(/(?:try again|retry) in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
  if (said && (said[1] || said[2] || said[3])) {
    return Number(said[1] || 0) * 3_600_000 + Number(said[2] || 0) * 60_000 + Number(said[3] || 0) * (said[4]?.toLowerCase() === "ms" ? 1 : 1000);
  }
  if (/^\d+$/.test(header || "")) return Number(header) * 1000;
  // OpenRouter writes the moment, in milliseconds since 1970, into the reply itself.
  const reset = String(text).match(/"x-ratelimit-reset"\s*:\s*"?(\d{13})\b/i);
  if (reset) return Math.max(0, Number(reset[1]) - Date.now());
  return /retry shortly/i.test(text) ? BUSY_MS : null;
}

/**
 * How long to wait before sending the same request again.
 *
 * :param text: The 429 reply's body.
 * :param header: Its Retry-After header, when the browser may read it.
 * :return: Milliseconds, or null when it doesn't say or waiting here won't help.
 */
export function waitMs(text, header) {
  const ms = askedMs(text, header);
  // A little extra, so the retry isn't a moment too early.
  return ms !== null && ms <= LONGEST_MS ? Math.ceil(ms) + 500 : null;
}

/**
 * Whether the visitor's allowance is used up, for the day or until they pay, so that
 * "wait a minute" would be wrong advice.
 *
 * :param status: The reply's HTTP status.
 * :param text: Its body.
 * :param header: Its Retry-After header, when the browser may read it.
 * :return: True only when the reply says so. An unclear one gives false.
 */
export function isUsedUp(status, text, header) {
  if (status === 402) return true;
  return status === 429 && waitMs(text, header) === null && (askedMs(text, header) > LONGEST_MS || /per.?day|daily|quota|credit|balance/i.test(text));
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
});

/**
 * Wrap fetch so AI requests wait and try again after a per-minute limit.
 *
 * :param realFetch: The fetch to use.
 * :param onWait: Called with the milliseconds before each wait, and with 0 after it.
 * :param onUsedUp: Called when the allowance is used up and waiting here won't help.
 * :return: A fetch. Every other request and reply passes through unchanged.
 */
export function patientFetch(realFetch, onWait, onUsedUp = () => {}) {
  return async (input, init) => {
    const isAiCall = init?.method === "POST" && typeof init.body === "string" && new URL(String(input?.url || input), location.href).pathname.endsWith("/chat/completions");
    for (let tries = 1; ; tries++) {
      const response = await realFetch(input, init);
      if (!isAiCall || ![402, 429].includes(response.status)) return response;
      const reply = [await response.clone().text().catch(() => ""), response.headers.get("retry-after")];
      if (isUsedUp(response.status, ...reply)) onUsedUp();
      const ms = response.status === 429 && tries < TRIES ? waitMs(...reply) : null;
      if (ms === null) return response;
      onWait(ms);
      try { await sleep(ms, init.signal); } finally { onWait(0); }
    }
  };
}
