import type { Metadata } from "next";
import { AccessGate } from "@/components/access-gate";

export const metadata: Metadata = {
  title: "Check-in kiosk",
  robots: { index: false, follow: false },
};

// Full-screen, no sidebar. Still behind sign-in (see src/middleware.ts) and
// limited to staff on the page itself.
export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return <AccessGate>{children}</AccessGate>;
}
