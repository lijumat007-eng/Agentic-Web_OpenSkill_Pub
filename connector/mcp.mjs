// The Model Context Protocol, server side, for tools only. One JSON message in, one out; no
// sessions and no streams. It speaks the 2026-07-28 revision, where each request stands alone,
// and the two before it, which begin with "initialize". No network here, so tests can call it.
//   https://modelcontextprotocol.io/specification/2026-07-28

export const MODERN = "2026-07-28";
export const LEGACY = ["2025-11-25", "2025-06-18"];
const META = "io.modelcontextprotocol/";
const CACHE = { ttlMs: 300000, cacheScope: "public" };

/** Names and values may arrive Base64-encoded in a header. */
function decoded(value) {
  const inner = /^=\?base64\?(.*)\?=$/.exec(value || "");
  return inner ? Buffer.from(inner[1], "base64").toString("utf8") : value;
}

/**
 * Check a tool's arguments against the part of JSON Schema our tools use.
 *
 * :return: "" when they fit, otherwise what is wrong.
 */
export function argumentProblem(value, schema, name = "arguments") {
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return `${name} must be an object.`;
    const missing = (schema.required || []).find((k) => value[k] === undefined);
    if (missing) return `${missing} is missing.`;
    for (const [key, inner] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) return `There is no argument "${key.slice(0, 40)}".`;
      const problem = argumentProblem(inner, schema.properties[key], key);
      if (problem) return problem;
    }
    return "";
  }
  if (schema.type === "array") {
    if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) return `${name} must be a list of ${schema.minItems} to ${schema.maxItems}.`;
    return value.map((v) => argumentProblem(v, schema.items, `each of ${name}`)).find(Boolean) || "";
  }
  if (typeof value !== schema.type) return `${name} must be a ${schema.type}.`;
  if (schema.enum && !schema.enum.includes(value)) return `${name} must be one of ${schema.enum.join(", ")}.`;
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${name} is not in the right form.`;
  if (schema.type === "string" && (value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity))) return `${name} is too short or too long.`;
  if (schema.type === "number" && !(value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity))) return `${name} is out of range.`;
  return "";
}

/**
 * A message handler.
 *
 * :param info: {name, title, version} of this server.
 * :param instructions: How an assistant should use the tools.
 * :param tools: [{name, title, description, inputSchema, annotations, run}]. run(args) returns
 *   an object; {ok: false, reason} is shown to the model as a failed call.
 * :return: async (message, header) => {status, body}; header(name) gives a request header.
 */
export function mcp({ info, instructions, tools }) {
  const listed = tools.map(({ run, ...tool }) => tool);
  const capabilities = { tools: {} };

  return async (message, header = () => undefined) => {
    const id = message?.id;
    const error = (status, code, text, data) => ({ status, body: { jsonrpc: "2.0", ...(["string", "number"].includes(typeof id) ? { id } : {}), error: { code, message: text, ...(data ? { data } : {}) } } });
    if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return error(400, -32600, "Send one JSON-RPC 2.0 request.");
    if (id === undefined) return { status: 202, body: null };
    if (!["string", "number"].includes(typeof id)) return error(400, -32600, "The id must be a string or a number.");

    const { method, params = {} } = message;
    const meta = params?._meta || {};
    const inHeader = header("mcp-protocol-version");
    const inBody = meta[`${META}protocolVersion`];
    const modern = inBody !== undefined || inHeader === MODERN || method === "server/discover";
    if (modern) {
      if (typeof inBody !== "string" || !meta[`${META}clientCapabilities`] || typeof meta[`${META}clientCapabilities`] !== "object") return error(400, -32602, "The request's _meta needs the protocol version and the client's capabilities.");
      if (inHeader !== inBody) return error(400, -32020, "Header mismatch: MCP-Protocol-Version differs from the body, or is missing.");
      if (inBody !== MODERN) return error(400, -32022, "Unsupported protocol version", { supported: [MODERN], requested: inBody.slice(0, 40) });
      if (header("mcp-method") !== method) return error(400, -32020, "Header mismatch: Mcp-Method differs from the body, or is missing.");
      if (method === "tools/call" && decoded(header("mcp-name")) !== params.name) return error(400, -32020, "Header mismatch: Mcp-Name differs from the body, or is missing.");
    } else if (inHeader && !LEGACY.includes(inHeader) && method !== "initialize") {
      return error(400, -32022, "Unsupported protocol version", { supported: [MODERN, ...LEGACY], requested: inHeader.slice(0, 40) });
    }
    const result = (body, cached = false) => ({ status: 200, body: { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...body, ...(cached ? CACHE : {}), _meta: { [`${META}serverInfo`]: info } } : body } });

    if (method === "server/discover") return result({ supportedVersions: [MODERN], capabilities, instructions }, true);
    if (method === "tools/list") return result({ tools: listed }, true);
    if (method === "tools/call") {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return error(200, -32602, "There is no such tool.");
      const args = params.arguments ?? {};
      const problem = argumentProblem(args, tool.inputSchema);
      let answer;
      try {
        answer = problem ? { ok: false, reason: problem } : await tool.run(args);
      } catch (failure) {
        answer = { ok: false, reason: String(failure.message).slice(0, 1500) };
      }
      return result({ content: [{ type: "text", text: JSON.stringify(answer) }], structuredContent: answer, isError: answer.ok === false });
    }
    if (!modern && method === "initialize") return result({ protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities, serverInfo: info, instructions });
    if (!modern && method === "ping") return result({});
    return error(modern ? 404 : 200, -32601, "Method not found");
  };
}
