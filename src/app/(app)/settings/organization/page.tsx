"use client";
export const dynamic = "force-dynamic";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Building2, DollarSign, FileText, LoaderCircle, Mail } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { RoleGuard } from "@/components/role-guard";
import { readError } from "@/lib/convex-error";

const ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Toronto",
  "America/Vancouver",
  "Europe/London",
  "Europe/Berlin",
  "Australia/Sydney",
  "UTC",
];

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
      />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

function OrganizationSettings() {
  const settings = useQuery(api.orgSettings.get);
  const update = useMutation(api.orgSettings.update);
  const publishWaiver = useMutation(api.orgSettings.publishWaiver);

  const [form, setForm] = useState({
    orgName: "",
    publicTagline: "",
    timeZone: "",
    hourlyValue: "",
    hourlyValueSource: "",
    replyToEmail: "",
    publicSignupsEnabled: true,
    kioskAutoApprove: false,
  });
  const [waiver, setWaiver] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingWaiver, setSavingWaiver] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (settings && !loaded) {
      setForm({
        orgName: settings.orgName,
        publicTagline: settings.publicTagline,
        timeZone: settings.timeZone,
        hourlyValue: String(settings.hourlyValue),
        hourlyValueSource: settings.hourlyValueSource,
        replyToEmail: settings.replyToEmail ?? "",
        publicSignupsEnabled: settings.publicSignupsEnabled,
        kioskAutoApprove: settings.kioskAutoApprove,
      });
      setWaiver(settings.waiverText);
      setLoaded(true);
    }
  }, [settings, loaded]);

  if (settings === undefined) return <Skeleton className="h-96 max-w-3xl rounded-xl" />;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const value = Number(form.hourlyValue);
      if (!Number.isFinite(value)) throw new Error("Hourly value must be a number");
      await update({
        orgName: form.orgName,
        publicTagline: form.publicTagline,
        timeZone: form.timeZone,
        hourlyValue: value,
        hourlyValueSource: form.hourlyValueSource,
        replyToEmail: form.replyToEmail,
        publicSignupsEnabled: form.publicSignupsEnabled,
        kioskAutoApprove: form.kioskAutoApprove,
      });
      setMessage({ ok: true, text: "Settings saved." });
    } catch (err) {
      setMessage({ ok: false, text: readError(err, "Couldn't save settings.").message });
    } finally {
      setSaving(false);
    }
  };

  const saveWaiver = async () => {
    if (!confirm("Publish this as the new waiver? New sign-ups will accept this version; past sign-ups keep theirs.")) return;
    setSavingWaiver(true);
    setMessage(null);
    try {
      const version = await publishWaiver({ text: waiver });
      setMessage({ ok: true, text: `Waiver published as version ${version}.` });
    } catch (err) {
      setMessage({ ok: false, text: readError(err, "Couldn't publish the waiver.").message });
    } finally {
      setSavingWaiver(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Organization</h1>
        <p className="mt-1 text-muted-foreground">How your organization appears to volunteers, and how hours are valued.</p>
      </div>

      {message && (
        <p
          role="status"
          className={
            message.ok
              ? "rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success"
              : "rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          }
        >
          {message.text}
        </p>
      )}

      <form onSubmit={save} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" /> Public profile
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="orgName">Organization name</Label>
              <Input id="orgName" value={form.orgName} maxLength={120} onChange={(e) => setForm({ ...form, orgName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tagline">Tagline on the public page</Label>
              <Input
                id="tagline"
                value={form.publicTagline}
                maxLength={280}
                onChange={(e) => setForm({ ...form, publicTagline: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tz">Time zone</Label>
              <Input id="tz" list="tz-list" value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })} />
              <datalist id="tz-list">
                {ZONES.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
              <p className="text-xs text-muted-foreground">
                Shift times are in this zone. Reminders and calendar invites use it to land at the right moment.
              </p>
            </div>
            <Toggle
              id="public-on"
              checked={form.publicSignupsEnabled}
              onChange={(v) => setForm({ ...form, publicSignupsEnabled: v })}
              label="Public sign-up is open"
              hint="Anyone with the link can sign up for listed shifts without an account."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-primary" /> Value of volunteer time
            </CardTitle>
            <CardDescription>
              Used on the Hours &amp; Value report. The default is Independent Sector&apos;s national estimate as of this
              build; check independentsector.org for the current national or state figure and update it here.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <div className="space-y-2">
              <Label htmlFor="rate">Dollars per hour</Label>
              <Input
                id="rate"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                max="1000"
                value={form.hourlyValue}
                onChange={(e) => setForm({ ...form, hourlyValue: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rate-source">Source label</Label>
              <Input
                id="rate-source"
                value={form.hourlyValueSource}
                maxLength={200}
                onChange={(e) => setForm({ ...form, hourlyValueSource: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" /> Email &amp; kiosk
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reply">Reply-to address</Label>
              <Input
                id="reply"
                type="email"
                placeholder="volunteers@yourorg.org"
                value={form.replyToEmail}
                onChange={(e) => setForm({ ...form, replyToEmail: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">Where replies to confirmation and reminder emails go.</p>
            </div>
            <Toggle
              id="kiosk-approve"
              checked={form.kioskAutoApprove}
              onChange={(v) => setForm({ ...form, kioskAutoApprove: v })}
              label="Approve kiosk hours automatically"
              hint="Off: hours from kiosk check-out wait in Review Hours like any other log. On: they're approved by the coordinator running the kiosk."
            />
          </CardContent>
        </Card>

        <Button type="submit" disabled={saving} className="h-10 px-5">
          {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
          Save settings
        </Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" /> Volunteer waiver
          </CardTitle>
          <CardDescription>
            Every public and kiosk sign-up must accept this. Each sign-up records the exact version and time it was
            accepted. Current version: <span className="font-mono">{settings.currentWaiverVersion}</span>. Have your
            own counsel review the wording.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea value={waiver} onChange={(e) => setWaiver(e.target.value)} rows={14} className="font-mono text-xs leading-relaxed" />
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" disabled={savingWaiver || waiver.trim() === settings.waiverText.trim()} onClick={saveWaiver}>
              {savingWaiver && <LoaderCircle className="h-4 w-4 animate-spin" />}
              Publish new version
            </Button>
            {waiver.trim() !== settings.waiverText.trim() && <span className="text-xs text-warning">Unpublished changes</span>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function OrganizationSettingsPage() {
  return (
    <RoleGuard allowedRoles={["Admin"]}>
      <OrganizationSettings />
    </RoleGuard>
  );
}
