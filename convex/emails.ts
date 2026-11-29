import { internalAction, internalMutation, mutation, query, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { getActiveUser, isStaff, requireRole } from "./authHelpers";
import { getOrgSettings } from "./orgSettings";
import { base64Utf8 } from "./lib/email";

const RESEND_URL = "https://api.resend.com/emails";
const MAX_ATTEMPTS = 4;

type Claimed = {
  to: string;
  subject: string;
  html: string;
  text: string;
  icsContent?: string;
  attempts: number;
  replyTo: string | null;
};

// Takes a queued message for sending, so two runs never send it twice.
export const claim = internalMutation({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<Claimed | null> => {
    const msg = await ctx.db.get(args.id);
    if (!msg || msg.status !== "queued") return null;
    const attempts = msg.attempts + 1;
    await ctx.db.patch(args.id, { status: "sending", attempts });
    const settings = await getOrgSettings(ctx);
    return {
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      icsContent: msg.icsContent,
      attempts,
      replyTo: settings.replyToEmail,
    };
  },
});

export const finish = internalMutation({
  args: {
    id: v.id("outbox"),
    status: v.union(v.literal("sent"), v.literal("logged"), v.literal("failed")),
    providerId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.id, {
      status: args.status,
      providerId: args.providerId,
      error: args.error,
      sentAt: args.status === "sent" || args.status === "logged" ? Date.now() : undefined,
    });
  },
});

export const requeue = internalMutation({
  args: { id: v.id("outbox"), error: v.string(), delayMs: v.number() },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.id, { status: "queued", error: args.error });
    await ctx.scheduler.runAfter(args.delayMs, internal.emails.send, { id: args.id });
  },
});

export const send = internalAction({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<void> => {
    const msg: Claimed | null = await ctx.runMutation(internal.emails.claim, { id: args.id });
    if (!msg) return;

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
      await ctx.runMutation(internal.emails.finish, { id: args.id, status: "logged" });
      return;
    }

    const payload: Record<string, unknown> = {
      from,
      to: [msg.to],
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    };
    if (msg.replyTo) payload.reply_to = msg.replyTo;
    if (msg.icsContent) {
      payload.attachments = [
        { filename: "volunteer-shift.ics", content: base64Utf8(msg.icsContent), content_type: "text/calendar" },
      ];
    }

    let error = "Unknown error";
    let retryable = true;
    try {
      const res = await fetch(RESEND_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          // Resend drops a repeat of the same key, so a retry never double-sends.
          "Idempotency-Key": `outbox-${args.id}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { id?: string };
        await ctx.runMutation(internal.emails.finish, {
          id: args.id,
          status: "sent",
          providerId: typeof data.id === "string" ? data.id : undefined,
        });
        return;
      }
      const body = (await res.text().catch(() => "")).slice(0, 500);
      error = `Resend ${res.status}: ${body}`;
      retryable = res.status === 429 || res.status >= 500;
    } catch (e) {
      error = `Network error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    }

    if (retryable && msg.attempts < MAX_ATTEMPTS) {
      // 1 min, 5 min, 25 min
      const delayMs = 60_000 * Math.pow(5, msg.attempts - 1);
      await ctx.runMutation(internal.emails.requeue, { id: args.id, error, delayMs });
    } else {
      await ctx.runMutation(internal.emails.finish, { id: args.id, status: "failed", error });
    }
  },
});

// ─── Staff Outbox ──────────────────────────────────────────────────────────

type OutboxRow = Omit<Doc<"outbox">, "html" | "text" | "icsContent"> & { hasCalendar: boolean };

function summarize(msg: Doc<"outbox">): OutboxRow {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { html, text, icsContent, ...rest } = msg;
  return { ...rest, hasCalendar: !!icsContent };
}

// Admins see every message; a Coordinator sees messages about their opportunities.
export const list = query({
  args: {},
  handler: async (ctx): Promise<{ rows: OutboxRow[]; providerConfigured: boolean }> => {
    const caller = await getActiveUser(ctx);
    if (!caller || !isStaff(caller)) return { rows: [] as OutboxRow[], providerConfigured: false };
    const providerConfigured = !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

    if (caller.role === "Admin") {
      const rows = await ctx.db.query("outbox").order("desc").take(200);
      return { rows: rows.map(summarize), providerConfigured };
    }

    const opportunities = await ctx.db
      .query("opportunities")
      .withIndex("by_coordinatorId", (q) => q.eq("coordinatorId", caller._id))
      .take(100);
    const rows: Doc<"outbox">[] = [];
    for (const opp of opportunities) {
      const batch = await ctx.db
        .query("outbox")
        .withIndex("by_opportunityId", (q) => q.eq("opportunityId", opp._id))
        .order("desc")
        .take(50);
      rows.push(...batch);
    }
    rows.sort((a, b) => b._creationTime - a._creationTime);
    return { rows: rows.slice(0, 200).map(summarize), providerConfigured };
  },
});

async function canSeeMessage(
  ctx: QueryCtx,
  caller: Doc<"users">,
  msg: Doc<"outbox">
): Promise<boolean> {
  if (caller.role === "Admin") return true;
  if (caller.role !== "Coordinator" || !msg.opportunityId) return false;
  const opp = await ctx.db.get(msg.opportunityId);
  return !!opp && opp.coordinatorId === caller._id;
}

export const get = query({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<Doc<"outbox"> | null> => {
    const caller = await getActiveUser(ctx);
    if (!caller || !isStaff(caller)) return null;
    const msg = await ctx.db.get(args.id);
    if (!msg || !(await canSeeMessage(ctx, caller, msg))) return null;
    return msg;
  },
});

export const retry = mutation({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<void> => {
    const caller = await requireRole(ctx, ["Admin", "Coordinator"]);
    const msg = await ctx.db.get(args.id);
    if (!msg || !(await canSeeMessage(ctx, caller, msg))) throw new Error("Message not found");
    if (msg.status !== "failed" && msg.status !== "logged") {
      throw new Error("Only failed or logged messages can be sent again");
    }
    const id: Id<"outbox"> = msg._id;
    await ctx.db.patch(id, { status: "queued", error: undefined, attempts: 0 });
    await ctx.scheduler.runAfter(0, internal.emails.send, { id });
  },
});
