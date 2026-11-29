import { MutationCtx, QueryCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";

type Ctx = QueryCtx | MutationCtx;

/**
 * The signed-in user's record, only if it is active.
 * Returns null when signed out, not yet provisioned, or deactivated by an Admin.
 */
export async function getActiveUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
    .unique();
  if (!user || !user.isActive) return null;
  return user;
}

export async function requireActiveUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getActiveUser(ctx);
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function requireRole(
  ctx: Ctx,
  roles: Doc<"users">["role"][]
): Promise<Doc<"users">> {
  const user = await requireActiveUser(ctx);
  if (!roles.includes(user.role)) throw new Error("Unauthorized");
  return user;
}

export function isStaff(user: Doc<"users">): boolean {
  return user.role === "Admin" || user.role === "Coordinator";
}

/** Volunteers see published opportunities; drafts are for Admins and their coordinator. */
export function canSeeOpportunity(
  user: Doc<"users">,
  opportunity: Doc<"opportunities"> | null
): boolean {
  if (!opportunity) return false;
  if (user.role === "Admin") return true;
  if (opportunity.status !== "Draft") return true;
  return opportunity.coordinatorId === user._id;
}

/** Admins manage everything; a Coordinator manages the opportunities assigned to them. */
export function canManageOpportunity(
  user: Doc<"users">,
  opportunity: Doc<"opportunities"> | null
): boolean {
  if (!opportunity) return false;
  if (user.role === "Admin") return true;
  return user.role === "Coordinator" && opportunity.coordinatorId === user._id;
}

/** Admins manage every team; a Coordinator manages the teams they lead. */
export function canManageTeam(user: Doc<"users">, team: Doc<"teams"> | null): boolean {
  if (!team) return false;
  if (user.role === "Admin") return true;
  return user.role === "Coordinator" && team.coordinatorId === user._id;
}
