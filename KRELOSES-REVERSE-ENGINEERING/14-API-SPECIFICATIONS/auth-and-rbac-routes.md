# Skema Autentikasi JWT & Middleware RBAC — Assya Clinic & Veterinary ERP

**Dokumen:** `14-API-SPECIFICATIONS/auth-and-rbac-routes.md`  
**Referensi Terkait:** `12-SYSTEM-SPECIFICATION/business-rules-spec.md` (`BR-IAM-*`), `13-DATABASE-ARCHITECTURE/schema.sql` (`users`, `security_groups`, `security_group_permissions`, `access_control_policies`)

---

## 1. Arsitektur Autentikasi JWT (Stateless Access + Rotated Refresh)

Sistem memisahkan kredensial login (`users`) dari profil kepegawaian (`staff_profiles`). Autentikasi menggunakan algoritma asimetris **EdDSA / RS256** (atau HS256 untuk dev lokal) agar API Gateway dan modul internal dapat memverifikasi token tanpa kueri database berulang.

### 1.1 Siklus Token

| Komponen | Masa Berlaku | Penyimpanan Klien | Mekanisme Keamanan |
|---|---|---|---|
| **Access Token (JWT)** | 15 menit (`900s`) | Memori SPA (tidak di `localStorage`) | Signed JWT dengan claim minimal (`sub`, `tid`, `sid`, `jti`, `ver`) |
| **Refresh Token** | 7 hari (atau sesuai `session_timeout_minutes`) | `HttpOnly; Secure; SameSite=Strict` Cookie | Disimpan sebagai SHA-256 hash di Redis/DB dengan **Refresh Token Rotation** & deteksi *reuse attack* |
| **QR Attendance Token** | 60–300 detik | Layar Kios Lokasi (`GET /timesheets/qr-token`) | Payload `locationId + timestamp + nonce` bertanda tangan HMAC-SHA256 |
| **Sweetpew Webhook** | Per request | Header `X-Sweetpew-Signature` | Verifikasi HMAC-SHA256 + timestamp tolerance $\le 5$ menit |

### 1.2 Struktur Payload JWT Access Token

```json
{
  "sub": "9e4a1f62-7b22-4a2b-8b10-001122334455",
  "tid": "11111111-2222-3333-4444-555555555555",
  "sid": "aa223344-5566-7788-99aa-bbccddeeff00",
  "owner": false,
  "perm_ver": 4,
  "iat": 1796640000,
  "exp": 1796640900
}
```

- `sub`: `users.id`
- `tid`: `tenants.id` (sumber kebenaran isolasi tenant — klien tidak boleh memalsukan `tenant_id` di body/query!)
- `sid`: `staff_profiles.id` (null hanya jika akun sistem khusus)
- `perm_ver`: versi cache izin di Redis; otomatis naik setiap kali `security_group_permissions` atau `access_control_policies` diubah sehingga perubahan izin langsung berlaku.

---

## 2. Pipeline Middleware Keamanan HTTP

Setiap request API (kecuali rute publik `/auth/login`, `/auth/refresh`, `/public/self-registration/*`, dan webhook bertanda tangan) wajib melewati urutan middleware berikut:

```text
[1. RateLimiter] -> [2. JWTVerifier] -> [3. TenantGuard] -> [4. RBACGuard] -> [5. ScopeFilter] -> [6. Handler] -> [7. AuditInterceptor]
```

