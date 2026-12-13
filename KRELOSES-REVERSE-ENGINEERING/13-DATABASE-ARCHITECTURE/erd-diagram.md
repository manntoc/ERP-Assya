# Entity-Relationship Diagram (ERD) — Assya Clinic & Veterinary ERP

**Dokumen:** `13-DATABASE-ARCHITECTURE/erd-diagram.md`  
**Sumber Skema:** `13-DATABASE-ARCHITECTURE/schema.sql`  
**Konvensi:** Seluruh entitas bisnis menggunakan PK `UUID` dan kolom isolasi `tenant_id` (FK ke `tenants`). Untuk keterbacaan visual, ERD dibagi menjadi diagram tulang punggung lintas-konteks dan diagram rinci per klaster domain.

---

## 1. Cross-Context Backbone (Relasi Inti Antar-Domain)

```mermaid
erDiagram
    TENANTS ||--o{ LOCATIONS : "owns"
    TENANTS ||--o{ USERS : "authenticates"
    TENANTS ||--o{ CUSTOMERS : "manages"
    TENANTS ||--o{ SERVICES : "offers"
    TENANTS ||--o{ PRODUCTS : "stocks"

    USERS ||--o| STAFF_PROFILES : "links_to"
    LOCATIONS ||--o{ FACILITIES : "contains"
    LOCATIONS ||--o{ APPOINTMENTS : "hosts"
    LOCATIONS ||--o{ QUEUE_TOKENS : "issues"
    LOCATIONS ||--o{ SALES_INVOICES : "bills_at"

    CUSTOMERS ||--o{ CUSTOMER_SUB_ACCOUNTS : "has_patients"
    CUSTOMERS ||--o{ APPOINTMENTS : "books"
    CUSTOMERS ||--o{ SALES_INVOICES : "billed_to"
    CUSTOMER_SUB_ACCOUNTS ||--o{ APPOINTMENTS : "subject_of"
    SERVICES ||--o{ APPOINTMENTS : "scheduled_for"
    STAFF_PROFILES ||--o{ APPOINTMENTS : "assigned_to"
    APPOINTMENTS ||--o| QUEUE_TOKENS : "checked_in_as"
    APPOINTMENTS ||--o| SALES_INVOICES : "invoiced_as"
```

---

## 2. IAM & Location / Queue Contexts (`IAM` & `LOC`)

```mermaid
erDiagram
    TENANTS ||--o{ USERS : "has"
    TENANTS ||--o{ SECURITY_GROUPS : "defines"
    TENANTS ||--o| ACCESS_CONTROL_POLICIES : "enforces"
    TENANTS ||--o{ AUDIT_LOGS : "records"

    SECURITY_GROUPS ||--o{ SECURITY_GROUP_PERMISSIONS : "grants"
    USERS ||--o{ USER_SECURITY_GROUPS : "member_of"
    SECURITY_GROUPS ||--o{ USER_SECURITY_GROUPS : "assigned_to"

    STAFF_PROFILES ||--o{ STAFF_LOCATIONS : "assigned_to"
    LOCATIONS ||--o{ STAFF_LOCATIONS : "staffed_by"
    STAFF_PROFILES ||--o{ STAFF_LEAVE_BALANCES : "holds"
    STAFF_PROFILES ||--o{ STAFF_LEAVE_REQUESTS : "submits"
    STAFF_PROFILES ||--o{ STAFF_TIMESHEETS : "clocks"
    STAFF_PROFILES ||--o{ STAFF_ANNUAL_REVIEWS : "evaluated_in"
    LOCATIONS ||--o{ QR_ATTENDANCE_TOKENS : "generates"
    QR_ATTENDANCE_TOKENS ||--o{ STAFF_TIMESHEETS : "verifies"

    LOCATIONS ||--o{ FACILITIES : "has"
    LOCATIONS ||--o{ CLOSED_DATES : "closes_on"
    FACILITIES ||--o{ CLOSED_DATES : "unavailable_on"
    LOCATIONS ||--o| QUEUE_CONFIGS : "configures"
    QUEUE_CONFIGS ||--o{ QUEUE_TOKENS : "produces"
```

---

## 3. Client, Patient & Service / Clinical Contexts (`CRM` & `SVC`)

