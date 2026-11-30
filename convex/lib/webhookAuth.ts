import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { hmacSha256Hex, timingSafeEqual } from "./hmac";

/** Requests more than 5 minutes older or newer than our clock are refused. */
export const MAX_SKEW_SECONDS = 300;

/**
 * Exactly what n8n signs for a call into Convex. The method and path are
 * part of it, so a signature for GET /n8n/overdue can't be replayed against
 * POST /n8n/reminder-status, and the nonce makes every request unique.
 */
export function n8nSignedMessage(
  timestamp: string,
  nonce: string,
  method: string,
  path: string,
  rawBody: string,
): string {
  return `${timestamp}.${nonce}.${method.toUpperCase()}.${path}.${rawBody}`;
}

/**
 * Verifies a signed n8n -> Convex request. Order matters:
 * 1. cheap format checks, 2. timestamp window, 3. HMAC (constant-time),
 * 4. only then record the nonce, so unsigned junk can't fill the nonce table.
 * Every failure returns the same 401 so callers learn nothing about why.
 */
export async function verifyN8nRequest(
  ctx: ActionCtx,
  request: Request,
  rawBody: string,
): Promise<boolean> {
  const secret = process.env.N8N_TO_CONVEX_SECRET;
  if (!secret) return false;

  const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
  const nonce = request.headers.get("x-lendloop-nonce") ?? "";
  const signature = request.headers.get("x-lendloop-signature") ?? "";
  if (!/^\d{10}$/.test(timestamp)) return false;
  if (!/^[A-Za-z0-9-]{16,64}$/.test(nonce)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) return false;

  const path = new URL(request.url).pathname;
  const expected = `sha256=${await hmacSha256Hex(
    secret,
    n8nSignedMessage(timestamp, nonce, request.method, path, rawBody),
  )}`;
  if (!timingSafeEqual(signature, expected)) return false;

  // Single use: a captured request replayed inside the window is refused here.
  return await ctx.runMutation(internal.webhooks.consumeNonce, {
    nonce,
    expiresAt: (Number(timestamp) + MAX_SKEW_SECONDS) * 1000,
  });
}
