import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { WithoutSystemFields } from "convex/server";
import { Doc } from "./_generated/dataModel";
import { requireRole } from "./authHelpers";
import { DEFAULT_TIME_ZONE } from "./lib/time";

type Ctx = QueryCtx | MutationCtx;

// Default dollar value of one volunteer hour, used by the hours value report.
// This is Independent Sector's national estimate as best we know it at build
// time. CONFIRM the current figure at independentsector.org (it is updated each
// spring) and change it in Settings > Organization; state-level figures exist too.
export const DEFAULT_HOURLY_VALUE = 34.79;
export const DEFAULT_HOURLY_VALUE_SOURCE =
  "Independent Sector national estimate (2025 release; confirm the current figure)";

export const DEFAULT_WAIVER_VERSION = "default-2026-11";
export const DEFAULT_WAIVER_TEXT = `Volunteer release and waiver

I am volunteering of my own free will. I understand that volunteer activities can involve physical activity and some risk of injury, illness or damage to property, and I accept those risks.

To the fullest extent allowed by law, I release the organization, its staff, board and other volunteers from claims for injury, illness, loss or damage arising from my volunteer activity, except those caused by gross negligence or willful misconduct.

I will follow the instructions of staff and site leads, tell them about any condition that might affect my safety or the safety of others, and stop any activity I am not comfortable doing.

I agree that the organization may contact me by email about the shifts I sign up for. If I am under 18, a parent or guardian must accept this waiver for me.`;

export type OrgSettings = {
  orgName: string;
  publicTagline: string;
  publicSignupsEnabled: boolean;
  timeZone: string;
  hourlyValue: number;
  hourlyValueSource: string;
  kioskAutoApprove: boolean;
  replyToEmail: string | null;
  currentWaiverVersion: string;
};

export async function getSettingsDoc(ctx: Ctx): Promise<Doc<"orgSettings"> | null> {
  return await ctx.db.query("orgSettings").first();
}

/** The organization's settings with defaults filled in. */
export async function getOrgSettings(ctx: Ctx): Promise<OrgSettings> {
  const doc = await getSettingsDoc(ctx);
  return {
    orgName: doc?.orgName ?? "VolunteerHub",
    publicTagline:
      doc?.publicTagline ?? "Pick a shift, add your name, and you're in. No account needed.",
    publicSignupsEnabled: doc?.publicSignupsEnabled ?? true,
    timeZone: doc?.timeZone ?? DEFAULT_TIME_ZONE,
    hourlyValue: doc?.hourlyValue ?? DEFAULT_HOURLY_VALUE,
    hourlyValueSource: doc?.hourlyValueSource ?? DEFAULT_HOURLY_VALUE_SOURCE,
    kioskAutoApprove: doc?.kioskAutoApprove ?? false,
    replyToEmail: doc?.replyToEmail ?? null,
    currentWaiverVersion: doc?.currentWaiverVersion ?? DEFAULT_WAIVER_VERSION,
  };
}

/** The waiver volunteers accept now: its version and exact text. */
export async function getCurrentWaiver(ctx: Ctx): Promise<{ version: string; text: string }> {
  const settings = await getOrgSettings(ctx);
  const row = await ctx.db
    .query("waiverVersions")
    .withIndex("by_version", (q) => q.eq("version", settings.currentWaiverVersion))
    .first();
  if (row) return { version: row.version, text: row.text };
  return { version: DEFAULT_WAIVER_VERSION, text: DEFAULT_WAIVER_TEXT };
}

/** Make sure the waiver a volunteer just accepted is archived word for word. */
export async function archiveWaiver(ctx: MutationCtx, waiver: { version: string; text: string }) {
  const existing = await ctx.db
    .query("waiverVersions")
    .withIndex("by_version", (q) => q.eq("version", waiver.version))
    .first();
  if (!existing) {
    await ctx.db.insert("waiverVersions", {
      version: waiver.version,
      text: waiver.text,
      createdAt: Date.now(),
    });
  }
}

function isValidTimeZone(tz: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC" }).format(new Date());
  } catch {
    // No time zone support in this runtime: the shape check above will do.
    return true;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

// Staff read settings (coordinators need the time zone and hourly value).
export const get = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, ["Admin", "Coordinator"]);
    const settings = await getOrgSettings(ctx);
    const waiver = await getCurrentWaiver(ctx);
    return { ...settings, waiverText: waiver.text };
  },
});

