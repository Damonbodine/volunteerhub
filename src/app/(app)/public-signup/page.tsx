"use client";
export const dynamic = "force-dynamic";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";
import { Check, CodeXml, Copy, ExternalLink, Eye, EyeOff, Globe, MonitorSmartphone, TabletSmartphone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RoleGuard } from "@/components/role-guard";
import { cn } from "@/lib/utils";

function CopyField({ value, multiline = false, label }: { value: string; multiline?: boolean; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="relative">
      {multiline ? (
        <textarea
          readOnly
          aria-label={label}
          value={value}
          rows={7}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full resize-none rounded-lg border border-input bg-input/30 p-3 pr-24 font-mono text-xs leading-relaxed"
        />
      ) : (
        <input
          readOnly
          aria-label={label}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="h-10 w-full rounded-lg border border-input bg-input/30 px-3 pr-24 font-mono text-sm"
        />
      )}
      <button
        type="button"
        onClick={copy}
        className="absolute right-2 top-2 inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function embedSnippet(origin: string, path: string) {
  return `<iframe id="volunteerhub-signup" src="${origin}${path}${path.includes("?") ? "&" : "?"}embed=1"
  title="Volunteer sign-up" loading="lazy"
  style="width:100%;min-height:640px;border:0;border-radius:16px"></iframe>
<script>
  // Grows the frame to fit its content. Only listens to ${origin}.
  window.addEventListener("message", function (e) {
    if (e.origin !== "${origin}" || !e.data || e.data.type !== "volunteerhub:height") return;
    var f = document.getElementById("volunteerhub-signup");
    if (f) f.style.height = e.data.height + "px";
  });
</script>`;
}

function PublicSignupContent() {
  const me = useQuery(api.users.getCurrentUser);
  const opportunities = useQuery(api.opportunities.list, {});
  const org = useQuery(api.publicSite.orgInfo);
  const setListing = useMutation(api.opportunities.setPublicListing);
  const [origin, setOrigin] = useState("");
  const [embedFor, setEmbedFor] = useState<string>("all");
  const [busy, setBusy] = useState<Id<"opportunities"> | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);

  const publicUrl = `${origin}/join`;
  const live = (opportunities ?? []).filter((o) => o.status === "Active" || o.status === "Full");
  const path = embedFor === "all" ? "/join" : `/join/${embedFor}`;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Public sign-up</h1>
        <p className="mt-1 text-muted-foreground">
          Share one link and let shifts fill themselves. Anyone can sign up without an account, get a confirmation with a
          calendar invite, reminders before the shift, and a link to cancel. When a shift fills, a waitlist takes over and
          promotes people automatically.
        </p>
      </div>

      {org && !org.enabled && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
          Public sign-up is turned off.{" "}
          {me?.role === "Admin" ? (
            <Link href="/settings/organization" className="font-medium text-primary underline">
              Turn it on in Organization settings
            </Link>
          ) : (
            "Ask an Admin to turn it on."
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" /> Your public page
          </CardTitle>
          <CardDescription>Post it on social media, in newsletters, or print it on a flyer.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyField value={publicUrl} label="Public sign-up link" />
          <div className="flex flex-wrap gap-2">
            <a
              href="/join"
              target="_blank"
              rel="noopener"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted"
            >
              <ExternalLink className="h-4 w-4" /> Open public page
            </a>
            <Link href="/kiosk" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted">
              <TabletSmartphone className="h-4 w-4" /> Launch check-in kiosk
            </Link>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CodeXml className="h-4 w-4 text-primary" /> Embed on your website
          </CardTitle>
          <CardDescription>
            Paste this into any page (WordPress, Squarespace, Wix custom HTML block). It resizes itself to fit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">Show</span>
            <select
              value={embedFor}
              onChange={(e) => setEmbedFor(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-input/30 px-3 text-sm sm:w-80"
            >
              <option value="all">All open opportunities</option>
              {live.map((o) => (
                <option key={o._id} value={o._id}>
                  Just: {o.title}
                </option>
              ))}
            </select>
          </label>
          <CopyField value={embedSnippet(origin, path)} multiline label="Embed code" />
          <details className="group rounded-lg border border-border">
            <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <MonitorSmartphone className="h-4 w-4" /> Preview the embed
            </summary>
            {origin && (
              <iframe
                title="Embed preview"
                src={`${path}?embed=1`}
                className="h-[560px] w-full rounded-b-lg border-t border-border"
              />
            )}
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What&apos;s on the public page</CardTitle>
          <CardDescription>
            Active opportunities with upcoming shifts are listed. Hide any you want to fill privately. Volunteer names and
            emails are never shown publicly.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {opportunities === undefined || me === undefined ? (
            <Skeleton className="h-40 w-full" />
          ) : live.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No active opportunities yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {live.map((o) => {
                const canManage = me?.role === "Admin" || (me?.role === "Coordinator" && o.coordinatorId === me._id);
                const listed = !o.hidePublic;
                return (
                  <li key={o._id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{o.title}</p>
                      <p className="text-xs text-muted-foreground">{o.location}</p>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs",
                        listed ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                      )}
                    >
                      {listed ? "Listed" : "Hidden"}
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        disabled={busy === o._id}
                        onClick={async () => {
                          setBusy(o._id);
                          try {
                            await setListing({ id: o._id, listed: !listed });
                          } finally {
                            setBusy(null);
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs hover:bg-muted"
                      >
                        {listed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {listed ? "Hide" : "List"}
                      </button>
                    )}
                    {listed && (
                      <a
                        href={`/join/${o._id}`}
                        target="_blank"
                        rel="noopener"
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Open public page for ${o.title}`}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function PublicSignupPage() {
  return (
    <RoleGuard allowedRoles={["Admin", "Coordinator"]}>
      <PublicSignupContent />
    </RoleGuard>
  );
}
