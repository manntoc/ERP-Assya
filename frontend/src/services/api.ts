import type {
  AppointmentItem,
  CustomerItem,
  DashboardOverviewData,
  LocationItem,
  ProductItem,
  QueueTokenItem,
  SalesInvoiceItem,
  ServiceItem,
  SessionContext,
  StaffItem,
} from '../types/erp';

const API_BASE = '/api/v1';

const TOKEN_KEY = 'assya_access_token';

class ApiClient {
  private accessToken: string | null = typeof window !== 'undefined' ? window.sessionStorage.getItem(TOKEN_KEY) : null;

  setToken(token: string | null) {
    this.accessToken = token;
    if (typeof window !== 'undefined') {
      if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
      else window.sessionStorage.removeItem(TOKEN_KEY);
    }
  }

  hasToken(): boolean {
    return Boolean(this.accessToken);
  }

  logout() {
    this.setToken(null);
  }

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path);
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined });
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined });
  }

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PATCH', body: body !== undefined ? JSON.stringify(body) : undefined });
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }

  async upload<T>(path: string, formData: FormData): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers,
      body: formData,
      credentials: 'include',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || `HTTP ${res.status}`);
    }
    return json.data as T;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || `HTTP ${res.status}`);
    }
    return json.data as T;
  }

  async login(tenantCode: string, identifier: string, password: string) {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ tenantCode, identifier, password }),
      credentials: 'include',
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error?.message || 'Login gagal');
    }
    this.setToken(json.data.accessToken);
    return json.data as { accessToken: string; expiresInSeconds: number };
  }

  getMe() {
    return this.request<SessionContext>('/auth/me');
  }

  // Locations CRUD
  getLocations() {
    return this.request<LocationItem[]>('/locations');
  }
  createLocation(payload: Partial<LocationItem>) {
    return this.request<{ id: string }>('/locations', { method: 'POST', body: JSON.stringify(payload) });
  }
  updateLocation(id: string, payload: Partial<LocationItem>) {
    return this.request<{ id: string }>(`/locations/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  deleteLocation(id: string) {
    return this.request<{ deleted: boolean }>(`/locations/${id}`, { method: 'DELETE' });
  }

  // Staff CRUD
  getStaff() {
    return this.request<StaffItem[]>('/staff');
  }
  createStaff(payload: Partial<StaffItem>) {
    return this.request<{ id: string }>('/staff', { method: 'POST', body: JSON.stringify(payload) });
  }
  updateStaff(id: string, payload: Partial<StaffItem>) {
    return this.request<{ id: string }>(`/staff/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  deleteStaff(id: string) {
    return this.request<{ deleted: boolean }>(`/staff/${id}`, { method: 'DELETE' });
  }

  // Dashboard & Queue
  getDashboardOverview(locationId?: string) {
    const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
    return this.request<DashboardOverviewData>(`/dashboard/overview${q}`);
  }
  getQueueBoard(locationId: string) {
    return this.request<QueueTokenItem[]>(`/queue/board?locationId=${encodeURIComponent(locationId)}`);
  }
  transitionQueueToken(tokenId: string, action: string, counterLabel?: string) {
    return this.request<QueueTokenItem>(`/queue/tokens/${tokenId}/transition`, {
      method: 'POST',
      body: JSON.stringify({ action, counterLabel }),
    });
  }

  // Appointments CRUD
  getAppointments(locationId?: string) {
    const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
    return this.request<AppointmentItem[]>(`/appointments${q}`);
  }
  createAppointment(payload: {
    locationId: string;
    facilityId?: string | null;
    customerId: string;
    subAccountId?: string | null;
    serviceId: string;
    staffId?: string | null;
    startAt: string;
    endAt: string;
    notes?: string;
  }) {
    return this.request<{ id: string; status: string }>('/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  updateAppointment(id: string, payload: { facilityId?: string | null; staffId?: string | null; startAt: string; endAt: string; notes?: string }) {
    return this.request<{ id: string }>(`/appointments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
  transitionAppointmentStatus(appointmentId: string, status: string) {
    return this.request<AppointmentItem>(`/appointments/${appointmentId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }
  deleteAppointment(id: string) {
    return this.request<{ deleted: boolean }>(`/appointments/${id}`, { method: 'DELETE' });
  }

  // Customers & Sub-Accounts CRUD
  getCustomers(search?: string) {
    const q = search ? `?q=${encodeURIComponent(search)}` : '';
    return this.request<CustomerItem[]>(`/customers${q}`);
  }
  createCustomer(payload: { customerType: 'INDIVIDUAL' | 'BUSINESS'; firstName: string; lastName: string; phone?: string; email?: string }) {
    return this.request<{ id: string; recordNumber: string }>('/customers', { method: 'POST', body: JSON.stringify(payload) });
  }
  updateCustomer(id: string, payload: { customerType: 'INDIVIDUAL' | 'BUSINESS'; firstName: string; lastName: string; phone?: string; email?: string; status?: 'ACTIVE' | 'INACTIVE' }) {
    return this.request<{ id: string }>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  deleteCustomer(id: string) {
    return this.request<{ deleted: boolean }>(`/customers/${id}`, { method: 'DELETE' });
  }
  createSubAccount(customerId: string, payload: { name: string; subjectKind: 'PET' | 'HUMAN_DEPENDENT' | 'OTHER'; species?: string; breed?: string; gender?: string }) {
    return this.request<{ id: string; subAccountCode: string }>(`/customers/${customerId}/sub-accounts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  deleteSubAccount(customerId: string, subAccountId: string) {
    return this.request<{ deleted: boolean }>(`/customers/${customerId}/sub-accounts/${subAccountId}`, {
      method: 'DELETE',
    });
  }

  // Services CRUD
  getServices() {
    return this.request<ServiceItem[]>('/services');
  }
  createService(payload: Partial<ServiceItem>) {
    return this.request<{ id: string }>('/services', { method: 'POST', body: JSON.stringify(payload) });
  }
  updateService(id: string, payload: Partial<ServiceItem>) {
    return this.request<{ id: string }>(`/services/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  deleteService(id: string) {
    return this.request<{ deleted: boolean }>(`/services/${id}`, { method: 'DELETE' });
  }

  // Products CRUD
  getProducts(locationId?: string) {
    const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
    return this.request<ProductItem[]>(`/products${q}`);
  }
  createProduct(payload: Record<string, unknown>) {
    return this.request<{ id: string }>('/products', { method: 'POST', body: JSON.stringify(payload) });
  }
  updateProduct(id: string, payload: Record<string, unknown>) {
    return this.request<{ id: string }>(`/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  deleteProduct(id: string) {
    return this.request<{ deleted: boolean }>(`/products/${id}`, { method: 'DELETE' });
  }
  revealProductCost(productId: string) {
    return this.request<{ productId: string; costPrice: number }>(`/products/${productId}/cost-reveal`, {
      method: 'POST',
    });
  }

  // Finance CRUD
  getSalesInvoices(locationId?: string) {
    const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
    return this.request<SalesInvoiceItem[]>(`/sales-invoices${q}`);
  }
  createSalesInvoice(payload: {
    locationId: string;
    customerId: string;
    subAccountId?: string | null;
    discountId?: string | null;
    taxRateId?: string | null;
    staffId?: string | null;
    notes?: string;
    items: Array<{ itemKind: 'SERVICE' | 'PRODUCT'; itemRefId: string; quantity: number }>;
  }) {
    return this.request<{ id: string; invoiceNo: string; totalAmount: number }>('/sales-invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  deleteSalesInvoice(id: string) {
    return this.request<{ deleted: boolean }>(`/sales-invoices/${id}`, { method: 'DELETE' });
  }
  recordPayment(invoiceId: string, paymentMethod: string, amount: number) {
    return this.request<SalesInvoiceItem>(`/sales-invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ paymentMethod, amount }),
    });
  }
}

export const api = new ApiClient();