1. **`JWTVerifier`:** Memvalidasi signature, `exp`, dan keberadaan `sub` & `tid`. Mengembalikan `401 Unauthorized` jika gagal.
2. **`TenantGuard`:** Menyuntikkan `req.context.tenantId = claims.tid` ke seluruh repository query. Memblokir akses jika `tenants.status != 'ACTIVE'`.
3. **`RBACGuard(moduleKey, resourceKey, action)`:** Memuat izin efektif gabungan dari `user_security_groups -> security_group_permissions` (di-cache di Redis per `userId:perm_ver`). Jika `is_tenant_owner = true`, seluruh izin `ALL` otomatis lolos. Jika tidak memenuhi izin, kembalikan `403 Forbidden`.
4. **`ScopeFilter`:** Menentukan cakupan baris data yang boleh dilihat/dimodifikasi:
   - `ALL`: seluruh data dalam `tenant_id`.
   - `LOCATION`: membatasi ke `location_id IN staff_locations(staff_id)`.
   - `OWN`: membatasi ke `staff_id = req.context.staffId` (atau `created_by = userId`).
   - **Aturan Khusus Fase 1 (`access_control_policies.restrict_to_own_bookings`):** Apabila bernilai `true` pada tenant dan pengguna bukan *Tenant Owner / Admin Override*, middleware otomatis memaksa filter `appointments.staff_id = req.context.staffId` pada seluruh endpoint `/appointments*`.
5. **`FieldMasker` (Proteksi HPP / Data Sensitif):** Pada endpoint produk, restock, dan laporan, apabila `product_settings.restrict_cost_to_security_groups = true` dan pengguna tidak memiliki `INVENTORY:cost_price:READ`, field `costPrice` / `unitCost` dihapus dari payload JSON respons.
6. **`AuditInterceptor`:** Untuk mutasi kritis (`POST/PUT/PATCH/DELETE` pada IAM, Settings, Merge, Credit Note, Prescription Sign, Cost Reveal, Sensitive Export), mencatat `before_state`, `after_state`, `actor_user_id`, dan `ip_address` ke `audit_logs`.

---

## 3. Matriks Rute & Izin RBAC Lengkap

Format izin: `<module_key>.<resource_key>:<ACTION>` dengan scope (`ALL | LOCATION | OWN`).

