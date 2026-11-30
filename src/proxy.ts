import { clerkMiddleware } from "@clerk/nextjs/server";

// Next.js 16 "proxy" (formerly middleware). It only attaches Clerk's session
// to requests. It is not our security boundary: every permission is checked
// again inside the Convex function that reads or writes the data.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};