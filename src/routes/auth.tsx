import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PILOT_ANNUAL_DISCOUNT_PCT,
  PILOT_MONTHLY_PRICE_CENTS,
  PILOT_TRIAL_DAYS,
  annualMonthlyEquivalentCents,
  formatUsdFromCents,
} from "@/lib/pilotPricing";
import { CheckCircle2, MailCheck, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search["redirect"] === "string" ? search["redirect"] : undefined,
    mode: (search["mode"] === "signin" ? "signin" : "signup") as "signin" | "signup",
  }),
  head: () => ({
    meta: [
      { title: "Start your 14-day free trial — HomeVision Studio" },
      {
        name: "description",
        content: "Self-service builder pilot signup with 14-day no-card trial, $0 setup fee, and verified email.",
      },
      { property: "og:title", content: "Start your 14-day free trial — HomeVision Studio" },
      {
        property: "og:description",
        content: "Self-service builder pilot signup with 14-day no-card trial and $0 mandatory setup fee.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function safeRedirectPath(raw?: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/workspace";
  return raw;
}

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [mode, setMode] = useState<"signup" | "signin" | "forgot">(search.mode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifyEmailSent, setVerifyEmailSent] = useState<string | null>(null);
  const [resetEmailSent, setResetEmailSent] = useState<string | null>(null);

  const targetPath = safeRedirectPath(search.redirect);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const stored =
        typeof window !== "undefined" ? sessionStorage.getItem("hv_post_auth_redirect") : null;
      if (stored) sessionStorage.removeItem("hv_post_auth_redirect");
      navigate({ to: safeRedirectPath(stored ?? targetPath) as "/workspace", replace: true });
    });
    return () => {
      active = false;
    };
  }, [navigate, targetPath]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Enter a valid work email address.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        setResetEmailSent(cleanEmail);
        return;
      }

      if (password.length < 8) {
        setErrorMsg("Password must be at least 8 characters.");
        return;
      }

      if (mode === "signup") {
        if (companyName.trim().length < 2) {
          setErrorMsg("Enter your builder or company name.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth`,
            data: {
              full_name: fullName.trim() || undefined,
              company_name: companyName.trim(),
            },
          },
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session) {
          navigate({ to: targetPath as "/workspace", replace: true });
          return;
        }
        setVerifyEmailSent(cleanEmail);
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      toast.success("Signed in");
      navigate({ to: targetPath as "/workspace", replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("hv_post_auth_redirect", targetPath);
    }
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth`,
    });
    if (result.error) {
      setErrorMsg(result.error.message || "Google sign-in failed.");
      return;
    }
    if (result.redirected) return;
    navigate({ to: targetPath as "/workspace", replace: true });
  };

  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-16">
      <div className="grid gap-10 lg:grid-cols-[1.05fr_1fr] lg:items-start">
        <div className="space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/60 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Self-Service Builder Pilot
          </div>
          <h1 className="font-display text-4xl leading-tight sm:text-5xl">
            Start your {PILOT_TRIAL_DAYS}-day free trial in minutes.
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-md">
            No credit card required and $0 mandatory setup fee. Launch an isolated workspace with
            guided onboarding and clearly labeled sample builder data.
          </p>

          <ul className="space-y-3 text-sm text-foreground">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                <strong>{formatUsdFromCents(PILOT_MONTHLY_PRICE_CENTS)}/month</strong> entry tier
                after your {PILOT_TRIAL_DAYS}-day trial — or save{" "}
                <strong>{PILOT_ANNUAL_DISCOUNT_PCT}%</strong> annually (
                {formatUsdFromCents(annualMonthlyEquivalentCents())}/mo billed yearly).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                <strong>Zero mandatory setup fee.</strong> Optional custom implementation is
                available separately if you want custom catalog or photography onboarding.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                <strong>Verified email &amp; tenant isolation.</strong> Each builder workspace is
                strictly isolated with per-tenant access policies and usage safeguards.
              </span>
            </li>
          </ul>

          <div className="rounded-xl border border-border bg-secondary/40 p-4 text-xs text-muted-foreground">
            Just exploring first?{" "}
            <Link to="/studio" className="font-medium text-foreground underline underline-offset-4">
              Try the sample builder demo
            </Link>{" "}
            without creating an account.
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-sm">
          {verifyEmailSent ? (
            <div className="space-y-4 text-center py-4">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-secondary text-accent">
                <MailCheck className="h-6 w-6" />
              </div>
              <h2 className="font-display text-2xl">Verify your email</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                We sent a confirmation link to <strong>{verifyEmailSent}</strong>. Open the link to
                verify your address and activate your isolated {PILOT_TRIAL_DAYS}-day trial
                workspace.
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full min-h-11"
                onClick={() => {
                  setVerifyEmailSent(null);
                  setMode("signin");
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : resetEmailSent ? (
            <div className="space-y-4 text-center py-4">
              <h2 className="font-display text-2xl">Check your inbox</h2>
              <p className="text-sm text-muted-foreground">
                If an account exists for <strong>{resetEmailSent}</strong>, a password reset link is
                on its way.
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full min-h-11"
                onClick={() => {
                  setResetEmailSent(null);
                  setMode("signin");
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex rounded-full border border-border bg-secondary/40 p-1 text-xs">
                <button
                  type="button"
                  aria-pressed={mode === "signup"}
                  onClick={() => {
                    setMode("signup");
                    setErrorMsg(null);
                  }}
                  className={`flex-1 min-h-9 rounded-full font-medium transition ${
                    mode === "signup"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Start 14-day trial
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "signin"}
                  onClick={() => {
                    setMode("signin");
                    setErrorMsg(null);
                  }}
                  className={`flex-1 min-h-9 rounded-full font-medium transition ${
                    mode === "signin"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Sign in
                </button>
              </div>

              {mode !== "forgot" && (
                <>
                  <Button
                    type="button"
                    onClick={handleGoogleSignIn}
                    className="w-full min-h-11 justify-center gap-2.5 rounded-md border border-[#747775] bg-[#FFFFFF] px-3 text-[14px] font-medium leading-5 text-[#1F1F1F] hover:bg-[#F2F2F2]"
                  >
                    <svg
                      aria-hidden="true"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                    >
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    Continue with Google
                  </Button>

                  <div className="relative flex items-center text-[11px] uppercase tracking-widest text-muted-foreground">
                    <span className="flex-1 border-t border-border" />
                    <span className="px-3">or continue with work email</span>
                    <span className="flex-1 border-t border-border" />
                  </div>
                </>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-4" noValidate>
                {mode === "signup" && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-company">Builder / Company name</Label>
                      <Input
                        id="auth-company"
                        autoComplete="organization"
                        placeholder="Ridgeline Custom Homes"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        className="min-h-11"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-name">Your name (optional)</Label>
                      <Input
                        id="auth-name"
                        autoComplete="name"
                        placeholder="Jordan Taylor"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="min-h-11"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="auth-email">Work email</Label>
                  <Input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@yourbuilder.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="min-h-11"
                    required
                  />
                </div>

                {mode !== "forgot" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="auth-password">Password</Label>
                      {mode === "signin" && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode("forgot");
                            setErrorMsg(null);
                          }}
                          className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <Input
                      id="auth-password"
                      type="password"
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      placeholder="Minimum 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-11"
                      required
                    />
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    {errorMsg}
                  </div>
                )}

                <Button type="submit" disabled={submitting} className="w-full min-h-11">
                  {submitting
                    ? "Please wait…"
                    : mode === "signup"
                    ? `Start ${PILOT_TRIAL_DAYS}-day free trial`
                    : mode === "signin"
                    ? "Sign in"
                    : "Send reset link"}
                </Button>

                {mode === "forgot" && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full min-h-11"
                    onClick={() => setMode("signin")}
                  >
                    Back to sign in
                  </Button>
                )}
              </form>

              <p className="text-[11px] text-muted-foreground leading-relaxed">
                No credit card collected during signup. Cancel anytime before your {PILOT_TRIAL_DAYS}
                -day trial expires. Existing contracted customers retain their agreed terms.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}