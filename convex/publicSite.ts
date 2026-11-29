// The public volunteer page: no sign-in required.
//
// Everything here is deliberately reachable by anyone on the internet, so every
// function returns only public-safe fields (no volunteer names or emails, no
// coordinator ids, no shift notes) and every write validates and caps its input.

import { mutation, query, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { archiveWaiver, getCurrentWaiver, getOrgSettings } from "./orgSettings";
import { shiftEndInstant, shiftStartInstant } from "./lib/time";
import { queueShiftEmail } from "./lib/email";
import {
  activeSignUpFor,
  cancelSignUpAndBackfill,
  cleanEmail,
  cleanName,
  cleanPhone,
  findOrCreateVolunteer,
  generateToken,
  hitRateLimit,
  isWellFormedToken,
  maskEmail,
  userError,
  waitlistPosition,
} from "./lib/signups";

const HOUR = 3_600_000;
// Abuse limits for the no-account form.
const MAX_SIGNUPS_PER_EMAIL_PER_HOUR = 5;
const MAX_PUBLIC_SIGNUPS_PER_HOUR = 300;
const MAX_CANCELS_PER_TOKEN_PER_HOUR = 10;

function isPubliclyListed(opp: Doc<"opportunities"> | null): opp is Doc<"opportunities"> {
  return !!opp && (opp.status === "Active" || opp.status === "Full") && !opp.hidePublic;
}

type PublicShift = {
  _id: Id<"shifts">;
  date: number;
  startTime: string;
  endTime: string;
  startsAt: number;
  endsAt: number;
  location: string;
  spotsTotal: number;
  spotsLeft: number;
  isFull: boolean;
  waitlistCount: number;
};

async function publicShiftsFor(
  ctx: QueryCtx,
  opp: Doc<"opportunities">,
  timeZone: string,
  limit: number
): Promise<PublicShift[]> {
  const now = Date.now();
  const shifts = await ctx.db
    .query("shifts")
    .withIndex("by_opportunityId", (q) => q.eq("opportunityId", opp._id))
    .take(200);
  const upcoming = shifts
    .filter((s) => s.status === "Open" || s.status === "Full")
    .map((s) => ({ shift: s, startsAt: shiftStartInstant(s, timeZone) }))
    .filter((x) => x.startsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt)
    .slice(0, limit);

  return await Promise.all(
    upcoming.map(async ({ shift, startsAt }) => {
      const waitlisted = await ctx.db
        .query("signUps")
        .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", shift._id).eq("status", "Waitlisted"))
        .take(100);
      const spotsLeft = Math.max(0, shift.spotsAvailable - shift.spotsFilled);
      return {
        _id: shift._id,
        date: shift.date,
        startTime: shift.startTime,
        endTime: shift.endTime,
        startsAt,
        endsAt: shiftEndInstant(shift, timeZone),
        location: shift.locationOverride ?? opp.location,
        spotsTotal: shift.spotsAvailable,
        spotsLeft,
        isFull: spotsLeft === 0,
        waitlistCount: waitlisted.length,
      };
    })
  );
}

function publicOpportunity(opp: Doc<"opportunities">) {
  return {
    _id: opp._id,
    title: opp.title,
    description: opp.description,
    category: opp.category,
    location: opp.location,
    address: opp.address ?? null,
    startDate: opp.startDate,
    endDate: opp.endDate ?? null,
    skillsNeeded: opp.skillsNeeded ?? [],
    imageUrl: opp.imageUrl ?? null,
  };
}

export const orgInfo = query({
  args: {},
  handler: async (ctx) => {
    const settings = await getOrgSettings(ctx);
    return {
      orgName: settings.orgName,
      tagline: settings.publicTagline,
      enabled: settings.publicSignupsEnabled,
      timeZone: settings.timeZone,
    };
  },
});

export const listOpportunities = query({
  args: {},
  handler: async (ctx) => {
    const settings = await getOrgSettings(ctx);
    if (!settings.publicSignupsEnabled) return [];

    const [active, full] = await Promise.all([
      ctx.db.query("opportunities").withIndex("by_status", (q) => q.eq("status", "Active")).take(100),
      ctx.db.query("opportunities").withIndex("by_status", (q) => q.eq("status", "Full")).take(100),
    ]);
    const listed = [...active, ...full].filter(isPubliclyListed);

    const rows = await Promise.all(
      listed.map(async (opp) => {
        const shifts = await publicShiftsFor(ctx, opp, settings.timeZone, 50);
        return {
          ...publicOpportunity(opp),
          upcomingShiftCount: shifts.length,
          openSpots: shifts.reduce((sum, s) => sum + s.spotsLeft, 0),
          nextShift: shifts[0] ?? null,
          nextShifts: shifts.slice(0, 3),
        };
      })
    );
    // Something to sign up for first, soonest first.
    return rows
      .filter((r) => r.upcomingShiftCount > 0)
      .sort((a, b) => (a.nextShift?.startsAt ?? Infinity) - (b.nextShift?.startsAt ?? Infinity));
  },
});

export const getOpportunity = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const settings = await getOrgSettings(ctx);
    if (!settings.publicSignupsEnabled) return null;
    // The id comes from a URL anyone can type; normalizeId returns null for junk.
    const id = ctx.db.normalizeId("opportunities", args.id);
    if (!id) return null;
    const opp = await ctx.db.get(id);
    if (!isPubliclyListed(opp)) return null;
    const shifts = await publicShiftsFor(ctx, opp, settings.timeZone, 60);
    const waiver = await getCurrentWaiver(ctx);
    return {
      opportunity: publicOpportunity(opp),
      shifts,
      waiver,
      orgName: settings.orgName,
    };
  },
});

