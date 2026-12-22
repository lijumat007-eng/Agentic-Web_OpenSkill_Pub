// For assistants on this computer that start their tools as a program: passes each message to
// the connector already running at the given address, and its answer back. Nothing else.
//   node connector/stdio.mjs http://localhost:8087/mcp
import { createInterface } from "node:readline";

const url = process.argv[2] || "http://localhost:8087/mcp";
let version = "";

async function pass(line) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const named = message.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (named || version) headers["MCP-Protocol-Version"] = named || version;
  if (named) {
    headers["Mcp-Method"] = message.method;
    if (message.params.name) headers["Mcp-Name"] = `=?base64?${Buffer.from(message.params.name).toString("base64")}?=`;
  }
  let answer;
  try {
    const response = await fetch(url, { method: "POST", headers, body: line, redirect: "error", signal: AbortSignal.timeout(60000) });
    answer = response.status === 202 ? null : await response.json();
  } catch {
    answer = message.id === undefined ? null : { jsonrpc: "2.0", id: message.id, error: { code: -32603, message: `The OpenSkill connector is not running at ${url}.` } };
  }
  if (message.method === "initialize") version = answer?.result?.protocolVersion || "";
  if (answer && message.id !== undefined) process.stdout.write(JSON.stringify({ id: message.id, ...answer }) + "\n");
}

createInterface({ input: process.stdin }).on("line", pass);
