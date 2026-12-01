import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Home, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export function SiteHeader() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setUserEmail(data.user?.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? null);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { mode: "signin", redirect: undefined }, replace: true });
  };

  const navLinks = (
    <>
      <Link to="/setup" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Start</Link>
      <Link to="/studio" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Studio</Link>
      <Link to="/compare" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Compare</Link>
      <Link to="/summary" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Summary</Link>
      <Link to="/dashboard" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Sample Demo</Link>
      {userEmail && (
        <Link to="/workspace" className="whitespace-nowrap hover:text-foreground transition-colors" activeProps={{ className: "text-foreground" }}>Workspace</Link>
      )}
    </>
  );
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
        <Link to="/" className="flex min-w-0 items-center gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
            <Home className="h-4 w-4" strokeWidth={1.6} />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-display text-lg truncate">HomeVision</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground -mt-0.5">Studio</div>
          </div>
        </Link>
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-sm text-muted-foreground">
          {navLinks}
        </nav>
        {userEmail ? (
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/workspace"
              className="hidden sm:inline-flex items-center rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary transition"
            >
              Workspace
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-xs font-medium tracking-wide text-primary-foreground hover:bg-primary/90 transition"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        ) : (
          <Link
            to="/auth"
            search={{ mode: "signup", redirect: undefined }}
            className="inline-flex shrink-0 items-center rounded-full bg-primary px-4 py-2 text-xs font-medium tracking-wide text-primary-foreground hover:bg-primary/90 transition"
          >
            Start Free Trial
          </Link>
        )}
      </div>
      <nav aria-label="Mobile navigation" className="md:hidden flex items-center gap-5 overflow-x-auto border-t border-border/60 px-5 py-2 text-xs text-muted-foreground">
        {navLinks}
      </nav>
    </header>
  );
}