export const signUp = mutation({
  args: {
    shiftId: v.string(),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    acceptedWaiverVersion: v.string(),
    joinWaitlist: v.boolean(),
    // Honeypot: a hidden field people never fill in.
    website: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Cap raw sizes before any work.
    if (
      args.name.length > 200 ||
      args.email.length > 320 ||
      (args.phone?.length ?? 0) > 60 ||
      args.acceptedWaiverVersion.length > 100 ||
      args.shiftId.length > 64
    ) {
      throw userError("INVALID", "Something in the form is too long.");
    }
    if (args.website) throw userError("INVALID", "We couldn't complete this sign-up.");

    const settings = await getOrgSettings(ctx);
    if (!settings.publicSignupsEnabled) {
      throw userError("CLOSED", "Online sign-up is closed right now.");
    }

    const name = cleanName(args.name);
    const email = cleanEmail(args.email);
    const phone = cleanPhone(args.phone);

    const shiftId = ctx.db.normalizeId("shifts", args.shiftId);
    const shift = shiftId ? await ctx.db.get(shiftId) : null;
    const opp = shift ? await ctx.db.get(shift.opportunityId) : null;
    if (!shift || !isPubliclyListed(opp) || (shift.status !== "Open" && shift.status !== "Full")) {
      throw userError("NOT_FOUND", "This shift isn't available any more.");
    }
    if (shiftStartInstant(shift, settings.timeZone) <= Date.now()) {
      throw userError("STARTED", "This shift has already started.");
    }

    const waiver = await getCurrentWaiver(ctx);
    if (args.acceptedWaiverVersion !== waiver.version) {
      throw userError("WAIVER_CHANGED", "The waiver was just updated. Please review it and accept again.");
    }

    await hitRateLimit(
      ctx,
      `public-signup:email:${email}`,
      MAX_SIGNUPS_PER_EMAIL_PER_HOUR,
      HOUR,
      "Too many sign-ups for this email in the last hour. Please try again later."
    );
    await hitRateLimit(
      ctx,
      "public-signup:all",
      MAX_PUBLIC_SIGNUPS_PER_HOUR,
      HOUR,
      "We're getting a lot of sign-ups right now. Please try again in a few minutes."
    );

    const volunteer = await findOrCreateVolunteer(ctx, { name, email, phone });

    const existing = await activeSignUpFor(ctx, shift._id, volunteer._id);
    if (existing) {
      // Don't hand the existing manage link to whoever typed this email; send
      // it to the inbox instead.
      await queueShiftEmail(
        ctx,
        existing._id,
        existing.status === "Waitlisted" ? "WaitlistJoined" : "SignUpConfirmation",
        { waitlistPosition: (await waitlistPosition(ctx, existing)) ?? undefined }
      );
      return { result: "Duplicate" as const, status: existing.status, manageToken: null, waitlistPosition: null };
    }

    const hasSpot = shift.spotsFilled < shift.spotsAvailable;
    if (!hasSpot && !args.joinWaitlist) {
      throw userError("FULL", "This shift just filled up. You can join the waitlist instead.");
    }

    await archiveWaiver(ctx, waiver);
    const manageToken = generateToken();
    const now = Date.now();
    const status = hasSpot ? ("Confirmed" as const) : ("Waitlisted" as const);
    const signUpId = await ctx.db.insert("signUps", {
      shiftId: shift._id,
      volunteerId: volunteer._id,
      status,
      signedUpAt: now,
      source: "Public",
      manageToken,
      waiverVersion: waiver.version,
      waiverAcceptedAt: now,
    });

    if (hasSpot) {
      const filled = shift.spotsFilled + 1;
      await ctx.db.patch(shift._id, {
        spotsFilled: filled,
        status: filled >= shift.spotsAvailable ? "Full" : "Open",
      });
    }

    const created = await ctx.db.get(signUpId);
    const position = created ? await waitlistPosition(ctx, created) : null;
    await queueShiftEmail(ctx, signUpId, hasSpot ? "SignUpConfirmation" : "WaitlistJoined", {
      waitlistPosition: position ?? undefined,
    });

    // Audit entries need a user; the volunteer record is the actor here.
    await ctx.db.insert("auditLogs", {
      userId: volunteer._id,
      action: "SignUp",
      entityType: "signUps",
      entityId: signUpId,
      details: `Public sign-up, status: ${status}, waiver ${waiver.version}`,
    });

    return { result: "Created" as const, status, manageToken, waitlistPosition: position };
  },
});

