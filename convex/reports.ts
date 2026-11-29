// Hours and dollar-value reporting, plus CSV exports.
// Admins see everything; a Coordinator sees their own opportunities and teams.

import { query, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { requireRole } from "./authHelpers";
import { getOrgSettings } from "./orgSettings";

const DAY = 86_400_000;

type Scope = {
  caller: Doc<"users">;
  opportunities: Map<Id<"opportunities">, Doc<"opportunities">>;
  teams: Map<Id<"teams">, Doc<"teams">>;
};

async function loadScope(ctx: QueryCtx): Promise<Scope> {
  const caller = await requireRole(ctx, ["Admin", "Coordinator"]);
  const opps =
    caller.role === "Admin"
      ? await ctx.db.query("opportunities").take(1000)
      : await ctx.db
          .query("opportunities")
          .withIndex("by_coordinatorId", (q) => q.eq("coordinatorId", caller._id))
          .take(500);
  const teams =
    caller.role === "Admin"
      ? await ctx.db.query("teams").take(500)
      : await ctx.db
          .query("teams")
          .withIndex("by_coordinatorId", (q) => q.eq("coordinatorId", caller._id))
          .take(200);
  return {
    caller,
    opportunities: new Map<Id<"opportunities">, Doc<"opportunities">>(
      opps.map((o): [Id<"opportunities">, Doc<"opportunities">] => [o._id, o])
    ),
    teams: new Map<Id<"teams">, Doc<"teams">>(teams.map((t): [Id<"teams">, Doc<"teams">] => [t._id, t])),
  };
}

type ScopedLog = {
  log: Doc<"hourLogs">;
  workDate: number;
  opportunity: Doc<"opportunities">;
};

async function scopedLogs(
  ctx: QueryCtx,
  scope: Scope,
  args: { from?: number; to?: number; opportunityId?: Id<"opportunities"> },
  statuses: Doc<"hourLogs">["status"][]
): Promise<ScopedLog[]> {
  const logs: Doc<"hourLogs">[] = [];
  const oppIds = args.opportunityId ? [args.opportunityId] : [...scope.opportunities.keys()];
  for (const status of statuses) {
    if (scope.caller.role === "Admin" && !args.opportunityId) {
      logs.push(
        ...(await ctx.db
          .query("hourLogs")
          .withIndex("by_status", (q) => q.eq("status", status))
          .take(4000))
      );
    } else {
      for (const oppId of oppIds) {
        if (!scope.opportunities.has(oppId)) continue;
        logs.push(
          ...(await ctx.db
            .query("hourLogs")
            .withIndex("by_opportunityId_and_status", (q) => q.eq("opportunityId", oppId).eq("status", status))
            .take(2000))
        );
      }
    }
  }

  const shiftCache = new Map<Id<"shifts">, Doc<"shifts"> | null>();
  const out: ScopedLog[] = [];
  for (const log of logs) {
    const opportunity = scope.opportunities.get(log.opportunityId);
    if (!opportunity) continue;
    if (!shiftCache.has(log.shiftId)) shiftCache.set(log.shiftId, await ctx.db.get(log.shiftId));
    const shift = shiftCache.get(log.shiftId);
    // When the work happened: the shift's day, or when it was logged.
    const workDate = shift?.date ?? log.submittedAt;
    if (args.from !== undefined && workDate < args.from) continue;
    if (args.to !== undefined && workDate >= args.to + DAY) continue;
    out.push({ log, workDate, opportunity });
  }
  return out;
}

/** volunteerId -> ids of the visible teams they belong to. */
async function teamMembership(ctx: QueryCtx, scope: Scope): Promise<Map<Id<"users">, Id<"teams">[]>> {
  const map = new Map<Id<"users">, Id<"teams">[]>();
  for (const teamId of scope.teams.keys()) {
    const members = await ctx.db
      .query("teamMembers")
      .withIndex("by_teamId", (q) => q.eq("teamId", teamId))
      .take(1000);
    for (const m of members) map.set(m.volunteerId, [...(map.get(m.volunteerId) ?? []), teamId]);
  }
  return map;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const reportArgs = {
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  opportunityId: v.optional(v.id("opportunities")),
  teamId: v.optional(v.id("teams")),
};

export const hoursValue = query({
  args: reportArgs,
  handler: async (ctx, args) => {
    const scope = await loadScope(ctx);
    const settings = await getOrgSettings(ctx);
    if (args.teamId && !scope.teams.has(args.teamId)) throw new Error("Unauthorized");

    const membership = await teamMembership(ctx, scope);
    const inTeam = (volunteerId: Id<"users">) =>
      !args.teamId || (membership.get(volunteerId) ?? []).includes(args.teamId);

    const all = (await scopedLogs(ctx, scope, args, ["Approved", "Pending"])).filter((x) => inTeam(x.log.volunteerId));
    const approved = all.filter((x) => x.log.status === "Approved");
    const pending = all.filter((x) => x.log.status === "Pending");
    const rate = settings.hourlyValue;

    const approvedHours = approved.reduce((s, x) => s + x.log.hoursWorked, 0);
    const pendingHours = pending.reduce((s, x) => s + x.log.hoursWorked, 0);

    type Bucket = { id: string; name: string; hours: number; volunteers: Set<string> };
    const byOpp = new Map<string, Bucket>();
    const byTeam = new Map<string, Bucket>();
    const byMonth = new Map<string, number>();
    const byVolunteer = new Map<Id<"users">, number>();
    const shiftsServed = new Set<string>();

    for (const { log, workDate, opportunity } of approved) {
      const o: Bucket = byOpp.get(opportunity._id) ?? {
        id: opportunity._id,
        name: opportunity.title,
        hours: 0,
        volunteers: new Set<string>(),
      };
      o.hours += log.hoursWorked;
      o.volunteers.add(log.volunteerId);
      byOpp.set(opportunity._id, o);

      const teamIds: string[] = membership.get(log.volunteerId) ?? [];
      const keys: string[] = teamIds.length ? teamIds : ["none"];
      for (const key of keys) {
        const team = key === "none" ? undefined : scope.teams.get(key as Id<"teams">);
        const name = team?.name ?? "No team";
        const t: Bucket = byTeam.get(key) ?? { id: key, name, hours: 0, volunteers: new Set<string>() };
        t.hours += log.hoursWorked;
        t.volunteers.add(log.volunteerId);
        byTeam.set(key, t);
      }

      const month = new Date(workDate).toISOString().slice(0, 7);
      byMonth.set(month, (byMonth.get(month) ?? 0) + log.hoursWorked);
      byVolunteer.set(log.volunteerId, (byVolunteer.get(log.volunteerId) ?? 0) + log.hoursWorked);
      shiftsServed.add(log.shiftId);
    }

    const topVolunteers = await Promise.all(
      [...byVolunteer.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(async ([id, hours]) => {
          const user = await ctx.db.get(id);
          return { id, name: user?.name ?? "Unknown", isGuest: !!user?.isGuest, hours: round2(hours), value: round2(hours * rate) };
        })
    );

    const shape = (m: Map<string, Bucket>) =>
      [...m.values()]
        .map((b) => ({
          id: b.id,
          name: b.name,
          hours: round2(b.hours),
          value: round2(b.hours * rate),
          volunteers: b.volunteers.size,
        }))
        .sort((a, b) => b.hours - a.hours);

    return {
      hourlyValue: rate,
      hourlyValueSource: settings.hourlyValueSource,
      totals: {
        approvedHours: round2(approvedHours),
        pendingHours: round2(pendingHours),
        value: round2(approvedHours * rate),
        pendingValue: round2(pendingHours * rate),
        volunteers: byVolunteer.size,
        shifts: shiftsServed.size,
        logs: approved.length,
      },
      byOpportunity: shape(byOpp),
      byTeam: shape(byTeam),
      byMonth: [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, hours]) => ({
        month,
        hours: round2(hours),
        value: round2(hours * rate),
      })),
      topVolunteers,
      filters: {
        opportunities: [...scope.opportunities.values()]
          .map((o) => ({ id: o._id, title: o.title }))
          .sort((a, b) => a.title.localeCompare(b.title)),
        teams: [...scope.teams.values()].map((t) => ({ id: t._id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name)),
      },
    };
  },
});

export const exportHourLogs = query({
  args: { ...reportArgs, includePending: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const scope = await loadScope(ctx);
    if (args.teamId && !scope.teams.has(args.teamId)) throw new Error("Unauthorized");
    const settings = await getOrgSettings(ctx);
    const membership = await teamMembership(ctx, scope);
    const statuses: Doc<"hourLogs">["status"][] = args.includePending ? ["Approved", "Pending"] : ["Approved"];
    const rows = (await scopedLogs(ctx, scope, args, statuses)).filter(
      (x) => !args.teamId || (membership.get(x.log.volunteerId) ?? []).includes(args.teamId)
    );

    const userCache = new Map<Id<"users">, Doc<"users"> | null>();
    const out = [];
    for (const { log, workDate, opportunity } of rows.slice(0, 5000)) {
      if (!userCache.has(log.volunteerId)) userCache.set(log.volunteerId, await ctx.db.get(log.volunteerId));
      const user = userCache.get(log.volunteerId);
      out.push({
        date: new Date(workDate).toISOString().slice(0, 10),
        volunteer: user?.name ?? "Unknown",
        email: user?.email ?? "",
        guest: user?.isGuest ? "yes" : "no",
        opportunity: opportunity.title,
        teams: (membership.get(log.volunteerId) ?? []).map((id) => scope.teams.get(id)?.name ?? "").join("; "),
        hours: log.hoursWorked,
        value: round2(log.hoursWorked * settings.hourlyValue),
        status: log.status,
        source: log.source ?? "Self",
        description: log.description ?? "",
        submitted: new Date(log.submittedAt).toISOString(),
        approved: log.approvedAt ? new Date(log.approvedAt).toISOString() : "",
      });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  },
});

export const exportVolunteers = query({
  args: {},
  handler: async (ctx) => {
    const scope = await loadScope(ctx);

    let volunteers: Doc<"users">[];
    if (scope.caller.role === "Admin") {
      volunteers = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "Volunteer"))
        .take(2000);
    } else {
      // A coordinator's volunteers: their team members and anyone signed up
      // for one of their shifts.
      const ids = new Set<Id<"users">>();
      for (const teamId of scope.teams.keys()) {
        const members = await ctx.db.query("teamMembers").withIndex("by_teamId", (q) => q.eq("teamId", teamId)).take(1000);
        members.forEach((m) => ids.add(m.volunteerId));
      }
      for (const oppId of scope.opportunities.keys()) {
        const shifts = await ctx.db.query("shifts").withIndex("by_opportunityId", (q) => q.eq("opportunityId", oppId)).take(200);
        for (const shift of shifts) {
          const signUps = await ctx.db.query("signUps").withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id)).take(300);
          signUps.forEach((s) => ids.add(s.volunteerId));
        }
      }
      volunteers = [];
      for (const id of [...ids].slice(0, 2000)) {
        const user = await ctx.db.get(id);
        if (user) volunteers.push(user);
      }
    }

    const membership = await teamMembership(ctx, scope);
    const rows = [];
    for (const user of volunteers.slice(0, 1500)) {
      const logs = await ctx.db
        .query("hourLogs")
        .withIndex("by_volunteerId_and_status", (q) => q.eq("volunteerId", user._id).eq("status", "Approved"))
        .take(500);
      const visible = logs.filter((l) => scope.opportunities.has(l.opportunityId));
      const signUps = await ctx.db
        .query("signUps")
        .withIndex("by_volunteerId", (q) => q.eq("volunteerId", user._id))
        .take(500);
      const completed = signUps.filter((s) => s.status === "Completed").length;
      rows.push({
        name: user.name,
        email: user.email,
        phone: user.phone ?? "",
        account: user.isGuest ? "guest" : "account",
        role: user.role,
        active: user.isActive ? "yes" : "no",
        teams: (membership.get(user._id) ?? []).map((id) => scope.teams.get(id)?.name ?? "").join("; "),
        skills: (user.skills ?? []).join("; "),
        approvedHours: round2(visible.reduce((s, l) => s + l.hoursWorked, 0)),
        shiftsCompleted: completed,
        signUps: signUps.length,
        firstSeen: new Date(user._creationTime).toISOString().slice(0, 10),
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});
