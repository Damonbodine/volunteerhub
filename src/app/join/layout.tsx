import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Volunteer with us",
  description: "Pick a shift and sign up in under a minute. No account needed.",
};

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