| Endpoint & Method | Modul | Izin Wajib | Scope / Kebijakan Tambahan |
|---|---|---|---|
| `POST /auth/login`, `POST /auth/refresh` | `IAM` | *Public* | Rate limit per IP + lockout 5x gagal |
| `GET /auth/me` | `IAM` | *Authenticated* | Mengembalikan profil & izin sendiri |
| `GET/POST /iam/security-groups` | `IAM` | `IAM.security_group:READ / CREATE` | Hanya `ALL`; mutasi dicatat ke `audit_logs` |
| `PUT /iam/access-control` | `IAM` | `IAM.access_control:CONFIGURE` | Hanya Tenant Owner / Security Admin; naikkan `perm_ver` |
| `GET/POST /staff` | `IAM` | `IAM.staff:READ / CREATE` | `LOCATION` atau `ALL`; field `payAmount` disensor tanpa `IAM.staff_comp:READ` |
| `POST /staff/leaves` | `IAM` | `IAM.leave:CREATE` | `OWN` (staf mengajukan cuti sendiri) |
| `POST /staff/leaves/{id}/decision` | `IAM` | `IAM.leave:APPROVE` | `LOCATION` atau `ALL`; dilarang menyetujui cuti diri sendiri |
| `GET /timesheets/qr-token` | `IAM` | `LOC.kiosk:READ` | Terikat ke `locationId` perangkat kios |
| `POST /timesheets/scan` | `IAM` | `IAM.timesheet:CREATE` | `OWN`; wajib terdaftar di `staff_locations` untuk lokasi QR |
| `GET /audit-logs` | `IAM` | `IAM.audit_log:READ` | Read-only permanen; tidak ada endpoint `DELETE/PATCH` |
| `GET/POST /locations`, `/facilities`, `/closed-dates` | `LOC` | `LOC.branch:READ / CREATE` | `ALL` untuk buat cabang; `LOCATION` untuk fasilitas/libur cabang |
| `GET/POST /queue/board`, `/queue/tokens*` | `LOC` | `LOC.queue:READ / UPDATE` | `LOCATION`; sinkronisasi WebSocket room `tenant:{tid}:loc:{lid}` |
| `GET/POST/PATCH /customers*` | `CRM` | `CRM.customer:READ / CREATE / UPDATE` | `ALL` atau `LOCATION` |
| `POST /customers/merge` | `CRM` | `CRM.customer_merge:APPROVE` | Wajib `ALL`; mencatat `customer_merge_logs` + `audit_logs` |
| `GET/POST /services*`, `/treatment-plans*` | `SVC` | `SVC.catalog:READ / CREATE` | `ALL` |
| `POST /clinical-notes` | `SVC` | `SVC.clinical_note:CREATE` | Hanya role klinis (Dokter/Paramedis); terkait ke `sub_account_id` |
| `GET/POST /products*`, `/product-bundles*` | `INV` | `INV.product:READ / CREATE` | `costPrice` di-mask tanpa `INV.cost_price:READ` |
| `POST /products/{id}/cost-reveal` | `INV` | `INV.cost_price:READ` | Wajib tulis ke `audit_logs` saat `require_click_to_view_cost = true` |
| `POST /restock-orders*` | `INV` | `INV.restock:CREATE / APPROVE` | `LOCATION` |
| `POST /prescriptions/{id}/sign-and-dispense` | `INV` | `INV.prescription:APPROVE` | Wajib `staff_profiles.registration_number` valid untuk obat psikotropika |
| `GET/POST /promotions/*` | `PRM` | `PRM.campaign:READ / CREATE` | `ALL` atau `LOCATION` |
| `GET/POST/PATCH /appointments*` | `CAL` | `CAL.appointment:READ / CREATE / UPDATE` | Jika `restrict_to_own_bookings = true`, paksa `OWN` |
| `GET/POST /messages/threads` | `CAL` | `CAL.message:READ / CREATE` | `LOCATION` atau `ALL` |
| `GET/POST /quotations*`, `/sales-invoices*`, `/payments` | `FIN` | `FIN.sale:READ / CREATE` | `LOCATION` atau `ALL`; wajib `Idempotency-Key` pada `POST` |
| `POST /credit-notes` | `FIN` | `FIN.credit_note:APPROVE` | Dicatat ke `audit_logs`; membatasi total <= nilai invoice |
| `GET/POST /expenses` | `FIN` | `FIN.expense:READ / CREATE` | Transisi ke `PENDING_PAYMENT`/`COMPLETED` butuh `FIN.expense:APPROVE` |
| `GET /dashboard/overview` | `INT` | `INT.dashboard:READ` | Metrik penjualan disembunyikan jika user tidak punya `FIN.sale:READ` |
| `GET /reports/catalog`, `POST /reports/{key}/export` | `INT` | `INT.report:READ / EXPORT` | Laporan `cost`, `prescription_book`, `psychotropic`, `daily_audit` cek izin modul terkait |
| `POST /bulk-imports` | `INT` | `INT.bulk_import:CREATE` | Dicek terhadap izin `CREATE` modul tujuan (`SERVICE`/`PRODUCT`/`CUSTOMER`) |
| `GET /integrations/sweetpew/connections` | `INT` | `INT.integration:READ` | `ALL` |

---

## 4. Template Role Default (Seed Security Groups)

Untuk mempermudah onboarding tenant baru, sistem menyediakan 5 grup keamanan bawaan (*system groups*) yang dapat dikloning atau disesuaikan:

1. **Owner / Super Admin:** Seluruh modul `ALL` termasuk `AccessControl`, `CostPrice`, `CreditNote`, `AuditLog`.
2. **Branch Manager:** Akses penuh pada `LOCATION` terkait untuk operasional, restock, persetujuan cuti, pengeluaran, dan laporan harian.
3. **Veterinarian / Practitioner:** Akses `CAL` (`OWN` atau `LOCATION`), `CRM` pasien, `SVC` catatan klinis SOAP & *Treatment Plan*, serta penandatanganan resep (`INV.prescription:APPROVE`).
4. **Front Desk / Cashier:** Akses `CAL` penuh, `LOC` antrean, `CRM` registrasi & merge dasar, serta `FIN` penawaran/invoice/pembayaran (tanpa `CreditNote` approval dan tanpa `cost_price`).
5. **Inventory & Pharmacy Staff:** Akses `INV` katalog, batch/FEFO, restock, penyiapan obat racik, dan buku resep (tanpa akses kompensasi HR atau pengaturan RBAC).
