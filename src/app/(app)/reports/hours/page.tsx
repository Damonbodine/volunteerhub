"use client";
export const dynamic = "force-dynamic";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useConvex, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { Clock, DollarSign, Download, Hourglass, Info, LoaderCircle, Users, CalendarCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RoleGuard } from "@/components/role-guard";
import { cn } from "@/lib/utils";
import { downloadFile, toCsv } from "@/lib/csv";
import { readError } from "@/lib/convex-error";

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function utcDay(value: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

const PRESETS = {
  ytd: "This year",
  last12: "Last 12 months",
  quarter: "This quarter",
  lastMonth: "Last month",
  all: "All time",
} as const;
type Preset = keyof typeof PRESETS;

function presetRange(p: Preset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case "ytd":
      return { from: `${y}-01-01`, to: iso(now) };
    case "last12":
      return { from: iso(new Date(y, m - 11, 1)), to: iso(now) };
    case "quarter":
      return { from: iso(new Date(y, Math.floor(m / 3) * 3, 1)), to: iso(now) };
    case "lastMonth":
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case "all":
      return { from: "", to: "" };
  }
}

const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const hrs = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

function Tile({ icon: Icon, label, value, sub, accent }: { icon: typeof Clock; label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-5", accent ? "border-primary/40 bg-primary/10" : "border-border bg-card")}>
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Icon className={cn("h-4 w-4", accent ? "text-primary" : "text-muted-foreground")} />
      </div>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function BarList({ rows, max }: { rows: { id: string; name: string; hours: number; value: number; volunteers: number }[]; max: number }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No approved hours in this range.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium">{r.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {hrs(r.hours)} h · <span className="text-foreground">{money(r.value)}</span>
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${max > 0 ? Math.max(2, (r.hours / max) * 100) : 0}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{r.volunteers} volunteer{r.volunteers === 1 ? "" : "s"}</p>
        </li>
      ))}
    </ul>
  );
}

