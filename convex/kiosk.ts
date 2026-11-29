// Kiosk check-in / check-out.
//
// A coordinator signs in and opens /kiosk on a tablet. Every function here
// requires that signed-in coordinator (or an Admin) and only touches shifts
// they manage. Volunteers find themselves by name or email; the screen only
// ever shows names and masked emails.

import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { canManageOpportunity, requireRole } from "./authHelpers";
import { archiveWaiver, getCurrentWaiver, getOrgSettings } from "./orgSettings";
import { shiftDay, shiftDurationHours, shiftStartInstant } from "./lib/time";
import {
  activeSignUpFor,
  cleanEmail,
  cleanName,
  findOrCreateVolunteer,
  maskEmail,
  normalizeEmail,
} from "./lib/signups";

const DAY = 86_400_000;
const MAX_KIOSK_HOURS = 16;

function dayKey(y: number, mo: number, d: number) {
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

async function requireStaff(ctx: QueryCtx): Promise<Doc<"users">> {
  return await requireRole(ctx, ["Admin", "Coordinator"]);
}

async function managedShift(
  ctx: QueryCtx,
  caller: Doc<"users">,
  shiftId: Id<"shifts">
): Promise<{ shift: Doc<"shifts">; opportunity: Doc<"opportunities"> }> {
  const shift = await ctx.db.get(shiftId);
  const opportunity = shift ? await ctx.db.get(shift.opportunityId) : null;
  if (!shift || !opportunity || !canManageOpportunity(caller, opportunity)) throw new Error("Unauthorized");
  return { shift, opportunity };
}

async function managedSignUp(ctx: MutationCtx, caller: Doc<"users">, signUpId: Id<"signUps">) {
  const signUp = await ctx.db.get(signUpId);
  if (!signUp) throw new Error("Sign-up not found");
  const { shift, opportunity } = await managedShift(ctx, caller, signUp.shiftId);
  return { signUp, shift, opportunity };
}

// Shifts on a calendar day ("YYYY-MM-DD") that the caller runs.
export const shiftsForDay = query({
  args: { day: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(args.day);
    if (!match) return [];
    const dayStart = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const settings = await getOrgSettings(ctx);

    const candidates = await ctx.db
      .query("shifts")
      .withIndex("by_date", (q) => q.gte("date", dayStart - DAY).lt("date", dayStart + 2 * DAY))
      .take(300);

    const result = [];
    for (const shift of candidates) {
      const { y, mo, d } = shiftDay(shift.date);
      if (dayKey(y, mo, d) !== args.day || shift.status === "Cancelled") continue;
      const opportunity = await ctx.db.get(shift.opportunityId);
      if (!opportunity || !canManageOpportunity(caller, opportunity)) continue;
      const signUps = await ctx.db
        .query("signUps")
        .withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id))
        .take(300);
      const expected = signUps.filter((s) => s.status === "Confirmed" || s.status === "Completed");
      result.push({
        _id: shift._id,
        opportunityTitle: opportunity.title,
        location: shift.locationOverride ?? opportunity.location,
        startTime: shift.startTime,
        endTime: shift.endTime,
        startsAt: shiftStartInstant(shift, settings.timeZone),
        status: shift.status,
        expected: expected.length,
        checkedIn: expected.filter((s) => s.checkedInAt && !s.checkedOutAt).length,
        checkedOut: expected.filter((s) => s.checkedOutAt).length,
      });
    }
    return result.sort((a, b) => a.startsAt - b.startsAt);
  },
});

