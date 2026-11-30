'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  formatDate,
  useAutoRefresh,
  PageHeader,
  Toast,
  MemberAvatar,
} from '@/components/admin/ui';

interface ExpiryItem {
  id: string;
  reference: string;
  totalPaise: number;
  status: string;
  startDate: string;
  endDate: string | null;
  createdAt: string;
  photoUrl?: string | null;
  diffDays: number;
  expiryStatus: 'ENDED' | 'TODAY' | 'ENDING_SOON' | 'ACTIVE';
  client?: {
    fullName: string;
    phone: string;
    email: string;
    memberCode: string | null;
  };
  package?: {
    name: string;
    durationDays: number;
  };
}

const EXPIRY_FILTERS = [
  { key: 'ENDED', label: 'Plans Ended' },
  { key: 'ONE_WEEK', label: 'Ending in 7 Days' },
];

function ExpiryBadge({ diffDays }: { diffDays: number }) {
  if (diffDays < 0) {
    const overdue = Math.abs(diffDays);
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 ring-1 ring-red-200">
        <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
        Plan Ended ({overdue} {overdue === 1 ? 'day' : 'days'} ago)
      </span>
    );
  }
  if (diffDays === 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 ring-1 ring-amber-300">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
        Ends Today
      </span>
    );
  }
  if (diffDays === 1) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 ring-1 ring-amber-300">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        Ends in 1 day
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 ring-1 ring-amber-300">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
      Ends in {diffDays} days
    </span>
  );
}

