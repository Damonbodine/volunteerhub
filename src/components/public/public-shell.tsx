"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { Heart } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { cn } from "@/lib/utils";

/** True when the page is shown inside another site's iframe (?embed=1). */
export function useEmbed(): boolean {
  const searchParams = useSearchParams();
  return searchParams.get("embed") === "1";
}

/** Keep ?embed=1 on links inside the embedded pages. */
export function useEmbedHref() {
  const embed = useEmbed();
  return (href: string) => (embed ? `${href}${href.includes("?") ? "&" : "?"}embed=1` : href);
}

// Inside an iframe, tell the host page how tall we are so the embed snippet
// can size the frame. Only a height number is sent.
function useReportHeight(enabled: boolean, ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!enabled || !ref.current || typeof window === "undefined" || window.parent === window) return;
    const el = ref.current;
    const post = () => {
      window.parent.postMessage({ type: "volunteerhub:height", height: Math.ceil(el.scrollHeight) + 8 }, "*");
    };
    post();
    const observer = new ResizeObserver(post);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, ref]);
}

export function PublicShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const embed = useEmbed();
  const org = useQuery(api.publicSite.orgInfo);
  const ref = useRef<HTMLDivElement>(null);
  useReportHeight(embed, ref);
  const href = useEmbedHref();

  return (
    <div ref={ref} className={cn("flex flex-col bg-background text-foreground", embed ? "min-h-0" : "min-h-screen")}>
      {!embed && (
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur-md">
          <div className={cn("mx-auto flex h-14 items-center justify-between px-4", wide ? "max-w-6xl" : "max-w-3xl")}>
            <Link href={href("/join")} className="flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15">
                <Heart className="h-4 w-4 fill-primary text-primary" />
              </span>
              <span className="truncate text-sm font-semibold">{org?.orgName ?? "VolunteerHub"}</span>
            </Link>
            <span className="hidden text-xs text-muted-foreground sm:block">Volunteer sign-up</span>
          </div>
        </header>
      )}
      <main className={cn("mx-auto w-full flex-1 px-4", wide ? "max-w-6xl" : "max-w-3xl", embed ? "py-4" : "py-6 sm:py-10")}>
        {children}
      </main>
      {!embed && (
        <footer className="border-t border-border/60 py-6 text-center text-xs text-muted-foreground">
          Volunteer sign-up powered by VolunteerHub
        </footer>
      )}
    </div>
  );
}

/** A small meter of how full a shift is. */
export function SpotsMeter({ total, left, className }: { total: number; left: number; className?: string }) {
  const filled = Math.max(0, total - left);
  const pct = total > 0 ? Math.min(100, Math.round((filled / total) * 100)) : 100;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <div
        className={cn(
          "h-full rounded-full transition-all",
          left === 0 ? "bg-warning" : left <= Math.max(1, Math.round(total * 0.2)) ? "bg-chart-3" : "bg-success"
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function spotsLabel(left: number, waitlist: number): string {
  if (left === 0) return waitlist > 0 ? `Full · ${waitlist} on waitlist` : "Full · waitlist open";
  if (left === 1) return "1 spot left";
  return `${left} spots left`;
}

export const CATEGORY_LABEL: Record<string, string> = {
  Event: "Event",
  Ongoing: "Ongoing",
  OneTime: "One-time",
  Seasonal: "Seasonal",
};
