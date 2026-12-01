import { describe, expect, test } from "bun:test";
import {
  PILOT_ANNUAL_DISCOUNT_PCT,
  PILOT_MONTHLY_PRICE_CENTS,
  PILOT_SETUP_FEE_CENTS,
  PILOT_TRIAL_DAYS,
  annualMonthlyEquivalentCents,
  annualSavingsCents,
  annualTotalCents,
  canWriteDesign,
  formatUsdFromCents,
  isTrialExpired,
  trialDaysRemaining,
} from "./pilotPricing";

describe("self-service builder pilot pricing and safeguards", () => {
  test("entry tier is $499/mo with $0 mandatory setup fee and 14-day trial", () => {
    expect(PILOT_MONTHLY_PRICE_CENTS).toBe(49900);
    expect(PILOT_SETUP_FEE_CENTS).toBe(0);
    expect(PILOT_TRIAL_DAYS).toBe(14);
    expect(PILOT_ANNUAL_DISCOUNT_PCT).toBe(15);
    expect(formatUsdFromCents(PILOT_MONTHLY_PRICE_CENTS)).toBe("$499");
  });

  test("15% annual discount computes exact annual total, monthly equivalent, and savings", () => {
    expect(annualTotalCents()).toBe(508980);
    expect(annualMonthlyEquivalentCents()).toBe(42415);
    expect(annualSavingsCents()).toBe(89820);
    expect(formatUsdFromCents(annualTotalCents())).toBe("$5,089.80");
    expect(formatUsdFromCents(annualMonthlyEquivalentCents())).toBe("$424.15");
  });

  test("trial expiration and days remaining calculate accurately", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const inFourteenDays = "2026-12-15T12:00:00Z";
    const yesterday = "2026-11-30T12:00:00Z";
    expect(trialDaysRemaining(inFourteenDays, now)).toBe(14);
    expect(isTrialExpired("trialing", inFourteenDays, now)).toBe(false);
    expect(trialDaysRemaining(yesterday, now)).toBe(0);
    expect(isTrialExpired("trialing", yesterday, now)).toBe(true);
    expect(isTrialExpired("active", yesterday, now)).toBe(false);
  });

  test("usage limits and anti-abuse safeguards block expired, over-quota, and rate-limited writes", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const future = "2026-12-15T12:00:00Z";
    const past = "2026-11-30T12:00:00Z";

    expect(
      canWriteDesign({
        status: "trialing",
        trialEndsAtIso: future,
        savedCount: 2,
        maxSavedDesigns: 25,
        dailyWrites: 5,
        maxDailyWrites: 60,
        nowMs: now,
      }).ok,
    ).toBe(true);

    expect(
      canWriteDesign({
        status: "trialing",
        trialEndsAtIso: past,
        savedCount: 2,
        maxSavedDesigns: 25,
        dailyWrites: 5,
        maxDailyWrites: 60,
        nowMs: now,
      }).ok,
    ).toBe(false);

    expect(
      canWriteDesign({
        status: "trialing",
        trialEndsAtIso: future,
        savedCount: 25,
        maxSavedDesigns: 25,
        dailyWrites: 5,
        maxDailyWrites: 60,
        nowMs: now,
      }).ok,
    ).toBe(false);

    expect(
      canWriteDesign({
        status: "trialing",
        trialEndsAtIso: future,
        savedCount: 2,
        maxSavedDesigns: 25,
        dailyWrites: 60,
        maxDailyWrites: 60,
        nowMs: now,
      }).ok,
    ).toBe(false);
  });
});