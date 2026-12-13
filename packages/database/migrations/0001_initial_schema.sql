-- =============================================================================
-- ASSYA CLINIC & VETERINARY ERP — CLEAN-ROOM POSTGRESQL DDL SCHEMA
-- Milestone 2.2: 13-DATABASE-ARCHITECTURE/schema.sql
-- Target Engine: PostgreSQL 15+ / 16+
-- Conventions:
--   - Primary Keys: UUID DEFAULT gen_random_uuid()
--   - Multi-tenant isolation: tenant_id UUID NOT NULL on all business tables
--   - Monetary values: NUMERIC(18, 2) (IDR default)
--   - Quantities: NUMERIC(14, 4)
--   - Timestamps: TIMESTAMPTZ (stored in UTC)
--   - Soft delete: deleted_at TIMESTAMPTZ + partial unique indexes
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 1. BOUNDED CONTEXT: IAM (Identity, Access & Organization)
-- =============================================================================

CREATE TABLE tenants (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(50) NOT NULL UNIQUE,
    name            VARCHAR(150) NOT NULL,
    currency_code   CHAR(3) NOT NULL DEFAULT 'IDR',
    timezone        VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta',
    locale          VARCHAR(16) NOT NULL DEFAULT 'id-ID',
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
    settings_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    username        VARCHAR(100) NOT NULL,
    email           VARCHAR(255) NOT NULL,
    password_hash   TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    is_tenant_owner BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at   TIMESTAMPTZ,
    failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_users_tenant_username ON users (tenant_id, LOWER(username)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_tenant_email ON users (tenant_id, LOWER(email)) WHERE deleted_at IS NULL;

CREATE TABLE security_groups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL,
    description     TEXT,
    is_system_group BOOLEAN NOT NULL DEFAULT FALSE,
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_security_groups_tenant_name ON security_groups (tenant_id, LOWER(name)) WHERE deleted_at IS NULL;

CREATE TABLE security_group_permissions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    security_group_id UUID NOT NULL REFERENCES security_groups(id) ON DELETE CASCADE,
    module_key        VARCHAR(50) NOT NULL,
    resource_key      VARCHAR(80) NOT NULL,
    action            VARCHAR(30) NOT NULL
                      CHECK (action IN ('READ', 'CREATE', 'UPDATE', 'DELETE', 'EXPORT', 'APPROVE', 'CONFIGURE')),
    scope             VARCHAR(20) NOT NULL DEFAULT 'ALL'
                      CHECK (scope IN ('ALL', 'LOCATION', 'OWN')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sg_perm UNIQUE (security_group_id, module_key, resource_key, action)
);

CREATE TABLE user_security_groups (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    security_group_id UUID NOT NULL REFERENCES security_groups(id) ON DELETE CASCADE,
    assigned_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    assigned_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_security_group UNIQUE (user_id, security_group_id)
);

CREATE TABLE access_control_policies (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                 UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    restrict_to_own_bookings  BOOLEAN NOT NULL DEFAULT FALSE,
    enforce_location_scope    BOOLEAN NOT NULL DEFAULT TRUE,
    session_timeout_minutes   INTEGER NOT NULL DEFAULT 480 CHECK (session_timeout_minutes > 0),
    password_min_length       INTEGER NOT NULL DEFAULT 10 CHECK (password_min_length >= 8),
    updated_by                UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_access_control_tenant UNIQUE (tenant_id)
);

CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    module_key      VARCHAR(50) NOT NULL,
    entity_type     VARCHAR(80) NOT NULL,
    entity_id       UUID,
    action          VARCHAR(40) NOT NULL,
    before_state    JSONB,
    after_state     JSONB,
    ip_address      INET,
    user_agent      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_tenant_created ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON audit_logs (tenant_id, entity_type, entity_id);

-- =============================================================================
-- 2. BOUNDED CONTEXT: LOC (Location, Facility, Queue & Static Data)
-- =============================================================================

CREATE TABLE locations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(30) NOT NULL,
    name            VARCHAR(150) NOT NULL,
    location_type   VARCHAR(30) NOT NULL DEFAULT 'CLINIC'
                    CHECK (location_type IN ('CLINIC', 'BRANCH', 'MOBILE_OFFSITE', 'WAREHOUSE')),
    address_line    TEXT,
    city            VARCHAR(100),
    province        VARCHAR(100),
    postal_code     VARCHAR(20),
    country         VARCHAR(80) NOT NULL DEFAULT 'Indonesia',
    phone           VARCHAR(40),
    email           VARCHAR(255),
    timezone        VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta',
    operating_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_locations_tenant_code ON locations (tenant_id, LOWER(code)) WHERE deleted_at IS NULL;

CREATE TABLE facilities (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    name            VARCHAR(120) NOT NULL,
    facility_type   VARCHAR(40) NOT NULL DEFAULT 'ROOM'
                    CHECK (facility_type IN ('ROOM', 'INPATIENT_CAGE', 'OPERATING_THEATER', 'EQUIPMENT', 'GROOMING_STATION')),
    capacity        INTEGER NOT NULL DEFAULT 1 CHECK (capacity >= 1),
    unit_label      VARCHAR(40) NOT NULL DEFAULT 'Slot',
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_facilities_location ON facilities (tenant_id, location_id) WHERE deleted_at IS NULL;

CREATE TABLE closed_dates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID REFERENCES locations(id) ON DELETE CASCADE,
    facility_id     UUID REFERENCES facilities(id) ON DELETE CASCADE,
    title           VARCHAR(150) NOT NULL,
    start_at        TIMESTAMPTZ NOT NULL,
    end_at          TIMESTAMPTZ NOT NULL,
    is_all_day      BOOLEAN NOT NULL DEFAULT TRUE,
    reason          TEXT,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT chk_closed_dates_range CHECK (end_at > start_at)
);

CREATE INDEX idx_closed_dates_lookup ON closed_dates (tenant_id, location_id, start_at, end_at) WHERE deleted_at IS NULL;

CREATE TABLE static_data_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    module_key      VARCHAR(30) NOT NULL
                    CHECK (module_key IN ('PROMOTION', 'SERVICE', 'PRODUCT', 'LOCATION', 'CLIENT', 'STAFF', 'FINANCE')),
    item_type       VARCHAR(60) NOT NULL,
    name            VARCHAR(150) NOT NULL,
    description     TEXT,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_static_data_unique ON static_data_items (tenant_id, module_key, item_type, LOWER(name)) WHERE deleted_at IS NULL;

CREATE TABLE queue_configs (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id           UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    queue_prefix          VARCHAR(10) NOT NULL DEFAULT 'A',
    service_lanes         JSONB NOT NULL DEFAULT '["CONSULTATION","GROOMING","PAYMENT"]'::jsonb,
    sound_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    display_welcome_text  VARCHAR(255),
    auto_call_next        BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by            UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_queue_config_location UNIQUE (tenant_id, location_id)
);

-- =============================================================================
-- 1B. IAM STAFF EXTENSIONS (Dependent on locations)
-- =============================================================================

CREATE TABLE staff_profiles (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id               UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    default_location_id   UUID REFERENCES locations(id) ON DELETE SET NULL,
    first_name            VARCHAR(100) NOT NULL,
    last_name             VARCHAR(100),
    nickname              VARCHAR(60),
    gender                VARCHAR(20) CHECK (gender IN ('MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED')),
    job_title             VARCHAR(120),
    team_name             VARCHAR(100),
    registration_number   VARCHAR(80),
    qualification_ptr     VARCHAR(120),
    id_type               VARCHAR(40),
    id_number             VARCHAR(80),
    date_of_birth         DATE,
    start_date            DATE,
    end_date              DATE,
    annual_review_date    DATE,
    sick_leave_quota_days NUMERIC(6,2) NOT NULL DEFAULT 12.00,
    annual_leave_quota_days NUMERIC(6,2) NOT NULL DEFAULT 12.00,
    pay_period            VARCHAR(20) CHECK (pay_period IN ('HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY')),
    pay_amount            NUMERIC(18,2) CHECK (pay_amount >= 0),
    daily_booking_limit   INTEGER CHECK (daily_booking_limit IS NULL OR daily_booking_limit >= 0),
    working_hours_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    phone                 VARCHAR(40),
    email                 VARCHAR(255),
    messenger_handle      VARCHAR(120),
    address_json          JSONB NOT NULL DEFAULT '{}'::jsonb,
    email_notifications   BOOLEAN NOT NULL DEFAULT TRUE,
    bio_description       TEXT,
    internal_notes        TEXT,
    photo_url             TEXT,
    status                VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                          CHECK (status IN ('ACTIVE', 'ON_LEAVE', 'INACTIVE', 'TERMINATED')),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at            TIMESTAMPTZ
);

CREATE INDEX idx_staff_profiles_tenant_status ON staff_profiles (tenant_id, status) WHERE deleted_at IS NULL;

CREATE TABLE staff_locations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id    UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    is_primary  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_staff_location UNIQUE (staff_id, location_id)
);

CREATE TABLE staff_leave_balances (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id        UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    year            INTEGER NOT NULL,
    leave_type      VARCHAR(30) NOT NULL CHECK (leave_type IN ('ANNUAL', 'SICK', 'UNPAID', 'SPECIAL')),
    entitled_days   NUMERIC(6,2) NOT NULL DEFAULT 0,
    used_days       NUMERIC(6,2) NOT NULL DEFAULT 0,
    remaining_days  NUMERIC(6,2) GENERATED ALWAYS AS (entitled_days - used_days) STORED,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_staff_leave_balance UNIQUE (staff_id, year, leave_type)
);

CREATE TABLE staff_leave_requests (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id          UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    leave_type        VARCHAR(30) NOT NULL CHECK (leave_type IN ('ANNUAL', 'SICK', 'UNPAID', 'SPECIAL')),
    start_date        DATE NOT NULL,
    end_date          DATE NOT NULL,
    total_days        NUMERIC(6,2) NOT NULL CHECK (total_days > 0),
    reason            TEXT,
    status            VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                      CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    reviewed_by_id    UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    reviewed_at       TIMESTAMPTZ,
    review_note       TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_leave_dates CHECK (end_date >= start_date)
);

CREATE INDEX idx_leave_requests_lookup ON staff_leave_requests (tenant_id, staff_id, status);

CREATE TABLE qr_attendance_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    token_hash      VARCHAR(128) NOT NULL UNIQUE,
    expires_at      TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE staff_timesheets (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id          UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    location_id       UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    qr_token_id       UUID REFERENCES qr_attendance_tokens(id) ON DELETE SET NULL,
    work_date         DATE NOT NULL,
    clock_in_at       TIMESTAMPTZ NOT NULL,
    clock_out_at      TIMESTAMPTZ,
    source            VARCHAR(20) NOT NULL DEFAULT 'QR_SCAN'
                      CHECK (source IN ('QR_SCAN', 'MANUAL', 'ADMIN_ADJUST')),
    approval_status   VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                      CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    approved_by_id    UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    approved_at       TIMESTAMPTZ,
    notes             TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_timesheet_clock CHECK (clock_out_at IS NULL OR clock_out_at >= clock_in_at)
);

CREATE INDEX idx_staff_timesheets_date ON staff_timesheets (tenant_id, work_date, staff_id);

CREATE TABLE staff_annual_reviews (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id          UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    reviewer_id       UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    review_date       DATE NOT NULL,
    rating_score      NUMERIC(3,2) CHECK (rating_score BETWEEN 1.00 AND 5.00),
    summary           TEXT,
    status            VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                      CHECK (status IN ('SCHEDULED', 'COMPLETED', 'ACKNOWLEDGED')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 3. BOUNDED CONTEXT: CRM (Client, Patient/Sub-Account & Credit Balances)
-- =============================================================================

CREATE TABLE customer_groups (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name              VARCHAR(100) NOT NULL,
    reporting_segment VARCHAR(40) NOT NULL DEFAULT 'STANDARD'
                      CHECK (reporting_segment IN ('UNIDENTIFIED', 'STANDARD', 'VIP', 'VVIP', 'CUSTOM')),
    description       TEXT,
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at        TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_customer_groups_name ON customer_groups (tenant_id, LOWER(name)) WHERE deleted_at IS NULL;

CREATE TABLE customers (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_group_id       UUID REFERENCES customer_groups(id) ON DELETE SET NULL,
    branch_location_id      UUID REFERENCES locations(id) ON DELETE SET NULL,
    record_number           VARCHAR(50) NOT NULL,
    customer_type           VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL'
                            CHECK (customer_type IN ('INDIVIDUAL', 'BUSINESS')),
    title                   VARCHAR(30),
    first_name              VARCHAR(120) NOT NULL,
    middle_name             VARCHAR(100),
    last_name               VARCHAR(120) NOT NULL,
    nickname                VARCHAR(80),
    gender                  VARCHAR(20) CHECK (gender IN ('MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED')),
    date_of_birth           DATE,
    id_type                 VARCHAR(40),
    id_number               VARCHAR(80),
    occupation              VARCHAR(100),
    ethnicity               VARCHAR(60),
    religion                VARCHAR(60),
    marital_status          VARCHAR(40),
    referred_by_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    portal_username         VARCHAR(100),
    joined_at               DATE NOT NULL DEFAULT CURRENT_DATE,
    notes                   TEXT,
    photo_url               TEXT,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'INACTIVE', 'MERGED')),
    merged_into_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    created_by              UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at              TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_customers_record_no ON customers (tenant_id, record_number) WHERE deleted_at IS NULL;
CREATE INDEX idx_customers_name ON customers (tenant_id, LOWER(first_name), LOWER(last_name)) WHERE deleted_at IS NULL;
CREATE INDEX idx_customers_group ON customers (tenant_id, customer_group_id) WHERE deleted_at IS NULL;

CREATE TABLE customer_sub_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id         UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_code    VARCHAR(50) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    subject_kind        VARCHAR(30) NOT NULL DEFAULT 'PET'
                        CHECK (subject_kind IN ('PET', 'HUMAN_DEPENDENT', 'OTHER')),
    species             VARCHAR(60),
    breed               VARCHAR(80),
    gender              VARCHAR(20) CHECK (gender IN ('MALE', 'FEMALE', 'NEUTERED_MALE', 'SPAYED_FEMALE', 'UNKNOWN')),
    date_of_birth       DATE,
    color_markings      VARCHAR(120),
    microchip_number    VARCHAR(80),
    satusehat_ihs_id    VARCHAR(80),
    allergies           TEXT,
    photo_url           TEXT,
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'DECEASED', 'INACTIVE')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_sub_accounts_code ON customer_sub_accounts (tenant_id, sub_account_code) WHERE deleted_at IS NULL;
CREATE INDEX idx_sub_accounts_customer ON customer_sub_accounts (tenant_id, customer_id) WHERE deleted_at IS NULL;

CREATE TABLE customer_contacts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    contact_type    VARCHAR(20) NOT NULL CHECK (contact_type IN ('PHONE', 'EMAIL', 'MESSENGER')),
    label           VARCHAR(40) NOT NULL DEFAULT 'PRIMARY',
    contact_value   VARCHAR(255) NOT NULL,
    is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
    is_opt_in       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customer_contacts_lookup ON customer_contacts (tenant_id, contact_type, LOWER(contact_value));

CREATE TABLE customer_addresses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    label           VARCHAR(40) NOT NULL DEFAULT 'HOME',
    street_line     TEXT NOT NULL,
    city            VARCHAR(100),
    province        VARCHAR(100),
    postal_code     VARCHAR(20),
    country         VARCHAR(80) NOT NULL DEFAULT 'Indonesia',
    extra_info      TEXT,
    is_primary      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE customer_reminders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_id  UUID REFERENCES customer_sub_accounts(id) ON DELETE CASCADE,
    title           VARCHAR(150) NOT NULL,
    due_date        DATE NOT NULL,
    channel         VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP'
                    CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP')),
    status          VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                    CHECK (status IN ('SCHEDULED', 'SENT', 'COMPLETED', 'CANCELLED')),
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE customer_templates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL,
    target_scope    VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
                    CHECK (target_scope IN ('CUSTOMER', 'SUB_ACCOUNT')),
    fields_schema   JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE customer_field_values (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    template_id     UUID NOT NULL REFERENCES customer_templates(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_id  UUID REFERENCES customer_sub_accounts(id) ON DELETE CASCADE,
    values_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE customer_merge_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source_customer_id  UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    target_customer_id  UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    resolution_strategy JSONB NOT NULL,
    source_snapshot     JSONB NOT NULL,
    merged_by           UUID REFERENCES users(id) ON DELETE SET NULL,
    merged_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_merge_distinct_customers CHECK (source_customer_id <> target_customer_id)
);

CREATE TABLE self_registration_configs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id       UUID REFERENCES locations(id) ON DELETE CASCADE,
    public_slug       VARCHAR(80) NOT NULL UNIQUE,
    require_approval  BOOLEAN NOT NULL DEFAULT FALSE,
    visible_fields    JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE self_registration_submissions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    config_id           UUID NOT NULL REFERENCES self_registration_configs(id) ON DELETE CASCADE,
    submitted_payload   JSONB NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    matched_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    reviewed_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at         TIMESTAMPTZ
);

CREATE TABLE customer_credit_balances (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
    balance_amount  NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (balance_amount >= 0),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE customer_credit_ledger (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    entry_type      VARCHAR(30) NOT NULL
                    CHECK (entry_type IN ('DEPOSIT_TOPUP', 'INVOICE_APPLIED', 'CREDIT_NOTE_ADDED', 'REFUND_DEDUCTED', 'MERGE_TRANSFER')),
    amount_delta    NUMERIC(18,2) NOT NULL,
    balance_after   NUMERIC(18,2) NOT NULL CHECK (balance_after >= 0),
    reference_type  VARCHAR(40),
    reference_id    UUID,
    notes           TEXT,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_credit_ledger_customer ON customer_credit_ledger (tenant_id, customer_id, created_at DESC);

-- =============================================================================
-- 4. FINANCE TAX RATES (Shared prerequisite for SVC, INV, FIN)
-- =============================================================================

CREATE TABLE tax_rates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(30) NOT NULL,
    name            VARCHAR(100) NOT NULL,
    rate_percent    NUMERIC(6,3) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
    is_inclusive    BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_tax_rates_code ON tax_rates (tenant_id, LOWER(code)) WHERE deleted_at IS NULL;

-- =============================================================================
-- 5. BOUNDED CONTEXT: SVC (Service & Clinical Care)
-- =============================================================================

CREATE TABLE service_categories (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id       UUID REFERENCES service_categories(id) ON DELETE RESTRICT,
    name            VARCHAR(120) NOT NULL,
    color_hex       CHAR(7) DEFAULT '#3B82F6',
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT chk_service_cat_no_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE TABLE service_policies (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                 UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                      VARCHAR(150) NOT NULL,
    cancellation_window_hours INTEGER NOT NULL DEFAULT 24 CHECK (cancellation_window_hours >= 0),
    reschedule_window_hours   INTEGER NOT NULL DEFAULT 12 CHECK (reschedule_window_hours >= 0),
    refund_percentage         NUMERIC(5,2) NOT NULL DEFAULT 100.00 CHECK (refund_percentage BETWEEN 0 AND 100),
    consent_required          BOOLEAN NOT NULL DEFAULT FALSE,
    consent_text              TEXT,
    status                    VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                              CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at                TIMESTAMPTZ
);

CREATE TABLE services (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category_id             UUID REFERENCES service_categories(id) ON DELETE SET NULL,
    policy_id               UUID REFERENCES service_policies(id) ON DELETE SET NULL,
    tax_rate_id             UUID REFERENCES tax_rates(id) ON DELETE SET NULL,
    code                    VARCHAR(50),
    name                    VARCHAR(150) NOT NULL,
    description             TEXT,
    service_type            VARCHAR(20) NOT NULL DEFAULT 'SERVICE'
                            CHECK (service_type IN ('SERVICE', 'CLASS')),
    color_hex               CHAR(7) NOT NULL DEFAULT '#10B981',
    duration_minutes        INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes > 0),
    buffer_before_minutes   INTEGER NOT NULL DEFAULT 0 CHECK (buffer_before_minutes >= 0),
    buffer_after_minutes    INTEGER NOT NULL DEFAULT 0 CHECK (buffer_after_minutes >= 0),
    max_capacity            INTEGER NOT NULL DEFAULT 1 CHECK (max_capacity >= 1),
    base_price              NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (base_price >= 0),
    allow_online_booking    BOOLEAN NOT NULL DEFAULT TRUE,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at              TIMESTAMPTZ
);

CREATE INDEX idx_services_lookup ON services (tenant_id, service_type, status) WHERE deleted_at IS NULL;

CREATE TABLE service_locations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    service_id  UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    price_override NUMERIC(18,2) CHECK (price_override IS NULL OR price_override >= 0),
    CONSTRAINT uq_service_location UNIQUE (service_id, location_id)
);

CREATE TABLE staff_services (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id    UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
    service_id  UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    CONSTRAINT uq_staff_service UNIQUE (staff_id, service_id)
);

CREATE TABLE service_templates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL,
    service_id      UUID REFERENCES services(id) ON DELETE CASCADE,
    category_id     UUID REFERENCES service_categories(id) ON DELETE CASCADE,
    fields_schema   JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE service_settings (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    default_buffer_before_min   INTEGER NOT NULL DEFAULT 0 CHECK (default_buffer_before_min >= 0),
    default_buffer_after_min    INTEGER NOT NULL DEFAULT 0 CHECK (default_buffer_after_min >= 0),
    enforce_gap_between_bookings BOOLEAN NOT NULL DEFAULT TRUE,
    default_initial_status      VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED'
                                CHECK (default_initial_status IN ('DRAFT', 'PENDING', 'CONFIRMED')),
    required_client_fields      JSONB NOT NULL DEFAULT '{"phone":true,"email":false,"messenger":false,"address":false,"id_number":false}'::jsonb,
    client_reminder_config      JSONB NOT NULL DEFAULT '{}'::jsonb,
    staff_reminder_config       JSONB NOT NULL DEFAULT '{}'::jsonb,
    surcharge_rules_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by                  UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 6. BOUNDED CONTEXT: INV (Product & Inventory)
-- =============================================================================

CREATE TABLE product_categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id   UUID REFERENCES product_categories(id) ON DELETE RESTRICT,
    name        VARCHAR(120) NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at  TIMESTAMPTZ,
    CONSTRAINT chk_product_cat_no_self CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE TABLE suppliers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(150) NOT NULL,
    contact_person  VARCHAR(120),
    phone           VARCHAR(40),
    email           VARCHAR(255),
    address         TEXT,
    notes           TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE delivery_agents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL,
    contact_phone   VARCHAR(40),
    tracking_url_tpl TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE products (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                 UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category_id               UUID REFERENCES product_categories(id) ON DELETE SET NULL,
    default_supplier_id       UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    brand_static_id           UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    tax_rate_id               UUID REFERENCES tax_rates(id) ON DELETE SET NULL,
    sku                       VARCHAR(80) NOT NULL,
    barcode                   VARCHAR(80),
    name                      VARCHAR(180) NOT NULL,
    description               TEXT,
    product_type              VARCHAR(20) NOT NULL DEFAULT 'STANDARD'
                              CHECK (product_type IN ('STANDARD', 'GROUP')),
    product_group_name        VARCHAR(100),
    unit_name                 VARCHAR(40) NOT NULL DEFAULT 'Pcs',
    pricing_mode              VARCHAR(20) NOT NULL DEFAULT 'FIXED'
                              CHECK (pricing_mode IN ('FIXED', 'TIERED', 'MANUAL')),
    sell_price                NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (sell_price >= 0),
    cost_price                NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (cost_price >= 0),
    track_inventory           BOOLEAN NOT NULL DEFAULT TRUE,
    reorder_point             NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
    is_prescription_required  BOOLEAN NOT NULL DEFAULT FALSE,
    is_psychotropic           BOOLEAN NOT NULL DEFAULT FALSE,
    status                    VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                              CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at                TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_products_sku ON products (tenant_id, LOWER(sku)) WHERE deleted_at IS NULL;
CREATE INDEX idx_products_barcode ON products (tenant_id, barcode) WHERE deleted_at IS NULL AND barcode IS NOT NULL;

CREATE TABLE product_location_stocks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty_on_hand     NUMERIC(14,4) NOT NULL DEFAULT 0,
    qty_reserved    NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0),
    qty_available   NUMERIC(14,4) GENERATED ALWAYS AS (qty_on_hand - qty_reserved) STORED,
    version         INTEGER NOT NULL DEFAULT 1,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_location_stock UNIQUE (location_id, product_id)
);

CREATE TABLE product_batches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    batch_number    VARCHAR(80) NOT NULL,
    expiry_date     DATE,
    unit_cost       NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (unit_cost >= 0),
    qty_received    NUMERIC(14,4) NOT NULL CHECK (qty_received >= 0),
    qty_remaining   NUMERIC(14,4) NOT NULL CHECK (qty_remaining >= 0),
    received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_batch UNIQUE (location_id, product_id, batch_number)
);

CREATE INDEX idx_product_batches_fefo ON product_batches (tenant_id, location_id, product_id, expiry_date ASC)
    WHERE qty_remaining > 0;

CREATE TABLE product_bundles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category_id     UUID REFERENCES product_categories(id) ON DELETE SET NULL,
    location_id     UUID REFERENCES locations(id) ON DELETE SET NULL,
    name            VARCHAR(150) NOT NULL,
    bundle_type     VARCHAR(25) NOT NULL DEFAULT 'REGULAR'
                    CHECK (bundle_type IN ('REGULAR', 'COMPOUND_MED', 'SERVICE_BUNDLE')),
    pricing_mode    VARCHAR(20) NOT NULL DEFAULT 'FIXED'
                    CHECK (pricing_mode IN ('FIXED', 'SUM_COMPONENTS')),
    bundle_price    NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (bundle_price >= 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE product_bundle_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    bundle_id       UUID NOT NULL REFERENCES product_bundles(id) ON DELETE CASCADE,
    item_kind       VARCHAR(15) NOT NULL CHECK (item_kind IN ('PRODUCT', 'SERVICE')),
    product_id      UUID REFERENCES products(id) ON DELETE RESTRICT,
    service_id      UUID REFERENCES services(id) ON DELETE RESTRICT,
    quantity        NUMERIC(14,4) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    CONSTRAINT chk_bundle_item_ref CHECK (
        (item_kind = 'PRODUCT' AND product_id IS NOT NULL AND service_id IS NULL) OR
        (item_kind = 'SERVICE' AND service_id IS NOT NULL AND product_id IS NULL)
    )
);

CREATE TABLE volume_pricing_rules (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                VARCHAR(150) NOT NULL,
    product_id          UUID REFERENCES products(id) ON DELETE CASCADE,
    product_group_name  VARCHAR(100),
    customer_group_id   UUID REFERENCES customer_groups(id) ON DELETE SET NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT chk_volume_target CHECK (product_id IS NOT NULL OR product_group_name IS NOT NULL)
);

CREATE TABLE volume_pricing_tiers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    rule_id         UUID NOT NULL REFERENCES volume_pricing_rules(id) ON DELETE CASCADE,
    min_qty         NUMERIC(14,4) NOT NULL CHECK (min_qty > 0),
    max_qty         NUMERIC(14,4),
    unit_price      NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    CONSTRAINT chk_tier_qty_range CHECK (max_qty IS NULL OR max_qty >= min_qty)
);

CREATE TABLE restock_orders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    restock_number      VARCHAR(50) NOT NULL,
    location_id         UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    supplier_id         UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    reason_type         VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED'
                        CHECK (reason_type IN ('SCHEDULED', 'UNEXPECTED_LOW_STOCK', 'OTHER')),
    reason_static_id    UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    estimated_arrival_at TIMESTAMPTZ,
    status              VARCHAR(25) NOT NULL DEFAULT 'DRAFT'
                        CHECK (status IN ('DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
    notes               TEXT,
    created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    received_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    received_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_restock_number ON restock_orders (tenant_id, restock_number);

CREATE TABLE restock_order_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    restock_order_id  UUID NOT NULL REFERENCES restock_orders(id) ON DELETE CASCADE,
    product_id        UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    ordered_qty       NUMERIC(14,4) NOT NULL CHECK (ordered_qty > 0),
    received_qty      NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
    unit_cost         NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (unit_cost >= 0),
    batch_number      VARCHAR(80),
    expiry_date       DATE
);

CREATE TABLE stock_ledger_entries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    batch_id        UUID REFERENCES product_batches(id) ON DELETE SET NULL,
    movement_type   VARCHAR(30) NOT NULL
                    CHECK (movement_type IN ('RESTOCK', 'SALE', 'CREDIT_NOTE_RETURN', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT', 'WASTE_EXPIRED')),
    qty_delta       NUMERIC(14,4) NOT NULL,
    qty_after       NUMERIC(14,4) NOT NULL,
    unit_cost       NUMERIC(18,2),
    reference_type  VARCHAR(40),
    reference_id    UUID,
    notes           TEXT,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stock_ledger_lookup ON stock_ledger_entries (tenant_id, location_id, product_id, created_at DESC);

CREATE TABLE product_settings (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    require_click_to_view_cost      BOOLEAN NOT NULL DEFAULT TRUE,
    restrict_cost_to_security_groups BOOLEAN NOT NULL DEFAULT TRUE,
    allowed_cost_group_ids          UUID[] NOT NULL DEFAULT '{}'::uuid[],
    require_staff_signature_on_rx   BOOLEAN NOT NULL DEFAULT TRUE,
    allow_negative_stock            BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by                      UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 7. SVC EXTENSIONS: Treatment Plans & Subscriptions
-- =============================================================================

CREATE TABLE treatment_plans (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID REFERENCES locations(id) ON DELETE SET NULL,
    name            VARCHAR(150) NOT NULL,
    diagnosis       VARCHAR(255),
    duration_days   INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
    total_price     NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (total_price >= 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE treatment_plan_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    treatment_plan_id UUID NOT NULL REFERENCES treatment_plans(id) ON DELETE CASCADE,
    item_kind         VARCHAR(15) NOT NULL CHECK (item_kind IN ('SERVICE', 'PRODUCT')),
    service_id        UUID REFERENCES services(id) ON DELETE RESTRICT,
    product_id        UUID REFERENCES products(id) ON DELETE RESTRICT,
    quantity_sessions NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity_sessions > 0),
    CONSTRAINT chk_tp_item_ref CHECK (
        (item_kind = 'SERVICE' AND service_id IS NOT NULL AND product_id IS NULL) OR
        (item_kind = 'PRODUCT' AND product_id IS NOT NULL AND service_id IS NULL)
    )
);

CREATE TABLE service_subscriptions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    service_id      UUID NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    policy_id       UUID REFERENCES service_policies(id) ON DELETE SET NULL,
    name            VARCHAR(150) NOT NULL,
    billing_cycle   VARCHAR(20) NOT NULL CHECK (billing_cycle IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
    cycle_price     NUMERIC(18,2) NOT NULL CHECK (cycle_price >= 0),
    sessions_per_cycle INTEGER CHECK (sessions_per_cycle IS NULL OR sessions_per_cycle > 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE customer_service_subscriptions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    subscription_plan_id  UUID NOT NULL REFERENCES service_subscriptions(id) ON DELETE RESTRICT,
    customer_id           UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_id        UUID REFERENCES customer_sub_accounts(id) ON DELETE SET NULL,
    current_period_start  DATE NOT NULL,
    current_period_end    DATE NOT NULL,
    remaining_sessions    INTEGER,
    auto_renew            BOOLEAN NOT NULL DEFAULT TRUE,
    status                VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                          CHECK (status IN ('ACTIVE', 'PAUSED', 'EXPIRED', 'CANCELLED')),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 8. BOUNDED CONTEXT: PRM (Promotion & Marketing)
-- =============================================================================

CREATE TABLE package_policies (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                VARCHAR(150) NOT NULL,
    terms_text          TEXT NOT NULL,
    allow_transfer      BOOLEAN NOT NULL DEFAULT FALSE,
    allow_partial_refund BOOLEAN NOT NULL DEFAULT FALSE,
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ
);

CREATE TABLE discounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(50),
    name            VARCHAR(150) NOT NULL,
    scope           VARCHAR(20) NOT NULL CHECK (scope IN ('PER_ORDER', 'PER_ITEM')),
    discount_type   VARCHAR(20) NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    discount_value  NUMERIC(18,2) NOT NULL CHECK (discount_value >= 0),
    min_order_amount NUMERIC(18,2) DEFAULT 0 CHECK (min_order_amount >= 0),
    max_uses        INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
    used_count      INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    is_stackable    BOOLEAN NOT NULL DEFAULT FALSE,
    valid_from      TIMESTAMPTZ,
    valid_until     TIMESTAMPTZ,
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE discount_targets (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    discount_id       UUID NOT NULL REFERENCES discounts(id) ON DELETE CASCADE,
    target_kind       VARCHAR(30) NOT NULL
                      CHECK (target_kind IN ('SERVICE', 'PRODUCT', 'SERVICE_CATEGORY', 'PRODUCT_CATEGORY', 'CUSTOMER_GROUP', 'LOCATION')),
    target_id         UUID NOT NULL
);

CREATE TABLE promo_packages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id       UUID REFERENCES locations(id) ON DELETE SET NULL,
    policy_id         UUID REFERENCES package_policies(id) ON DELETE SET NULL,
    category_static_id UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    name              VARCHAR(150) NOT NULL,
    package_price     NUMERIC(18,2) NOT NULL CHECK (package_price >= 0),
    validity_days     INTEGER CHECK (validity_days IS NULL OR validity_days > 0),
    status            VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at        TIMESTAMPTZ
);

CREATE TABLE promo_package_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    promo_package_id  UUID NOT NULL REFERENCES promo_packages(id) ON DELETE CASCADE,
    item_kind         VARCHAR(15) NOT NULL CHECK (item_kind IN ('SERVICE', 'PRODUCT')),
    service_id        UUID REFERENCES services(id) ON DELETE RESTRICT,
    product_id        UUID REFERENCES products(id) ON DELETE RESTRICT,
    quantity          NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    CONSTRAINT chk_pkg_item_ref CHECK (
        (item_kind = 'SERVICE' AND service_id IS NOT NULL AND product_id IS NULL) OR
        (item_kind = 'PRODUCT' AND product_id IS NOT NULL AND service_id IS NULL)
    )
);

CREATE TABLE customer_packages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id       UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    promo_package_id  UUID NOT NULL REFERENCES promo_packages(id) ON DELETE RESTRICT,
    total_units       NUMERIC(10,2) NOT NULL CHECK (total_units > 0),
    remaining_units   NUMERIC(10,2) NOT NULL CHECK (remaining_units >= 0),
    purchased_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at        TIMESTAMPTZ,
    status            VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                      CHECK (status IN ('ACTIVE', 'DEPLETED', 'EXPIRED', 'CANCELLED'))
);

CREATE TABLE partners (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(150) NOT NULL,
    partner_type    VARCHAR(40) NOT NULL DEFAULT 'CORPORATE',
    contact_name    VARCHAR(120),
    phone           VARCHAR(40),
    email           VARCHAR(255),
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE news_articles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title           VARCHAR(200) NOT NULL,
    summary         TEXT,
    body_markdown   TEXT NOT NULL,
    cover_image_url TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    published_at    TIMESTAMPTZ,
    author_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE promotion_settings (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                 UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    expiry_reminder_enabled   BOOLEAN NOT NULL DEFAULT TRUE,
    expiry_reminder_channel   VARCHAR(20) NOT NULL DEFAULT 'WHATSAPP'
                              CHECK (expiry_reminder_channel IN ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP')),
    expiry_reminder_unit      VARCHAR(15) NOT NULL DEFAULT 'DAYS'
                              CHECK (expiry_reminder_unit IN ('HOURS', 'DAYS', 'WEEKS')),
    expiry_reminder_timing    INTEGER NOT NULL DEFAULT 7 CHECK (expiry_reminder_timing > 0),
    updated_by                UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 9. BOUNDED CONTEXT: CAL (Calendar, Queue Runtime, Clinical & Messaging)
-- =============================================================================

CREATE TABLE appointments (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id             UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    facility_id             UUID REFERENCES facilities(id) ON DELETE SET NULL,
    customer_id             UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    sub_account_id          UUID REFERENCES customer_sub_accounts(id) ON DELETE SET NULL,
    service_id              UUID NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    staff_id                UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    event_type              VARCHAR(30) NOT NULL DEFAULT 'APPOINTMENT'
                            CHECK (event_type IN ('APPOINTMENT', 'CLASS_SESSION', 'BOARDING', 'BLOCKED_TIME')),
    status                  VARCHAR(25) NOT NULL DEFAULT 'CONFIRMED'
                            CHECK (status IN ('DRAFT', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED')),
    start_at                TIMESTAMPTZ NOT NULL,
    end_at                  TIMESTAMPTZ NOT NULL,
    buffer_before_min       INTEGER NOT NULL DEFAULT 0 CHECK (buffer_before_min >= 0),
    buffer_after_min        INTEGER NOT NULL DEFAULT 0 CHECK (buffer_after_min >= 0),
    visit_reason_static_id  UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    cancel_reason_static_id UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    resched_reason_static_id UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    reject_reason_static_id UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    external_source         VARCHAR(20) NOT NULL DEFAULT 'INTERNAL'
                            CHECK (external_source IN ('INTERNAL', 'ONLINE_SELF', 'SWEETPEW')),
    external_booking_id     VARCHAR(120),
    is_offsite              BOOLEAN NOT NULL DEFAULT FALSE,
    offsite_postal_code     VARCHAR(20),
    notes                   TEXT,
    custom_field_values     JSONB NOT NULL DEFAULT '{}'::jsonb,
    version                 INTEGER NOT NULL DEFAULT 1,
    created_by              UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT chk_appointment_time CHECK (end_at > start_at)
);

CREATE INDEX idx_appointments_calendar ON appointments (tenant_id, location_id, start_at, end_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_appointments_staff ON appointments (tenant_id, staff_id, start_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_appointments_customer ON appointments (tenant_id, customer_id, start_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE appointment_waitlist (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id         UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    customer_id         UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_id      UUID REFERENCES customer_sub_accounts(id) ON DELETE SET NULL,
    service_id          UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    preferred_staff_id  UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    preferred_date      DATE NOT NULL,
    notes               TEXT,
    status              VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                        CHECK (status IN ('WAITING', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
    converted_appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE queue_tokens (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id       UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    queue_config_id   UUID REFERENCES queue_configs(id) ON DELETE SET NULL,
    appointment_id    UUID REFERENCES appointments(id) ON DELETE SET NULL,
    customer_id       UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sub_account_id    UUID REFERENCES customer_sub_accounts(id) ON DELETE SET NULL,
    queue_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    lane_name         VARCHAR(40) NOT NULL DEFAULT 'CONSULTATION',
    token_prefix      VARCHAR(10) NOT NULL DEFAULT 'A',
    sequence_no       INTEGER NOT NULL CHECK (sequence_no > 0),
    display_code      VARCHAR(20) NOT NULL,
    counter_label     VARCHAR(40),
    called_by_staff_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    status            VARCHAR(25) NOT NULL DEFAULT 'WAITING'
                      CHECK (status IN ('WAITING', 'CALLED', 'IN_SERVICE', 'READY_FOR_PAYMENT', 'COMPLETED', 'SKIPPED', 'CANCELLED')),
    checked_in_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    called_at         TIMESTAMPTZ,
    completed_at      TIMESTAMPTZ,
    CONSTRAINT uq_queue_daily_seq UNIQUE (tenant_id, location_id, queue_date, token_prefix, sequence_no)
);

CREATE INDEX idx_queue_tokens_board ON queue_tokens (tenant_id, location_id, queue_date, status);

CREATE TABLE patient_clinical_notes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    sub_account_id  UUID NOT NULL REFERENCES customer_sub_accounts(id) ON DELETE RESTRICT,
    appointment_id  UUID REFERENCES appointments(id) ON DELETE SET NULL,
    staff_id        UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
    diagnosis_code  VARCHAR(40),
    diagnosis_label VARCHAR(255) NOT NULL,
    subjective_text TEXT,
    objective_text  TEXT,
    assessment_text TEXT,
    plan_text       TEXT,
    vitals_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_clinical_notes_patient ON patient_clinical_notes (tenant_id, sub_account_id, created_at DESC);

CREATE TABLE prescription_records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id         UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    rx_number           VARCHAR(50) NOT NULL,
    customer_id         UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    sub_account_id      UUID NOT NULL REFERENCES customer_sub_accounts(id) ON DELETE RESTRICT,
    appointment_id      UUID REFERENCES appointments(id) ON DELETE SET NULL,
    clinical_note_id    UUID REFERENCES patient_clinical_notes(id) ON DELETE SET NULL,
    prescriber_staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
    signed_by_staff_id  UUID REFERENCES staff_profiles(id) ON DELETE RESTRICT,
    signed_at           TIMESTAMPTZ,
    status              VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                        CHECK (status IN ('DRAFT', 'SIGNED', 'DISPENSED', 'CANCELLED')),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_prescription_number ON prescription_records (tenant_id, rx_number);

CREATE TABLE prescription_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    prescription_id   UUID NOT NULL REFERENCES prescription_records(id) ON DELETE CASCADE,
    product_id        UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    batch_id          UUID REFERENCES product_batches(id) ON DELETE SET NULL,
    quantity          NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
    dosage_instruction TEXT NOT NULL,
    is_psychotropic   BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE message_threads (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category        VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
                    CHECK (category IN ('CUSTOMER', 'PARTNER', 'SYSTEM')),
    customer_id     UUID REFERENCES customers(id) ON DELETE SET NULL,
    partner_id      UUID REFERENCES partners(id) ON DELETE SET NULL,
    subject         VARCHAR(255),
    is_starred      BOOLEAN NOT NULL DEFAULT FALSE,
    is_important    BOOLEAN NOT NULL DEFAULT FALSE,
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE message_templates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL,
    trigger_event   VARCHAR(50) NOT NULL,
    channel         VARCHAR(20) NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP')),
    subject_tpl     VARCHAR(255),
    body_tpl        TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE TABLE messaging_channel_configs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel         VARCHAR(20) NOT NULL CHECK (channel IN ('EMAIL', 'SMS', 'WHATSAPP')),
    provider_name   VARCHAR(60) NOT NULL,
    config_encrypted TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_msg_channel UNIQUE (tenant_id, channel)
);

CREATE TABLE messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    thread_id       UUID NOT NULL REFERENCES message_threads(id) ON DELETE CASCADE,
    folder          VARCHAR(20) NOT NULL DEFAULT 'INBOX'
                    CHECK (folder IN ('INBOX', 'SENT', 'DRAFTS')),
    direction       VARCHAR(15) NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
    channel         VARCHAR(20) NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP')),
    sender_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    recipient_addr  VARCHAR(255),
    body_text       TEXT NOT NULL,
    delivery_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED'
                    CHECK (delivery_status IN ('DRAFT', 'QUEUED', 'SENT', 'DELIVERED', 'FAILED')),
    retry_count     INTEGER NOT NULL DEFAULT 0,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_messages_thread ON messages (tenant_id, thread_id, created_at ASC);

-- =============================================================================
-- 10. BOUNDED CONTEXT: FIN (Finance, Billing, Expenses, Tax & Commission)
-- =============================================================================

CREATE TABLE tax_mappings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID REFERENCES locations(id) ON DELETE CASCADE,
    target_kind     VARCHAR(30) NOT NULL
                    CHECK (target_kind IN ('ALL_SERVICES', 'ALL_PRODUCTS', 'SERVICE_CATEGORY', 'PRODUCT_CATEGORY', 'SERVICE', 'PRODUCT')),
    target_id       UUID,
    tax_rate_id     UUID NOT NULL REFERENCES tax_rates(id) ON DELETE RESTRICT,
    priority        INTEGER NOT NULL DEFAULT 100,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE quotations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quotation_no    VARCHAR(50) NOT NULL,
    issue_date      DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until     DATE,
    subtotal        NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    discount_total  NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    tax_total       NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    total_amount    NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    status          VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED')),
    notes           TEXT,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_quotation_no ON quotations (tenant_id, quotation_no);

CREATE TABLE quotation_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    quotation_id    UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    item_kind       VARCHAR(25) NOT NULL CHECK (item_kind IN ('SERVICE', 'PRODUCT', 'BUNDLE', 'PROMO_PACKAGE', 'TREATMENT_PLAN')),
    item_ref_id     UUID NOT NULL,
    description     VARCHAR(255) NOT NULL,
    quantity        NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
    tax_rate_percent NUMERIC(6,3) NOT NULL DEFAULT 0.000,
    line_total      NUMERIC(18,2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE sales_invoices (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    sub_account_id  UUID REFERENCES customer_sub_accounts(id) ON DELETE SET NULL,
    appointment_id  UUID REFERENCES appointments(id) ON DELETE SET NULL,
    quotation_id    UUID REFERENCES quotations(id) ON DELETE SET NULL,
    invoice_no      VARCHAR(50) NOT NULL,
    issue_date      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_date        DATE,
    subtotal        NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    discount_total  NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    tax_total       NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    total_amount    NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    paid_amount     NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    credit_applied  NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    balance_due     NUMERIC(18,2) GENERATED ALWAYS AS (GREATEST(total_amount - paid_amount - credit_applied, 0)) STORED,
    payment_status  VARCHAR(20) NOT NULL DEFAULT 'UNPAID'
                    CHECK (payment_status IN ('DRAFT', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERPAID', 'VOID')),
    order_discount_id UUID REFERENCES discounts(id) ON DELETE SET NULL,
    notes           TEXT,
    cashier_staff_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_sales_invoice_no ON sales_invoices (tenant_id, invoice_no) WHERE deleted_at IS NULL;
CREATE INDEX idx_sales_invoices_date_loc ON sales_invoices (tenant_id, location_id, issue_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_sales_invoices_customer ON sales_invoices (tenant_id, customer_id, payment_status) WHERE deleted_at IS NULL;

CREATE TABLE sales_invoice_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    invoice_id        UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    item_kind         VARCHAR(25) NOT NULL CHECK (item_kind IN ('SERVICE', 'PRODUCT', 'BUNDLE', 'PROMO_PACKAGE', 'TREATMENT_PLAN', 'SUBSCRIPTION')),
    item_ref_id       UUID NOT NULL,
    description       VARCHAR(255) NOT NULL,
    staff_id          UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    batch_id          UUID REFERENCES product_batches(id) ON DELETE SET NULL,
    discount_id       UUID REFERENCES discounts(id) ON DELETE SET NULL,
    quantity          NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
    unit_price        NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    discount_amount   NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
    tax_rate_percent  NUMERIC(6,3) NOT NULL DEFAULT 0.000,
    tax_amount        NUMERIC(18,2) NOT NULL DEFAULT 0.00,
    line_total        NUMERIC(18,2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE payments (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id           UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    invoice_id            UUID REFERENCES sales_invoices(id) ON DELETE RESTRICT,
    customer_id           UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    payment_no            VARCHAR(50) NOT NULL,
    payment_method        VARCHAR(30) NOT NULL
                          CHECK (payment_method IN ('CASH', 'CARD', 'BANK_TRANSFER', 'QRIS', 'EWALLET', 'DEPOSIT_CREDIT')),
    amount                NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    is_deposit_topup      BOOLEAN NOT NULL DEFAULT FALSE,
    reference_no          VARCHAR(100),
    collected_by_staff_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    paid_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status                VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'VOIDED')),
    notes                 TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_payment_no ON payments (tenant_id, payment_no);

CREATE TABLE credit_notes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    invoice_id      UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE RESTRICT,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    credit_note_no  VARCHAR(50) NOT NULL,
    issue_date      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason          TEXT NOT NULL,
    total_amount    NUMERIC(18,2) NOT NULL CHECK (total_amount > 0),
    disposition     VARCHAR(25) NOT NULL DEFAULT 'APPLY_TO_INVOICE'
                    CHECK (disposition IN ('APPLY_TO_INVOICE', 'CUSTOMER_CREDIT', 'REFUND')),
    status          VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT', 'APPROVED', 'VOID')),
    approved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_credit_note_no ON credit_notes (tenant_id, credit_note_no);

CREATE TABLE credit_note_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    credit_note_id  UUID NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
    invoice_item_id UUID REFERENCES sales_invoice_items(id) ON DELETE SET NULL,
    description     VARCHAR(255) NOT NULL,
    quantity        NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
    amount          NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
    restock_product BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE refunds (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    credit_note_id  UUID REFERENCES credit_notes(id) ON DELETE SET NULL,
    payment_id      UUID REFERENCES payments(id) ON DELETE SET NULL,
    refund_no       VARCHAR(50) NOT NULL,
    refund_type     VARCHAR(25) NOT NULL CHECK (refund_type IN ('INVOICE_REFUND', 'DEPOSIT_RETURN')),
    refund_method   VARCHAR(30) NOT NULL CHECK (refund_method IN ('CASH', 'BANK_TRANSFER', 'CARD', 'EWALLET')),
    amount          NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    refunded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    notes           TEXT
);

CREATE UNIQUE INDEX uq_refund_no ON refunds (tenant_id, refund_no);

CREATE TABLE clinic_expenses (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id         UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    expense_no          VARCHAR(50) NOT NULL,
    category_static_id  UUID REFERENCES static_data_items(id) ON DELETE SET NULL,
    supplier_id         UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    submitter_staff_id  UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    reporting_date      DATE NOT NULL,
    receipt_date        DATE,
    payment_due_date    DATE,
    amount              NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
    tax_amount          NUMERIC(18,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
    status              VARCHAR(25) NOT NULL DEFAULT 'CURRENT'
                        CHECK (status IN ('CURRENT', 'PENDING_APPROVAL', 'PENDING_PAYMENT', 'COMPLETED', 'RECURRING')),
    recurrence_rule     VARCHAR(120),
    next_run_date       DATE,
    description         TEXT NOT NULL,
    receipt_url         TEXT,
    approved_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    paid_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_expense_no ON clinic_expenses (tenant_id, expense_no) WHERE deleted_at IS NULL;
CREATE INDEX idx_expenses_status_dates ON clinic_expenses (tenant_id, status, reporting_date DESC) WHERE deleted_at IS NULL;

CREATE TABLE commission_rules (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    commission_type VARCHAR(20) NOT NULL CHECK (commission_type IN ('STAFF', 'REFERRAL')),
    staff_id        UUID REFERENCES staff_profiles(id) ON DELETE CASCADE,
    service_id      UUID REFERENCES services(id) ON DELETE CASCADE,
    product_id      UUID REFERENCES products(id) ON DELETE CASCADE,
    calc_mode       VARCHAR(20) NOT NULL CHECK (calc_mode IN ('PERCENTAGE', 'FIXED')),
    rate_value      NUMERIC(10,4) NOT NULL CHECK (rate_value >= 0),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE commission_ledger (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    commission_type VARCHAR(20) NOT NULL CHECK (commission_type IN ('STAFF', 'REFERRAL')),
    staff_id        UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
    referrer_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    invoice_id      UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    invoice_item_id UUID REFERENCES sales_invoice_items(id) ON DELETE CASCADE,
    amount          NUMERIC(18,2) NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'ACCRUED'
                    CHECK (status IN ('ACCRUED', 'APPROVED', 'PAID', 'REVERSED')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE accounting_companies (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    company_name    VARCHAR(150) NOT NULL,
    tax_id_npwp     VARCHAR(50),
    provider        VARCHAR(40) NOT NULL DEFAULT 'CSV_EXPORT',
    mapping_config  JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE accounting_exports (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    company_id      UUID NOT NULL REFERENCES accounting_companies(id) ON DELETE CASCADE,
    period_start    DATE NOT NULL,
    period_end      DATE NOT NULL,
    file_url        TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 11. BOUNDED CONTEXT: INT (Bulk Imports, Integrations, Notifications, Learning)
-- =============================================================================

CREATE TABLE bulk_import_jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    module_key      VARCHAR(30) NOT NULL CHECK (module_key IN ('SERVICE', 'PRODUCT', 'CUSTOMER')),
    source_filename VARCHAR(255) NOT NULL,
    file_format     VARCHAR(10) NOT NULL CHECK (file_format IN ('CSV', 'XLSX')),
    total_rows      INTEGER NOT NULL DEFAULT 0,
    imported_count  INTEGER NOT NULL DEFAULT 0,
    rejected_count  INTEGER NOT NULL DEFAULT 0,
    status          VARCHAR(30) NOT NULL DEFAULT 'VALIDATING'
                    CHECK (status IN ('VALIDATING', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED')),
    submitted_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ
);

CREATE TABLE bulk_import_errors (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    job_id          UUID NOT NULL REFERENCES bulk_import_jobs(id) ON DELETE CASCADE,
    row_number      INTEGER NOT NULL,
    error_message   TEXT NOT NULL,
    raw_row_json    JSONB
);

CREATE TABLE sweetpew_connections (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id      UUID REFERENCES locations(id) ON DELETE SET NULL,
    store_name       VARCHAR(150) NOT NULL,
    status           VARCHAR(25) NOT NULL DEFAULT 'DISCONNECTED'
                     CHECK (status IN ('CONNECTED', 'SYNCING', 'ERROR', 'DISCONNECTED')),
    progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    web_url          TEXT,
    sync_config      JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_synced_at   TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE satusehat_sync_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id     UUID REFERENCES locations(id) ON DELETE SET NULL,
    resource_type   VARCHAR(40) NOT NULL CHECK (resource_type IN ('PATIENT', 'PRACTITIONER', 'ENCOUNTER', 'CONDITION')),
    local_entity_id UUID NOT NULL,
    ihs_resource_id VARCHAR(100),
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SYNCED', 'FAILED')),
    error_detail    TEXT,
    synced_at       TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notifications (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           VARCHAR(180) NOT NULL,
    body            TEXT NOT NULL,
    link_path       VARCHAR(255),
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_unread ON notifications (tenant_id, recipient_user_id, is_read, created_at DESC);

CREATE TABLE system_announcements (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category        VARCHAR(30) NOT NULL CHECK (category IN ('NEW_FEATURE', 'IMPROVEMENT')),
    title           VARCHAR(200) NOT NULL,
    summary         TEXT NOT NULL,
    image_url       TEXT,
    article_url     TEXT,
    published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE quick_learning_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_name   VARCHAR(100) NOT NULL,
    title           VARCHAR(200) NOT NULL,
    summary         TEXT,
    media_type      VARCHAR(20) NOT NULL CHECK (media_type IN ('VIDEO', 'ARTICLE')),
    thumbnail_url   TEXT,
    content_url     TEXT NOT NULL,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

-- =============================================================================
-- ATTACH AUTOMATIC updated_at TRIGGERS TO MUTABLE TABLES
-- =============================================================================

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenants', 'users', 'security_groups', 'access_control_policies',
        'locations', 'facilities', 'closed_dates', 'static_data_items', 'queue_configs',
        'staff_profiles', 'staff_leave_balances', 'staff_leave_requests', 'staff_timesheets', 'staff_annual_reviews',
        'customer_groups', 'customers', 'customer_sub_accounts', 'customer_contacts',
        'customer_addresses', 'customer_reminders', 'customer_templates', 'customer_field_values',
        'self_registration_configs', 'customer_credit_balances', 'tax_rates',
        'service_categories', 'service_policies', 'services', 'service_templates', 'service_settings',
        'product_categories', 'suppliers', 'delivery_agents', 'products', 'product_location_stocks',
        'product_bundles', 'volume_pricing_rules', 'restock_orders', 'product_settings',
        'treatment_plans', 'service_subscriptions', 'customer_service_subscriptions',
        'package_policies', 'discounts', 'promo_packages', 'partners', 'news_articles', 'promotion_settings',
        'appointments', 'appointment_waitlist', 'patient_clinical_notes',
        'prescription_records', 'message_templates', 'messaging_channel_configs',
        'quotations', 'sales_invoices', 'credit_notes', 'clinic_expenses', 'sweetpew_connections'
    ]
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;
