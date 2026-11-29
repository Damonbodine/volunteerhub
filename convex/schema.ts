import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    role: v.union(v.literal("Admin"), v.literal("Coordinator"), v.literal("Volunteer")),
    bio: v.optional(v.string()),
    skills: v.optional(v.array(v.string())),
    availabilityNotes: v.optional(v.string()),
    isActive: v.boolean(),
    lastLoginAt: v.optional(v.number()),
    updatedAt: v.number(),
    // A volunteer who signed up on the public page or at the kiosk without an
    // account. Their clerkId is a random "guest:" placeholder that can never match
    // a Clerk token, so a guest record can't be signed in to. If they later create
    // an account with the same verified email, users:createOrGet links it.
    isGuest: v.optional(v.boolean()),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_role", ["role"])
    .index("by_isActive", ["isActive"]),

  opportunities: defineTable({
    title: v.string(),
    description: v.string(),
    category: v.union(
      v.literal("Event"),
      v.literal("Ongoing"),
      v.literal("OneTime"),
      v.literal("Seasonal")
    ),
    location: v.string(),
    address: v.optional(v.string()),
    startDate: v.number(),
    endDate: v.optional(v.number()),
    spotsTotal: v.number(),
    spotsFilled: v.number(),
    skillsNeeded: v.optional(v.array(v.string())),
    status: v.union(
      v.literal("Draft"),
      v.literal("Active"),
      v.literal("Full"),
      v.literal("Completed"),
      v.literal("Cancelled")
    ),
    coordinatorId: v.id("users"),
    imageUrl: v.optional(v.string()),
    isRecurring: v.boolean(),
    updatedAt: v.number(),
    // Active opportunities are listed on the public sign-up page unless hidden.
    hidePublic: v.optional(v.boolean()),
  })
    .index("by_status", ["status"])
    .index("by_coordinatorId", ["coordinatorId"])
    .index("by_category", ["category"])
    .index("by_status_and_category", ["status", "category"]),

  shifts: defineTable({
    opportunityId: v.id("opportunities"),
    date: v.number(),
    startTime: v.string(),
    endTime: v.string(),
    spotsAvailable: v.number(),
    spotsFilled: v.number(),
    locationOverride: v.optional(v.string()),
    notes: v.optional(v.string()),
    status: v.union(
      v.literal("Open"),
      v.literal("Full"),
      v.literal("Completed"),
      v.literal("Cancelled")
    ),
  })
    .index("by_opportunityId", ["opportunityId"])
    .index("by_status", ["status"])
    .index("by_date", ["date"])
    .index("by_opportunityId_and_status", ["opportunityId", "status"]),

  signUps: defineTable({
    shiftId: v.id("shifts"),
    volunteerId: v.id("users"),
    status: v.union(
      v.literal("Confirmed"),
      v.literal("Waitlisted"),
      v.literal("Cancelled"),
      v.literal("NoShow"),
      v.literal("Completed")
    ),
    signedUpAt: v.number(),
    cancelledAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    // Where the sign-up came from. Missing means the signed-in app (older rows).
    source: v.optional(
      v.union(v.literal("App"), v.literal("Public"), v.literal("Kiosk"), v.literal("Staff"))
    ),
    // Unguessable secret (256 bits, hex) for the volunteer's manage/cancel link.
    manageToken: v.optional(v.string()),
    waiverVersion: v.optional(v.string()),
    waiverAcceptedAt: v.optional(v.number()),
    promotedAt: v.optional(v.number()),
    reminder48hSentAt: v.optional(v.number()),
    reminder2hSentAt: v.optional(v.number()),
    checkedInAt: v.optional(v.number()),
    checkedOutAt: v.optional(v.number()),
    checkedInById: v.optional(v.id("users")),
  })
    .index("by_shiftId", ["shiftId"])
    .index("by_volunteerId", ["volunteerId"])
    .index("by_shiftId_and_volunteerId", ["shiftId", "volunteerId"])
    .index("by_shiftId_and_status", ["shiftId", "status"])
    .index("by_volunteerId_and_status", ["volunteerId", "status"])
    .index("by_manageToken", ["manageToken"]),

  hourLogs: defineTable({
    volunteerId: v.id("users"),
    shiftId: v.id("shifts"),
    opportunityId: v.id("opportunities"),
    hoursWorked: v.number(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("Pending"),
      v.literal("Approved"),
      v.literal("Rejected")
    ),
    approvedById: v.optional(v.id("users")),
    approvedAt: v.optional(v.number()),
    rejectedReason: v.optional(v.string()),
    submittedAt: v.number(),
    // Missing means the volunteer logged it themselves (older rows).
    source: v.optional(v.union(v.literal("Self"), v.literal("Kiosk"))),
  })
    .index("by_volunteerId", ["volunteerId"])
    .index("by_shiftId", ["shiftId"])
    .index("by_opportunityId", ["opportunityId"])
    .index("by_status", ["status"])
    .index("by_opportunityId_and_status", ["opportunityId", "status"])
    .index("by_volunteerId_and_status", ["volunteerId", "status"]),

  teams: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    coordinatorId: v.id("users"),
    isActive: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_coordinatorId", ["coordinatorId"])
    .index("by_isActive", ["isActive"]),

  teamMembers: defineTable({
    teamId: v.id("teams"),
    volunteerId: v.id("users"),
    joinedAt: v.number(),
  })
    .index("by_teamId", ["teamId"])
    .index("by_volunteerId", ["volunteerId"])
    .index("by_teamId_and_volunteerId", ["teamId", "volunteerId"]),

  notifications: defineTable({
    userId: v.id("users"),
    type: v.union(
      v.literal("ShiftReminder"),
      v.literal("SignUpConfirmed"),
      v.literal("HoursApproved"),
      v.literal("HoursRejected"),
      v.literal("NewOpportunity"),
      v.literal("ShiftCancelled"),
      v.literal("SystemAlert")
    ),
    title: v.string(),
    message: v.string(),
    link: v.optional(v.string()),
    isRead: v.boolean(),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_and_isRead", ["userId", "isRead"]),

  auditLogs: defineTable({
    userId: v.id("users"),
    action: v.union(
      v.literal("Create"),
      v.literal("Update"),
      v.literal("Delete"),
      v.literal("StatusChange"),
      v.literal("SignUp"),
      v.literal("HourLog"),
      v.literal("Login")
    ),
    entityType: v.string(),
    entityId: v.string(),
    details: v.optional(v.string()),
  })
    .index("by_userId", ["userId"])
    .index("by_entityType_and_entityId", ["entityType", "entityId"]),

  // One row per organization (this app is single-tenant). Missing fields fall
  // back to the defaults in convex/orgSettings.ts.
  orgSettings: defineTable({
    orgName: v.optional(v.string()),
    publicTagline: v.optional(v.string()),
    publicSignupsEnabled: v.optional(v.boolean()),
    timeZone: v.optional(v.string()),
    hourlyValue: v.optional(v.number()),
    hourlyValueSource: v.optional(v.string()),
    kioskAutoApprove: v.optional(v.boolean()),
    replyToEmail: v.optional(v.string()),
    currentWaiverVersion: v.optional(v.string()),
    updatedAt: v.number(),
  }),

  // Every waiver text ever shown, so a sign-up's waiverVersion always points at
  // the exact words the volunteer accepted.
  waiverVersions: defineTable({
    version: v.string(),
    text: v.string(),
    createdAt: v.number(),
    createdById: v.optional(v.id("users")),
  }).index("by_version", ["version"]),

  // Every email the app sends or would send. "logged" means no email provider
  // is configured, so the message was recorded here instead of sent.
  outbox: defineTable({
    kind: v.union(
      v.literal("SignUpConfirmation"),
      v.literal("WaitlistJoined"),
      v.literal("WaitlistPromotion"),
      v.literal("Reminder48h"),
      v.literal("Reminder2h"),
      v.literal("Cancellation"),
      v.literal("ShiftCancelled")
    ),
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    text: v.string(),
    icsContent: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("logged"),
      v.literal("failed")
    ),
    attempts: v.number(),
    providerId: v.optional(v.string()),
    error: v.optional(v.string()),
    signUpId: v.optional(v.id("signUps")),
    opportunityId: v.optional(v.id("opportunities")),
    sentAt: v.optional(v.number()),
  })
    .index("by_status", ["status"])
    .index("by_opportunityId", ["opportunityId"]),

  // Fixed-window counters for abuse limits on the public sign-up form.
  rateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),
});
