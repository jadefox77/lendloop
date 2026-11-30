// Fails (exit 1) if anything that looks like a secret is tracked by git.
// Runs locally (`npm run check:secrets`) and in CI before tests.
// It prints only a masked preview, so the scan itself never leaks a secret.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

const SKIP = /(^|\/)package-lock\.json$|\.(png|jpe?g|gif|ico|webp|svg|woff2?|zip)$/i;
const FORBIDDEN_FILES = /(^|\/)(\.env(\.local|\.production|\.development)?|n8n\.env)$/;

const rules = [
  ["Clerk secret key", /\bsk_(live|test)_[A-Za-z0-9]{10,}/],
  ["Long hex string (HMAC / encryption key?)", /\b[a-f0-9]{64,}\b/i],
  ["Secret assignment with a value", /\b[A-Z0-9_]*(SECRET|ENCRYPTION_KEY|API_KEY|TOKEN)\s*[=:]\s*["']?[A-Za-z0-9+/_\-]{16,}/],
  ["Private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["n8n stored credential reference", /"credentials"\s*:\s*\{/],
];

// Places where a long hex string is expected and not secret
// (e.g. a published test vector in a unit test).
const ALLOW = [/RFC 4231/];

const mask = (s) => (s.length <= 8 ? "****" : `${s.slice(0, 4)}… (${s.length} chars)`);
const hits = [];

for (const file of files) {
  if (FORBIDDEN_FILES.test(file)) {
    hits.push(`${file}: this file must never be committed (add it to .gitignore and git rm --cached it)`);
    continue;
  }
  if (SKIP.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue; // deleted in the working tree
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const [name, re] of rules) {
      const m = line.match(re);
      if (!m) continue;
      const context = lines.slice(Math.max(0, i - 2), i + 1).join("\n");
      if (ALLOW.some((a) => a.test(context))) continue;
      hits.push(`${file}:${i + 1}: ${name}: ${mask(m[0])}`);
    }
  });
}

if (hits.length) {
  console.error(`Possible secrets found in ${hits.length} place(s):\n  ` + hits.join("\n  "));
  console.error("\nMove the value to .env.local, n8n.env or `npx convex env set`, then rotate it.");
  process.exit(1);
}
console.log(`No secrets found in ${files.length} tracked files.`);
