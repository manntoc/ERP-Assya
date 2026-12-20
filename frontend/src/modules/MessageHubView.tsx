import React, { useEffect, useState } from 'react';
import { FileCode2, Inbox, Mail, Plus, Send, Settings2, Star, Tag, Trash2 } from 'lucide-react';
import type { CustomerItem } from '../types/erp';
import { api } from '../services/api';
import { StatusPill } from '../components/StatusPill';
import { useRealtimePoll } from '../utils/realtimeSync';

interface MessageHubViewProps {
  customers: CustomerItem[];
  liveConnected: boolean;
}

interface ThreadRow {
  id: string;
  category: string;
  subject: string;
  participantName: string;
  isStarred: boolean;
  isImportant: boolean;
  lastMessageAt: string;
  messages: Array<{ id: string; direction?: string; channel: string; body_text: string; delivery_status: string; error_message?: string | null; created_at: string }>;
}

interface MessageTemplateRow {
  id: string;
  name: string;
  trigger_event: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS' | 'WHATSAPP';
  subject_tpl: string | null;
  body_tpl: string;
  is_active: boolean | number;
}

interface ChannelConfigRow {
  id: string;
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP';
  providerName: string;
  isActive: boolean;
  hasWebhookSecret?: boolean;
  webhookPath?: string | null;
  updatedAt: string | null;
}

type HubTab = 'inbox' | 'templates' | 'channels';

const FOLDERS = [
  { key: 'INBOX', label: 'Inbox' },
  { key: 'STARRED', label: 'Starred' },
  { key: 'IMPORTANT', label: 'Important' },
  { key: 'CUSTOMER', label: 'Customer' },
  { key: 'PARTNER', label: 'Partner' },
  { key: 'SENT', label: 'Sent' },
  { key: 'DRAFTS', label: 'Drafts' },
  { key: 'ALL', label: 'All Messages' },
];