export const update = mutation({
  args: {
    orgName: v.optional(v.string()),
    publicTagline: v.optional(v.string()),
    publicSignupsEnabled: v.optional(v.boolean()),
    timeZone: v.optional(v.string()),
    hourlyValue: v.optional(v.number()),
    hourlyValueSource: v.optional(v.string()),
    kioskAutoApprove: v.optional(v.boolean()),
    replyToEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireRole(ctx, ["Admin"]);

    const patch: Partial<WithoutSystemFields<Doc<"orgSettings">>> & { updatedAt: number } = {
      updatedAt: Date.now(),
    };
    if (args.orgName !== undefined) {
      const name = args.orgName.trim();
      if (name.length < 1 || name.length > 120) throw new Error("Organization name must be 1-120 characters");
      patch.orgName = name;
    }
    if (args.publicTagline !== undefined) {
      if (args.publicTagline.length > 280) throw new Error("Tagline must be 280 characters or fewer");
      patch.publicTagline = args.publicTagline.trim();
    }
    if (args.publicSignupsEnabled !== undefined) patch.publicSignupsEnabled = args.publicSignupsEnabled;
    if (args.kioskAutoApprove !== undefined) patch.kioskAutoApprove = args.kioskAutoApprove;
    if (args.timeZone !== undefined) {
      if (!isValidTimeZone(args.timeZone)) throw new Error("Unknown time zone");
      patch.timeZone = args.timeZone;
    }
    if (args.hourlyValue !== undefined) {
      if (!Number.isFinite(args.hourlyValue) || args.hourlyValue < 0 || args.hourlyValue > 1000) {
        throw new Error("Hourly value must be between 0 and 1000");
      }
      patch.hourlyValue = Math.round(args.hourlyValue * 100) / 100;
    }
    if (args.hourlyValueSource !== undefined) {
      if (args.hourlyValueSource.length > 200) throw new Error("Source label must be 200 characters or fewer");
      patch.hourlyValueSource = args.hourlyValueSource.trim();
    }
    if (args.replyToEmail !== undefined) {
      const email = args.replyToEmail.trim();
      if (email && (!EMAIL_RE.test(email) || email.length > 254)) throw new Error("Reply-to must be a valid email");
      patch.replyToEmail = email || undefined;
    }

    const doc = await getSettingsDoc(ctx);
    if (doc) await ctx.db.patch(doc._id, patch);
    else await ctx.db.insert("orgSettings", patch);

    await ctx.db.insert("auditLogs", {
      userId: caller._id,
      action: "Update",
      entityType: "orgSettings",
      entityId: doc?._id ?? "new",
      details: `Settings updated: ${Object.keys(patch).filter((k) => k !== "updatedAt").join(", ")}`,
    });
  },
});

// A new waiver text becomes a new version; old sign-ups keep pointing at the
// version they accepted.
export const publishWaiver = mutation({
  args: { text: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireRole(ctx, ["Admin"]);
    const text = args.text.trim();
    if (text.length < 20) throw new Error("Waiver text is too short");
    if (text.length > 20_000) throw new Error("Waiver text must be 20,000 characters or fewer");

    const current = await getCurrentWaiver(ctx);
    if (current.text === text) return current.version;

    // Keep the outgoing version on file before switching.
    await archiveWaiver(ctx, current);

    const now = Date.now();
    const version = `v${new Date(now).toISOString().slice(0, 10)}-${now.toString(36)}`;
    await ctx.db.insert("waiverVersions", { version, text, createdAt: now, createdById: caller._id });

    const doc = await getSettingsDoc(ctx);
    if (doc) await ctx.db.patch(doc._id, { currentWaiverVersion: version, updatedAt: now });
    else await ctx.db.insert("orgSettings", { currentWaiverVersion: version, updatedAt: now });

    await ctx.db.insert("auditLogs", {
      userId: caller._id,
      action: "Update",
      entityType: "waiverVersions",
      entityId: version,
      details: "New waiver version published",
    });
    return version;
  },
});
