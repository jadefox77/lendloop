import { ConvexError } from "convex/values";

// Errors the UI is allowed to see. ConvexError data reaches the client;
// any other thrown error is replaced by a generic "Server Error", so
// internals never leak.
export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID"
  | "CONFLICT";

export function appError(code: AppErrorCode, message: string) {
  return new ConvexError({ code, message });
}