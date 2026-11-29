// Sign-up building blocks shared by the app, the public page and the kiosk:
// guest volunteers, manage tokens, abuse limits and the self-filling waitlist.

import { ConvexError } from "convex/values";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { queueShiftEmail } from "./email";

// ─── Input hygiene ─────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[a-z]{2,}$/i;

/** A user-facing error: its message reaches the browser even in production. */
export function userError(code: string, message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code, message });
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function cleanEmail(raw: string): string {
  const email = normalizeEmail(raw);
  if (email.length < 6 || email.length > 254 || !EMAIL_RE.test(email)) {
    throw userError("INVALID_EMAIL", "Please enter a valid email address.");
  }
  return email;
}

export function cleanName(raw: string): string {
  // Strip control characters and collapse whitespace.
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80) {
    throw userError("INVALID_NAME", "Please enter your name (2 to 80 characters).");
  }
  if (/[<>]/.test(name)) throw userError("INVALID_NAME", "Names can't contain < or >.");
  return name;
}

export function cleanPhone(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const phone = raw.trim();
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, "");
  if (phone.length > 30 || !/^[0-9+().\-\s]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
    throw userError("INVALID_PHONE", "Please enter a valid phone number, or leave it blank.");
  }
  return phone;
}

/** "jamie@example.com" -> "j•••@e•••.com", for screens anyone can see. */
export function maskEmail(email: string): string {
  const [local, domain = ""] = email.split("@");
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 1)}•••@${host.slice(0, 1)}•••${tld}`;
}

// ─── Secrets ───────────────────────────────────────────────────────────────

/** 256 random bits as 64 hex characters, from the platform's CSPRNG. */
export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isWellFormedToken(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token);
}

// ─── Abuse limits ──────────────────────────────────────────────────────────

/**
 * Fixed-window counter. Throws a user-facing error once `limit` is reached in
 * the window. Because mutations are transactions, a sign-up that fails for any
 * other reason rolls the count back too.
 */
export async function hitRateLimit(
  ctx: MutationCtx,
  key: string,
  limit: number,
  windowMs: number,
  message: string
): Promise<void> {
  const now = Date.now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return;
  }
  if (row.windowStart + windowMs <= now) {
    await ctx.db.patch(row._id, { windowStart: now, count: 1 });
    return;
  }
  if (row.count >= limit) throw userError("RATE_LIMITED", message);
  await ctx.db.patch(row._id, { count: row.count + 1 });
}

/** Delete abuse-limit counters whose window ended over a day ago. */
export async function pruneRateLimits(ctx: MutationCtx): Promise<void> {
  const cutoff = Date.now() - 86_400_000;
  const rows = await ctx.db.query("rateLimits").take(500);
  for (const row of rows) {
    if (row.windowStart < cutoff) await ctx.db.delete(row._id);
  }
}

// ─── Volunteers without accounts ───────────────────────────────────────────

/**
 * The volunteer record for an email: an existing account if there is one,
 * otherwise a guest record. Public input never overwrites an existing name.
 */
export async function findOrCreateVolunteer(
  ctx: MutationCtx,
  input: { name: string; email: string; phone?: string }
): Promise<Doc<"users">> {
  const matches = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", input.email))
    .take(5);
  const existing = matches.find((u) => !u.isGuest) ?? matches[0];

  if (existing) {
    if (!existing.isActive) {
      throw userError(
        "UNAVAILABLE",
        "We couldn't complete this sign-up online. Please contact the organizer."
      );
    }
    if (existing.isGuest && !existing.phone && input.phone) {
      await ctx.db.patch(existing._id, { phone: input.phone, updatedAt: Date.now() });
    }
    return existing;
  }

  const id = await ctx.db.insert("users", {
    // Can never equal a Clerk tokenIdentifier ("https://issuer|user_..."),
    // so nobody can sign in as a guest record.
    clerkId: `guest:${generateToken().slice(0, 32)}`,
    name: input.name,
    email: input.email,
    phone: input.phone,
    role: "Volunteer",
    isActive: true,
    isGuest: true,
    updatedAt: Date.now(),
  });
  const created = await ctx.db.get(id);
  if (!created) throw new Error("Failed to create volunteer");
  return created;
}

/** Live (not cancelled) sign-ups this volunteer has for this shift. */
export async function activeSignUpFor(
  ctx: QueryCtx,
  shiftId: Id<"shifts">,
  volunteerId: Id<"users">
): Promise<Doc<"signUps"> | null> {
  const rows = await ctx.db
    .query("signUps")
    .withIndex("by_shiftId_and_volunteerId", (q) => q.eq("shiftId", shiftId).eq("volunteerId", volunteerId))
    .take(20);
  return rows.find((r) => r.status !== "Cancelled") ?? null;
}

// ─── Waitlist ──────────────────────────────────────────────────────────────

/** 1-based place in line, or null when not waitlisted. */
export async function waitlistPosition(ctx: QueryCtx, signUp: Doc<"signUps">): Promise<number | null> {
  if (signUp.status !== "Waitlisted") return null;
  const line = await ctx.db
    .query("signUps")
    .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", signUp.shiftId).eq("status", "Waitlisted"))
    .take(500);
  const index = line.findIndex((s) => s._id === signUp._id);
  return index === -1 ? null : index + 1;
}

/**
 * Promote waitlisted volunteers, first come first served, until the shift is
 * full or the line is empty. Each promoted volunteer gets an email (and an
 * in-app notification if they have an account). Returns who was promoted.
 */
export async function fillFromWaitlist(ctx: MutationCtx, shiftId: Id<"shifts">): Promise<Id<"signUps">[]> {
  const shift = await ctx.db.get(shiftId);
  if (!shift || shift.status === "Cancelled" || shift.status === "Completed") return [];

  let filled = shift.spotsFilled;
  const promoted: Id<"signUps">[] = [];
  while (filled < shift.spotsAvailable) {
    const next = await ctx.db
      .query("signUps")
      .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", shiftId).eq("status", "Waitlisted"))
      .first();
    if (!next) break;
    await ctx.db.patch(next._id, { status: "Confirmed", promotedAt: Date.now() });
    filled += 1;
    promoted.push(next._id);

    const volunteer = await ctx.db.get(next.volunteerId);
    if (volunteer && !volunteer.isGuest) {
      await ctx.db.insert("notifications", {
        userId: volunteer._id,
        type: "SignUpConfirmed",
        title: "Spot Available — You're Confirmed!",
        message: "A spot opened up and you have been moved from the waitlist to confirmed.",
        link: `/my-shifts`,
        isRead: false,
      });
    }
    await queueShiftEmail(ctx, next._id, "WaitlistPromotion");
  }

  await ctx.db.patch(shiftId, {
    spotsFilled: filled,
    status: filled >= shift.spotsAvailable ? "Full" : "Open",
  });
  return promoted;
}

/**
 * Cancel a sign-up. A confirmed spot goes back to the shift and the next
 * person on the waitlist is promoted automatically.
 */
export async function cancelSignUpAndBackfill(
  ctx: MutationCtx,
  signUp: Doc<"signUps">,
  opts: { notifyVolunteer: boolean }
): Promise<{ promoted: Id<"signUps">[] }> {
  if (signUp.status === "Cancelled") return { promoted: [] };
  const wasConfirmed = signUp.status === "Confirmed";
  await ctx.db.patch(signUp._id, { status: "Cancelled", cancelledAt: Date.now() });
  if (opts.notifyVolunteer) await queueShiftEmail(ctx, signUp._id, "Cancellation");

  if (!wasConfirmed) return { promoted: [] };
  const shift = await ctx.db.get(signUp.shiftId);
  if (!shift) return { promoted: [] };
  await ctx.db.patch(shift._id, { spotsFilled: Math.max(0, shift.spotsFilled - 1) });
  const promoted = await fillFromWaitlist(ctx, shift._id);
  if (promoted.length === 0) {
    const after = await ctx.db.get(shift._id);
    if (after && after.status === "Full" && after.spotsFilled < after.spotsAvailable) {
      await ctx.db.patch(shift._id, { status: "Open" });
    }
  }
  return { promoted };
}

/** Strip secrets before a sign-up leaves the server for staff screens. */
export function withoutSecrets<T extends Doc<"signUps">>(signUp: T): Omit<T, "manageToken"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { manageToken, ...rest } = signUp;
  return rest;
}