function HoursReport() {
  const convex = useConvex();
  const me = useQuery(api.users.getCurrentUser);
  const [preset, setPreset] = useState<Preset | "custom">("ytd");
  const [range, setRange] = useState(presetRange("ytd"));
  const [opportunityId, setOpportunityId] = useState<string>("");
  const [teamId, setTeamId] = useState<string>("");
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const args = useMemo(
    () => ({
      from: utcDay(range.from),
      to: utcDay(range.to),
      opportunityId: (opportunityId || undefined) as Id<"opportunities"> | undefined,
      teamId: (teamId || undefined) as Id<"teams"> | undefined,
    }),
    [range, opportunityId, teamId]
  );
  const report = useQuery(api.reports.hoursValue, args);

  const label = range.from || range.to ? `${range.from || "start"} to ${range.to || "today"}` : "all-time";

  const exportLogs = async () => {
    setExporting("logs");
    setError(null);
    try {
      const rows = await convex.query(api.reports.exportHourLogs, { ...args, includePending: true });
      downloadFile(`volunteer-hours-${label.replace(/\s+/g, "_")}.csv`, toCsv(rows), "text/csv;charset=utf-8");
    } catch (err) {
      setError(readError(err, "Export failed.").message);
    } finally {
      setExporting(null);
    }
  };

  const exportVolunteers = async () => {
    setExporting("volunteers");
    setError(null);
    try {
      const rows = await convex.query(api.reports.exportVolunteers, {});
      downloadFile(`volunteers-${iso(new Date())}.csv`, toCsv(rows), "text/csv;charset=utf-8");
    } catch (err) {
      setError(readError(err, "Export failed.").message);
    } finally {
      setExporting(null);
    }
  };

  const maxMonth = Math.max(0, ...(report?.byMonth ?? []).map((m) => m.hours));
  const maxOpp = Math.max(0, ...(report?.byOpportunity ?? []).map((m) => m.hours));
  const maxTeam = Math.max(0, ...(report?.byTeam ?? []).map((m) => m.hours));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Hours &amp; Value</h1>
          <p className="mt-1 text-muted-foreground">What your volunteers gave, in hours and dollars, ready for grant reports and your board.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportLogs}
            disabled={!!exporting}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-60"
          >
            {exporting === "logs" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Hour logs CSV
          </button>
          <button
            type="button"
            onClick={exportVolunteers}
            disabled={!!exporting}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-60"
          >
            {exporting === "volunteers" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Volunteers CSV
          </button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 pt-1 lg:flex-row lg:items-end">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESETS) as Preset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPreset(p);
                  setRange(presetRange(p));
                }}
                className={cn(
                  "h-8 rounded-full border px-3 text-sm",
                  preset === p ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {PRESETS[p]}
              </button>
            ))}
          </div>
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="text-xs text-muted-foreground">
              From
              <input
                type="date"
                value={range.from}
                onChange={(e) => {
                  setPreset("custom");
                  setRange({ ...range, from: e.target.value });
                }}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm text-foreground"
              />
            </label>
            <label className="text-xs text-muted-foreground">
              To
              <input
                type="date"
                value={range.to}
                onChange={(e) => {
                  setPreset("custom");
                  setRange({ ...range, to: e.target.value });
                }}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm text-foreground"
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Opportunity
              <select
                value={opportunityId}
                onChange={(e) => setOpportunityId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm text-foreground"
              >
                <option value="">All</option>
                {report?.filters.opportunities.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted-foreground">
              Team
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm text-foreground"
              >
                <option value="">All</option>
                {report?.filters.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </CardContent>
      </Card>

      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {report === undefined ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile icon={DollarSign} accent label="Value of volunteer time" value={money(report.totals.value)} sub={`at $${report.hourlyValue.toFixed(2)}/hour`} />
            <Tile icon={Clock} label="Approved hours" value={hrs(report.totals.approvedHours)} sub={`${report.totals.logs} hour logs`} />
            <Tile icon={Users} label="Volunteers" value={String(report.totals.volunteers)} sub={`across ${report.totals.shifts} shifts`} />
            <Tile
              icon={Hourglass}
              label="Waiting for approval"
              value={hrs(report.totals.pendingHours)}
              sub={report.totals.pendingHours > 0 ? `${money(report.totals.pendingValue)} more once approved` : "All caught up"}
            />
          </div>

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Dollar value uses {report.hourlyValueSource} (${report.hourlyValue.toFixed(2)}/hour).{" "}
              {me?.role === "Admin" ? (
                <Link href="/settings/organization" className="text-primary hover:underline">
                  Change the rate
                </Link>
              ) : (
                "An Admin can change the rate."
              )}
              . Hours count on the day of the shift; only approved hours are valued.
            </span>
          </p>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-primary" /> By month
              </CardTitle>
            </CardHeader>
            <CardContent>
              {report.byMonth.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No approved hours in this range.</p>
              ) : (
                <div className="flex h-48 items-end gap-2 overflow-x-auto pb-1">
                  {report.byMonth.map((m) => (
                    <div key={m.month} className="flex min-w-10 flex-1 flex-col items-center gap-1.5" title={`${hrs(m.hours)} h · ${money(m.value)}`}>
                      <span className="text-[11px] tabular-nums text-muted-foreground">{hrs(m.hours)}</span>
                      <div
                        className="w-full max-w-12 rounded-t-md bg-primary/80"
                        style={{ height: `${maxMonth > 0 ? Math.max(4, (m.hours / maxMonth) * 140) : 4}px` }}
                      />
                      <span className="text-[11px] text-muted-foreground">
                        {new Date(`${m.month}-15T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>By opportunity</CardTitle>
              </CardHeader>
              <CardContent>
                <BarList rows={report.byOpportunity} max={maxOpp} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>By team</CardTitle>
                <CardDescription>Volunteers on more than one team count toward each.</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList rows={report.byTeam} max={maxTeam} />
              </CardContent>
            </Card>
          </div>

          {report.topVolunteers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Top volunteers</CardTitle>
                <CardDescription>A good list for thank-you notes.</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="divide-y divide-border">
                  {report.topVolunteers.map((v, i) => (
                    <li key={v.id} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                      <span className="flex-1 truncate font-medium">
                        {v.name}
                        {v.isGuest && <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">guest</span>}
                      </span>
                      <span className="tabular-nums text-muted-foreground">{hrs(v.hours)} h</span>
                      <span className="w-20 text-right tabular-nums">{money(v.value)}</span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export default function HoursReportPage() {
  return (
    <RoleGuard allowedRoles={["Admin", "Coordinator"]}>
      <HoursReport />
    </RoleGuard>
  );
}
