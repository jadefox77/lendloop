import { ConvexError } from "convex/values";

/** The message a user should see. Only ConvexError carries one; anything else stays generic. */
export function errorMessage(err: unknown): string {
  if (err instanceof ConvexError) {
    const data = err.data as { message?: string } | undefined;
    if (data?.message) return data.message;
  }
  return "Something went wrong. Please try again.";
}
