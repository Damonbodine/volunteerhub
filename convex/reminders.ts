import { internalMutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getOrgSettings } from "./orgSettings";
import { shiftStartInstant, formatClock } from "./lib/time";
import { queueShiftEmail } from "./lib/email";
import { pruneRateLimits } from "./lib/signups";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_EMAILS_PER_RUN = 200;

// Runs every 10 minutes (convex/crons.ts). Sends a reminder about 48 hours and
// about 2 hours before each shift to everyone confirmed. Each sign-up records
// which reminders it got, so a reminder is never sent twice, and a run that
// misses a window (deploy, outage) catches up on the next one.
export const sendDue = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ sent: number }> => {
    const settings = await getOrgSettings(ctx);
    const now = Date.now();

    // A shift's `date` is its calendar day, so look a little either side.
    const shifts = await ctx.db
      .query("shifts")
      .withIndex("by_date", (q) => q.gte("date", now - 2 * DAY).lte("date", now + 3 * DAY))
      .take(500);

    let sent = 0;
    for (const shift of shifts) {
      if (shift.status !== "Open" && shift.status !== "Full") continue;
      const untilStart = shiftStartInstant(shift, settings.timeZone) - now;
      if (untilStart <= 0 || untilStart > 48 * HOUR) continue;

      const confirmed = await ctx.db
        .query("signUps")
        .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", shift._id).eq("status", "Confirmed"))
        .take(300);

      const sendReminder = async (signUpId: Id<"signUps">, kind: "Reminder2h" | "Reminder48h") => {
        const queued = await queueShiftEmail(ctx, signUpId, kind);
        if (queued) sent += 1;
        const signUp = await ctx.db.get(signUpId);
        const volunteer = signUp ? await ctx.db.get(signUp.volunteerId) : null;
        const opportunity = await ctx.db.get(shift.opportunityId);
        if (volunteer && !volunteer.isGuest && opportunity) {
          await ctx.db.insert("notifications", {
            userId: volunteer._id,
            type: "ShiftReminder",
            title: kind === "Reminder2h" ? "Your shift starts soon" : "Shift in 2 days",
            message: `${opportunity.title} starts at ${formatClock(shift.startTime)}.`,
            link: "/my-shifts",
            isRead: false,
          });
        }
      };

      for (const signUp of confirmed) {
        if (sent >= MAX_EMAILS_PER_RUN) return { sent };
        const joinedAt = signUp.promotedAt ?? signUp.signedUpAt;

        if (untilStart <= 2 * HOUR) {
          if (signUp.reminder2hSentAt) continue;
          // Someone who signed up minutes ago doesn't need a reminder yet.
          const skip = now - joinedAt < 30 * MINUTE;
          await ctx.db.patch(signUp._id, {
            reminder2hSentAt: now,
            reminder48hSentAt: signUp.reminder48hSentAt ?? now,
          });
          if (skip) continue;
          await sendReminder(signUp._id, "Reminder2h");
        } else {
          if (signUp.reminder48hSentAt) continue;
          // Their confirmation email is still fresh; skip the 2-day reminder.
          const skip = now - joinedAt < 12 * HOUR;
          await ctx.db.patch(signUp._id, { reminder48hSentAt: now });
          if (skip) continue;
          await sendReminder(signUp._id, "Reminder48h");
        }
      }

    }
    return { sent };
  },
});

export const housekeeping = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    await pruneRateLimits(ctx);
  },
});
