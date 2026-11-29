import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Shift reminders ~48h and ~2h before start. Idempotent per sign-up.
crons.interval("shift reminders", { minutes: 10 }, internal.reminders.sendDue, {});

// Clear out expired abuse-limit counters.
crons.interval("rate limit housekeeping", { hours: 24 }, internal.reminders.housekeeping, {});

export default crons;
