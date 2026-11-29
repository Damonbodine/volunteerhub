import type { Metadata } from "next";

// This page is reached by a private link with a secret token in the URL.
// Keep it out of search engines and never send the URL to other sites.
export const metadata: Metadata = {
  title: "Your volunteer sign-up",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
