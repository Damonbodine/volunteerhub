"use client";
export const dynamic = "force-dynamic";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";
import { CalendarCheck, Inbox, Mail, RotateCw, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RoleGuard } from "@/components/role-guard";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = {
  SignUpConfirmation: "Confirmation",
  WaitlistJoined: "Waitlist joined",
  WaitlistPromotion: "Waitlist promotion",
  Reminder48h: "Reminder · 2 days",
  Reminder2h: "Reminder · 2 hours",
  Cancellation: "Cancellation",
  ShiftCancelled: "Shift cancelled",
};

const STATUS_STYLE: Record<string, string> = {
  sent: "bg-success/15 text-success",
  logged: "bg-info/15 text-info",
  queued: "bg-muted text-muted-foreground",
  sending: "bg-muted text-muted-foreground",
  failed: "bg-destructive/15 text-destructive",
};

function Preview({ id, onClose }: { id: Id<"outbox">; onClose: () => void }) {
  const msg = useQuery(api.emails.get, { id });
  const retry = useMutation(api.emails.retry);
  const [tab, setTab] = useState<"html" | "text">("html");
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/50" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-background"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          {msg ? (
            <div className="min-w-0">
              <p className="truncate font-semibold">{msg.subject}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                To {msg.to} · {new Date(msg._creationTime).toLocaleString()}
              </p>
              {msg.error && <p className="mt-2 text-xs text-destructive">{msg.error}</p>}
            </div>
          ) : (
            <Skeleton className="h-10 w-64" />
          )}
          <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {msg && (
          <>
            <div className="flex items-center gap-2 border-b border-border px-5 py-2">
              {(["html", "text"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn("rounded-md px-3 py-1 text-sm", tab === t ? "bg-muted font-medium" : "text-muted-foreground")}
                >
                  {t === "html" ? "Email" : "Plain text"}
                </button>
              ))}
              {msg.icsContent && (
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarCheck className="h-3.5 w-3.5" /> Calendar invite attached
                </span>
              )}
            </div>
            <div className="flex-1 overflow-auto bg-muted/30">
              {tab === "html" ? (
                // sandbox with no permissions: no scripts, no forms, no navigation.
                <iframe title="Email preview" sandbox="" srcDoc={msg.html} className="h-full min-h-[70vh] w-full bg-white" />
              ) : (
                <pre className="whitespace-pre-wrap p-5 text-sm">{msg.text}</pre>
              )}
            </div>
            {(msg.status === "failed" || msg.status === "logged") && (
              <div className="border-t border-border p-4">
                <Button onClick={() => retry({ id })} variant="outline">
                  <RotateCw className="h-4 w-4" />
                  {msg.status === "failed" ? "Try sending again" : "Send now"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function OutboxContent() {
  const data = useQuery(api.emails.list);
  const [filter, setFilter] = useState<string>("all");
  const [open, setOpen] = useState<Id<"outbox"> | null>(null);

  const rows = useMemo(
    () => (data?.rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [data, filter]
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of data?.rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [data]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Outbox</h1>
        <p className="mt-1 text-muted-foreground">Every email VolunteerHub sends, or would send, to your volunteers.</p>
      </div>

      {data && !data.providerConfigured && (
        <div className="flex gap-3 rounded-xl border border-info/30 bg-info/10 p-4 text-sm">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-info" />
          <div>
            <p className="font-medium">Email isn&apos;t connected yet, so messages are logged here instead of sent.</p>
            <p className="mt-1 text-muted-foreground">
              To send for real, set <code className="rounded bg-muted px-1">RESEND_API_KEY</code> and{" "}
              <code className="rounded bg-muted px-1">EMAIL_FROM</code> in your Convex environment. Logged messages can
              then be sent with &quot;Send now&quot;.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {["all", "sent", "logged", "queued", "failed"].map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm capitalize",
              filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"
            )}
          >
            {f}
            {f !== "all" && counts[f] ? ` · ${counts[f]}` : ""}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Messages</CardTitle>
        </CardHeader>
        <CardContent>
          {data === undefined ? (
            <Skeleton className="h-64 w-full" />
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
              <Inbox className="h-8 w-8" />
              <p>No messages yet. Confirmations appear here as soon as someone signs up.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r._id}>
                  <button
                    type="button"
                    onClick={() => setOpen(r._id)}
                    className="flex w-full flex-col gap-1 py-3 text-left hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-4 sm:px-2"
                  >
                    <span className={cn("w-fit shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[r.status])}>
                      {r.status}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.subject}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {KIND_LABEL[r.kind] ?? r.kind} · {r.to}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{new Date(r._creationTime).toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {open && <Preview id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export default function OutboxPage() {
  return (
    <RoleGuard allowedRoles={["Admin", "Coordinator"]}>
      <OutboxContent />
    </RoleGuard>
  );
}
