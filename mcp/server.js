#!/usr/bin/env node
/* ---------------------------------------------------------
   Serveur MCP local (stdio) d'Arcmates, sans dépendance : JSON-RPC 2.0, un
   message par ligne. Déclaré dans .mcp.json, lancé par Claude.
--------------------------------------------------------- */

const readline = require("node:readline");
const { createTools, TOOL_DEFINITIONS } = require("./tools.js");

const INSTRUCTIONS = "Frise chronologique Arcmates. Avant d'écrire, montrer à l'utilisateur ce qui sera créé ou modifié et attendre son accord, sauf s'il a demandé de faire directement. Ne pas inventer une date ou des participants manquants : demander.";

const tools = createTools();
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

async function handle({ id, method, params = {} }) {
  if (id === undefined) return; // notification : pas de réponse

  if (method === "initialize") {
    return send({ id, result: {
      protocolVersion: params.protocolVersion || "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "arcmates", version: "1.0.0" },
      instructions: INSTRUCTIONS
    } });
  }
  if (method === "ping") return send({ id, result: {} });
  if (method === "tools/list") return send({ id, result: { tools: TOOL_DEFINITIONS } });
  if (method === "tools/call") {
    if (!TOOL_DEFINITIONS.some((t) => t.name === params.name)) {
      return send({ id, error: { code: -32602, message: `Outil inconnu : ${params.name}` } });
    }
    try {
      const result = await tools[params.name](params.arguments || {});
      return send({ id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
    } catch (err) {
      return send({ id, result: { content: [{ type: "text", text: err.message }], isError: true } });
    }
  }
  send({ id, error: { code: -32601, message: `Méthode inconnue : ${method}` } });
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); }
  catch { return send({ id: null, error: { code: -32700, message: "JSON invalide" } }); }
  handle(message);
});
