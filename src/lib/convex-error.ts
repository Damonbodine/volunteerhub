import { ConvexError } from "convex/values";

/**
 * A message safe to show people. Public functions throw ConvexError with
 * { code, message }, which survives production error redaction; anything else
 * becomes a generic message.
 */
export function readError(err: unknown, fallback = "Something went wrong. Please try again."): {
  code: string | null;
  message: string;
} {
  if (err instanceof ConvexError) {
    const data = err.data as unknown;
    if (data && typeof data === "object" && "message" in data) {
      const d = data as { code?: unknown; message?: unknown };
      return {
        code: typeof d.code === "string" ? d.code : null,
        message: typeof d.message === "string" ? d.message : fallback,
      };
    }
    if (typeof data === "string") return { code: null, message: data };
  }
  if (err instanceof Error && process.env.NODE_ENV !== "production") {
    // In development Convex passes the server message through; show it.
    const match = /Uncaught Error: (.*?)(\n|$)/.exec(err.message);
    return { code: null, message: match ? match[1] : err.message };
  }
  return { code: null, message: fallback };
}
