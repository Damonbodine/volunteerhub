import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { requireActiveUser, requireRole } from "./authHelpers";

async function createAuditLog(
  ctx: any,
  userId: Id<"users">,
  action: "Create" | "Update" | "Delete" | "StatusChange" | "SignUp" | "HourLog" | "Login",
  entityType: string,
  entityId: string,
  details?: string
) {
  await ctx.db.insert("auditLogs", {
    userId,
    action,
    entityType,
    entityId,
    details,
  });
}

// The caller's own record (active or not), so the UI can show "Waiting for access".
export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
      .unique();
  },
});

// Creates the signed-in person's own record on first sign-in. Identity comes from
// the verified Clerk session, never from the browser. Self sign-up is the product
// here: new accounts are active Volunteers, who only see published opportunities
// and their own shifts, hours and notifications. Staff roles are granted by an Admin.
export const createOrGet = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthenticated");

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { lastLoginAt: Date.now() });
      return existing._id;
    }

    // Someone who signed up on the public page before making an account: link
    // their guest record (and its shifts and hours) to this sign-in. Only when
    // Clerk says the email is verified, so nobody can claim another person's
    // history by typing their address.
    const email = identity.email?.trim().toLowerCase();
    if (email && identity.emailVerified === true) {
      const guests = (
        await ctx.db
          .query("users")
          .withIndex("by_email", (q) => q.eq("email", email))
          .take(5)
      ).filter((u) => u.isGuest && u.role === "Volunteer");
      if (guests.length === 1) {
        const guest = guests[0];
        await ctx.db.patch(guest._id, {
          clerkId: identity.tokenIdentifier,
          isGuest: false,
          name: identity.name ?? guest.name,
          lastLoginAt: Date.now(),
          updatedAt: Date.now(),
        });
        await createAuditLog(ctx, guest._id, "Update", "users", guest._id, "Guest volunteer linked to new account");
        return guest._id;
      }
    }

    const userId = await ctx.db.insert("users", {
      clerkId: identity.tokenIdentifier,
      name: identity.name ?? identity.givenName ?? identity.email ?? "New volunteer",
      email: identity.email ?? "",
      role: "Volunteer",
      isActive: true,
      lastLoginAt: Date.now(),
      updatedAt: Date.now(),
    });

    await createAuditLog(ctx, userId, "Create", "users", userId, "User created via createOrGet");
    return userId;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, ["Admin"]);
    return await ctx.db.query("users").take(500);
  },
});

// Server-side lookup for AI actions; not callable from the browser.
export const getById = internalQuery({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.id);
  },
});

// Profile edits: you can edit yourself; an Admin can edit anyone.
export const update = mutation({
  args: {
    id: v.id("users"),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    bio: v.optional(v.string()),
    skills: v.optional(v.array(v.string())),
    availabilityNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireActiveUser(ctx);
    if (args.id !== caller._id && caller.role !== "Admin") {
      throw new Error("Unauthorized");
    }

    const { id, ...fields } = args;
    const patch: Record<string, any> = { updatedAt: Date.now() };
    if (fields.name !== undefined) patch.name = fields.name;
    if (fields.phone !== undefined) patch.phone = fields.phone;
    if (fields.bio !== undefined) patch.bio = fields.bio;
    if (fields.skills !== undefined) patch.skills = fields.skills;
    if (fields.availabilityNotes !== undefined) patch.availabilityNotes = fields.availabilityNotes;

    await ctx.db.patch(id, patch);
    await createAuditLog(ctx, caller._id, "Update", "users", id, "User profile updated");
  },
});

export const updateRole = mutation({
  args: {
    id: v.id("users"),
    role: v.union(v.literal("Admin"), v.literal("Coordinator"), v.literal("Volunteer")),
  },
  handler: async (ctx, args) => {
    const caller = await requireRole(ctx, ["Admin"]);
    if (args.id === caller._id) throw new Error("You can't change your own role");
    const target = await ctx.db.get(args.id);
    if (!target) throw new Error("User not found");
    // Staff roles need a real sign-in; a guest record has none yet.
    if (target.isGuest && args.role !== "Volunteer") {
      throw new Error("Guest volunteers need to create an account before they can be staff");
    }

    await ctx.db.patch(args.id, { role: args.role, updatedAt: Date.now() });
    await createAuditLog(ctx, caller._id, "Update", "users", args.id, `Role changed to ${args.role}`);
  },
});

export const listCoordinators = query({
  args: {},
  handler: async (ctx) => {
    await requireRole(ctx, ["Admin", "Coordinator"]);
    return await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "Coordinator"))
      .take(100);
  },
});

export const deactivate = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await requireRole(ctx, ["Admin"]);
    if (args.id === caller._id) throw new Error("You can't deactivate yourself");

    await ctx.db.patch(args.id, { isActive: false, updatedAt: Date.now() });
    await createAuditLog(ctx, caller._id, "StatusChange", "users", args.id, "User deactivated");
  },
});

export const activate = mutation({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await requireRole(ctx, ["Admin"]);

    await ctx.db.patch(args.id, { isActive: true, updatedAt: Date.now() });
    await createAuditLog(ctx, caller._id, "StatusChange", "users", args.id, "User activated");
  },
});

// Bootstrap the first Admin in a fresh deployment. Not callable from the browser;
// run it from the Convex CLI after that person has signed in once:
//   npx convex run users:activateAdmin '{"email":"you@yourorg.org"}' --prod
export const activateAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const matches = (await ctx.db.query("users").take(1000)).filter(
      (u) => !u.isGuest && u.email.toLowerCase() === args.email.toLowerCase()
    );
    if (matches.length !== 1) {
      throw new Error(`Expected one user with that email, found ${matches.length}`);
    }
    await ctx.db.patch(matches[0]._id, { role: "Admin", isActive: true, updatedAt: Date.now() });
    return matches[0]._id;
  },
});