// Find yourself: two or more letters of your name, or your full email.
export const search = query({
  args: { shiftIds: v.array(v.id("shifts")), term: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const term = args.term.trim().toLowerCase().slice(0, 100);
    if (term.length < 2 || args.shiftIds.length > 20) return [];
    const byEmail = term.includes("@");
    const email = byEmail ? normalizeEmail(term) : null;

    const rows = [];
    for (const shiftId of args.shiftIds) {
      const { shift, opportunity } = await managedShift(ctx, caller, shiftId);
      const signUps = await ctx.db
        .query("signUps")
        .withIndex("by_shiftId", (q) => q.eq("shiftId", shiftId))
        .take(300);
      for (const s of signUps) {
        if (s.status === "Cancelled" || s.status === "NoShow") continue;
        const volunteer = await ctx.db.get(s.volunteerId);
        if (!volunteer) continue;
        const matches = byEmail
          ? volunteer.email.toLowerCase() === email
          : volunteer.name
              .toLowerCase()
              .split(/\s+/)
              .some((part) => part.startsWith(term)) || volunteer.name.toLowerCase().startsWith(term);
        if (!matches) continue;
        rows.push({
          signUpId: s._id,
          name: volunteer.name,
          maskedEmail: maskEmail(volunteer.email),
          status: s.status,
          checkedInAt: s.checkedInAt ?? null,
          checkedOutAt: s.checkedOutAt ?? null,
          shiftId: shift._id,
          opportunityTitle: opportunity.title,
          startTime: shift.startTime,
          endTime: shift.endTime,
        });
      }
    }
    return rows.slice(0, 25);
  },
});

export const waiver = query({
  args: {},
  handler: async (ctx) => {
    await requireStaff(ctx);
    return await getCurrentWaiver(ctx);
  },
});

export const checkIn = mutation({
  args: { signUpId: v.id("signUps") },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const { signUp, shift } = await managedSignUp(ctx, caller, args.signUpId);
    if (signUp.checkedInAt && !signUp.checkedOutAt) return { alreadyCheckedIn: true };
    if (signUp.status !== "Confirmed" && signUp.status !== "Waitlisted") {
      throw new Error("This sign-up can't be checked in");
    }

    if (signUp.status === "Waitlisted") {
      // They showed up. The coordinator running the kiosk lets them in; the
      // shift may go over its listed capacity.
      const filled = shift.spotsFilled + 1;
      await ctx.db.patch(shift._id, {
        spotsFilled: filled,
        status: filled >= shift.spotsAvailable ? "Full" : "Open",
      });
    }
    await ctx.db.patch(signUp._id, {
      status: "Confirmed",
      checkedInAt: Date.now(),
      checkedOutAt: undefined,
      checkedInById: caller._id,
    });
    await ctx.db.insert("auditLogs", {
      userId: caller._id,
      action: "StatusChange",
      entityType: "signUps",
      entityId: signUp._id,
      details: "Kiosk check-in",
    });
    return { alreadyCheckedIn: false };
  },
});

export const undoCheckIn = mutation({
  args: { signUpId: v.id("signUps") },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const { signUp } = await managedSignUp(ctx, caller, args.signUpId);
    if (!signUp.checkedInAt || signUp.checkedOutAt) return;
    await ctx.db.patch(signUp._id, { checkedInAt: undefined, checkedInById: undefined });
  },
});

