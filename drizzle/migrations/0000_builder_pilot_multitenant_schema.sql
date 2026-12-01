-- 1. Role enum and user_roles table
CREATE TYPE public.app_role AS ENUM ('admin', 'builder_owner', 'builder_member', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- 2. Profiles table
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  company_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 3. Tenants table (builder organizations)
CREATE TABLE public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  plan_tier text NOT NULL DEFAULT 'pilot_entry',
  billing_interval text NOT NULL DEFAULT 'monthly',
  monthly_price_cents integer NOT NULL DEFAULT 49900,
  annual_discount_pct integer NOT NULL DEFAULT 15,
  setup_fee_cents integer NOT NULL DEFAULT 0,
  contract_locked boolean NOT NULL DEFAULT false,
  subscription_status text NOT NULL DEFAULT 'trialing',
  trial_started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  onboarding_completed boolean NOT NULL DEFAULT false,
  sample_data_enabled boolean NOT NULL DEFAULT true,
  max_saved_designs integer NOT NULL DEFAULT 25,
  max_daily_writes integer NOT NULL DEFAULT 60,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, UPDATE ON public.tenants TO authenticated;
GRANT ALL ON public.tenants TO service_role;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

-- 4. Tenant memberships table
CREATE TABLE public.tenant_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'owner',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

GRANT SELECT ON public.tenant_memberships TO authenticated;
GRANT ALL ON public.tenant_memberships TO service_role;

ALTER TABLE public.tenant_memberships ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_tenant_member(_user_id uuid, _tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships
    WHERE user_id = _user_id AND tenant_id = _tenant_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_owner(_user_id uuid, _tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships
    WHERE user_id = _user_id AND tenant_id = _tenant_id AND role = 'owner'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_owner(uuid, uuid) TO authenticated, service_role;

CREATE POLICY "Members can view own memberships"
  ON public.tenant_memberships
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Members can view their tenant"
  ON public.tenants
  FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(auth.uid(), id));

CREATE POLICY "Owners can update their tenant"
  ON public.tenants
  FOR UPDATE
  TO authenticated
  USING (public.is_tenant_owner(auth.uid(), id))
  WITH CHECK (public.is_tenant_owner(auth.uid(), id));

-- Protect existing contracted paid customers from having terms overwritten
CREATE OR REPLACE FUNCTION public.protect_locked_tenant_contract()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.contract_locked THEN
    IF NEW.plan_tier IS DISTINCT FROM OLD.plan_tier
       OR NEW.monthly_price_cents IS DISTINCT FROM OLD.monthly_price_cents
       OR NEW.annual_discount_pct IS DISTINCT FROM OLD.annual_discount_pct
       OR NEW.setup_fee_cents IS DISTINCT FROM OLD.setup_fee_cents THEN
      RAISE EXCEPTION 'Existing customer contract terms are locked and cannot be altered.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_locked_tenant_contract
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_locked_tenant_contract();

-- 5. Tenant designs table (strictly isolated per tenant)
CREATE TABLE public.tenant_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_by uuid NOT NULL,
  name text NOT NULL,
  room text NOT NULL,
  kitchen_layout text NOT NULL DEFAULT 'standard',
  community_id text NOT NULL,
  floor_plan_id text NOT NULL,
  selections jsonb NOT NULL DEFAULT '{}'::jsonb,
  upgrade_total integer NOT NULL DEFAULT 0,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_tenant_designs_tenant_id ON public.tenant_designs (tenant_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_designs TO authenticated;
GRANT ALL ON public.tenant_designs TO service_role;

ALTER TABLE public.tenant_designs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant members can view tenant designs"
  ON public.tenant_designs
  FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(auth.uid(), tenant_id));

CREATE POLICY "Tenant members can create tenant designs"
  ON public.tenant_designs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_tenant_member(auth.uid(), tenant_id)
    AND auth.uid() = created_by
  );

CREATE POLICY "Tenant members can update tenant designs"
  ON public.tenant_designs
  FOR UPDATE
  TO authenticated
  USING (public.is_tenant_member(auth.uid(), tenant_id))
  WITH CHECK (public.is_tenant_member(auth.uid(), tenant_id));

CREATE POLICY "Tenant members can delete tenant designs"
  ON public.tenant_designs
  FOR DELETE
  TO authenticated
  USING (public.is_tenant_member(auth.uid(), tenant_id));

-- 6. Usage events table (anti-abuse / rate limiting)
CREATE TABLE public.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_usage_events_tenant_day ON public.usage_events (tenant_id, created_at DESC);

GRANT SELECT, INSERT ON public.usage_events TO authenticated;
GRANT ALL ON public.usage_events TO service_role;

ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant members can view tenant usage"
  ON public.usage_events
  FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(auth.uid(), tenant_id));

CREATE POLICY "Tenant members can insert own usage"
  ON public.usage_events
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_tenant_member(auth.uid(), tenant_id)
    AND auth.uid() = user_id
  );

-- 7. Auto-create profile on auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, company_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    NEW.raw_user_meta_data ->> 'full_name',
    NEW.raw_user_meta_data ->> 'company_name'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
