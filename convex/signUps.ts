import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { canManageOpportunity, getActiveUser, isStaff } from "./authHelpers";
import { queueShiftEmail } from "./lib/email";
import {
  activeSignUpFor,
  cancelSignUpAndBackfill,
  waitlistPosition,
  withoutSecrets,
} from "./lib/signups";

async function createAuditLog(
  ctx: any,
  userId: Id<"users">,
  action: "Create" | "Update" | "Delete" | "StatusChange" | "SignUp" | "HourLog" | "Login",
  entityType: string,
  entityId: string,
  details?: string
) {
  await ctx.db.insert("auditLogs", {
    userId,
    action,
    entityType,
    entityId,
    details,
  });
}

async function getCallerOrThrow(ctx: any) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthenticated");
  const caller = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
    .unique();
  if (!caller) throw new Error("User not found");
  if (!caller.isActive) throw new Error("Account not active");
  return caller;
}

export const listByShift = query({
  args: { shiftId: v.id("shifts") },
  handler: async (ctx, args) => {
    // Who signed up for a shift is for the Admin or that opportunity's coordinator.
    const caller = await getActiveUser(ctx);
    if (!caller) return [];
    const shift = await ctx.db.get(args.shiftId);
    if (!shift || !canManageOpportunity(caller, await ctx.db.get(shift.opportunityId))) return [];
    const rows = await ctx.db
      .query("signUps")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", args.shiftId))
      .take(100);
    return rows.map(withoutSecrets);
  },
});

// The full roster for a shift, guests included, in the order staff need it:
// confirmed first, then the waitlist in line order. Admin or the coordinator only.
export const rosterByShift = query({
  args: { shiftId: v.id("shifts") },
  handler: async (ctx, args) => {
    const caller = await getActiveUser(ctx);
    if (!caller) return null;
    const shift = await ctx.db.get(args.shiftId);
    if (!shift || !canManageOpportunity(caller, await ctx.db.get(shift.opportunityId))) return null;
    const rows = await ctx.db
      .query("signUps")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", args.shiftId))
      .take(300);

    const order: Record<string, number> = { Confirmed: 0, Completed: 1, Waitlisted: 2, NoShow: 3, Cancelled: 4 };
    let waitlistIndex = 0;
    const enriched = await Promise.all(
      rows.map(async (s) => {
        const volunteer = await ctx.db.get(s.volunteerId);
        return {
          _id: s._id,
          status: s.status,
          source: s.source ?? "App",
          signedUpAt: s.signedUpAt,
          cancelledAt: s.cancelledAt ?? null,
          promotedAt: s.promotedAt ?? null,
          checkedInAt: s.checkedInAt ?? null,
          checkedOutAt: s.checkedOutAt ?? null,
          waiverVersion: s.waiverVersion ?? null,
          waiverAcceptedAt: s.waiverAcceptedAt ?? null,
          volunteerId: s.volunteerId,
          name: volunteer?.name ?? "Unknown",
          email: volunteer?.email ?? "",
          phone: volunteer?.phone ?? null,
          isGuest: !!volunteer?.isGuest,
        };
      })
    );
    // by_shiftId returns creation order, which is also waitlist order.
    const withPosition = enriched.map((r) => ({
      ...r,
      waitlistPosition: r.status === "Waitlisted" ? ++waitlistIndex : null,
    }));
    withPosition.sort((a, b) => order[a.status] - order[b.status] || a.signedUpAt - b.signedUpAt);
    return {
      shift: {
        _id: shift._id,
        spotsAvailable: shift.spotsAvailable,
        spotsFilled: shift.spotsFilled,
        status: shift.status,
      },
      rows: withPosition,
    };
  },
});

export const listByVolunteer = query({
  args: { volunteerId: v.id("users") },
  handler: async (ctx, args) => {
    // Volunteers see only their own sign-ups; staff can see anyone's.
    const caller = await getActiveUser(ctx);
    if (!caller) return [];
    if (args.volunteerId !== caller._id && !isStaff(caller)) return [];
    const rows = await ctx.db
      .query("signUps")
      .withIndex("by_volunteerId", (q) => q.eq("volunteerId", args.volunteerId))
      .take(50);
    return rows.map(withoutSecrets);
  },
});

export const mySignUps = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
      .unique();
    if (!user || !user.isActive) return [];
    const signUps = await ctx.db
      .query("signUps")
      .withIndex("by_volunteerId", (q) => q.eq("volunteerId", user._id))
      .take(50);

    return await Promise.all(
      signUps.map(async (s) => {
        const shift = await ctx.db.get(s.shiftId);
        const opportunity = shift ? await ctx.db.get(shift.opportunityId) : null;
        return {
          ...s,
          shiftDate: shift?.date ?? null,
          startTime: shift?.startTime ?? null,
          endTime: shift?.endTime ?? null,
          location: opportunity?.location ?? null,
          opportunityTitle: opportunity?.title ?? null,
          opportunityId: shift?.opportunityId ?? null,
        };
      })
    );
  },
});

