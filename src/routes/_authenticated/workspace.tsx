import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  deleteTenantDesign,
  getBuilderWorkspace,
  updateBillingPreferences,
  updateBuilderOnboarding,
} from "@/lib/pilot.functions";
import {
  PILOT_ANNUAL_DISCOUNT_PCT,
  annualMonthlyEquivalentCents,
  annualSavingsCents,
  annualTotalCents,
  formatUsdFromCents,
  trialDaysRemaining,
} from "@/lib/pilotPricing";
import { COMMUNITIES, FLOOR_PLANS, formatMoney, type KitchenLayout, type Room } from "@/lib/catalog";
import { useStudio } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  ShieldCheck,
  Trash2,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/workspace")({
  head: () => ({
    meta: [
      { title: "Builder Workspace — HomeVision Studio" },
      {
        name: "description",
        content: "Manage your self-service builder pilot, 14-day trial, guided onboarding, and tenant-isolated designs.",
      },
      { property: "og:title", content: "Builder Workspace — HomeVision Studio" },
      {
        property: "og:description",
        content: "Manage your self-service builder pilot, 14-day trial, and tenant-isolated designs.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WorkspacePage,
});

function WorkspacePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchWorkspace = useServerFn(getBuilderWorkspace);
  const saveOnboarding = useServerFn(updateBuilderOnboarding);
  const saveBilling = useServerFn(updateBillingPreferences);
  const removeDesign = useServerFn(deleteTenantDesign);
  const loadDesign = useStudio((s) => s.loadDesign);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["builder-workspace"],
    queryFn: () => fetchWorkspace(),
  });

  const [companyName, setCompanyName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.tenant?.name) setCompanyName(data.tenant.name);
  }, [data?.tenant?.name]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-5 py-16 text-sm text-muted-foreground">
        Loading your builder workspace…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-16">
        <div className="rounded-2xl border border-destructive/40 bg-card p-6 space-y-3">
          <h1 className="font-display text-2xl">Unable to load workspace</h1>
          <p className="text-sm text-muted-foreground">
            {error instanceof Error ? error.message : "Please sign in again."}
          </p>
          <Button type="button" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!data.emailVerified || !data.tenant) {
    return (
      <div className="mx-auto max-w-xl px-5 py-16">
        <div className="rounded-2xl border border-border bg-card p-8 space-y-4">
          <h1 className="font-display text-3xl">Email verification required</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Please verify <strong>{data.userEmail}</strong> using the link in your inbox before your
            isolated builder trial workspace is provisioned.
          </p>
          <Button type="button" variant="outline" onClick={() => refetch()}>
            I verified my email — refresh
          </Button>
        </div>
      </div>
    );
  }

  const { tenant, designs, dailyWrites, billingGatewayConfigured } = data;
  const daysLeft = trialDaysRemaining(tenant.trial_ends_at);
  const trialEndLabel = new Date(tenant.trial_ends_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const annualTotal = annualTotalCents(tenant.monthly_price_cents, tenant.annual_discount_pct);
  const annualMonthly = annualMonthlyEquivalentCents(
    tenant.monthly_price_cents,
    tenant.annual_discount_pct,
  );
  const annualSavings = annualSavingsCents(tenant.monthly_price_cents, tenant.annual_discount_pct);

  const handleOnboardingSave = async (complete?: boolean) => {
    if (companyName.trim().length < 2) {
      toast.error("Enter a company name (at least 2 characters).");
      return;
    }
    setBusy(true);
    try {
      await saveOnboarding({
        data: {
          companyName: companyName.trim(),
          onboardingCompleted: complete ?? tenant.onboarding_completed,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["builder-workspace"] });
      toast.success(complete ? "Onboarding completed" : "Workspace updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  };

  const handleBillingChange = async (opts: {
    billingInterval?: "monthly" | "annual";
    cancelAtPeriodEnd?: boolean;
  }) => {
    setBusy(true);
    try {
      await saveBilling({ data: opts });
      await queryClient.invalidateQueries({ queryKey: ["builder-workspace"] });
      if (opts.cancelAtPeriodEnd === true) {
        toast.success("Cancellation scheduled — no charges will occur");
      } else if (opts.cancelAtPeriodEnd === false) {
        toast.success("Trial reactivated");
      } else {
        toast.success(`Billing preference set to ${opts.billingInterval}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Billing update failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDesign = async (id: string) => {
    setBusy(true);
    try {
      await removeDesign({ data: { id } });
      await queryClient.invalidateQueries({ queryKey: ["builder-workspace"] });
      toast.message("Saved design deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
            Builder Workspace · Tenant-Isolated
          </div>
          <h1 className="mt-1 font-display text-4xl sm:text-5xl leading-tight">{tenant.name}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Signed in as {data.userEmail} · Verified email · Role: {data.membershipRole}
          </p>
        </div>
        <Link to="/studio">
          <Button className="gap-2">
            Open Design Studio <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </div>

      {/* Trial status banner */}
      <div className="rounded-2xl border border-border bg-secondary/50 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
          <div>
            <div className="text-sm font-medium text-foreground">
              {tenant.cancel_at_period_end
                ? `Trial cancellation scheduled · Access ends ${trialEndLabel}`
                : daysLeft > 0
                ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} remaining in your 14-day free trial (ends ${trialEndLabel})`
                : `Your 14-day free trial expired on ${trialEndLabel}`}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              No credit card on file and $0 mandatory setup fee. Entry tier after trial:{" "}
              {formatUsdFromCents(tenant.monthly_price_cents)}/month or{" "}
              {formatUsdFromCents(annualMonthly)}/month billed annually ({tenant.annual_discount_pct}%
              off).
            </p>
          </div>
        </div>
        <span className="rounded-full bg-card border border-border px-3 py-1 text-[11px] uppercase tracking-widest text-foreground">
          {tenant.subscription_status.replaceAll("_", " ")}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Guided onboarding */}
        <section className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                Guided onboarding
              </div>
              <h2 className="font-display text-2xl mt-0.5">Launch your builder pilot</h2>
            </div>
            {tenant.onboarding_completed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-[11px] text-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 text-accent" /> Completed
              </span>
            )}
          </div>

          <div className="space-y-3">
            <Label htmlFor="ws-company">1. Builder / Workspace name</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="ws-company"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="flex-1 min-w-[200px] min-h-11"
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="min-h-11"
                onClick={() => handleOnboardingSave()}
              >
                Save name
              </Button>
            </div>
          </div>

          <ol className="space-y-2.5 border-t border-border pt-4 text-xs text-muted-foreground">
            <li className="flex items-center justify-between gap-3">
              <span>2. Explore clearly labeled sample builder designs below or open Studio.</span>
              <Link to="/studio" className="font-medium text-foreground underline underline-offset-4">
                Open Studio
              </Link>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span>3. Review sample catalog &amp; pricing preview in the Builder Catalog view.</span>
              <Link to="/dashboard" className="font-medium text-foreground underline underline-offset-4">
                View Catalog
              </Link>
            </li>
          </ol>

          {!tenant.onboarding_completed && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => handleOnboardingSave(true)}
              className="w-full min-h-11"
            >
              Mark onboarding complete
            </Button>
          )}
        </section>

        {/* Self-service billing & cancellation */}
        <section className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                Billing &amp; Plan
              </div>
              <h2 className="font-display text-2xl mt-0.5">Self-service plan &amp; cancellation</h2>
            </div>
            <CreditCard className="h-5 w-5 text-muted-foreground" />
          </div>

          {tenant.contract_locked && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary/50 p-3 text-xs text-foreground">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                Existing customer contract terms are locked and preserved automatically.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy || tenant.contract_locked}
              aria-pressed={tenant.billing_interval === "monthly"}
              onClick={() => handleBillingChange({ billingInterval: "monthly" })}
              className={`rounded-xl border p-3 text-left transition ${
                tenant.billing_interval === "monthly"
                  ? "border-foreground bg-secondary/40"
                  : "border-border hover:border-foreground/40"
              }`}
            >
              <div className="text-xs font-medium">Monthly</div>
              <div className="mt-1 font-display text-2xl">
                {formatUsdFromCents(tenant.monthly_price_cents)}
                <span className="text-xs font-sans text-muted-foreground">/mo</span>
              </div>
              <div className="text-[11px] text-muted-foreground">$0 setup fee</div>
            </button>

            <button
              type="button"
              disabled={busy || tenant.contract_locked}
              aria-pressed={tenant.billing_interval === "annual"}
              onClick={() => handleBillingChange({ billingInterval: "annual" })}
              className={`rounded-xl border p-3 text-left transition ${
                tenant.billing_interval === "annual"
                  ? "border-foreground bg-secondary/40"
                  : "border-border hover:border-foreground/40"
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-xs font-medium">
                <span>Annual</span>
                <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">
                  Save {PILOT_ANNUAL_DISCOUNT_PCT}%
                </span>
              </div>
              <div className="mt-1 font-display text-2xl">
                {formatUsdFromCents(annualMonthly)}
                <span className="text-xs font-sans text-muted-foreground">/mo</span>
              </div>
              <div className="text-[11px] text-muted-foreground">
                {formatUsdFromCents(annualTotal)}/yr (saves {formatUsdFromCents(annualSavings)})
              </div>
            </button>
          </div>

          <div className="rounded-xl border border-dashed border-border bg-secondary/30 p-3 text-xs text-muted-foreground space-y-1">
            <div className="font-medium text-foreground">
              Payment processor status: {billingGatewayConfigured ? "Connected" : "Not yet connected (sandbox)"}
            </div>
            <p>
              Live card checkout is not enabled in this sandbox, so no payment method is collected
              and no real charges are created. Optional custom implementation is quoted separately.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {tenant.cancel_at_period_end ? (
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                className="w-full min-h-11"
                onClick={() => handleBillingChange({ cancelAtPeriodEnd: false })}
              >
                Undo cancellation &amp; keep trial active
              </Button>
            ) : (
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                className="w-full min-h-11"
                onClick={() => handleBillingChange({ cancelAtPeriodEnd: true })}
              >
                Cancel trial / Do not renew
              </Button>
            )}
          </div>
        </section>
      </div>

      {/* Usage limits & anti-abuse safeguards */}
      <section className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-accent" /> Usage limits &amp; anti-abuse safeguards
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-secondary/50 p-4">
            <div className="text-xs text-muted-foreground">Saved designs quota</div>
            <div className="mt-1 font-display text-3xl">
              {designs.length} / {tenant.max_saved_designs}
            </div>
          </div>
          <div className="rounded-xl bg-secondary/50 p-4">
            <div className="text-xs text-muted-foreground">Daily write rate limit (24h)</div>
            <div className="mt-1 font-display text-3xl">
              {dailyWrites} / {tenant.max_daily_writes}
            </div>
          </div>
          <div className="rounded-xl bg-secondary/50 p-4">
            <div className="text-xs text-muted-foreground">Tenant isolation</div>
            <div className="mt-1 font-display text-2xl">RLS Enforced</div>
          </div>
        </div>
      </section>

      {/* Tenant-isolated saved designs */}
      <section className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
              Saved designs · Isolated to {tenant.name}
            </div>
            <h2 className="font-display text-2xl mt-0.5">Your workspace designs</h2>
          </div>
          <Link to="/studio">
            <Button size="sm" variant="outline">
              Create new design
            </Button>
          </Link>
        </div>
        {designs.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No saved designs yet. Open the Design Studio to save your first selection set.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {designs.map((d) => {
              const community = COMMUNITIES.find((c) => c.id === d.community_id)?.name ?? d.community_id;
              const plan = FLOOR_PLANS.find((p) => p.id === d.floor_plan_id)?.name ?? d.floor_plan_id;
              return (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">{d.name}</span>
                      {d.is_sample && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                          Sample demo
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {plan} · {community} · {d.room === "kitchen" ? "Kitchen" : "Primary Bath"} ·
                      Upgrade total: {formatMoney(d.upgrade_total)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        loadDesign({
                          id: d.id,
                          name: d.name,
                          room: (d.room === "bathroom" ? "bathroom" : "kitchen") as Room,
                          kitchenLayout: (d.kitchen_layout === "alt1" ? "alt1" : "standard") as KitchenLayout,
                          builderId: "true-homes",
                          communityId: d.community_id,
                          floorPlanId: d.floor_plan_id,
                          selections: (d.selections as Record<string, string>) ?? {},
                          createdAt: Date.parse(d.created_at),
                        });
                        navigate({ to: "/studio" });
                      }}
                    >
                      Open in Studio
                    </Button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteDesign(d.id)}
                      aria-label={`Delete ${d.name}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}