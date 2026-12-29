// Builds the page's Content-Security-Policy: the browser may contact only this site, the
// shops in its directory and the AI providers listed here. Used by the dev server and by
// the build for hosting, so both send the same rules.

// The providers the runtime's settings offer, by the address the browser calls.
export const AI_PROVIDERS = [
  "https://api.groq.com",
  "https://generativelanguage.googleapis.com",
  "https://api.openai.com",
  "https://api.anthropic.com",
  "https://openrouter.ai",
  // Otari: its sign-in, then its two regions. A key works in one region only.
  "https://otari.ai",
  "https://api.otari.ai",
  "https://eu.api.otari.ai",
];

/**
 * Put the allowed addresses into the page's CSP meta tag.
 *
 * :param html: A page of ours as written, whose connect-src is exactly 'self'.
 * :param origins: Shop and AI provider origins to allow.
 * :return: The page with the filled-in policy.
 * :raises Error: When the page's policy is not the expected one, or an origin is not plain.
 */
export function withAllowlist(html, origins) {
  const marker = "connect-src 'self';";
  if (html.split(marker).length !== 2) throw new Error("The page must have exactly one \"connect-src 'self';\"");
  for (const origin of origins) {
    if (new URL(origin).origin !== origin) throw new Error(`Not a plain origin: ${origin}`);
  }
  return html.replace(marker, `connect-src 'self' ${[...new Set(origins)].join(" ")};`);
}