export const listCompletedForVolunteer = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
      .unique();
    if (!user || !user.isActive) return [];
    const signUps = await ctx.db
      .query("signUps")
      .withIndex("by_volunteerId", (q) => q.eq("volunteerId", user._id))
      .take(100);

    const completed = signUps.filter((s) => s.status === "Completed");

    return await Promise.all(
      completed.map(async (s) => {
        const shift = await ctx.db.get(s.shiftId);
        const opportunity = shift ? await ctx.db.get(shift.opportunityId) : null;
        return {
          ...s,
          shiftDate: shift?.date ?? null,
          opportunityTitle: opportunity?.title ?? null,
          opportunityId: shift?.opportunityId ?? null,
        };
      })
    );
  },
});

export const create = mutation({
  args: {
    shiftId: v.id("shifts"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await getCallerOrThrow(ctx);

    const shift = await ctx.db.get(args.shiftId);
    if (!shift) throw new Error("Shift not found");
    if (shift.status === "Cancelled") throw new Error("Shift is cancelled");
    if (shift.status === "Completed") throw new Error("Shift is already completed");

    // Check for a live sign-up (someone can cancel and sign up again, so there
    // may be several rows for the same pair).
    const existing = await activeSignUpFor(ctx, args.shiftId, caller._id);
    if (existing) {
      throw new Error("Already signed up for this shift");
    }

    const spotsRemaining = shift.spotsAvailable - shift.spotsFilled;
    const status = spotsRemaining > 0 ? "Confirmed" : "Waitlisted";

    const signUpId = await ctx.db.insert("signUps", {
      shiftId: args.shiftId,
      volunteerId: caller._id,
      status,
      signedUpAt: Date.now(),
      notes: args.notes,
      source: "App",
    });

    if (status === "Confirmed") {
      const newSpotsFilled = shift.spotsFilled + 1;
      const newStatus = newSpotsFilled >= shift.spotsAvailable ? "Full" : "Open";
      await ctx.db.patch(args.shiftId, {
        spotsFilled: newSpotsFilled,
        status: newStatus,
      });
    }

    // Create notification
    await ctx.db.insert("notifications", {
      userId: caller._id,
      type: "SignUpConfirmed",
      title: status === "Confirmed" ? "Sign-Up Confirmed" : "Added to Waitlist",
      message:
        status === "Confirmed"
          ? "You have been confirmed for the shift."
          : "You have been added to the waitlist for the shift.",
      link: `/my-shifts`,
      isRead: false,
    });

    const created = await ctx.db.get(signUpId);
    const position = created ? await waitlistPosition(ctx, created) : null;
    await queueShiftEmail(ctx, signUpId, status === "Confirmed" ? "SignUpConfirmation" : "WaitlistJoined", {
      waitlistPosition: position ?? undefined,
    });

    await createAuditLog(ctx, caller._id, "SignUp", "signUps", signUpId, `Status: ${status}`);
    return { signUpId, status, waitlistPosition: position };
  },
});

export const cancel = mutation({
  args: { id: v.id("signUps") },
  handler: async (ctx, args) => {
    const caller = await getCallerOrThrow(ctx);

    const signUp = await ctx.db.get(args.id);
    if (!signUp) throw new Error("Sign-up not found");
    if (signUp.volunteerId !== caller._id) {
      const shiftForAuth = await ctx.db.get(signUp.shiftId);
      const opportunity = shiftForAuth ? await ctx.db.get(shiftForAuth.opportunityId) : null;
      if (!canManageOpportunity(caller, opportunity)) throw new Error("Unauthorized");
    }

    if (signUp.status === "Cancelled") return;
    if (signUp.status !== "Confirmed" && signUp.status !== "Waitlisted") {
      throw new Error("Only confirmed or waitlisted sign-ups can be cancelled");
    }

    // Frees the spot and promotes the next person on the waitlist, who is
    // emailed automatically.
    const { promoted } = await cancelSignUpAndBackfill(ctx, signUp, { notifyVolunteer: true });
    if (promoted.length > 0) {
      await createAuditLog(ctx, caller._id, "StatusChange", "signUps", promoted[0], "Promoted from waitlist");
    }

    await createAuditLog(ctx, caller._id, "StatusChange", "signUps", args.id, "Sign-up cancelled");
  },
});
