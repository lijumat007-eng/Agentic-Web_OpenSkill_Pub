// Shops a visitor adds by address. The list lives in a cookie in that visitor's browser, so
// the site's server can unblock exactly those addresses when it sends the page, and nobody
// else's page changes. Used by the page and by the server (hosting/site-server.mjs).
// Only the visitor's own controls write the cookie: no agent tool and no link can.
import { addressProblem } from "./lifecycle/validate.js";

const COOKIE = "openskill-added-shops";
const KEEP_DAYS = 30;
export const MAX_ADDED = 3;

/**
 * The added shops in a cookie header. Anything that isn't a usable address is left out, so
 * a damaged cookie can only block more.
 *
 * :param cookies: A Cookie header, or document.cookie.
 * :param options.allowLoopback: As in addressProblem().
 * :return: Origins, at most MAX_ADDED.
 */
export function readAdded(cookies, options = {}) {
  const raw = String(cookies || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return [];
  let text;
  try { text = decodeURIComponent(raw.slice(COOKIE.length + 1)); } catch { return []; }
  return [...new Set(text.split(" "))].filter((origin) => origin && !addressProblem(origin, options)).slice(0, MAX_ADDED);
}

/** The cookie that keeps these origins, for document.cookie. No origins deletes it. */
export function addedCookie(origins, { secure }) {
  // Lax, not Strict: a visitor who follows a link to this site should still have their shops.
  return `${COOKIE}=${encodeURIComponent(origins.join(" "))}; Path=/; Max-Age=${origins.length ? KEEP_DAYS * 86400 : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/**
 * The shop's origin from what a person typed or pasted, such as "shop.example/menu".
 *
 * :return: {origin}, or {problem} in plain words.
 */
export function typedAddress(text, options = {}) {
  const typed = String(text).trim();
  if (!typed) return { problem: "Enter the shop's web address." };
  const scheme = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(typed) ? "http" : "https";
  let origin;
  try {
    origin = new URL(/^https?:\/\//i.test(typed) ? typed : `${scheme}://${typed}`).origin;
  } catch {
    return { problem: "That is not a web address. It should look like https://shop.example" };
  }
  const problem = addressProblem(origin, options);
  return problem ? { problem } : { origin };
}

/**
 * Let the page contact these shops too, by adding them to its address allowlist.
 *
 * :param html: The page, with its connect-src already filled in by the build.
 * :param origins: From readAdded(), so each is a plain origin.
 * :raises Error: When the page has no such allowlist.
 */
export function unblock(html, origins) {
  const parts = html.split("connect-src 'self' ");
  if (parts.length !== 2) throw new Error("The page has no address allowlist to add to.");
  return parts.join(`connect-src 'self' ${origins.map((o) => `${o} `).join("")}`);
}
