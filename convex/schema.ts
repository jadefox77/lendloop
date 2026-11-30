import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  auditActionValidator,
  automationKindValidator,
  automationStatusValidator,
  categoryValidator,
  conditionValidator,
  loanStatusValidator,
  roleValidator,
  toolStatusValidator,
} from "./lib/validators";

export default defineSchema({
  // One row per signed-in person. No email or phone: Clerk already holds
  // those, and LendLoop only needs a display name.
  users: defineTable({
    tokenIdentifier: v.string(), // from the Clerk JWT: "<issuer>|<clerk user id>"
    clerkUserId: v.string(), // lets an admin target a user from the CLI
    firstName: v.string(),
    role: roleValidator, // only ever changed by an internal mutation
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_clerk_user_id", ["clerkUserId"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    status: toolStatusValidator,
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_status", ["status"])
    .index("by_status_category", ["status", "category"])
    .index("by_owner", ["ownerId"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"), // copied from the tool so permission checks need no extra read
    startDate: v.string(), // calendar date "YYYY-MM-DD"
    endDate: v.string(), // "YYYY-MM-DD"; strings in this format sort correctly
    status: loanStatusValidator,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_lender_status", ["lenderId", "status"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_status_end_date", ["status", "endDate"]), // overdue = approved and endDate < today

  // Every call to or from n8n leaves a row here. Powers "Reminder sent 2 days ago"
  // and makes retries safe: the same idempotencyKey is never written twice.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: automationKindValidator,
    status: automationStatusValidator,
    idempotencyKey: v.string(), // e.g. "overdue_reminder:<loanId>:2026-12-03"
    loanStatus: v.optional(loanStatusValidator), // for notifications: the status being announced
    attempts: v.number(),
    lastError: v.optional(v.string()), // short, never contains payload data
  })
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),

  // Request ids seen on signed n8n -> Convex calls, kept until the
  // timestamp window has passed, so a captured request can't be replayed.
  webhookNonces: defineTable({
    nonce: v.string(),
    expiresAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_expires_at", ["expiresAt"]),

  // Append-only record of privileged actions.
  auditLog: defineTable({
        actorId: v.optional(v.id("users")), // missing = an operator via the Convex CLI/dashboard
    action: auditActionValidator,
    targetId: v.string(),
    detail: v.optional(v.string()),
  }).index("by_target", ["targetId"]),
});