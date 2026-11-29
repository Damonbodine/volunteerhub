"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { ChevronDown, Globe, LogIn, ShieldCheck, TabletSmartphone, UserX } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { cn } from "@/lib/utils";

const SOURCE_ICON = {
  Public: Globe,
  Kiosk: TabletSmartphone,
  App: LogIn,
  Staff: LogIn,
} as const;

// Staff view of one shift: confirmed volunteers (account holders and guests
// from the public page alike), then the waitlist in line order.
export function ShiftRoster({ shiftId }: { shiftId: Id<"shifts"> }) {
  const [open, setOpen] = useState(false);
  const roster = useQuery(api.signUps.rosterByShift, open ? { shiftId } : "skip");
  const cancel = useMutation(api.signUps.cancel);

  const confirmed = roster?.rows.filter((r) => r.status === "Confirmed" || r.status === "Completed") ?? [];
  const waitlist = roster?.rows.filter((r) => r.status === "Waitlisted") ?? [];
  const other = roster?.rows.filter((r) => r.status === "Cancelled" || r.status === "NoShow") ?? [];

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        aria-expanded={open}
      >
        Roster
        <ChevronDown className={cn("h-3.5 w-3.5 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 space-y-4 rounded-lg border border-border bg-muted/30 p-3 text-left">
          {roster === undefined ? (
            <div className="h-16 animate-pulse rounded bg-muted" />
          ) : roster === null ? (
            <p className="text-xs text-muted-foreground">You don&apos;t manage this shift.</p>
          ) : (
            <>
              <Section title={`Confirmed · ${confirmed.length}/${roster.shift.spotsAvailable}`}>
                {confirmed.length === 0 && <Empty>No one yet.</Empty>}
                {confirmed.map((r) => (
                  <Row key={r._id} row={r} onCancel={() => cancelRow(r._id, r.name)} />
                ))}
              </Section>
              <Section title={`Waitlist · ${waitlist.length}`}>
                {waitlist.length === 0 && <Empty>Empty. If the shift fills, new sign-ups join here and move up automatically.</Empty>}
                {waitlist.map((r) => (
                  <Row key={r._id} row={r} onCancel={() => cancelRow(r._id, r.name)} />
                ))}
              </Section>
              {other.length > 0 && (
                <Section title={`Cancelled · ${other.length}`}>
                  {other.map((r) => (
                    <Row key={r._id} row={r} />
                  ))}
                </Section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );

  async function cancelRow(id: Id<"signUps">, name: string) {
    if (!confirm(`Remove ${name} from this shift? They'll get a cancellation email, and the next person on the waitlist moves up.`)) return;
    await cancel({ id });
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <ul className="space-y-1">{children}</ul>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <li className="text-xs text-muted-foreground">{children}</li>;
}

type RosterRow = {
  _id: Id<"signUps">;
  name: string;
  email: string;
  phone: string | null;
  isGuest: boolean;
  status: string;
  source: string;
  waitlistPosition: number | null;
  waiverVersion: string | null;
  checkedInAt: number | null;
  checkedOutAt: number | null;
};

function Row({ row, onCancel }: { row: RosterRow; onCancel?: () => void }) {
  const Icon = SOURCE_ICON[row.source as keyof typeof SOURCE_ICON] ?? LogIn;
  return (
    <li className="flex items-center gap-2 rounded-md bg-background/60 px-2 py-1.5 text-sm">
      {row.waitlistPosition !== null && (
        <span className="w-5 text-xs tabular-nums text-muted-foreground">#{row.waitlistPosition}</span>
      )}
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={`Signed up via ${row.source}`} />
      <div className="min-w-0 flex-1">
        <p className="truncate">
          <span className="font-medium">{row.name}</span>
          {row.isGuest && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">guest</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {row.email}
          {row.phone ? ` · ${row.phone}` : ""}
        </p>
      </div>
      {row.waiverVersion && (
        <span title={`Waiver ${row.waiverVersion} accepted`}>
          <ShieldCheck className="h-3.5 w-3.5 text-success" />
        </span>
      )}
      {row.checkedInAt && !row.checkedOutAt && <span className="text-[10px] font-medium text-success">here</span>}
      <StatusBadge status={row.status} />
      {onCancel && (
        <button type="button" onClick={onCancel} className="rounded p-1 text-muted-foreground hover:text-destructive" aria-label={`Remove ${row.name}`}>
          <UserX className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}
