import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Used nonces only matter inside the 5 minute window. Clear old ones nightly.
crons.daily("purge expired webhook nonces", { hourUTC: 2, minuteUTC: 0 }, internal.webhooks.purgeExpiredNonces);

export default crons;
