export const PILOT_MONTHLY_PRICE_CENTS = 49900; // $499/month entry tier
export const PILOT_SETUP_FEE_CENTS = 0; // Zero mandatory setup fee
export const PILOT_TRIAL_DAYS = 14; // 14-day no-card trial
export const PILOT_ANNUAL_DISCOUNT_PCT = 15; // Optional 15% annual discount
export const TRIAL_MAX_SAVED_DESIGNS = 25;
export const TRIAL_MAX_DAILY_WRITES = 60;

export type BillingInterval = "monthly" | "annual";
export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "cancel_at_period_end"
  | "canceled"
  | "expired";

export function annualTotalCents(
  monthlyPriceCents = PILOT_MONTHLY_PRICE_CENTS,
  discountPct = PILOT_ANNUAL_DISCOUNT_PCT,
): number {
  const fullYear = monthlyPriceCents * 12;
  return Math.round((fullYear * (100 - discountPct)) / 100);
}

export function annualMonthlyEquivalentCents(
  monthlyPriceCents = PILOT_MONTHLY_PRICE_CENTS,
  discountPct = PILOT_ANNUAL_DISCOUNT_PCT,
): number {
  return Math.round(annualTotalCents(monthlyPriceCents, discountPct) / 12);
}

export function annualSavingsCents(
  monthlyPriceCents = PILOT_MONTHLY_PRICE_CENTS,
  discountPct = PILOT_ANNUAL_DISCOUNT_PCT,
): number {
  return monthlyPriceCents * 12 - annualTotalCents(monthlyPriceCents, discountPct);
}

export function formatUsdFromCents(cents: number): string {
  const dollars = cents / 100;
  const hasCents = cents % 100 !== 0;
  return dollars.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
}

export function trialDaysRemaining(trialEndsAtIso: string, nowMs = Date.now()): number {
  const endMs = Date.parse(trialEndsAtIso);
  if (Number.isNaN(endMs)) return 0;
  const diff = endMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function isTrialExpired(
  status: string,
  trialEndsAtIso: string,
  nowMs = Date.now(),
): boolean {
  if (status === "active") return false;
  if (status === "expired" || status === "canceled") return true;
  return trialDaysRemaining(trialEndsAtIso, nowMs) === 0;
}

export function canWriteDesign(input: {
  status: string;
  trialEndsAtIso: string;
  savedCount: number;
  maxSavedDesigns: number;
  dailyWrites: number;
  maxDailyWrites: number;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  if (isTrialExpired(input.status, input.trialEndsAtIso, input.nowMs)) {
    return {
      ok: false,
      reason: "Your 14-day trial has ended or your workspace is canceled. Reactivate or contact sales to continue saving.",
    };
  }
  if (input.savedCount >= input.maxSavedDesigns) {
    return {
      ok: false,
      reason: `Trial workspace limit reached (${input.maxSavedDesigns} saved designs). Delete an older design to save a new one.`,
    };
  }
  if (input.dailyWrites >= input.maxDailyWrites) {
    return {
      ok: false,
      reason: `Daily activity limit reached (${input.maxDailyWrites} writes/24h) to prevent automated abuse. Try again later.`,
    };
  }
  return { ok: true };
}