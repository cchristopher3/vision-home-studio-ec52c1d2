import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { APPLIANCE_CATEGORIES, defaultSelections, totalFor, type KitchenLayout, type Room } from "@/lib/catalog";
import {
  PILOT_ANNUAL_DISCOUNT_PCT,
  PILOT_MONTHLY_PRICE_CENTS,
  PILOT_SETUP_FEE_CENTS,
  PILOT_TRIAL_DAYS,
  TRIAL_MAX_DAILY_WRITES,
  TRIAL_MAX_SAVED_DESIGNS,
  canWriteDesign,
} from "@/lib/pilotPricing";

function slugify(name: string, suffix: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `${base || "builder"}-${suffix}`;
}

export const getBuilderWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: userResult, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userResult.user) {
      throw new Error("Unable to verify your session.");
    }
    const user = userResult.user;
    const emailVerified = Boolean(user.email_confirmed_at);

    const { data: existingMemberships } = await supabase
      .from("tenant_memberships")
      .select("tenant_id, role")
      .eq("user_id", userId)
      .limit(1);

    let tenantId = existingMemberships?.[0]?.tenant_id ?? null;
    let membershipRole = existingMemberships?.[0]?.role ?? "owner";

    // Provision an isolated builder trial workspace once the user's email is verified.
    if (!tenantId && emailVerified) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const companyMeta =
        typeof user.user_metadata?.["company_name"] === "string" &&
        user.user_metadata["company_name"].trim()
          ? user.user_metadata["company_name"].trim()
          : `${(user.email ?? "Builder").split("@")[0]} Homes`;
      const slug = slugify(companyMeta, userId.slice(0, 6));
      const trialEndsAt = new Date(
        Date.now() + PILOT_TRIAL_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString();

      const { data: createdTenant, error: tenantErr } = await supabaseAdmin
        .from("tenants")
        .insert({
          name: companyMeta,
          slug,
          plan_tier: "pilot_entry",
          billing_interval: "monthly",
          monthly_price_cents: PILOT_MONTHLY_PRICE_CENTS,
          annual_discount_pct: PILOT_ANNUAL_DISCOUNT_PCT,
          setup_fee_cents: PILOT_SETUP_FEE_CENTS,
          contract_locked: false,
          subscription_status: "trialing",
          trial_ends_at: trialEndsAt,
          max_saved_designs: TRIAL_MAX_SAVED_DESIGNS,
          max_daily_writes: TRIAL_MAX_DAILY_WRITES,
          created_by: userId,
        })
        .select("*")
        .single();

      if (tenantErr || !createdTenant) {
        throw new Error(tenantErr?.message ?? "Failed to create builder workspace.");
      }

      tenantId = createdTenant.id;
      membershipRole = "owner";

      await supabaseAdmin.from("tenant_memberships").insert({
        tenant_id: tenantId,
        user_id: userId,
        role: "owner",
      });

      await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: userId, role: "builder_owner" }, { onConflict: "user_id,role" });

      // Seed two clearly labeled sample designs for guided pilot onboarding.
      const coastalSelections = {
        ...defaultSelections("kitchen", "standard"),
        cabinets: "cab-maddie-36",
        countertops: "ct-l3",
      };
      const warmOakSelections = {
        ...defaultSelections("kitchen", "standard"),
        cabinets: "cab-galveston-36",
        countertops: "ct-l4",
      };

      await supabaseAdmin.from("tenant_designs").insert([
        {
          tenant_id: tenantId,
          created_by: userId,
          name: "Sample · Coastal Light Kitchen",
          room: "kitchen",
          kitchen_layout: "standard",
          community_id: "calebs-creek",
          floor_plan_id: "riley",
          selections: coastalSelections,
          upgrade_total: totalFor(coastalSelections, "standard", "kitchen"),
          is_sample: true,
        },
        {
          tenant_id: tenantId,
          created_by: userId,
          name: "Sample · Warm Wood Kitchen",
          room: "kitchen",
          kitchen_layout: "standard",
          community_id: "haven-rocky-river",
          floor_plan_id: "hudson",
          selections: warmOakSelections,
          upgrade_total: totalFor(warmOakSelections, "standard", "kitchen"),
          is_sample: true,
        },
      ]);
    }

    if (!tenantId) {
      return {
        emailVerified,
        userEmail: user.email ?? "",
        tenant: null,
        membershipRole: null,
        designs: [],
        dailyWrites: 0,
        billingGatewayConfigured: false,
      };
    }

    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [{ data: tenant }, { data: designs }, { count: dailyWrites }] = await Promise.all([
      supabase.from("tenants").select("*").eq("id", tenantId).single(),
      supabase
        .from("tenant_designs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false }),
      supabase
        .from("usage_events")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .gte("created_at", sinceIso),
    ]);

    return {
      emailVerified,
      userEmail: user.email ?? "",
      tenant: tenant ?? null,
      membershipRole,
      designs: designs ?? [],
      dailyWrites: dailyWrites ?? 0,
      billingGatewayConfigured: false,
    };
  });

const onboardingSchema = z.object({
  companyName: z.string().trim().min(2, "Enter your builder or company name").max(80),
  onboardingCompleted: z.boolean().optional(),
  sampleDataEnabled: z.boolean().optional(),
});

