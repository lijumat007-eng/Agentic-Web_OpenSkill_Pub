// Keeps the shop's orders in Firestore through its REST API, with no npm packages.
// On Cloud Run the access token comes from Google's metadata server, so there is no key file.
// An order holds no name, phone or address: the shop checks those fields and drops them.
import { createHash } from "node:crypto";

const METADATA = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

/**
 * An order store with the three calls worker.js needs.
 *
 * :param project: Google Cloud project id.
 * :param keepSeconds: Age after which a record no longer counts (and Firestore may delete it).
 * :param collection: Where the records go. Expiry needs a TTL policy on it.
 * :param api: Base address of the Firestore API; tests point it at a local stand-in.
 * :param token: Function returning an access token; tests replace it.
 * :return: {get, create, drop}.
 */
export function firestoreStore({ project, keepSeconds, collection: name = "shop_records", api = "https://firestore.googleapis.com", token = metadataToken() }) {
  const collection = `${api}/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents/${name}`;
  // Keys contain text chosen by the caller, so the document name is always a hash.
  const id = (key) => createHash("sha256").update(key).digest("hex");
  const call = async (url, method, body) => fetch(url, {
    method, redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${await token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
  const failed = (what, response) => new Error(`Firestore ${what} failed: HTTP ${response.status}`);

  const read = async (key) => {
    const response = await call(`${collection}/${id(key)}`, "GET");
    if (response.status === 404) return null;
    if (!response.ok) throw failed("read", response);
    const { fields } = await response.json();
    return { value: JSON.parse(fields.json.stringValue), expired: Date.parse(fields.expires_at.timestampValue) < Date.now() };
  };
  const drop = async (key) => {
    const response = await call(`${collection}/${id(key)}`, "DELETE");
    if (!response.ok && response.status !== 404) throw failed("delete", response);
  };
  const create = async (key, value) => {
    const expires = new Date(Date.now() + keepSeconds * 1000).toISOString();
    const fields = { json: { stringValue: JSON.stringify(value) }, expires_at: { timestampValue: expires } };
    const response = await call(`${collection}?documentId=${id(key)}`, "POST", { fields });
    if (response.status === 409) return false;
    if (!response.ok) throw failed("create", response);
    return true;
  };
  return {
    drop, create,
    // Firestore deletes expired records within about a day, so check the time here too.
    get: async (key) => { const found = await read(key); return found && !found.expired ? found.value : null; },
  };
}

function metadataToken() {
  let saved = { value: "", until: 0 };
  return async () => {
    if (Date.now() < saved.until) return saved.value;
    const response = await fetch(METADATA, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`No access token: HTTP ${response.status}`);
    const { access_token, expires_in } = await response.json();
    saved = { value: access_token, until: Date.now() + (expires_in - 120) * 1000 };
    return access_token;
  };
}
