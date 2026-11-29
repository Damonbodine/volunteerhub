// Shared email layer.
//
// Mutations call `queueShiftEmail` (or `enqueueEmail`), which records the
// message in the `outbox` table and schedules `emails.send`. Sending happens in
// that action, never inside the mutation, so a slow or failing email provider
// can't block or roll back a sign-up. With RESEND_API_KEY and EMAIL_FROM set in
// Convex the action sends through Resend's HTTP API; without them it marks the
// message "logged" so coordinators can still read it on the Outbox page.

import { MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { getOrgSettings } from "../orgSettings";
import { formatClock, formatShiftDay, shiftEndInstant, shiftStartInstant } from "./time";
import { buildIcs, googleCalendarUrl, type ShiftEventInput } from "./calendar";

export type EmailKind = Doc<"outbox">["kind"];

export function siteUrl(): string {
  const raw = process.env.SITE_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of a string's UTF-8 bytes (no Buffer in the Convex runtime). */
export function base64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[n & 63] : "=";
  }
  return out;
}

// ─── Layout ────────────────────────────────────────────────────────────────

type EmailBody = {
  preheader: string;
  heading: string;
  intro: string;
  details?: { label: string; value: string }[];
  cta?: { label: string; url: string };
  links?: { label: string; url: string }[];
  outro?: string;
  orgName: string;
};

