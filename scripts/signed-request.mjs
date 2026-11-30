// Sends a signed request to Convex the same way n8n does. Handy for testing
// and for showing replay protection in a demo.
//
//   node --env-file=n8n.env scripts/signed-request.mjs GET /n8n/overdue
//   node --env-file=n8n.env scripts/signed-request.mjs POST /n8n/reminder-status '{"loanId":"...","date":"2026-12-01","status":"sent"}'
//   add --replay to send the identical request twice (the second must get 401)
//
// Reads N8N_TO_CONVEX_SECRET from the env file and never prints it.
import { createHmac, randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const replay = args.includes("--replay");
const [method = "GET", path = "/n8n/overdue", body = ""] = args.filter((a) => a !== "--replay");
const secret = process.env.N8N_TO_CONVEX_SECRET;
const base = process.env.CONVEX_LOCAL_SITE_URL ?? "http://127.0.0.1:3211";
if (!secret) throw new Error("N8N_TO_CONVEX_SECRET is not set (use --env-file=n8n.env)");

const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = randomUUID();
const signature =
  "sha256=" +
  createHmac("sha256", secret)
    .update(`${timestamp}.${nonce}.${method.toUpperCase()}.${path}.${body}`)
    .digest("hex");

const send = async () => {
  const res = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": timestamp,
      "x-lendloop-nonce": nonce,
      "x-lendloop-signature": signature,
    },
    body: method === "GET" ? undefined : body,
  });
  console.log(res.status, await res.text());
};

await send();
if (replay) await send();