async function loadByToken(ctx: QueryCtx, token: string) {
  if (!isWellFormedToken(token)) return null;
  const signUp = await ctx.db
    .query("signUps")
    .withIndex("by_manageToken", (q) => q.eq("manageToken", token))
    .unique();
  if (!signUp) return null;
  const shift = await ctx.db.get(signUp.shiftId);
  const opp = shift ? await ctx.db.get(shift.opportunityId) : null;
  const volunteer = await ctx.db.get(signUp.volunteerId);
  if (!shift || !opp || !volunteer) return null;
  return { signUp, shift, opp, volunteer };
}

// What the volunteer sees at their private link. Only their own details, and
// their email masked in case the link is forwarded.
export const getByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const found = await loadByToken(ctx, args.token);
    if (!found) return null;
    const { signUp, shift, opp, volunteer } = found;
    const settings = await getOrgSettings(ctx);
    const startsAt = shiftStartInstant(shift, settings.timeZone);
    return {
      status: signUp.status,
      firstName: volunteer.name.split(/\s+/)[0] ?? "",
      maskedEmail: maskEmail(volunteer.email),
      waitlistPosition: await waitlistPosition(ctx, signUp),
      signedUpAt: signUp.signedUpAt,
      cancelledAt: signUp.cancelledAt ?? null,
      waiverVersion: signUp.waiverVersion ?? null,
      waiverAcceptedAt: signUp.waiverAcceptedAt ?? null,
      canCancel:
        (signUp.status === "Confirmed" || signUp.status === "Waitlisted") &&
        startsAt > Date.now() &&
        shift.status !== "Cancelled",
      shift: {
        date: shift.date,
        startTime: shift.startTime,
        endTime: shift.endTime,
        startsAt,
        endsAt: shiftEndInstant(shift, settings.timeZone),
        location: shift.locationOverride ?? opp.address ?? opp.location,
        cancelled: shift.status === "Cancelled",
      },
      opportunity: {
        _id: opp._id,
        title: opp.title,
        description: opp.description,
        listed: isPubliclyListed(opp),
      },
      orgName: settings.orgName,
    };
  },
});

export const cancelByToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (args.token.length > 100) throw userError("NOT_FOUND", "This link isn't valid.");
    const found = await loadByToken(ctx, args.token);
    if (!found) throw userError("NOT_FOUND", "This link isn't valid.");
    const { signUp, shift, volunteer } = found;

    await hitRateLimit(
      ctx,
      `public-cancel:${signUp._id}`,
      MAX_CANCELS_PER_TOKEN_PER_HOUR,
      HOUR,
      "Please wait a little before trying again."
    );

    if (signUp.status === "Cancelled") return { status: "Cancelled" as const };
    if (signUp.status !== "Confirmed" && signUp.status !== "Waitlisted") {
      throw userError("LOCKED", "This sign-up can't be changed any more.");
    }
    const settings = await getOrgSettings(ctx);
    if (shiftStartInstant(shift, settings.timeZone) <= Date.now()) {
      throw userError("STARTED", "This shift has already started. Please contact the organizer.");
    }

    const { promoted } = await cancelSignUpAndBackfill(ctx, signUp, { notifyVolunteer: true });
    await ctx.db.insert("auditLogs", {
      userId: volunteer._id,
      action: "StatusChange",
      entityType: "signUps",
      entityId: signUp._id,
      details: `Cancelled from manage link${promoted.length ? `; promoted ${promoted.length} from waitlist` : ""}`,
    });
    return { status: "Cancelled" as const };
  },
});