// Every value passed in is plain text; this function escapes it all.
export function renderEmail(body: EmailBody): { html: string; text: string } {
  const e = escapeHtml;
  const detailRows = (body.details ?? [])
    .map(
      (d) =>
        `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:96px;vertical-align:top">${e(d.label)}</td>` +
        `<td style="padding:6px 0;color:#111827;font-size:14px;font-weight:600">${e(d.value)}</td></tr>`
    )
    .join("");
  const cta = body.cta
    ? `<p style="margin:28px 0 8px"><a href="${e(body.cta.url)}" style="display:inline-block;background:#6d5ce8;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:10px">${e(body.cta.label)}</a></p>`
    : "";
  const links = (body.links ?? [])
    .map((l) => `<a href="${e(l.url)}" style="color:#6d5ce8;text-decoration:none;font-size:13px;margin-right:16px">${e(l.label)}</a>`)
    .join("");

  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${e(body.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td>
<p style="margin:0 0 20px;font-size:13px;font-weight:600;color:#6d5ce8;letter-spacing:.04em;text-transform:uppercase">${e(body.orgName)}</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#111827">${e(body.heading)}</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#374151">${e(body.intro)}</p>
${detailRows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #eee;border-bottom:1px solid #eee;padding:8px 0">${detailRows}</table>` : ""}
${cta}
${links ? `<p style="margin:16px 0 0">${links}</p>` : ""}
${body.outro ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6b7280">${e(body.outro)}</p>` : ""}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#9ca3af">Sent by ${e(body.orgName)} through VolunteerHub.</p>
</td></tr></table></body></html>`;

  const text = [
    body.heading,
    "",
    body.intro,
    "",
    ...(body.details ?? []).map((d) => `${d.label}: ${d.value}`),
    ...(body.cta ? ["", `${body.cta.label}: ${body.cta.url}`] : []),
    ...(body.links ?? []).map((l) => `${l.label}: ${l.url}`),
    ...(body.outro ? ["", body.outro] : []),
    "",
    `Sent by ${body.orgName} through VolunteerHub.`,
  ].join("\n");

  return { html, text };
}

// ─── Queueing ──────────────────────────────────────────────────────────────

export async function enqueueEmail(
  ctx: MutationCtx,
  message: {
    kind: EmailKind;
    to: string;
    subject: string;
    html: string;
    text: string;
    icsContent?: string;
    signUpId?: Id<"signUps">;
    opportunityId?: Id<"opportunities">;
  }
): Promise<Id<"outbox">> {
  const id = await ctx.db.insert("outbox", { ...message, status: "queued", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.emails.send, { id });
  return id;
}

/** Where a volunteer manages this sign-up: their token link, or My Shifts. */
export function manageUrlFor(signUp: Doc<"signUps">): string {
  return signUp.manageToken ? `${siteUrl()}/manage/${signUp.manageToken}` : `${siteUrl()}/my-shifts`;
}

/**
 * Compose and queue a shift email for one sign-up. Returns null when the
 * volunteer has no email address on file.
 */
export async function queueShiftEmail(
  ctx: MutationCtx,
  signUpId: Id<"signUps">,
  kind: EmailKind,
  extra?: { waitlistPosition?: number }
): Promise<Id<"outbox"> | null> {
  const signUp = await ctx.db.get(signUpId);
  if (!signUp) return null;
  const volunteer = await ctx.db.get(signUp.volunteerId);
  const shift = await ctx.db.get(signUp.shiftId);
  const opportunity = shift ? await ctx.db.get(shift.opportunityId) : null;
  if (!volunteer || !volunteer.email || !shift || !opportunity) return null;

  const settings = await getOrgSettings(ctx);
  const start = shiftStartInstant(shift, settings.timeZone);
  const end = shiftEndInstant(shift, settings.timeZone);
  const location = shift.locationOverride ?? opportunity.address ?? opportunity.location;
  const manageUrl = manageUrlFor(signUp);
  const firstName = volunteer.name.split(/\s+/)[0] || "there";
  const when = `${formatShiftDay(shift.date)}, ${formatClock(shift.startTime)} – ${formatClock(shift.endTime)}`;

  const event: ShiftEventInput = {
    uid: `signup-${signUp._id}@volunteerhub`,
    title: `Volunteer: ${opportunity.title}`,
    location,
    description: `Your volunteer shift with ${settings.orgName}. Manage or cancel: ${manageUrl}`,
    start,
    end,
    url: manageUrl,
  };

  const details = [
    { label: "What", value: opportunity.title },
    { label: "When", value: when },
    { label: "Where", value: location },
  ];
  const calendarLinks = [
    { label: "Add to Google Calendar", url: googleCalendarUrl(event) },
    { label: "Manage or cancel", url: manageUrl },
  ];

  let subject: string;
  let body: Omit<EmailBody, "orgName">;
  let icsContent: string | undefined;

  switch (kind) {
    case "SignUpConfirmation":
      subject = `You're in: ${opportunity.title} on ${formatShiftDay(shift.date, "short")}`;
      body = {
        preheader: `${when} at ${location}`,
        heading: `You're signed up, ${firstName}!`,
        intro: `Thank you for volunteering with ${settings.orgName}. Here are your shift details. A calendar invite is attached, and we'll send a reminder before it starts.`,
        details,
        cta: { label: "View or cancel my shift", url: manageUrl },
        links: calendarLinks,
        outro: "Plans changed? Cancel with the link above so someone on the waitlist can take your spot.",
      };
      icsContent = buildIcs(event);
      break;
    case "WaitlistJoined":
      subject = `You're on the waitlist: ${opportunity.title}`;
      body = {
        preheader: "We'll email you the moment a spot opens.",
        heading: `You're on the waitlist, ${firstName}`,
        intro: `This shift is full right now${extra?.waitlistPosition ? `, and you're number ${extra.waitlistPosition} in line` : ""}. If someone cancels, you'll move up automatically and we'll email you right away.`,
        details,
        cta: { label: "View my spot in line", url: manageUrl },
        outro: "No longer interested? Use the link above to leave the waitlist.",
      };
      break;
    case "WaitlistPromotion":
      subject = `A spot opened up: you're confirmed for ${opportunity.title}`;
      body = {
        preheader: `${when} at ${location}`,
        heading: `Good news, ${firstName}: you're in!`,
        intro: `A spot opened up and you've moved off the waitlist. You're now confirmed for this shift. A calendar invite is attached.`,
        details,
        cta: { label: "View or cancel my shift", url: manageUrl },
        links: calendarLinks,
        outro: "Can't make it after all? Cancel with the link above so the next person can go.",
      };
      icsContent = buildIcs(event);
      break;
    case "Reminder48h":
    case "Reminder2h":
      subject =
        kind === "Reminder48h"
          ? `Reminder: ${opportunity.title} is in 2 days`
          : `Starting soon: ${opportunity.title} at ${formatClock(shift.startTime)}`;
      body = {
        preheader: `${when} at ${location}`,
        heading: kind === "Reminder48h" ? `See you soon, ${firstName}` : `Your shift starts soon, ${firstName}`,
        intro:
          kind === "Reminder48h"
            ? `Just a reminder that you're signed up to volunteer with ${settings.orgName}. If you can't make it, please cancel so someone on the waitlist can go.`
            : `Your shift starts in about two hours. Thank you for showing up for your community.`,
        details,
        cta: { label: "View or cancel my shift", url: manageUrl },
        links: [{ label: "Add to Google Calendar", url: googleCalendarUrl(event) }],
      };
      break;
    case "Cancellation":
      subject = `Cancelled: ${opportunity.title} on ${formatShiftDay(shift.date, "short")}`;
      body = {
        preheader: "Your sign-up has been cancelled.",
        heading: "Your sign-up is cancelled",
        intro: `We've cancelled your spot. Thanks for letting us know, it means someone else can step in. We hope to see you at another shift soon.`,
        details,
        cta: { label: "Find another shift", url: `${siteUrl()}/join` },
      };
      icsContent = buildIcs({ ...event, cancelled: true });
      break;
    case "ShiftCancelled":
      subject = `Shift cancelled: ${opportunity.title} on ${formatShiftDay(shift.date, "short")}`;
      body = {
        preheader: "The organizer cancelled this shift.",
        heading: "This shift has been cancelled",
        intro: `Sorry, ${firstName}: ${settings.orgName} had to cancel this shift, so you don't need to come in. Thank you for being ready to help.`,
        details,
        cta: { label: "Find another shift", url: `${siteUrl()}/join` },
      };
      icsContent = buildIcs({ ...event, cancelled: true });
      break;
    default:
      return null;
  }

  const { html, text } = renderEmail({ ...body, orgName: settings.orgName });
  return await enqueueEmail(ctx, {
    kind,
    to: volunteer.email,
    subject,
    html,
    text,
    icsContent,
    signUpId: signUp._id,
    opportunityId: opportunity._id,
  });
}
