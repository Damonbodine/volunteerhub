"use client";
export const dynamic = "force-dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import {
  ArrowLeft,
  CircleCheck,
  Clock,
  Heart,
  LoaderCircle,
  LogIn,
  LogOut,
  Maximize2,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { RoleGuard } from "@/components/role-guard";
import { cn } from "@/lib/utils";
import { readError } from "@/lib/convex-error";
import { formatClock } from "@/lib/shift-time";

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Flash = { tone: "in" | "out" | "error"; title: string; detail?: string };

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function HoldToExit({ onExit }: { onExit: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = () => {
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      onExit();
    }, 1500);
  };
  const stop = () => {
    setHolding(false);
    if (timer.current) clearTimeout(timer.current);
  };
  return (
    <button
      type="button"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="relative overflow-hidden rounded-full border border-border px-4 py-2 text-xs text-muted-foreground select-none"
      aria-label="Press and hold to exit kiosk"
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 bg-destructive/30 transition-[width] ease-linear",
          holding ? "w-full duration-[1500ms]" : "w-0 duration-150"
        )}
      />
      <span className="relative">Hold to exit</span>
    </button>
  );
}

function KioskApp() {
  const [day, setDay] = useState(todayKey);
  const [running, setRunning] = useState(false);
  const [chosen, setChosen] = useState<Id<"shifts">[]>([]);
  const shifts = useQuery(api.kiosk.shiftsForDay, { day });

  // Pre-select every shift of the day.
  useEffect(() => {
    if (shifts && chosen.length === 0 && shifts.length > 0) setChosen(shifts.map((s) => s._id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shifts]);

  if (!running) {
    return (
      <div className="mx-auto min-h-screen max-w-2xl px-5 py-10">
        <Link href="/coordinator-dashboard" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to VolunteerHub
        </Link>
        <h1 className="text-3xl font-bold">Check-in kiosk</h1>
        <p className="mt-2 text-muted-foreground">
          Set this tablet out at the door. Volunteers find their name and tap to check in and out; their hours are
          logged automatically. Emails are never shown on screen.
        </p>

        <div className="mt-8 rounded-2xl border border-border bg-card p-5">
          <label htmlFor="kiosk-day" className="text-sm font-medium">
            Day
          </label>
          <input
            id="kiosk-day"
            type="date"
            value={day}
            onChange={(e) => {
              setDay(e.target.value);
              setChosen([]);
            }}
            className="mt-2 h-12 w-full rounded-xl border border-input bg-input/30 px-3 text-base"
          />

          <p className="mt-6 text-sm font-medium">Shifts at this kiosk</p>
          {shifts === undefined ? (
            <div className="mt-3 h-20 animate-pulse rounded-xl bg-muted" />
          ) : shifts.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              None of your shifts are on this day.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {shifts.map((s) => {
                const on = chosen.includes(s._id);
                return (
                  <label
                    key={s._id}
                    className={cn(
                      "flex cursor-pointer items-center gap-4 rounded-xl border p-4 transition",
                      on ? "border-primary bg-primary/10" : "border-border"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) =>
                        setChosen((c) => (e.target.checked ? [...c, s._id] : c.filter((x) => x !== s._id)))
                      }
                      className="h-5 w-5 accent-[var(--color-primary)]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{s.opportunityTitle}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatClock(s.startTime)} – {formatClock(s.endTime)} · {s.location}
                      </p>
                    </div>
                    <span className="text-sm tabular-nums text-muted-foreground">{s.expected} expected</span>
                  </label>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={chosen.length === 0}
            onClick={() => {
              setRunning(true);
              document.documentElement.requestFullscreen?.().catch(() => {});
            }}
            className="mt-6 inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary text-lg font-semibold text-primary-foreground disabled:opacity-50"
          >
            <Maximize2 className="h-5 w-5" />
            Start kiosk
          </button>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            The kiosk runs under your sign-in. Stay nearby, and hold the exit button to leave kiosk mode.
          </p>
        </div>
      </div>
    );
  }

  return (
    <KioskScreen
      shiftIds={chosen}
      day={day}
      onExit={() => {
        setRunning(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }}
    />
  );
}

function KioskScreen({ shiftIds, day, onExit }: { shiftIds: Id<"shifts">[]; day: string; onExit: () => void }) {
  const now = useClock();
  const [term, setTerm] = useState("");
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, setBusy] = useState<Id<"signUps"> | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const shifts = useQuery(api.kiosk.shiftsForDay, { day });
  const active = useMemo(() => (shifts ?? []).filter((s) => shiftIds.includes(s._id)), [shifts, shiftIds]);
  const results = useQuery(
    api.kiosk.search,
    term.trim().length >= 2 ? { shiftIds, term: term.trim() } : "skip"
  );
  const checkIn = useMutation(api.kiosk.checkIn);
  const checkOut = useMutation(api.kiosk.checkOut);
  const undo = useMutation(api.kiosk.undoCheckIn);

  // Clear the screen after a moment of no activity, for the next person.
  useEffect(() => {
    if (!term) return;
    const t = setTimeout(() => setTerm(""), 45_000);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => {
      setFlash(null);
      inputRef.current?.focus();
    }, flash.tone === "error" ? 5000 : 3500);
    return () => clearTimeout(t);
  }, [flash]);

  const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

  const doCheckIn = async (signUpId: Id<"signUps">, name: string) => {
    setBusy(signUpId);
    try {
      await checkIn({ signUpId });
      setFlash({ tone: "in", title: `Welcome, ${firstName(name)}!`, detail: "You're checked in. Thank you for being here." });
      setTerm("");
    } catch (err) {
      setFlash({ tone: "error", title: "That didn't work", detail: readError(err, "Please find a coordinator.").message });
    } finally {
      setBusy(null);
    }
  };

  const doCheckOut = async (signUpId: Id<"signUps">, name: string) => {
    setBusy(signUpId);
    try {
      const res = await checkOut({ signUpId });
      setFlash({
        tone: "out",
        title: `Thanks, ${firstName(name)}!`,
        detail:
          res.hours !== null
            ? `${res.hours} hour${res.hours === 1 ? "" : "s"} logged${res.status === "Pending" ? " for review" : ""}. See you next time.`
            : "You're already checked out.",
      });
      setTerm("");
    } catch (err) {
      setFlash({ tone: "error", title: "That didn't work", detail: readError(err, "Please find a coordinator.").message });
    } finally {
      setBusy(null);
    }
  };

  const totals = active.reduce(
    (acc, s) => ({ expected: acc.expected + s.expected, here: acc.here + s.checkedIn, done: acc.done + s.checkedOut }),
    { expected: 0, here: 0, done: 0 }
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15">
            <Heart className="h-5 w-5 fill-primary text-primary" />
          </span>
          <div>
            <p className="text-lg font-semibold leading-tight">Volunteer check-in</p>
            <p className="text-sm text-muted-foreground">
              {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ·{" "}
              {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden gap-5 text-center sm:flex">
            <div>
              <p className="text-xl font-bold tabular-nums">{totals.here}</p>
              <p className="text-xs text-muted-foreground">here now</p>
            </div>
            <div>
              <p className="text-xl font-bold tabular-nums">{totals.done}</p>
              <p className="text-xs text-muted-foreground">done</p>
            </div>
            <div>
              <p className="text-xl font-bold tabular-nums">{totals.expected}</p>
              <p className="text-xs text-muted-foreground">expected</p>
            </div>
          </div>
          <HoldToExit onExit={onExit} />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 py-8 sm:py-12">
        <h1 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Find your name</h1>
        <p className="mt-2 text-center text-lg text-muted-foreground">Type your first or last name, or your full email.</p>

        <label className="relative mt-8 block">
          <span className="sr-only">Your name or email</span>
          <Search className="pointer-events-none absolute left-5 top-1/2 h-6 w-6 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Start typing…"
            className="h-20 w-full rounded-2xl border-2 border-input bg-card pl-14 pr-14 text-2xl outline-none transition focus:border-primary"
          />
          {term && (
            <button
              type="button"
              onClick={() => setTerm("")}
              className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-muted"
              aria-label="Clear"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </label>

        <div className="mt-6 flex-1 space-y-3">
          {term.trim().length >= 2 && results === undefined && (
            <div className="flex justify-center py-8">
              <LoaderCircle className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          )}
          {results && results.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center">
              <p className="text-lg font-semibold">We couldn&apos;t find you</p>
              <p className="mt-1 text-muted-foreground">Try another spelling, or add yourself below.</p>
            </div>
          )}
          {results?.map((r) => {
            const here = !!r.checkedInAt && !r.checkedOutAt;
            const done = !!r.checkedOutAt;
            return (
              <div key={r.signUpId} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-2xl font-semibold">{r.name}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {r.maskedEmail} · {r.opportunityTitle} · {formatClock(r.startTime)}
                  </p>
                  {here && r.checkedInAt && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-success">
                      <Clock className="h-4 w-4" /> Checked in at{" "}
                      {new Date(r.checkedInAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                    </p>
                  )}
                  {r.status === "Waitlisted" && !here && (
                    <p className="mt-1 text-sm text-warning">On the waitlist. Checking in lets you in.</p>
                  )}
                </div>
                {done ? (
                  <span className="inline-flex h-16 items-center justify-center rounded-2xl bg-muted px-6 text-lg font-medium text-muted-foreground">
                    All done
                  </span>
                ) : here ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => undo({ signUpId: r.signUpId })}
                      className="h-16 rounded-2xl border border-border px-4 text-sm text-muted-foreground"
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      disabled={busy === r.signUpId}
                      onClick={() => doCheckOut(r.signUpId, r.name)}
                      className="inline-flex h-16 min-w-44 items-center justify-center gap-2 rounded-2xl bg-chart-1 px-6 text-xl font-semibold text-white active:scale-[0.98] disabled:opacity-60"
                    >
                      {busy === r.signUpId ? <LoaderCircle className="h-6 w-6 animate-spin" /> : <LogOut className="h-6 w-6" />}
                      Check out
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy === r.signUpId}
                    onClick={() => doCheckIn(r.signUpId, r.name)}
                    className="inline-flex h-16 min-w-44 items-center justify-center gap-2 rounded-2xl bg-success px-6 text-xl font-semibold text-success-foreground active:scale-[0.98] disabled:opacity-60"
                  >
                    {busy === r.signUpId ? <LoaderCircle className="h-6 w-6 animate-spin" /> : <LogIn className="h-6 w-6" />}
                    Check in
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setWalkIn(true)}
          className="mx-auto mt-8 inline-flex h-14 items-center gap-2 rounded-2xl border border-border px-6 text-lg font-medium hover:bg-muted"
        >
          <UserPlus className="h-5 w-5" />
          Not on the list? Add yourself
        </button>
      </main>

      {walkIn && (
        <WalkInSheet
          shifts={active.map((s) => ({ _id: s._id, label: `${s.opportunityTitle} · ${formatClock(s.startTime)}` }))}
          onClose={() => setWalkIn(false)}
          onDone={(name) => {
            setWalkIn(false);
            setFlash({ tone: "in", title: `Welcome, ${firstName(name)}!`, detail: "You're added and checked in." });
          }}
        />
      )}

      {flash && (
        <button
          type="button"
          onClick={() => setFlash(null)}
          className={cn(
            "fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-8 text-center animate-in fade-in",
            flash.tone === "in" && "bg-success text-success-foreground",
            flash.tone === "out" && "bg-chart-1 text-white",
            flash.tone === "error" && "bg-destructive text-destructive-foreground"
          )}
        >
          {flash.tone === "error" ? <X className="h-24 w-24" /> : <CircleCheck className="h-24 w-24" />}
          <p className="text-4xl font-bold sm:text-5xl">{flash.title}</p>
          {flash.detail && <p className="max-w-xl text-xl opacity-90">{flash.detail}</p>}
          <p className="mt-6 text-sm opacity-70">Tap anywhere to continue</p>
        </button>
      )}
    </div>
  );
}

function WalkInSheet({
  shifts,
  onClose,
  onDone,
}: {
  shifts: { _id: Id<"shifts">; label: string }[];
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const waiver = useQuery(api.kiosk.waiver);
  const walkIn = useMutation(api.kiosk.walkIn);
  const [shiftId, setShiftId] = useState<Id<"shifts"> | "">(shifts[0]?._id ?? "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftId || !waiver) return;
    if (!accepted) {
      setError("Please accept the volunteer waiver.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await walkIn({ shiftId, name, email, acceptedWaiverVersion: waiver.version });
      onDone(name);
    } catch (err) {
      setError(readError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const field =
    "h-14 w-full rounded-xl border border-input bg-input/30 px-4 text-lg outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-card p-6 sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold">Add yourself</h2>
          <button type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-5 space-y-4">
          {shifts.length > 1 && (
            <select value={shiftId} onChange={(e) => setShiftId(e.target.value as Id<"shifts">)} className={field}>
              {shifts.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
          <input className={field} placeholder="Full name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          <input
            className={field}
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            required
          />
          <div className="rounded-xl border border-border">
            <div className="max-h-40 overflow-y-auto whitespace-pre-line p-4 text-sm text-muted-foreground">
              {waiver?.text ?? "Loading waiver…"}
            </div>
            <label className="flex items-center gap-3 border-t border-border p-4 text-base">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                className="h-6 w-6 accent-[var(--color-primary)]"
              />
              I have read and accept the volunteer waiver.
            </label>
          </div>
        </div>
        {error && <p className="mt-4 rounded-xl bg-destructive/10 p-3 text-destructive">{error}</p>}
        <button
          type="submit"
          disabled={busy || !waiver || !shiftId}
          className="mt-5 inline-flex h-16 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-xl font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy && <LoaderCircle className="h-5 w-5 animate-spin" />}
          Add me and check in
        </button>
      </form>
    </div>
  );
}

export default function KioskPage() {
  return (
    <RoleGuard allowedRoles={["Admin", "Coordinator"]}>
      <KioskApp />
    </RoleGuard>
  );
}
