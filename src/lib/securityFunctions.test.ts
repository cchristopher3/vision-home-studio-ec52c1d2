import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/prepared-migrations/0001_restrict_privileged_functions.sql",
);
const sql = readFileSync(MIGRATION_PATH, "utf8");

/** Mirrors the SQL caller-identity guard in has_role / is_tenant_member / is_tenant_owner. */
function evaluateCallerGuard(params: {
  authUid: string | null;
  targetUserId: string;
  currentUser: "anon" | "authenticated" | "service_role" | "postgres";
  jwtRole: "anon" | "authenticated" | "service_role" | null;
  recordExists: boolean;
}): boolean {
  if (params.authUid !== null && params.targetUserId !== params.authUid) return false;
  if (
    params.authUid === null &&
    params.currentUser !== "postgres" &&
    params.currentUser !== "service_role" &&
    params.jwtRole !== "service_role"
  ) {
    return false;
  }
  return params.recordExists;
}

describe("privileged helper function hardening migration", () => {
  test("revokes EXECUTE from PUBLIC and anon for all three privileged helpers", () => {
    expect(
      sql.includes("REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;"),
    ).toBe(true);
    expect(
      sql.includes("REVOKE EXECUTE ON FUNCTION public.is_tenant_member(uuid, uuid) FROM PUBLIC, anon;"),
    ).toBe(true);
    expect(
      sql.includes("REVOKE EXECUTE ON FUNCTION public.is_tenant_owner(uuid, uuid) FROM PUBLIC, anon;"),
    ).toBe(true);
  });

  test("grants EXECUTE only to authenticated and service_role", () => {
    expect(
      sql.includes("GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;"),
    ).toBe(true);
    expect(
      sql.includes("GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid, uuid) TO authenticated, service_role;"),
    ).toBe(true);
    expect(
      sql.includes("GRANT EXECUTE ON FUNCTION public.is_tenant_owner(uuid, uuid) TO authenticated, service_role;"),
    ).toBe(true);
  });

  test("includes pre-flight check blocking revoke if anon/public policies still depend on helpers", () => {
    expect(sql.includes("roles && ARRAY['public', 'anon']::name[]")).toBe(true);
    expect(sql.includes("(has_role|is_tenant_member|is_tenant_owner)")).toBe(true);
  });

  test("every hardened function keeps SECURITY DEFINER, search_path = public, and auth.uid() guard", () => {
    const guardMatches = sql.match(/WHEN auth\.uid\(\) IS NOT NULL AND _user_id IS DISTINCT FROM auth\.uid\(\) THEN false/g);
    const secDefMatches = sql.match(/SECURITY DEFINER/g);
    const searchPathMatches = sql.match(/SET search_path = public/g);
    expect(guardMatches?.length).toBe(3);
    expect(secDefMatches?.length).toBe(3);
    expect(searchPathMatches?.length).toBe(3);
  });

  test("caller-identity guard blocks anon and cross-account inspection while allowing self and service_role", () => {
    const userA = "11111111-1111-1111-1111-111111111111";
    const userB = "22222222-2222-2222-2222-222222222222";

    // Anonymous caller: denied even if record exists
    expect(
      evaluateCallerGuard({
        authUid: null,
        targetUserId: userA,
        currentUser: "anon",
        jwtRole: "anon",
        recordExists: true,
      }),
    ).toBe(false);

    // Authenticated caller probing another user: denied
    expect(
      evaluateCallerGuard({
        authUid: userA,
        targetUserId: userB,
        currentUser: "authenticated",
        jwtRole: "authenticated",
        recordExists: true,
      }),
    ).toBe(false);

    // Authenticated caller checking own user_id (e.g., RLS policy): allowed
    expect(
      evaluateCallerGuard({
        authUid: userA,
        targetUserId: userA,
        currentUser: "authenticated",
        jwtRole: "authenticated",
        recordExists: true,
      }),
    ).toBe(true);

    // Service role / backend maintenance: allowed
    expect(
      evaluateCallerGuard({
        authUid: null,
        targetUserId: userB,
        currentUser: "service_role",
        jwtRole: "service_role",
        recordExists: true,
      }),
    ).toBe(true);
  });
});