```mermaid
erDiagram
    CUSTOMER_GROUPS ||--o{ CUSTOMERS : "segments"
    CUSTOMERS ||--o{ CUSTOMER_SUB_ACCOUNTS : "owns"
    CUSTOMERS ||--o{ CUSTOMER_CONTACTS : "reachable_via"
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : "resides_at"
    CUSTOMERS ||--o{ CUSTOMER_REMINDERS : "receives"
    CUSTOMERS ||--o| CUSTOMER_CREDIT_BALANCES : "holds"
    CUSTOMERS ||--o{ CUSTOMER_CREDIT_LEDGER : "transacts"
    CUSTOMERS ||--o{ CUSTOMER_MERGE_LOGS : "merged_history"
    CUSTOMER_TEMPLATES ||--o{ CUSTOMER_FIELD_VALUES : "defines"
    CUSTOMERS ||--o{ CUSTOMER_FIELD_VALUES : "stores"
    SELF_REGISTRATION_CONFIGS ||--o{ SELF_REGISTRATION_SUBMISSIONS : "collects"

    SERVICE_CATEGORIES ||--o{ SERVICE_CATEGORIES : "parent_of"
    SERVICE_CATEGORIES ||--o{ SERVICES : "groups"
    SERVICE_POLICIES ||--o{ SERVICES : "governs"
    SERVICES ||--o{ SERVICE_LOCATIONS : "available_at"
    SERVICES ||--o{ STAFF_SERVICES : "performed_by"
    SERVICES ||--o{ SERVICE_TEMPLATES : "custom_fields"

    TREATMENT_PLANS ||--o{ TREATMENT_PLAN_ITEMS : "composes"
    SERVICES ||--o{ TREATMENT_PLAN_ITEMS : "included_in"
    PRODUCTS ||--o{ TREATMENT_PLAN_ITEMS : "included_in"
    SERVICES ||--o{ SERVICE_SUBSCRIPTIONS : "plan_for"
    SERVICE_SUBSCRIPTIONS ||--o{ CUSTOMER_SERVICE_SUBSCRIPTIONS : "subscribed_by"
    CUSTOMERS ||--o{ CUSTOMER_SERVICE_SUBSCRIPTIONS : "owns"

    CUSTOMER_SUB_ACCOUNTS ||--o{ PATIENT_CLINICAL_NOTES : "documented_in"
    PATIENT_CLINICAL_NOTES ||--o{ PRESCRIPTION_RECORDS : "prescribes"
    PRESCRIPTION_RECORDS ||--o{ PRESCRIPTION_ITEMS : "contains"
    PRODUCTS ||--o{ PRESCRIPTION_ITEMS : "dispenses"
```

---

## 4. Product, Inventory & Promotion Contexts (`INV` & `PRM`)

```mermaid
erDiagram
    PRODUCT_CATEGORIES ||--o{ PRODUCT_CATEGORIES : "parent_of"
    PRODUCT_CATEGORIES ||--o{ PRODUCTS : "classifies"
    SUPPLIERS ||--o{ PRODUCTS : "default_for"
    PRODUCTS ||--o{ PRODUCT_LOCATION_STOCKS : "stocked_at"
    LOCATIONS ||--o{ PRODUCT_LOCATION_STOCKS : "holds"
    PRODUCTS ||--o{ PRODUCT_BATCHES : "tracked_by"
    PRODUCT_BATCHES ||--o{ STOCK_LEDGER_ENTRIES : "audited_in"

    PRODUCT_BUNDLES ||--o{ PRODUCT_BUNDLE_ITEMS : "comprises"
    PRODUCTS ||--o{ PRODUCT_BUNDLE_ITEMS : "part_of"
    SERVICES ||--o{ PRODUCT_BUNDLE_ITEMS : "part_of"

    VOLUME_PRICING_RULES ||--o{ VOLUME_PRICING_TIERS : "defines"
    PRODUCTS ||--o{ VOLUME_PRICING_RULES : "priced_by"
    CUSTOMER_GROUPS ||--o{ VOLUME_PRICING_RULES : "targeted_by"

    SUPPLIERS ||--o{ RESTOCK_ORDERS : "supplies"
    RESTOCK_ORDERS ||--o{ RESTOCK_ORDER_ITEMS : "requests"
    PRODUCTS ||--o{ RESTOCK_ORDER_ITEMS : "replenishes"

    DISCOUNTS ||--o{ DISCOUNT_TARGETS : "applies_to"
    PACKAGE_POLICIES ||--o{ PROMO_PACKAGES : "governs"
    PROMO_PACKAGES ||--o{ PROMO_PACKAGE_ITEMS : "contains"
    PROMO_PACKAGES ||--o{ CUSTOMER_PACKAGES : "purchased_as"
    CUSTOMERS ||--o{ CUSTOMER_PACKAGES : "owns"
```

---

## 5. Calendar, Messaging & Finance Contexts (`CAL` & `FIN`)

```mermaid
erDiagram
    APPOINTMENTS ||--o{ APPOINTMENT_WAITLIST : "converts_from"
    MESSAGE_THREADS ||--o{ MESSAGES : "contains"
    CUSTOMERS ||--o{ MESSAGE_THREADS : "participates"
    PARTNERS ||--o{ MESSAGE_THREADS : "participates"

    QUOTATIONS ||--o{ QUOTATION_ITEMS : "details"
    QUOTATIONS ||--o| SALES_INVOICES : "converts_to"
    SALES_INVOICES ||--o{ SALES_INVOICE_ITEMS : "itemizes"
    SALES_INVOICES ||--o{ PAYMENTS : "settled_by"
    SALES_INVOICES ||--o{ CREDIT_NOTES : "adjusted_by"
    CREDIT_NOTES ||--o{ CREDIT_NOTE_ITEMS : "adjusts"
    CREDIT_NOTES ||--o{ REFUNDS : "disbursed_as"

    TAX_RATES ||--o{ TAX_MAPPINGS : "mapped_via"
    SUPPLIERS ||--o{ CLINIC_EXPENSES : "billed_by"
    SALES_INVOICES ||--o{ COMMISSION_LEDGER : "generates"
    STAFF_PROFILES ||--o{ COMMISSION_LEDGER : "earns"
    ACCOUNTING_COMPANIES ||--o{ ACCOUNTING_EXPORTS : "exports_to"
```

---

## 6. Integrations & Bulk Import (`INT`)

```mermaid
erDiagram
    BULK_IMPORT_JOBS ||--o{ BULK_IMPORT_ERRORS : "logs"
    LOCATIONS ||--o{ SWEETPEW_CONNECTIONS : "synced_with"
    LOCATIONS ||--o{ SATUSEHAT_SYNC_LOGS : "reports_from"
    USERS ||--o{ NOTIFICATIONS : "notified_via"
```