export const updateBuilderOnboarding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof onboardingSchema>) => onboardingSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: membership } = await supabase
      .from("tenant_memberships")
      .select("tenant_id, role")
      .eq("user_id", userId)
      .limit(1)
      .single();
    if (!membership || membership.role !== "owner") {
      throw new Error("Only workspace owners can update onboarding settings.");
    }

    const patch: Database["public"]["Tables"]["tenants"]["Update"] = { name: data.companyName };
    if (data.onboardingCompleted !== undefined) patch.onboarding_completed = data.onboardingCompleted;
    if (data.sampleDataEnabled !== undefined) patch.sample_data_enabled = data.sampleDataEnabled;

    const { data: updated, error } = await supabase
      .from("tenants")
      .update(patch)
      .eq("id", membership.tenant_id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await supabase.from("usage_events").insert({
      tenant_id: membership.tenant_id,
      user_id: userId,
      action: "onboarding_update",
    });
    return updated;
  });

const billingSchema = z.object({
  billingInterval: z.enum(["monthly", "annual"]).optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
});

export const updateBillingPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof billingSchema>) => billingSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: membership } = await supabase
      .from("tenant_memberships")
      .select("tenant_id, role")
      .eq("user_id", userId)
      .limit(1)
      .single();
    if (!membership || membership.role !== "owner") {
      throw new Error("Only workspace owners can update billing preferences.");
    }

    const { data: current } = await supabase
      .from("tenants")
      .select("*")
      .eq("id", membership.tenant_id)
      .single();
    if (!current) throw new Error("Workspace not found.");

    if (current.contract_locked && data.billingInterval && data.billingInterval !== current.billing_interval) {
      throw new Error("Existing customer contract terms are locked and cannot be altered online.");
    }

    const patch: Database["public"]["Tables"]["tenants"]["Update"] = {};
    if (data.billingInterval) patch.billing_interval = data.billingInterval;
    if (data.cancelAtPeriodEnd !== undefined) {
      patch.cancel_at_period_end = data.cancelAtPeriodEnd;
      patch.canceled_at = data.cancelAtPeriodEnd ? new Date().toISOString() : null;
      patch.subscription_status = data.cancelAtPeriodEnd
        ? "cancel_at_period_end"
        : "trialing";
    }

    const { data: updated, error } = await supabase
      .from("tenants")
      .update(patch)
      .eq("id", membership.tenant_id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await supabase.from("usage_events").insert({
      tenant_id: membership.tenant_id,
      user_id: userId,
      action: "billing_preference_update",
    });
    return updated;
  });

const saveDesignSchema = z.object({
  name: z.string().trim().min(1, "Enter a design name").max(80),
  room: z.enum(["kitchen", "bathroom"]),
  kitchenLayout: z.enum(["standard", "alt1"]),
  communityId: z.string().min(1).max(64),
  floorPlanId: z.string().min(1).max(64),
  selections: z.record(z.string(), z.string()),
});

export const saveTenantDesign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof saveDesignSchema>) => saveDesignSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: membership } = await supabase
      .from("tenant_memberships")
      .select("tenant_id")
      .eq("user_id", userId)
      .limit(1)
      .single();
    if (!membership) throw new Error("Verify your email to create a workspace before saving to the cloud.");

    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [{ data: tenant }, { count: savedCount }, { count: dailyWrites }] = await Promise.all([
      supabase.from("tenants").select("*").eq("id", membership.tenant_id).single(),
      supabase
        .from("tenant_designs")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", membership.tenant_id),
      supabase
        .from("usage_events")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", membership.tenant_id)
        .gte("created_at", sinceIso),
    ]);
    if (!tenant) throw new Error("Workspace not found.");

    const check = canWriteDesign({
      status: tenant.subscription_status,
      trialEndsAtIso: tenant.trial_ends_at,
      savedCount: savedCount ?? 0,
      maxSavedDesigns: tenant.max_saved_designs,
      dailyWrites: dailyWrites ?? 0,
      maxDailyWrites: tenant.max_daily_writes,
    });
    if (!check.ok) throw new Error(check.reason);

    const cleanedSelections = Object.fromEntries(
      Object.entries(data.selections).filter(([cat]) => !APPLIANCE_CATEGORIES.has(cat)),
    );
    const layoutForTotal: KitchenLayout = data.room === "kitchen" ? data.kitchenLayout : "standard";
    const upgradeTotal = totalFor(cleanedSelections, layoutForTotal, data.room as Room);

    const { data: inserted, error } = await supabase
      .from("tenant_designs")
      .insert({
        tenant_id: membership.tenant_id,
        created_by: userId,
        name: data.name,
        room: data.room,
        kitchen_layout: data.kitchenLayout,
        community_id: data.communityId,
        floor_plan_id: data.floorPlanId,
        selections: cleanedSelections,
        upgrade_total: upgradeTotal,
        is_sample: false,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    await supabase.from("usage_events").insert({
      tenant_id: membership.tenant_id,
      user_id: userId,
      action: "save_design",
    });
    return inserted;
  });

const deleteDesignSchema = z.object({ id: z.string().uuid() });

export const deleteTenantDesign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof deleteDesignSchema>) => deleteDesignSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: membership } = await supabase
      .from("tenant_memberships")
      .select("tenant_id")
      .eq("user_id", userId)
      .limit(1)
      .single();
    if (!membership) throw new Error("Workspace not found.");

    const { error } = await supabase
      .from("tenant_designs")
      .delete()
      .eq("id", data.id)
      .eq("tenant_id", membership.tenant_id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  });