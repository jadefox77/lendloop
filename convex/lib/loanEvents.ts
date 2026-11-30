import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * Every loan status change (requested, approved, declined, returned) goes
 * through here, so there is exactly one place that fans out side effects.
 * Step 5 adds the signed n8n notification here. Until then it does nothing.
 */
export async function onLoanStatusChanged(
  ctx: MutationCtx,
  loan: Doc<"loans">,
): Promise<void> {
  void ctx;
  void loan;
}
