'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  formatDate,
  paymentLabel,
  StatusBadge,
  isCashDue,
  markCashPaid,
  Toast,
} from '@/components/admin/ui';

interface RegistrationDetail {
  id: string;
  reference: string;
  totalPaise: number;
  status: string;
  startDate: string;
  endDate: string | null;
  preferredSlot: string | null;
  notes: string | null;
  createdAt: string;
  photoUrl?: string | null;
  client?: { id: string; fullName: string; phone: string; email: string; gender?: string; memberCode: string | null; fitnessGoal?: string };
  package?: { id: string; name: string; durationDays: number };
  payment?: { method: string; status: string; paidAt: string | null };
}

function Field({ label, value, mono }: { label: string; value?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#64748B]">{label}</dt>
      <dd className={`mt-0.5 text-sm text-[#0F172A] break-words ${mono ? 'font-mono tracking-wide' : ''}`}>{value || '—'}</dd>
    </div>
  );
}

export default function RegistrationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [reg, setReg] = useState<RegistrationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [busy, setBusy] = useState<'' | 'paid' | 'cancel' | 'receipt' | 'delete'>('');
  const [role, setRole] = useState('');
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/v1/admin/registrations/${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then((res) => {
        if (res.status === 401) {
          window.location.replace(`/admin/login?next=/admin/registrations/${id}`);
          return null;
        }
        if (res.status === 404) {
          setNotFound(true);
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (data?.registration) {
          setReg(data.registration);
          setNotes(data.registration.notes || '');
        }
      })
      .catch(() => setToast({ msg: 'Could not load this member. Check the connection.', tone: 'error' }))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    load();
    fetch('/api/v1/admin/auth/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRole(d?.admin?.role || ''))
      .catch(() => null);
  }, [load]);

  const saveNotes = async () => {
    setSavingNotes(true);
    try {
      const res = await fetch(`/api/v1/admin/registrations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes }),
      });
      const d = await res.json().catch(() => ({}));
      setToast(res.ok ? { msg: 'Notes saved.', tone: 'ok' } : { msg: d.error?.message || 'Could not save notes.', tone: 'error' });
    } catch {
      setToast({ msg: 'Network error. Notes not saved.', tone: 'error' });
    } finally {
      setSavingNotes(false);
    }
  };

  const markPaid = async () => {
    if (!reg) return;
    setBusy('paid');
    const err = await markCashPaid(reg.reference, reg.client?.fullName, formatINR(reg.totalPaise));
    setBusy('');
    if (err === 'cancelled') return;
    if (err) setToast({ msg: err, tone: 'error' });
    else {
      setToast({ msg: 'Marked as paid. Membership is active and the receipt was emailed.', tone: 'ok' });
      load();
    }
  };

  const cancelMembership = async () => {
    if (!reg) return;
    const reason = window.prompt(`Cancel ${reg.client?.fullName || 'this'} membership?\n\nType the reason (required):`);
    if (!reason?.trim()) return;
    setBusy('cancel');
    try {
      const res = await fetch(`/api/v1/admin/registrations/${encodeURIComponent(reg.reference)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast({ msg: 'Membership cancelled.', tone: 'ok' });
        load();
      } else setToast({ msg: d.error?.message || 'Could not cancel.', tone: 'error' });
    } catch {
      setToast({ msg: 'Network error. Nothing was changed.', tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  const resendReceipt = async () => {
    if (!reg) return;
    setBusy('receipt');
    try {
      const res = await fetch(`/api/v1/registrations/${encodeURIComponent(reg.reference)}/send-receipt`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      setToast(
        res.ok
          ? { msg: `Receipt emailed to ${d.emailedTo || reg.client?.email}.`, tone: 'ok' }
          : { msg: d.error?.message || 'Could not send the receipt.', tone: 'error' }
      );
    } catch {
      setToast({ msg: 'Network error. Receipt not sent.', tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  const deleteRecord = async () => {
    if (!reg) return;
    const memberName = reg.client?.fullName || 'this member';
    const confirmInput = window.prompt(
      `Permanently delete the entire record for ${memberName} (${reg.reference})?\n\nThis will permanently erase this registration, payments, and client profile from the database.\n\nType DELETE to confirm:`
    );
    if (!confirmInput) return;
    if (confirmInput.trim() !== 'DELETE') {
      window.alert('Deletion cancelled: you must type DELETE exactly to confirm.');
      return;
    }

    setBusy('delete');
    try {
      const res = await fetch(`/api/v1/admin/registrations/${encodeURIComponent(reg.reference)}`, {
        method: 'DELETE',
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast({ msg: 'Member record permanently deleted.', tone: 'ok' });
        setTimeout(() => {
          window.location.replace('/admin/registrations');
        }, 1200);
      } else {
        setToast({ msg: d.error?.message || 'Could not delete record.', tone: 'error' });
        setBusy('');
      }
    } catch {
      setToast({ msg: 'Network error. Could not delete record.', tone: 'error' });
      setBusy('');
    }
  };

  const getExpiryDetails = (endDateStr: string | null | undefined) => {
    if (!endDateStr) return null;
    const end = new Date(endDateStr);
    if (Number.isNaN(end.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endDay = new Date(end);
    endDay.setHours(0, 0, 0, 0);
    const diffDays = Math.round((endDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return {
      dateFormatted: formatDate(endDateStr),
      diffDays,
      isEnded: diffDays < 0,
      isEndingSoon: diffDays >= 0 && diffDays <= 7,
    };
  };

  if (loading) return <p className="py-16 text-center text-sm text-[#64748B]">Loading member…</p>;
  if (notFound || !reg) {
    return (
      <div className="py-16 text-center space-y-3">
        <p className="text-sm text-[#0F172A]">This registration could not be found.</p>
        <Link href="/admin/registrations" className="text-sm text-[#1E3A8A] underline">Back to members</Link>
      </div>
    );
  }

  const due = isCashDue(reg.status);
  const cancelled = reg.status === 'CANCELLED';

  return (
    <div className="space-y-5 max-w-4xl">
      <Link href="/admin/registrations" className="text-sm text-[#64748B] hover:text-[#1E3A8A]">← Members</Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          {reg.photoUrl ? (
            <button
              type="button"
              onClick={() => setPhotoOpen(true)}
              className="shrink-0 rounded-2xl overflow-hidden ring-1 ring-[#E3E8F2] hover:ring-[#1E3A8A] transition"
              aria-label="View photo larger"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reg.photoUrl} alt={`Photo of ${reg.client?.fullName || 'member'}`} className="w-20 h-24 object-cover" />
            </button>
          ) : (
            <div className="shrink-0 w-20 h-24 rounded-2xl bg-[#F4F6FB] ring-1 ring-[#E3E8F2] flex flex-col items-center justify-center text-[#94A3B8]">
              <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a7 7 0 0114 0v1" /></svg>
              <span className="text-[10px] mt-1">No photo</span>
            </div>
          )}
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">{reg.client?.fullName || 'Member'}</h1>
            <StatusBadge status={reg.status} />
          </div>
          <p className="text-sm text-[#64748B] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{reg.client?.memberCode || 'No member ID yet'}</span>
            <span>·</span>
            <span>Registered {formatDate(reg.createdAt)}</span>
            {reg.endDate && (
              <>
                <span>·</span>
                <span className="font-semibold text-[#0F172A]">Plan ends: {formatDate(reg.endDate)}</span>
                {(() => {
                  const exp = getExpiryDetails(reg.endDate);
                  if (!exp) return null;
                  if (exp.isEnded) {
                    return (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 ring-1 ring-red-300">
                        ● Plan Ended ({Math.abs(exp.diffDays)}d ago)
                      </span>
                    );
                  }
                  if (exp.isEndingSoon) {
                    return (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 ring-1 ring-amber-300">
                        ● Ends in {exp.diffDays} {exp.diffDays === 1 ? 'day' : 'days'}
                      </span>
                    );
                  }
                  return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                      Active ({exp.diffDays}d left)
                    </span>
                  );
                })()}
              </>
            )}
          </p>
        </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {due && (
            <button
              type="button"
              onClick={markPaid}
              disabled={!!busy}
              className="h-10 px-4 rounded-xl text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#172F73] disabled:opacity-60 transition"
            >
              {busy === 'paid' ? 'Saving…' : `Mark paid · ${formatINR(reg.totalPaise)}`}
            </button>
          )}
          {!cancelled && reg.client?.email && (
            <button
              type="button"
              onClick={resendReceipt}
              disabled={!!busy}
              className="h-10 px-4 rounded-xl text-sm font-medium text-[#1E3A8A] bg-white ring-1 ring-[#C7D4F5] hover:ring-[#1E3A8A] disabled:opacity-60 transition"
            >
              {busy === 'receipt' ? 'Sending…' : 'Email receipt'}
            </button>
          )}
          <Link
            href={`/admin/registrations/${reg.reference}/edit`}
            className="h-10 px-4 inline-flex items-center rounded-xl text-sm font-medium text-[#334155] bg-white ring-1 ring-[#E2E8F0] hover:ring-[#94A3B8] transition"
          >
            Edit details
          </Link>
          {(role === 'SUPER_ADMIN' || cancelled) && (
            <button
              type="button"
              onClick={deleteRecord}
              disabled={!!busy}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-xl text-sm font-medium text-red-700 bg-white ring-1 ring-red-300 hover:bg-red-50 hover:ring-red-400 disabled:opacity-60 transition"
              title="Permanently delete member record from database"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              {busy === 'delete' ? 'Deleting…' : 'Delete record'}
            </button>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white ring-1 ring-[#E3E8F2] p-5">
          <h2 className="text-sm font-semibold text-[#0F172A] mb-4">Member</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Field label="Phone" value={reg.client?.phone ? `+91 ${reg.client.phone}` : undefined} />
            <Field label="Email" value={reg.client?.email} />
            <Field label="Member ID" value={reg.client?.memberCode} mono />
            <Field label="Gender" value={reg.client?.gender} />
          </dl>
        </section>

        <section className="rounded-2xl bg-white ring-1 ring-[#E3E8F2] p-5">
          <h2 className="text-sm font-semibold text-[#0F172A] mb-4">Membership</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Field label="Plan" value={reg.package?.name} />
            <Field label="Amount" value={formatINR(reg.totalPaise)} />
            <Field label="Starts" value={formatDate(reg.startDate)} />
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[#1E3A8A]">Plan Ends Date</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0F172A] flex items-center gap-1.5 flex-wrap">
                <span>{formatDate(reg.endDate)}</span>
                {(() => {
                  const exp = getExpiryDetails(reg.endDate);
                  if (!exp) return null;
                  if (exp.isEnded) {
                    return <span className="text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-md ring-1 ring-red-200">Ended</span>;
                  }
                  if (exp.isEndingSoon) {
                    return <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md ring-1 ring-amber-200">Ends in {exp.diffDays}d</span>;
                  }
                  return <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md ring-1 ring-emerald-200">{exp.diffDays}d left</span>;
                })()}
              </dd>
            </div>
            <Field
              label="Payment"
              value={`${paymentLabel(reg.payment?.method)}${reg.payment?.paidAt ? ` · paid ${formatDate(reg.payment.paidAt)}` : ''}`}
            />
          </dl>
          <p className="mt-4 text-xs text-[#94A3B8] font-mono">{reg.reference}</p>
        </section>
      </div>

      <section className="rounded-2xl bg-white ring-1 ring-[#E3E8F2] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0F172A]">Desk notes</h2>
          <span className="text-xs text-[#94A3B8]">Only staff can see these</span>
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="e.g. Locker 14 assigned, trainer session booked for Monday"
          className="w-full rounded-xl bg-white ring-1 ring-[#E3E8F2] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30"
        />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={saveNotes}
            disabled={savingNotes || notes === (reg.notes || '')}
            className="h-9 px-4 rounded-lg text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#172F73] disabled:opacity-40 transition"
          >
            {savingNotes ? 'Saving…' : 'Save notes'}
          </button>
        </div>
      </section>

      {role === 'SUPER_ADMIN' && (
        <section className="rounded-2xl bg-white ring-1 ring-red-200 p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-red-100 pb-3">
            <span className="text-red-700 font-bold text-sm tracking-wide uppercase">Danger Zone</span>
            <span className="text-xs text-[#64748B]">Super Admin only</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-red-900">
                {cancelled ? 'Permanently Delete Member Record' : 'Delete Member Record'}
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Permanently deletes this registration, associated payments, and client profile from the database. Irreversible action.
              </p>
            </div>
            <button
              type="button"
              onClick={deleteRecord}
              disabled={!!busy}
              className="h-9 px-4 shrink-0 rounded-lg text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 transition"
            >
              {busy === 'delete' ? 'Deleting…' : 'Permanently delete record'}
            </button>
          </div>

          {!cancelled && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-red-50">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Cancel Membership</h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Marks the membership cancelled and sets payment status to refunded while preserving record history.
                </p>
              </div>
              <button
                type="button"
                onClick={cancelMembership}
                disabled={!!busy}
                className="h-9 px-4 shrink-0 rounded-lg text-sm font-medium text-red-700 bg-white ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-60 transition"
              >
                {busy === 'cancel' ? 'Cancelling…' : 'Cancel membership'}
              </button>
            </div>
          )}
        </section>
      )}

      {photoOpen && reg.photoUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Member photo"
          onClick={() => setPhotoOpen(false)}
          onKeyDown={(e) => e.key === 'Escape' && setPhotoOpen(false)}
          tabIndex={-1}
          className="fixed inset-0 z-[70] bg-[#0F172A]/80 backdrop-blur-sm flex items-center justify-center p-6"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={reg.photoUrl} alt={`Photo of ${reg.client?.fullName || 'member'}`} className="max-h-[85vh] max-w-full rounded-2xl shadow-2xl" />
          <button type="button" onClick={() => setPhotoOpen(false)} className="absolute top-4 right-4 h-10 px-4 rounded-xl bg-white text-sm text-[#0F172A]">
            Close
          </button>
        </div>
      )}

      {toast && <Toast message={toast.msg} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
