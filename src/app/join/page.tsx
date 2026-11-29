"use client";
export const dynamic = "force-dynamic";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ArrowRight, CalendarDays, Clock, MapPin, Search, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatClock, formatShiftDay } from "@/lib/shift-time";
import { CATEGORY_LABEL, PublicShell, SpotsMeter, spotsLabel, useEmbed, useEmbedHref } from "@/components/public/public-shell";

const FILTERS = ["All", "Event", "Ongoing", "OneTime", "Seasonal"] as const;

export default function JoinPage() {
  const org = useQuery(api.publicSite.orgInfo);
  const opportunities = useQuery(api.publicSite.listOpportunities);
  const embed = useEmbed();
  const href = useEmbedHref();
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState<(typeof FILTERS)[number]>("All");

  const visible = useMemo(() => {
    const t = term.trim().toLowerCase();
    return (opportunities ?? []).filter(
      (o) =>
        (category === "All" || o.category === category) &&
        (!t ||
          o.title.toLowerCase().includes(t) ||
          o.description.toLowerCase().includes(t) ||
          o.location.toLowerCase().includes(t) ||
          o.skillsNeeded.some((s) => s.toLowerCase().includes(t)))
    );
  }, [opportunities, term, category]);

  const totals = useMemo(() => {
    const list = opportunities ?? [];
    return {
      shifts: list.reduce((s, o) => s + o.upcomingShiftCount, 0),
      spots: list.reduce((s, o) => s + o.openSpots, 0),
    };
  }, [opportunities]);

  const categoriesInUse = new Set((opportunities ?? []).map((o) => o.category));

  return (
    <PublicShell wide>
      {!embed && (
        <section className="relative mb-8 overflow-hidden rounded-2xl border border-border bg-card px-5 py-8 sm:px-10 sm:py-12">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/20 blur-3xl"
          />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-chart-2/10 blur-3xl" />
          <p className="relative mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            {org?.orgName ?? "Volunteer"} needs you
          </p>
          <h1 className="relative max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
            Give a few hours. Make a real difference.
          </h1>
          <p className="relative mt-3 max-w-xl text-base text-muted-foreground">
            {org?.tagline ?? "Pick a shift, add your name, and you're in. No account needed."}
          </p>
          {opportunities && opportunities.length > 0 && (
            <div className="relative mt-6 flex flex-wrap gap-6 text-sm">
              <div>
                <p className="text-2xl font-bold tabular-nums">{totals.spots}</p>
                <p className="text-muted-foreground">open spots</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">{totals.shifts}</p>
                <p className="text-muted-foreground">upcoming shifts</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">{opportunities.length}</p>
                <p className="text-muted-foreground">ways to help</p>
              </div>
            </div>
          )}
        </section>
      )}

      {org && !org.enabled ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center">
          <p className="font-semibold">Online sign-up is closed right now</p>
          <p className="mt-1 text-sm text-muted-foreground">Please check back soon or contact the organizer.</p>
        </div>
      ) : (
        <>
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full sm:max-w-sm">
              <span className="sr-only">Search opportunities</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Search by name, place or skill"
                className="h-11 w-full rounded-xl border border-input bg-input/30 pl-9 pr-3 text-base outline-none transition focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm"
              />
            </label>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Filter by type">
              {FILTERS.filter((f) => f === "All" || categoriesInUse.has(f)).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={category === f}
                  onClick={() => setCategory(f)}
                  className={cn(
                    "h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition",
                    category === f
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {f === "All" ? "All" : CATEGORY_LABEL[f]}
                </button>
              ))}
            </div>
          </div>

          {opportunities === undefined ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-60 rounded-2xl" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <p className="font-semibold">
                {opportunities.length === 0 ? "No shifts open right now" : "Nothing matches that search"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {opportunities.length === 0
                  ? "New shifts are added all the time. Check back soon."
                  : "Try another word or clear the filter."}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {visible.map((o) => (
                <Link
                  key={o._id}
                  href={href(`/join/${o._id}`)}
                  className="group flex flex-col rounded-2xl border border-border bg-card p-5 transition hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-medium uppercase tracking-wide text-primary">
                        {CATEGORY_LABEL[o.category] ?? o.category}
                      </span>
                      <h2 className="mt-1 text-lg font-semibold leading-snug group-hover:text-primary">{o.title}</h2>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                        o.openSpots > 0 ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
                      )}
                    >
                      {o.openSpots > 0 ? `${o.openSpots} open` : "Waitlist"}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{o.description}</p>
                  <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="h-4 w-4 shrink-0 text-primary" />
                    <span className="truncate">{o.location}</span>
                  </p>

                  <ul className="mt-4 space-y-2">
                    {o.nextShifts.map((s) => (
                      <li key={s._id} className="rounded-xl bg-muted/50 px-3 py-2">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate font-medium">{formatShiftDay(s.date, "short")}</span>
                            <Clock className="ml-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate text-muted-foreground">{formatClock(s.startTime)}</span>
                          </span>
                          <span className={cn("shrink-0 text-xs", s.isFull ? "text-warning" : "text-muted-foreground")}>
                            {spotsLabel(s.spotsLeft, s.waitlistCount)}
                          </span>
                        </div>
                        <SpotsMeter total={s.spotsTotal} left={s.spotsLeft} className="mt-2" />
                      </li>
                    ))}
                  </ul>

                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                    {o.upcomingShiftCount > 3 ? `See all ${o.upcomingShiftCount} shifts` : "Pick a shift"}
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </PublicShell>
  );
}
