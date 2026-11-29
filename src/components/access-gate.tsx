"use client";
import { useEffect } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { UserButton } from "@clerk/nextjs";
import { api } from "../../convex/_generated/api";

// Makes sure the signed-in person has a VolunteerHub record, and stops a
// deactivated account at a "Waiting for access" screen.
export function AccessGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const currentUser = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  const createOrGet = useMutation(api.users.createOrGet);

  useEffect(() => {
    if (isAuthenticated && currentUser === null) {
      createOrGet({}).catch(console.error);
    }
  }, [isAuthenticated, currentUser, createOrGet]);

  if (currentUser && !currentUser.isActive) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <p className="text-base font-semibold text-foreground">Waiting for access</p>
          <p className="text-sm text-muted-foreground">
            Your account is not active right now. An Admin needs to activate it on the Users page
            before you can use VolunteerHub.
          </p>
          <UserButton />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