// Checking out logs the hours automatically: time on site, rounded to the
// nearest quarter hour (or the scheduled length if they never checked in).
// Hours are Pending for review unless the Admin turned on kiosk auto-approve.
export const checkOut = mutation({
  args: { signUpId: v.id("signUps") },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const { signUp, shift } = await managedSignUp(ctx, caller, args.signUpId);
    if (signUp.checkedOutAt) return { hours: null, alreadyCheckedOut: true, status: null };
    if (signUp.status !== "Confirmed" && signUp.status !== "Completed") {
      throw new Error("This sign-up can't be checked out");
    }

    const now = Date.now();
    const settings = await getOrgSettings(ctx);
    let hours: number;
    if (signUp.checkedInAt) {
      const raw = (now - signUp.checkedInAt) / 3_600_000;
      hours = Math.min(MAX_KIOSK_HOURS, Math.max(0.25, Math.round(raw * 4) / 4));
    } else {
      hours = Math.max(0.25, shiftDurationHours(shift));
    }

    await ctx.db.patch(signUp._id, {
      status: "Completed",
      checkedInAt: signUp.checkedInAt ?? shiftStartInstant(shift, settings.timeZone),
      checkedOutAt: now,
    });

    // One hour log per volunteer per shift.
    const existingLogs = await ctx.db
      .query("hourLogs")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id))
      .take(300);
    const existing = existingLogs.find((l) => l.volunteerId === signUp.volunteerId && l.status !== "Rejected");
    if (existing) return { hours: existing.hoursWorked, alreadyCheckedOut: false, status: existing.status };

    const approved = settings.kioskAutoApprove;
    const logId = await ctx.db.insert("hourLogs", {
      volunteerId: signUp.volunteerId,
      shiftId: shift._id,
      opportunityId: shift.opportunityId,
      hoursWorked: hours,
      description: "Logged at kiosk check-out",
      status: approved ? "Approved" : "Pending",
      approvedById: approved ? caller._id : undefined,
      approvedAt: approved ? now : undefined,
      submittedAt: now,
      source: "Kiosk",
    });

    const volunteer = await ctx.db.get(signUp.volunteerId);
    if (volunteer && !volunteer.isGuest) {
      await ctx.db.insert("notifications", {
        userId: volunteer._id,
        type: approved ? "HoursApproved" : "SystemAlert",
        title: approved ? "Hours Approved" : "Hours logged",
        message: approved
          ? `${hours} hour(s) from today's shift were logged and approved. Thank you!`
          : `${hours} hour(s) from today's shift were logged and are waiting for review.`,
        link: "/my-hours",
        isRead: false,
      });
    }
    await ctx.db.insert("auditLogs", {
      userId: caller._id,
      action: "HourLog",
      entityType: "hourLogs",
      entityId: logId,
      details: `Kiosk check-out: ${hours}h (${approved ? "auto-approved" : "pending"})`,
    });
    return { hours, alreadyCheckedOut: false, status: approved ? ("Approved" as const) : ("Pending" as const) };
  },
});

// Someone who didn't sign up ahead: add them to the shift and check them in.
export const walkIn = mutation({
  args: {
    shiftId: v.id("shifts"),
    name: v.string(),
    email: v.string(),
    acceptedWaiverVersion: v.string(),
  },
  handler: async (ctx, args) => {
    const caller = await requireStaff(ctx);
    const { shift } = await managedShift(ctx, caller, args.shiftId);
    if (shift.status === "Cancelled" || shift.status === "Completed") throw new Error("This shift is closed");
    if (args.name.length > 200 || args.email.length > 320) throw new Error("Input too long");

    const name = cleanName(args.name);
    const email = cleanEmail(args.email);
    const waiver = await getCurrentWaiver(ctx);
    if (args.acceptedWaiverVersion !== waiver.version) throw new Error("The waiver changed; please accept it again");

    const volunteer = await findOrCreateVolunteer(ctx, { name, email });
    const existing = await activeSignUpFor(ctx, shift._id, volunteer._id);
    if (existing) return { signUpId: existing._id, existed: true };

    await archiveWaiver(ctx, waiver);
    const now = Date.now();
    const signUpId = await ctx.db.insert("signUps", {
      shiftId: shift._id,
      volunteerId: volunteer._id,
      status: "Confirmed",
      signedUpAt: now,
      source: "Kiosk",
      waiverVersion: waiver.version,
      waiverAcceptedAt: now,
      checkedInAt: now,
      checkedInById: caller._id,
    });
    const filled = shift.spotsFilled + 1;
    await ctx.db.patch(shift._id, { spotsFilled: filled, status: filled >= shift.spotsAvailable ? "Full" : "Open" });
    await ctx.db.insert("auditLogs", {
      userId: caller._id,
      action: "SignUp",
      entityType: "signUps",
      entityId: signUpId,
      details: `Kiosk walk-in, waiver ${waiver.version}`,
    });
    return { signUpId, existed: false };
  },
});
