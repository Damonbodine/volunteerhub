"use client";
export const dynamic = "force-dynamic";
import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import {
  ArrowLeft,
  CalendarPlus,
  CircleCheck,
  Clock,
  Copy,
  Hourglass,
  LoaderCircle,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { readError } from "@/lib/convex-error";
import { downloadFile } from "@/lib/csv";
import { buildIcs, formatClock, formatShiftDay, googleCalendarUrl } from "@/lib/shift-time";
import { CATEGORY_LABEL, PublicShell, SpotsMeter, spotsLabel, useEmbed, useEmbedHref } from "@/components/public/public-shell";

type Result = {
  result: "Created" | "Duplicate";
  status: string;
  manageToken: string | null;
  waitlistPosition: number | null;
};

const inputClass =
  "h-12 w-full rounded-xl border border-input bg-input/30 px-3.5 text-base outline-none transition placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

export default function JoinOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const data = useQuery(api.publicSite.getOpportunity, { id });
  const signUp = useMutation(api.publicSite.signUp);
  const href = useEmbedHref();
  // Manage pages can't be framed, so from an embed they open in a new tab.
  const embed = useEmbed();

  const [shiftId, setShiftId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const shifts = useMemo(() => data?.shifts ?? [], [data]);
  const selected = shifts.find((s) => s._id === shiftId) ?? null;

  // Pick the first shift with room so the form is ready to go.
  useEffect(() => {
    if (!shiftId && shifts.length > 0) {
      setShiftId((shifts.find((s) => !s.isFull) ?? shifts[0])._id);
    }
  }, [shifts, shiftId]);

  // The waiver changed under us: ask again.
  const waiverVersion = data?.waiver.version;
  useEffect(() => {
    setAccepted(false);
  }, [waiverVersion]);

  const byDay = useMemo(() => {
    const groups = new Map<string, typeof shifts>();
    for (const s of shifts) {
      const key = formatShiftDay(s.date);
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups.entries()];
  }, [shifts]);

  const choose = (idToChoose: string) => {
    setShiftId(idToChoose);
    setError(null);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !data) return;
    if (!accepted) {
      setError("Please read and accept the volunteer waiver.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await signUp({
        shiftId: selected._id,
        name,
        email,
        phone: phone.trim() || undefined,
        acceptedWaiverVersion: data.waiver.version,
        joinWaitlist: selected.isFull,
        website: website || undefined,
      });
      setResult(res);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (data === undefined) {
    return (
      <PublicShell wide>
        <Skeleton className="mb-4 h-8 w-2/3 rounded-lg" />
        <Skeleton className="h-96 rounded-2xl" />
      </PublicShell>
    );
  }

  if (data === null) {
    return (
      <PublicShell>
        <div className="rounded-2xl border border-dashed border-border p-10 text-center">
          <p className="font-semibold">This opportunity isn&apos;t open for sign-up</p>
          <p className="mt-1 text-sm text-muted-foreground">It may have filled, ended or moved.</p>
          <Link href={href("/join")} className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
            See other ways to help
          </Link>
        </div>
      </PublicShell>
    );
  }

  const { opportunity } = data;

  if (result && selected) {
    const manageUrl =
      result.manageToken && typeof window !== "undefined"
        ? `${window.location.origin}/manage/${result.manageToken}`
        : null;
    const event = {
      uid: `public-${selected._id}-${result.manageToken?.slice(0, 12) ?? "x"}@volunteerhub`,
      title: `Volunteer: ${opportunity.title}`,
      location: opportunity.address ?? selected.location,
      description: `Your volunteer shift with ${data.orgName}.${manageUrl ? ` Manage or cancel: ${manageUrl}` : ""}`,
      start: selected.startsAt,
      end: selected.endsAt,
      url: manageUrl ?? undefined,
    };
    const confirmed = result.status === "Confirmed";
    return (
      <PublicShell>
        <div className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
          <div
            className={cn(
              "mx-auto flex h-16 w-16 items-center justify-center rounded-full",
              confirmed ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
            )}
          >
            {confirmed ? <CircleCheck className="h-9 w-9" /> : <Hourglass className="h-8 w-8" />}
          </div>
          {result.result === "Duplicate" ? (
            <>
              <h1 className="mt-5 text-2xl font-bold">You&apos;re already on this shift</h1>
              <p className="mx-auto mt-2 max-w-md text-muted-foreground">
                We&apos;ve emailed your confirmation and manage link again to {email.trim()}.
              </p>
            </>
          ) : confirmed ? (
            <>
              <h1 className="mt-5 text-2xl font-bold">You&apos;re in, {name.trim().split(/\s+/)[0]}!</h1>
              <p className="mx-auto mt-2 max-w-md text-muted-foreground">
                A confirmation with a calendar invite is on its way to {email.trim()}. We&apos;ll remind you before the shift.
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-2xl font-bold">
                You&apos;re #{result.waitlistPosition ?? "?"} on the waitlist
              </h1>
              <p className="mx-auto mt-2 max-w-md text-muted-foreground">
                If a spot opens, you&apos;ll be moved in automatically and we&apos;ll email {email.trim()} right away.
              </p>
            </>
          )}

          <div className="mx-auto mt-6 max-w-sm rounded-xl bg-muted/50 p-4 text-left text-sm">
            <p className="font-semibold">{opportunity.title}</p>
            <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
              <Clock className="h-4 w-4" />
              {formatShiftDay(selected.date)} · {formatClock(selected.startTime)} – {formatClock(selected.endTime)}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
              <MapPin className="h-4 w-4" />
              {opportunity.address ?? selected.location}
            </p>
          </div>

          {result.result === "Created" && (
            <div className="mx-auto mt-6 flex max-w-sm flex-col gap-2">
              {confirmed && (
                <div className="grid grid-cols-2 gap-2">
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
              {manageUrl && (
                <>
                  <Link
                    href={`/manage/${result.manageToken}`}
                    target={embed ? "_blank" : undefined}
                    rel={embed ? "noopener" : undefined}
                    className="inline-flex h-11 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    View or cancel my sign-up
                  </Link>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(manageUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="inline-flex h-9 items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied ? "Copied" : "Copy my private manage link"}
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setResult(null);
              setAccepted(false);
            }}
            className="mt-6 text-sm font-medium text-primary hover:underline"
          >
            Sign up for another shift
          </button>
        </div>
      </PublicShell>
    );
  }

  const fieldErrors = {
    name: error && /name/i.test(error),
    email: error && /email/i.test(error),
    phone: error && /phone/i.test(error),
  };

  return (
    <PublicShell wide>
      <Link href={href("/join")} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />
        All opportunities
      </Link>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px] lg:items-start">
        <div className="space-y-6">
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
            <span className="text-xs font-medium uppercase tracking-wide text-primary">
              {CATEGORY_LABEL[opportunity.category] ?? opportunity.category}
            </span>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{opportunity.title}</h1>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-muted-foreground">{opportunity.description}</p>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(opportunity.address ?? opportunity.location)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 hover:text-primary"
              >
                <MapPin className="h-4 w-4 text-primary" />
                <span>
                  {opportunity.location}
                  {opportunity.address && <span className="text-muted-foreground"> · {opportunity.address}</span>}
                </span>
              </a>
            </div>
            {opportunity.skillsNeeded.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {opportunity.skillsNeeded.map((skill) => (
                  <span key={skill} className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="shifts-heading">
            <h2 id="shifts-heading" className="mb-3 text-lg font-semibold">
              1. Pick a shift
            </h2>
            {shifts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                No upcoming shifts right now. Check back soon.
              </div>
            ) : (
              <div className="space-y-5" role="radiogroup" aria-label="Shifts">
                {byDay.map(([day, list]) => (
                  <div key={day}>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{day}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {list.map((s) => {
                        const active = s._id === shiftId;
                        return (
                          <button
                            key={s._id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => choose(s._id)}
                            className={cn(
                              "rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                              active
                                ? "border-primary bg-primary/10 ring-1 ring-primary"
                                : "border-border bg-card hover:border-primary/40"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold tabular-nums">
                                {formatClock(s.startTime)} – {formatClock(s.endTime)}
                              </span>
                              <span
                                className={cn(
                                  "h-4 w-4 shrink-0 rounded-full border-2",
                                  active ? "border-primary bg-primary shadow-[inset_0_0_0_3px_var(--color-card)]" : "border-muted-foreground/40"
                                )}
                              />
                            </div>
                            {s.location !== opportunity.location && (
                              <p className="mt-1 text-xs text-muted-foreground">{s.location}</p>
                            )}
                            <p className={cn("mt-2 text-xs", s.isFull ? "text-warning" : "text-muted-foreground")}>
                              {spotsLabel(s.spotsLeft, s.waitlistCount)}
                            </p>
                            <SpotsMeter total={s.spotsTotal} left={s.spotsLeft} className="mt-2" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {shifts.length > 0 && (
          <div ref={formRef} className="scroll-mt-20 lg:sticky lg:top-20">
            <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5 sm:p-6" noValidate>
              <h2 className="text-lg font-semibold">2. Your details</h2>
              {selected && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatShiftDay(selected.date, "short")} · {formatClock(selected.startTime)} – {formatClock(selected.endTime)}
                </p>
              )}

              {selected?.isFull && (
                <div className="mt-4 flex gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <p>
                    This shift is full. Join the waitlist
                    {selected.waitlistCount > 0 ? ` (${selected.waitlistCount} ahead of you)` : ""} and you&apos;ll move in automatically if someone cancels.
                  </p>
                </div>
              )}

              <div className="mt-5 space-y-4">
                <div>
                  <label htmlFor="vh-name" className="mb-1.5 block text-sm font-medium">
                    Full name
                  </label>
                  <input
                    id="vh-name"
                    autoComplete="name"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={!!fieldErrors.name || undefined}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="vh-email" className="mb-1.5 block text-sm font-medium">
                    Email
                  </label>
                  <input
                    id="vh-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={!!fieldErrors.email || undefined}
                    className={inputClass}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">For your confirmation, reminders and cancel link.</p>
                </div>
                <div>
                  <label htmlFor="vh-phone" className="mb-1.5 block text-sm font-medium">
                    Phone <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <input
                    id="vh-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    aria-invalid={!!fieldErrors.phone || undefined}
                    className={inputClass}
                  />
                </div>

                {/* Honeypot: hidden from people, tempting to bots. */}
                <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                  <label htmlFor="vh-website">Website</label>
                  <input
                    id="vh-website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>

                <div className="rounded-xl border border-border bg-background/50">
                  <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5 text-sm font-medium">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    Volunteer waiver
                  </div>
                  <div
                    tabIndex={0}
                    className="max-h-40 overflow-y-auto whitespace-pre-line px-3.5 py-3 text-xs leading-relaxed text-muted-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    aria-label="Waiver text"
                  >
                    {data.waiver.text}
                  </div>
                  <label className="flex cursor-pointer items-start gap-3 border-t border-border px-3.5 py-3 text-sm">
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(e) => setAccepted(e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--color-primary)]"
                    />
                    <span>I have read and accept the volunteer waiver.</span>
                  </label>
                </div>
              </div>

              {error && (
                <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !selected}
                className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
              >
                {submitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {selected?.isFull ? "Join the waitlist" : "Sign me up"}
              </button>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                No account needed. We only use your details for this shift.
              </p>
            </form>
          </div>
        )}
      </div>
    </PublicShell>
  );
}