export const MessageHubView: React.FC<MessageHubViewProps> = ({ customers, liveConnected }) => {
  const [hubTab, setHubTab] = useState<HubTab>('inbox');
  const [folder, setFolder] = useState('ALL');
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? '');
  const [channel, setChannel] = useState<'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP'>('WHATSAPP');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');

  const [templates, setTemplates] = useState<MessageTemplateRow[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplTrigger, setTplTrigger] = useState('APPOINTMENT_REMINDER');
  const [tplChannel, setTplChannel] = useState<'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP'>('WHATSAPP');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  const [channels, setChannels] = useState<ChannelConfigRow[]>([]);
  const [chType, setChType] = useState<'EMAIL' | 'SMS' | 'WHATSAPP'>('WHATSAPP');
  const [chProvider, setChProvider] = useState('Fonnte / Wablas Gateway');
  const [chApiKey, setChApiKey] = useState('');
  const [chWebhookSecret, setChWebhookSecret] = useState('');
  const [chActive, setChActive] = useState(true);
  const [replyTextByThread, setReplyTextByThread] = useState<Record<string, string>>({});
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [runningReminders, setRunningReminders] = useState(false);

  const loadThreads = async (f: string) => {
    if (!liveConnected) return;
    const data = await api.get<ThreadRow[]>(`/messages/threads?folder=${f}`);
    setThreads(data);
  };

  const loadTemplatesAndChannels = async () => {
    if (!liveConnected) return;
    const [tpls, chs] = await Promise.all([
      api.get<MessageTemplateRow[]>('/message-templates'),
      api.get<ChannelConfigRow[]>('/messaging-channels'),
    ]);
    setTemplates(tpls);
    setChannels(chs);
  };

  useEffect(() => {
    void loadThreads(folder);
    void loadTemplatesAndChannels();
  }, [folder, liveConnected]);

  useRealtimePoll(() => loadThreads(folder), 10000, liveConnected && hubTab === 'inbox');

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/messages/threads', {
        category: 'CUSTOMER',
        customerId: customerId || customers[0]?.id,
        channel,
        subject,
        bodyText,
      });
      await loadThreads(folder);
    } else {
      setThreads((prev) => [
        { id: `th-${Date.now()}`, category: 'CUSTOMER', subject: subject || 'Pesan Baru', participantName: customers[0]?.fullName ?? 'Klien', isStarred: false, isImportant: false, lastMessageAt: new Date().toISOString(), messages: [{ id: 'm1', channel, body_text: bodyText, delivery_status: 'SENT', created_at: new Date().toISOString() }] },
        ...prev,
      ]);
    }
    setSubject('');
    setBodyText('');
    setComposeOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pusat Pesan (Message Hub)</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Komunikasi pelanggan multi-channel (WhatsApp, Email, SMS, In-App), templat otomatis, &amp; konfigurasi gateway.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
            {([
              ['inbox', 'Kotak Pesan', <Inbox className="h-3.5 w-3.5" />],
              ['templates', 'Templat Pesan', <FileCode2 className="h-3.5 w-3.5" />],
              ['channels', 'Konfigurasi Channel', <Settings2 className="h-3.5 w-3.5" />],
            ] as Array<[HubTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
              <button key={k} type="button" onClick={() => setHubTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={hubTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
                {icon} {lbl}
              </button>
            ))}
          </div>
          {hubTab === 'inbox' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningReminders || !liveConnected}
                onClick={async () => {
                  if (!liveConnected) return;
                  setRunningReminders(true);
                  setReminderNotice(null);
                  try {
                    const res = await api.post<{ processed: number; sent: number; failed: number }>('/reminders/run-due');
                    setReminderNotice(`Pengingat otomatis dijalankan: ${res.processed} diproses (${res.sent} terkirim, ${res.failed} gagal).`);
                    await loadThreads(folder);
                  } finally {
                    setRunningReminders(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> {runningReminders ? 'Memproses...' : 'Kirim Pengingat Jatuh Tempo'}
              </button>
              <button type="button" onClick={() => setComposeOpen((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                <Send className="h-3.5 w-3.5" /> New Message
              </button>
            </div>
          )}
        </div>
      </div>

      {reminderNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {reminderNotice}
        </div>
      )}

      {hubTab === 'inbox' && (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-1 rounded-2xl border bg-white p-3 lg:col-span-3" style={{ borderColor: 'var(--border-default)' }}>
          {FOLDERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFolder(f.key)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
              style={folder === f.key ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)' } : { color: 'var(--text-secondary)' }}
            >
              <Inbox className="h-3.5 w-3.5" /> {f.label}
            </button>
          ))}
        </div>

        <div className="space-y-4 lg:col-span-9">
          {composeOpen && (
            <form onSubmit={handleSend} className="space-y-3 rounded-2xl border bg-white p-5" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Kirim Pesan Baru</h2>
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <select value={customerId || customers[0]?.id} onChange={(e) => setCustomerId(e.target.value)} className="rounded-xl border px-3 py-2">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
                <select value={channel} onChange={(e) => setChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP')} className="rounded-xl border px-3 py-2"><option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="SMS">SMS</option><option value="IN_APP">In-App</option></select>
              </div>
              <input placeholder="Subjek Pesan" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <textarea required rows={3} placeholder="Isi pesan..." value={bodyText} onChange={(e) => setBodyText(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Kirim Pesan</button>
            </form>
          )}

          <div className="space-y-3">
            {threads.map((th) => (
              <div key={th.id} className="rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-teal-600" />
                    <span className="font-bold text-sm">{th.subject}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">{th.participantName}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={async () => { if (liveConnected) { await api.patch(`/messages/threads/${th.id}/flags`, { isStarred: !th.isStarred }); await loadThreads(folder); } }} className={th.isStarred ? 'text-amber-500' : 'text-slate-300'}><Star className="h-4 w-4" /></button>
                    <button type="button" onClick={async () => { if (liveConnected) { await api.patch(`/messages/threads/${th.id}/flags`, { isImportant: !th.isImportant }); await loadThreads(folder); } }} className={th.isImportant ? 'text-rose-500' : 'text-slate-300'}><Tag className="h-4 w-4" /></button>
                  </div>
                </div>
                {th.messages.map((m) => (
                  <div key={m.id} className={`mt-2 rounded-xl p-3 text-xs ${m.direction === 'INBOUND' ? 'border border-emerald-200 bg-emerald-50/70 text-emerald-950' : 'bg-slate-50 text-slate-700'}`}>
                    <span className={`mr-2 font-bold ${m.delivery_status === 'FAILED' ? 'text-rose-700' : m.direction === 'INBOUND' ? 'text-emerald-800' : 'text-teal-700'}`}>
                      [{m.direction === 'INBOUND' ? `MASUK • ${m.channel}` : `${m.channel} • ${m.delivery_status}`}]
                    </span>
                    {m.body_text}
                    {m.error_message && <div className="mt-1 text-[11px] font-medium text-rose-600">Catatan Gateway: {m.error_message}</div>}
                  </div>
                ))}
                {liveConnected && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const txt = (replyTextByThread[th.id] || '').trim();
                      if (!txt) return;
                      const lastCh = (th.messages[th.messages.length - 1]?.channel as 'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP') || 'WHATSAPP';
                      await api.post(`/messages/threads/${th.id}/reply`, { channel: lastCh, bodyText: txt });
                      setReplyTextByThread((prev) => ({ ...prev, [th.id]: '' }));
                      await loadThreads(folder);
                    }}
                    className="mt-3 flex items-center gap-2"
                  >
                    <input
                      value={replyTextByThread[th.id] || ''}
                      onChange={(e) => setReplyTextByThread((prev) => ({ ...prev, [th.id]: e.target.value }))}
                      placeholder="Balas langsung di percakapan ini (WhatsApp / Email)..."
                      className="flex-1 rounded-xl border px-3 py-1.5 text-xs"
                    />
                    <button type="submit" className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800">
                      Balas
                    </button>
                  </form>
                )}
              </div>
            ))}
            {threads.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-xs text-slate-400">Tidak ada pesan pada folder {folder}.</div>}
          </div>
        </div>
      </div>
      )}

      {hubTab === 'templates' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            {templates.map((t) => (
              <div key={t.id} className="rounded-2xl border bg-white p-4 space-y-1.5" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm">{t.name}</span>
                    <span className="rounded bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-800">{t.channel}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{t.trigger_event}</span>
                  </div>
                  <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/message-templates/${t.id}`); await loadTemplatesAndChannels(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
                {t.subject_tpl && <div className="text-xs font-semibold text-slate-700">Subjek: {t.subject_tpl}</div>}
                <div className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-600">{t.body_tpl}</div>
              </div>
            ))}
            {templates.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-xs text-slate-400">Belum ada templat pesan tersimpan.</div>}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (liveConnected) {
                await api.post('/message-templates', { name: tplName, triggerEvent: tplTrigger, channel: tplChannel, subjectTpl: tplSubject || null, bodyTpl: tplBody });
                await loadTemplatesAndChannels();
              } else {
                setTemplates((prev) => [{ id: `tpl-${Date.now()}`, name: tplName, trigger_event: tplTrigger, channel: tplChannel, subject_tpl: tplSubject || null, body_tpl: tplBody, is_active: true }, ...prev]);
              }
              setTplName('');
              setTplSubject('');
              setTplBody('');
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm flex items-center gap-1.5"><Plus className="h-4 w-4 text-teal-700" /> Buat Templat Pesan Baru</h2>
            <input required placeholder="Nama Templat (mis. Pengingat H-1)" value={tplName} onChange={(e) => setTplName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <select value={tplTrigger} onChange={(e) => setTplTrigger(e.target.value)} className="rounded-xl border px-3 py-2">
                <option value="APPOINTMENT_REMINDER">Pengingat Booking</option>
                <option value="INVOICE_RECEIPT">Kwitansi POS</option>
                <option value="VACCINE_DUE">Jadwal Vaksinasi</option>
                <option value="CUSTOM">Manual / Kustom</option>
              </select>
              <select value={tplChannel} onChange={(e) => setTplChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP')} className="rounded-xl border px-3 py-2">
                <option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="SMS">SMS</option><option value="IN_APP">In-App</option>
              </select>
            </div>
            <input placeholder="Subjek (untuk Email)" value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <textarea required rows={3} placeholder="Isi pesan templat, gunakan {{customer_name}}, {{patient_name}}, {{appointment_time}}..." value={tplBody} onChange={(e) => setTplBody(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-xs" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Templat</button>
          </form>
        </div>
      )}

      {hubTab === 'channels' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Channel</th><th className="px-4 py-3">Provider Gateway</th><th className="px-4 py-3">Status</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {channels.map((ch) => (
                  <tr key={ch.id}>
                    <td className="px-4 py-3 font-bold">{ch.channel}</td>
                    <td className="px-4 py-3 text-xs">{ch.providerName}</td>
                    <td className="px-4 py-3"><StatusPill status={ch.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
                  </tr>
                ))}
                {channels.length === 0 && <tr><td colSpan={3} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada channel terkonfigurasi.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (liveConnected) {
                await api.put('/messaging-channels', { channel: chType, providerName: chProvider, apiKeyOrConfig: chApiKey, webhookSecret: chWebhookSecret || null, isActive: chActive });
                await loadTemplatesAndChannels();
                setChApiKey('');
                setChWebhookSecret('');
              }
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Konfigurasi Gateway &amp; Webhook 2-Arah (Terenkripsi)</h2>
            <select value={chType} onChange={(e) => setChType(e.target.value as 'EMAIL' | 'SMS' | 'WHATSAPP')} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="WHATSAPP">WHATSAPP (2-Arah Outbound + Inbound Webhook)</option><option value="EMAIL">EMAIL (SMTP/SES)</option><option value="SMS">SMS Gateway</option>
            </select>
            <input required placeholder="Nama Provider (mis. Meta Cloud API / Mailgun / Fonnte)" value={chProvider} onChange={(e) => setChProvider(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <textarea required rows={3} placeholder='JSON Gateway atau API Key, mis: {"webhookUrl":"https://api.fonnte.com/send","apiKey":"..."} atau SMTP {"host":"...","port":587,"username":"...","password":"..."}' value={chApiKey} onChange={(e) => setChApiKey(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-xs font-mono" />
            {chType === 'WHATSAPP' && (
              <div className="space-y-1.5 rounded-xl bg-emerald-50/70 p-3 text-xs">
                <input
                  type="password"
                  placeholder="Webhook Secret Inbound (opsional, header X-Webhook-Secret)"
                  value={chWebhookSecret}
                  onChange={(e) => setChWebhookSecret(e.target.value)}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5"
                />
                <div className="text-[11px] text-emerald-900">
                  URL Webhook Inbound Gateway WA: <code className="rounded bg-white px-1.5 py-0.5 font-mono">/api/v1/public/webhooks/whatsapp/assya-clinic</code>
                  <div className="mt-0.5 text-emerald-700">Mendukung balasan klien otomatis ke <strong>Inbox</strong> + konfirmasi booking via balasan <strong>&quot;YA&quot;</strong> / <strong>&quot;BATAL&quot;</strong>.</div>
                </div>
              </div>
            )}
            <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={chActive} onChange={(e) => setChActive(e.target.checked)} /> Aktifkan Pengiriman Channel</label>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Konfigurasi Channel</button>
          </form>
        </div>
      )}
    </div>
  );
};
