"use client";
export const dynamic = "force-dynamic";
import { use, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { CalendarPlus, CircleCheck, Clock, Hourglass, LoaderCircle, MapPin, CircleX } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { readError } from "@/lib/convex-error";
import { downloadFile } from "@/lib/csv";
import { buildIcs, formatClock, formatShiftDay, googleCalendarUrl } from "@/lib/shift-time";
import { PublicShell } from "@/components/public/public-shell";

export default function ManageSignUpPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const data = useQuery(api.publicSite.getByToken, { token });
  const cancel = useMutation(api.publicSite.cancelByToken);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (data === undefined) {
    return (
      <PublicShell>
        <Skeleton className="h-80 rounded-2xl" />
      </PublicShell>
    );
  }

  if (data === null) {
    return (
      <PublicShell>
        <div className="rounded-2xl border border-dashed border-border p-10 text-center">
          <p className="font-semibold">We couldn&apos;t find that sign-up</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Check that you used the full link from your email. If you still need help, contact the organizer.
          </p>
          <Link href="/join" className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
            Find a shift
          </Link>
        </div>
      </PublicShell>
    );
  }

  const onCancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await cancel({ token });
      setConfirming(false);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const event = {
    uid: `manage-${token.slice(0, 16)}@volunteerhub`,
    title: `Volunteer: ${data.opportunity.title}`,
    location: data.shift.location,
    description: `Your volunteer shift with ${data.orgName}.`,
    start: data.shift.startsAt,
    end: data.shift.endsAt,
  };

  const tone =
    data.status === "Confirmed" || data.status === "Completed"
      ? "success"
      : data.status === "Waitlisted"
        ? "warning"
        : "muted";

  const heading =
    data.shift.cancelled
      ? "This shift was cancelled"
      : data.status === "Confirmed"
        ? `You're confirmed, ${data.firstName}`
        : data.status === "Waitlisted"
          ? `You're #${data.waitlistPosition ?? "?"} on the waitlist`
          : data.status === "Completed"
            ? `Thank you, ${data.firstName}!`
            : data.status === "Cancelled"
              ? "Your sign-up is cancelled"
              : "Sign-up closed";

  const sub =
    data.shift.cancelled
      ? "The organizer cancelled this shift. You don't need to come in."
      : data.status === "Confirmed"
        ? "We'll send a reminder two days before and again two hours before."
        : data.status === "Waitlisted"
          ? "If a spot opens, you'll be moved in automatically and we'll email you."
          : data.status === "Completed"
            ? "Your time made a difference. We hope to see you again."
            : data.status === "Cancelled"
              ? "Thanks for letting us know. Your spot went to the next person in line."
              : "This sign-up can't be changed online.";

  return (
    <PublicShell>
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div
          className={cn(
            "flex items-center gap-4 p-6 sm:p-8",
            tone === "success" && "bg-success/10",
            tone === "warning" && "bg-warning/10",
            tone === "muted" && "bg-muted/50"
          )}
        >
          <div
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-full",
              tone === "success" && "bg-success/20 text-success",
              tone === "warning" && "bg-warning/20 text-warning",
              tone === "muted" && "bg-muted text-muted-foreground"
            )}
          >
            {tone === "success" ? (
              <CircleCheck className="h-7 w-7" />
            ) : tone === "warning" ? (
              <Hourglass className="h-6 w-6" />
            ) : (
              <CircleX className="h-6 w-6" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold sm:text-2xl">{heading}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{sub}</p>
          </div>
        </div>

        <div className="space-y-4 p-6 sm:p-8">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-primary">{data.orgName}</p>
            <p className="mt-1 text-lg font-semibold">{data.opportunity.title}</p>
          </div>
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
              {formatShiftDay(data.shift.date)} · {formatClock(data.shift.startTime)} – {formatClock(data.shift.endTime)}
            </p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.shift.location)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 hover:text-primary"
            >
              <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
              {data.shift.location}
            </a>
          </div>
          <p className="text-xs text-muted-foreground">
            Signed up as {data.firstName} ({data.maskedEmail})
            {data.waiverAcceptedAt
              ? ` · waiver accepted ${new Date(data.waiverAcceptedAt).toLocaleDateString()}`
              : ""}
          </p>

          {data.status === "Confirmed" && !data.shift.cancelled && (
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => downloadFile("volunteer-shift.ics", buildIcs(event), "text/calendar;charset=utf-8")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background text-sm font-medium hover:bg-muted"
              >
                <CalendarPlus className="h-4 w-4" />
                Calendar file
              </button>
              <a
                href={googleCalendarUrl(event)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background text-sm font-medium hover:bg-muted"
              >
                <CalendarPlus className="h-4 w-4" />
                Google Calendar
              </a>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}

          {data.canCancel && (
            <div className="border-t border-border pt-5">
              {!confirming ? (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-destructive/40 text-sm font-semibold text-destructive hover:bg-destructive/10"
                >
                  {data.status === "Waitlisted" ? "Leave the waitlist" : "I can't make it: cancel my spot"}
                </button>
              ) : (
                <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
                  <p className="text-sm font-medium">
                    {data.status === "Waitlisted" ? "Leave the waitlist for this shift?" : "Cancel your spot on this shift?"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {data.status === "Waitlisted"
                      ? "You'll lose your place in line."
                      : "Your spot goes to the next person on the waitlist right away."}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      disabled={busy}
                      className="h-11 rounded-xl border border-border bg-background text-sm font-medium hover:bg-muted"
                    >
                      Keep it
                    </button>
                    <button
                      type="button"
                      onClick={onCancel}
                      disabled={busy}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-destructive text-sm font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-60"
                    >
                      {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}
                      Yes, cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {data.opportunity.listed && (data.status === "Cancelled" || data.status === "Completed") && (
            <Link
              href={`/join/${data.opportunity._id}`}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Pick another shift
            </Link>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
