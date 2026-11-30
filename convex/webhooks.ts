import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/** Records a nonce. Returns false if it was already used (a replay). */
export const consumeNonce = internalMutation({
  args: { nonce: v.string(), expiresAt: v.number() },
  handler: async (ctx, { nonce, expiresAt }): Promise<boolean> => {
    const seen = await ctx.db
      .query("webhookNonces")
      .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
      .unique();
    if (seen) return false;
    await ctx.db.insert("webhookNonces", { nonce, expiresAt });
    return true;
  },
});

/** Daily cleanup: a nonce is useless once its timestamp window has passed. */
export const purgeExpiredNonces = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const expired = await ctx.db
      .query("webhookNonces")
      .withIndex("by_expires_at", (q) => q.lt("expiresAt", Date.now()))
      .take(500);
    for (const row of expired) await ctx.db.delete(row._id);
    return expired.length;
  },
});