function ExpiriesInner() {
  const params = useSearchParams();
  const initialFilter = params.get('filter') || '';

  const [items, setItems] = useState<ExpiryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState(
    EXPIRY_FILTERS.some((f) => f.key === initialFilter) ? initialFilter : ''
  );
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState({ endedCount: 0, endingWeekCount: 0, totalCount: 0 });
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'error' } | null>(null);

  // Debounce search typing
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchExpiries = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const q = new URLSearchParams({
          page: String(page),
          pageSize: '15',
          ...(query && { q: query }),
          ...(activeFilter && { filter: activeFilter }),
        });
        const res = await fetch(`/api/v1/admin/expiries?${q}`, { cache: 'no-store' });
        if (res.status === 401) {
          window.location.replace('/admin/login?next=/admin/expiries');
          return;
        }
        const data = await res.json();
        if (data.items) {
          setItems(data.items);
          setTotalPages(data.totalPages || 1);
          setTotalCount(data.total || 0);
          if (data.summary) setSummary(data.summary);
        }
      } catch {
        if (!quiet) setToast({ msg: 'Could not load expiries. Check the connection.', tone: 'error' });
      } finally {
        setLoading(false);
      }
    },
    [page, query, activeFilter]
  );

  useEffect(() => {
    fetchExpiries();
  }, [fetchExpiries]);
  useAutoRefresh(() => fetchExpiries(true), 20000);

  const toggleFilter = (key: string) => {
    setActiveFilter((prev) => (prev === key ? '' : key));
    setPage(1);
  };

  const exportHref = `/api/v1/admin/expiries/export?${new URLSearchParams({
    ...(activeFilter && { filter: activeFilter }),
    ...(query && { q: query }),
  })}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Plan Expiries"
        subtitle={`${totalCount} ${totalCount === 1 ? 'member' : 'members'} · Track ended plans and upcoming 7-day expiries`}
        action={
          <div className="flex gap-2">
            <a
              href={exportHref}
              className="h-10 px-4 inline-flex items-center rounded-xl text-sm font-medium text-[#1E3A8A] bg-white ring-1 ring-[#C7D4F5] hover:ring-[#1E3A8A] transition"
            >
              Download CSV
            </a>
            <Link
              href="/admin/registrations/new"
              className="h-10 px-4 inline-flex items-center rounded-xl text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#172F73] transition"
            >
              + New walk-in
            </Link>
          </div>
        }
      />

      {/* Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl bg-white ring-1 ring-[#E3E8F2] p-1 w-fit flex-wrap">
          {EXPIRY_FILTERS.map((f) => {
            const isSelected = activeFilter === f.key;
            const badgeCount = f.key === 'ENDED' ? summary.endedCount : summary.endingWeekCount;

            return (
              <button
                key={f.key}
                type="button"
                onClick={() => toggleFilter(f.key)}
                className={`h-8 px-3.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
                  isSelected ? 'bg-[#1E3A8A] text-white shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <span>{f.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : f.key === 'ENDED'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, phone, email or member ID"
          className="h-10 w-full sm:w-80 rounded-xl bg-white ring-1 ring-[#E3E8F2] px-3.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30"
        />
      </div>

      {/* Clean Table Section: Only Member, Plan, Plan Ends */}
      <section className="rounded-2xl bg-white ring-1 ring-[#E3E8F2] overflow-hidden">
        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-[#64748B]">Loading expiries…</p>
        ) : items.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-[#64748B]">
            {query ? `No members match “${query}”.` : 'No members with plans ended or ending in 7 days.'}
          </p>
        ) : (
          <>
            <table className="hidden md:table w-full text-sm table-fixed">
              <thead>
                <tr className="text-left text-xs text-[#64748B] border-b border-[#EEF1F6]">
                  <th className="py-3 pl-5 pr-3 font-medium w-[45%]">Member</th>
                  <th className="py-3 px-3 font-medium w-[25%]">Plan</th>
                  <th className="py-3 pl-3 pr-5 font-medium w-[30%]">Plan Ends</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F6]">
                {items.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFE] transition-colors">
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <MemberAvatar url={r.photoUrl} name={r.client?.fullName} />
                        <div className="min-w-0">
                          <span className="block font-medium text-[#0F172A] truncate">
                            {r.client?.fullName || 'Member'}
                          </span>
                          <span className="block text-xs text-[#64748B] truncate">
                            {r.client?.memberCode || r.reference} · +91 {r.client?.phone}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#334155] truncate font-medium">
                      {r.package?.name || '—'}
                    </td>
                    <td className="py-3 pl-3 pr-5">
                      <div className="space-y-1">
                        <span className="block font-semibold text-[#0F172A]">
                          {formatDate(r.endDate)}
                        </span>
                        <ExpiryBadge diffDays={r.diffDays} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile View */}
            <ul className="md:hidden divide-y divide-[#EEF1F6]">
              {items.map((r) => (
                <li key={r.id} className="p-4 space-y-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberAvatar url={r.photoUrl} name={r.client?.fullName} size={40} />
                    <div className="min-w-0">
                      <span className="font-medium text-[#0F172A] block truncate">
                        {r.client?.fullName || 'Member'}
                      </span>
                      <span className="text-xs text-[#64748B] block truncate">
                        {r.client?.memberCode || r.reference} · +91 {r.client?.phone}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#F1F5F9]">
                    <div>
                      <span className="text-[#64748B] block">Plan</span>
                      <span className="font-medium text-[#0F172A]">{r.package?.name || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">Plan Ends</span>
                      <span className="font-semibold text-sm text-[#0F172A]">
                        {formatDate(r.endDate)}
                      </span>
                      <div className="mt-0.5">
                        <ExpiryBadge diffDays={r.diffDays} />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-[#EEF1F6] flex items-center justify-between text-xs text-[#64748B]">
                <span>
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-3 rounded-lg ring-1 ring-[#E2E8F0] disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-3 rounded-lg ring-1 ring-[#E2E8F0] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {toast && <Toast message={toast.msg} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function ExpiriesPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#64748B]">
          <span className="w-2 h-2 rounded-full bg-[#1E3A8A] inline-block animate-pulse mr-2" />
          Loading plan expiries…
        </div>
      }
    >
      <ExpiriesInner />
    </Suspense>
  );
}
