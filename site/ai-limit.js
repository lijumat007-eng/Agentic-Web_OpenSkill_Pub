// Waits out an AI provider's per-minute limit instead of failing the visitor's message.
// A 429 means the provider did not run the request, so sending the same one again can't
// repeat anything; tools run on this page, between requests. Headers (the key) are passed
// on unread.
const LONGEST_MS = 65_000; // a per-minute limit clears within this; a daily one doesn't
const TRIES = 4;

/**
 * How long the provider asks us to wait.
 *
 * :param text: The 429 reply's body.
 * :param header: Its Retry-After header, when the browser may read it.
 * :return: Milliseconds, or null when it doesn't say or waiting here won't help.
 */
export function waitMs(text, header) {
  const said = String(text).match(/(?:try again|retry) in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
  let ms = null;
  if (said && (said[1] || said[2] || said[3])) {
    ms = Number(said[1] || 0) * 3_600_000 + Number(said[2] || 0) * 60_000 + Number(said[3] || 0) * (said[4]?.toLowerCase() === "ms" ? 1 : 1000);
  } else if (/^\d+$/.test(header || "")) ms = Number(header) * 1000;
  // A little extra, so the retry isn't a moment too early.
  return Number.isFinite(ms) && ms !== null && ms <= LONGEST_MS ? Math.ceil(ms) + 500 : null;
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
 * :return: A fetch. Every other request and reply passes through unchanged.
 */
export function patientFetch(realFetch, onWait) {
  return async (input, init) => {
    const isAiCall = init?.method === "POST" && typeof init.body === "string" && new URL(String(input?.url || input), location.href).pathname.endsWith("/chat/completions");
    for (let tries = 1; ; tries++) {
      const response = await realFetch(input, init);
      if (!isAiCall || response.status !== 429 || tries === TRIES) return response;
      const ms = waitMs(await response.clone().text().catch(() => ""), response.headers.get("retry-after"));
      if (ms === null) return response;
      onWait(ms);
      try { await sleep(ms, init.signal); } finally { onWait(0); }
    }
  };
}
