-- Prepared security hardening migration (NOT yet applied to shared database).
-- Apply via lov_database--migration or in an isolated database branch/draft.
--
-- Hardens public.has_role, public.is_tenant_member, and public.is_tenant_owner:
-- 1. Verifies no anon/public RLS policy depends on these functions.
-- 2. Prevents authenticated callers from inspecting unrelated accounts (_user_id <> auth.uid()).
-- 3. Revokes EXECUTE from PUBLIC and anon; grants EXECUTE only to authenticated and service_role.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE roles && ARRAY['public', 'anon']::name[]
      AND concat(qual, ' ', with_check) ~ '(^|[^A-Za-z0-9_.]|public\.)(has_role|is_tenant_member|is_tenant_owner)\('
  ) THEN
    RAISE EXCEPTION 'Refusing to revoke anon/public EXECUTE: an anon/public RLS policy still references a privileged helper function.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    -- Authenticated callers may only inspect their own roles.
    WHEN auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN false
    -- Unauthenticated callers (except service_role/postgres) are always denied.
    WHEN auth.uid() IS NULL
         AND current_user NOT IN ('postgres', 'service_role')
         AND current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = _user_id
        AND role = _role
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_member(_user_id uuid, _tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN false
    WHEN auth.uid() IS NULL
         AND current_user NOT IN ('postgres', 'service_role')
         AND current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.tenant_memberships
      WHERE user_id = _user_id
        AND tenant_id = _tenant_id
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_owner(_user_id uuid, _tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN false
    WHEN auth.uid() IS NULL
         AND current_user NOT IN ('postgres', 'service_role')
         AND current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.tenant_memberships
      WHERE user_id = _user_id
        AND tenant_id = _tenant_id
        AND role = 'owner'
    )
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_tenant_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_tenant_owner(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_owner(uuid, uuid) TO authenticated, service_role;