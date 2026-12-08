import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Pencil,
  Plus,
  QrCode,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AttendeeRecord, EventRecord, FIELD_LIMITS, SelfCheckinRecord } from '../types';
import {
  exportAttendeesCsv,
  formatCheckInTime,
  formatMethodLabel,
  normalizeAttendeeName,
} from '../lib/rosterParser';

interface RosterViewProps {
  event: EventRecord;
  attendees: AttendeeRecord[];
  selfCheckins: SelfCheckinRecord[];
  loading: boolean;
  onOpenBulkAdd: () => void;
  onQuickAdd: (item: { name: string; email: string; organization: string }) => Promise<void>;
  onMarkPresent: (
    attendeeId: string,
    substitute?: { name: string; email?: string }
  ) => Promise<void>;
  onAssignSubstitute: (
    attendeeId: string,
    substituteName: string,
    substituteEmail?: string
  ) => Promise<void>;
  onUndoCheckIn: (attendeeId: string) => Promise<void>;
  onUpdateAttendee: (
    attendeeId: string,
    details: { name: string; email: string; organization: string }
  ) => Promise<void>;
  onDeleteAttendee: (attendeeId: string) => Promise<void>;
  onViewPass: (attendee: AttendeeRecord) => void;
  onOpenEntranceQr: () => void;
  onAcceptWalkIn: (checkin: SelfCheckinRecord) => Promise<void>;
  onAcceptAllWalkIns: (checkins: SelfCheckinRecord[]) => Promise<void>;
  onMatchWalkInToAttendee: (
    checkin: SelfCheckinRecord,
    targetAttendeeId: string
  ) => Promise<void>;
  onDismissWalkIn: (submissionId: string) => Promise<void>;
}

export const RosterView: React.FC<RosterViewProps> = ({
  event,
  attendees,
  selfCheckins,
  loading,
  onOpenBulkAdd,
  onQuickAdd,
  onMarkPresent,
  onAssignSubstitute,
  onUndoCheckIn,
  onUpdateAttendee,
  onDeleteAttendee,
  onViewPass,
  onOpenEntranceQr,
  onAcceptWalkIn,
  onAcceptAllWalkIns,
  onMatchWalkInToAttendee,
  onDismissWalkIn,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'present' | 'pending'>('all');

  // Quick 1-line add state
  const [quickName, setQuickName] = useState('');
  const [quickEmail, setQuickEmail] = useState('');
  const [quickOrg, setQuickOrg] = useState('');
  const [addingQuick, setAddingQuick] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOrg, setEditOrg] = useState('');

  // Inline substitute state
  const [subRowId, setSubRowId] = useState<string | null>(null);
  const [subName, setSubName] = useState('');
  const [subEmail, setSubEmail] = useState('');

  // Walk-in manual assignment dropdown state
  const [walkInAssignTargets, setWalkInAssignTargets] = useState<Record<string, string>>({});

  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyWalkInId, setBusyWalkInId] = useState<string | null>(null);
  const [busyBulkWalkIn, setBusyBulkWalkIn] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isClosed = event.status === 'closed';

  const stats = useMemo(() => {
    const total = attendees.length;
    const present = attendees.filter((a) => a.status === 'present').length;
    const pending = total - present;
    const qrCount = attendees.filter(
      (a) => a.status === 'present' && (a.checkedInMethod === 'qr-kiosk' || a.checkedInMethod === 'qr-self')
    ).length;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, pending, qrCount, rate };
  }, [attendees]);

  const pendingAttendees = useMemo(
    () =>
      attendees
        .filter((a) => a.status === 'pending')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [attendees]
  );

  // Self-check-ins that haven't matched any attendee on the roster
  const unmatchedSelfCheckins = useMemo(() => {
    const attendeeEmails = new Set(
      attendees.map((a) => a.email.trim().toLowerCase()).filter(Boolean)
    );
    const attendeeNames = new Set(
      attendees.map((a) => normalizeAttendeeName(a.name))
    );
    const subNames = new Set(
      attendees
        .map((a) => (a.substituteName ? normalizeAttendeeName(a.substituteName) : ''))
        .filter(Boolean)
    );

    return selfCheckins.filter((sc) => {
      if (sc.replacingName) {
        const repNorm = normalizeAttendeeName(sc.replacingName);
        if (attendeeNames.has(repNorm)) return false;
      }
      const emailMatch = sc.email && attendeeEmails.has(sc.email.trim().toLowerCase());
      const nameNorm = normalizeAttendeeName(sc.attendeeName);
      const nameMatch = attendeeNames.has(nameNorm) || subNames.has(nameNorm);
      return !emailMatch && !nameMatch;
    });
  }, [attendees, selfCheckins]);

  const filteredAttendees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendees
      .filter((a) => {
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.organization.toLowerCase().includes(q) ||
          (a.substituteName ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [attendees, search, statusFilter]);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || isClosed) return;
    setAddingQuick(true);
    try {
      await onQuickAdd({
        name: quickName.trim(),
        email: quickEmail.trim().toLowerCase(),
        organization: quickOrg.trim(),
      });
      setQuickName('');
      setQuickEmail('');
      setQuickOrg('');
    } finally {
      setAddingQuick(false);
    }
  };

  const startEdit = (a: AttendeeRecord) => {
    setSubRowId(null);
    setEditingId(a.id);
    setEditName(a.name);
    setEditEmail(a.email);
    setEditOrg(a.organization);
  };

  const saveEdit = async (attendeeId: string) => {
    if (!editName.trim()) return;
    setBusyId(attendeeId);
    setActionError(null);
    try {
      await onUpdateAttendee(attendeeId, {
        name: editName.trim(),
        email: editEmail.trim().toLowerCase(),
        organization: editOrg.trim(),
      });
      setEditingId(null);
    } catch {
      setActionError('Unable to save attendee changes. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const startSubstitute = (a: AttendeeRecord) => {
    setEditingId(null);
    setSubRowId(a.id);
    setSubName(a.substituteName ?? '');
    setSubEmail(a.substituteEmail ?? '');
    setActionError(null);
  };

  const saveSubstitute = async (a: AttendeeRecord) => {
    if (!subName.trim()) return;
    setBusyId(a.id);
    setActionError(null);
    try {
      if (a.status === 'pending') {
        await onMarkPresent(a.id, {
          name: subName.trim(),
          email: subEmail.trim().toLowerCase(),
        });
      } else {
        await onAssignSubstitute(a.id, subName.trim(), subEmail.trim().toLowerCase());
      }
      setSubRowId(null);
      setSubName('');
      setSubEmail('');
    } catch {
      setActionError('Unable to record substitute. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (a: AttendeeRecord) => {
    if (isClosed) return;
    setBusyId(a.id);
    setActionError(null);
    try {
      if (a.status === 'present') {
        await onUndoCheckIn(a.id);
      } else {
        await onMarkPresent(a.id);
      }
    } catch {
      setActionError('Unable to update attendance status. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Registered</p>
          <p className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Present</p>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-display font-bold text-green-700">
              {stats.present}
            </span>
            <span className="text-xs text-slate-500">{stats.rate}%</span>
          </div>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Pending Arrival</p>
          <p className="mt-1 text-2xl font-display font-bold text-amber-700 tabular-nums">
            {stats.pending}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">QR Check-Ins</p>
          <p className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {stats.qrCount}
          </p>
        </div>
      </div>

      {/* Unmatched Walk-In / Substitute QR Check-Ins */}
      {unmatchedSelfCheckins.length > 0 && !isClosed && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-amber-950">
                QR check-ins awaiting roster match ({unmatchedSelfCheckins.length})
              </h3>
              <p className="text-xs text-amber-800">
                These guests scanned the Entrance QR code. Add them as a new attendee or assign them as a substitute for someone on your roster.
              </p>
            </div>
            {unmatchedSelfCheckins.length > 1 && (
              <button
                type="button"
                disabled={busyBulkWalkIn}
                onClick={async () => {
                  setBusyBulkWalkIn(true);
                  setActionError(null);
                  try {
                    await onAcceptAllWalkIns(unmatchedSelfCheckins);
                  } catch {
                    setActionError('Unable to add walk-in attendees. Please try again.');
                  } finally {
                    setBusyBulkWalkIn(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {busyBulkWalkIn ? 'Adding...' : `Add All (${unmatchedSelfCheckins.length})`}
              </button>
            )}
          </div>
          <div className="divide-y divide-amber-200/70 bg-white border border-amber-200 rounded-lg">
            {unmatchedSelfCheckins.map((sc) => {
              const targetId = walkInAssignTargets[sc.id] || '';
              const isWalkInBusy = busyWalkInId === sc.id || busyBulkWalkIn;
              return (
                <div
                  key={sc.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-900">{sc.attendeeName}</span>
                      {sc.email && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-mono text-slate-600">{sc.email}</span>
                        </>
                      )}
                    </div>
                    {sc.replacingName && (
                      <p className="text-xs text-amber-800 mt-0.5">
                        Listed as replacing &ldquo;{sc.replacingName}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pendingAttendees.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={targetId}
                          disabled={isWalkInBusy}
                          onChange={(e) =>
                            setWalkInAssignTargets((prev) => ({
                              ...prev,
                              [sc.id]: e.target.value,
                            }))
                          }
                          aria-label={`Assign ${sc.attendeeName} as substitute`}
                          className="px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-300 rounded-md disabled:opacity-50"
                        >
                          <option value="">Replace pending attendee...</option>
                          {pendingAttendees.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        {targetId && (
                          <button
                            type="button"
                            disabled={isWalkInBusy}
                            onClick={async () => {
                              setBusyWalkInId(sc.id);
                              setActionError(null);
                              try {
                                await onMatchWalkInToAttendee(sc, targetId);
                              } catch {
                                setActionError('Unable to assign substitute. Please try again.');
                              } finally {
                                setBusyWalkInId(null);
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-50 cursor-pointer"
                          >
                            Assign Substitute
                          </button>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isWalkInBusy}
                      onClick={async () => {
                        setBusyWalkInId(sc.id);
                        setActionError(null);
                        try {
                          await onAcceptWalkIn(sc);
                        } catch {
                          setActionError('Unable to add walk-in attendee. Please try again.');
                        } finally {
                          setBusyWalkInId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add & Mark Present
                    </button>
                    <button
                      type="button"
                      disabled={isWalkInBusy}
                      onClick={async () => {
                        setBusyWalkInId(sc.id);
                        setActionError(null);
                        try {
                          await onDismissWalkIn(sc.id);
                        } catch {
                          setActionError('Unable to dismiss check-in. Please try again.');
                        } finally {
                          setBusyWalkInId(null);
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                      title="Dismiss"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick 1-Line Add Bar */}
      {!isClosed && (
        <form
          onSubmit={handleQuickSubmit}
          className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row items-stretch md:items-center gap-2.5"
        >
          <input
            type="text"
            required
            maxLength={FIELD_LIMITS.NAME_MAX}
            value={quickName}
            onChange={(e) => setQuickName(e.target.value)}
            placeholder="Quick add attendee name..."
            className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
          <input
            type="email"
            maxLength={FIELD_LIMITS.EMAIL_MAX}
            value={quickEmail}
            onChange={(e) => setQuickEmail(e.target.value)}
            placeholder="Email (optional)"
            className="md:w-56 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
          <input
            type="text"
            maxLength={FIELD_LIMITS.ORG_MAX}
            value={quickOrg}
            onChange={(e) => setQuickOrg(e.target.value)}
            placeholder="Team / Org (optional)"
            className="md:w-44 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
          <button
            type="submit"
            disabled={addingQuick || !quickName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Person
          </button>
        </form>
      )}

      {/* Action Error Banner */}
      {actionError && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-700 hover:text-red-900 font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search, Filter & Roster Actions */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, substitute, or team..."
                className="w-full pl-9 pr-3 py-1.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'present', 'pending'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'all'
                    ? `All (${stats.total})`
                    : tab === 'present'
                    ? `Present (${stats.present})`
                    : `Pending (${stats.pending})`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenEntranceQr}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              Show Door QR
            </button>
            {!isClosed && (
              <button
                type="button"
                onClick={onOpenBulkAdd}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Bulk Paste / CSV
              </button>
            )}
            <button
              type="button"
              onClick={() => exportAttendeesCsv(event.title, attendees)}
              disabled={attendees.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="px-4 py-3 flex items-center justify-between gap-4 animate-pulse">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-4 w-24 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : attendees.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-base font-semibold text-slate-900">
                No attendees in this event roster yet
              </h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Paste a list of names from a spreadsheet or add attendees above to generate QR passes and start tracking presence.
              </p>
            </div>
            {!isClosed && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenBulkAdd}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Bulk Paste / CSV Roster
                </button>
              </div>
            )}
          </div>
        ) : filteredAttendees.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            No attendees match your current search or filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Attendee</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Check-In Time</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAttendees.map((a) => {
                  const isEditing = editingId === a.id;
                  const isSubstituting = subRowId === a.id;
                  const isBusy = busyId === a.id;

                  if (isEditing) {
                    return (
                      <tr key={a.id} className="bg-blue-50/40">
                        <td colSpan={3} className="py-2 px-4">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              maxLength={FIELD_LIMITS.NAME_MAX}
                              placeholder="Name"
                              className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                            />
                            <input
                              type="email"
                              value={editEmail}
                              onChange={(e) => setEditEmail(e.target.value)}
                              maxLength={FIELD_LIMITS.EMAIL_MAX}
                              placeholder="Email"
                              className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                            />
                            <input
                              type="text"
                              value={editOrg}
                              onChange={(e) => setEditOrg(e.target.value)}
                              maxLength={FIELD_LIMITS.ORG_MAX}
                              placeholder="Organization"
                              className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                            />
                          </div>
                        </td>
                        <td className="py-2 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveEdit(a.id)}
                              disabled={isBusy || !editName.trim()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  if (isSubstituting) {
                    return (
                      <tr key={a.id} className="bg-slate-50">
                        <td colSpan={3} className="py-2.5 px-4">
                          <div className="space-y-1.5">
                            <p className="text-xs font-medium text-slate-700">
                              Who is attending in place of <span className="font-semibold">{a.name}</span>?
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={subName}
                                onChange={(e) => setSubName(e.target.value)}
                                maxLength={FIELD_LIMITS.NAME_MAX}
                                placeholder="Substitute's full name"
                                className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                                autoFocus
                              />
                              <input
                                type="email"
                                value={subEmail}
                                onChange={(e) => setSubEmail(e.target.value)}
                                maxLength={FIELD_LIMITS.EMAIL_MAX}
                                placeholder="Substitute's email (optional)"
                                className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap align-bottom">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveSubstitute(a)}
                              disabled={isBusy || !subName.trim()}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Confirm Substitute
                            </button>
                            <button
                              type="button"
                              onClick={() => setSubRowId(null)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={a.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 px-4 min-w-[200px]">
                        <div className="font-medium text-slate-900">{a.name}</div>
                        {(a.email || a.organization) && (
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                            {a.organization && <span>{a.organization}</span>}
                            {a.organization && a.email && <span aria-hidden="true">·</span>}
                            {a.email && <span className="font-mono">{a.email}</span>}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {a.status === 'present' ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-700">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              {a.substituteName ? 'Present · Substituted' : 'Present'}
                            </span>
                            {a.substituteName && (
                              <div className="text-xs text-slate-600 mt-0.5">
                                Attended by {a.substituteName}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                            <Clock className="w-4 h-4 shrink-0" />
                            Pending
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 whitespace-nowrap text-xs text-slate-600 font-mono tabular-nums">
                        {a.status === 'present' ? (
                          <span>
                            {formatCheckInTime(a.checkedInAt)} · {formatMethodLabel(a.checkedInMethod)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!isClosed && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(a)}
                                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                                  a.status === 'present'
                                    ? 'text-slate-600 bg-slate-100 hover:bg-slate-200'
                                    : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                                }`}
                              >
                                {a.status === 'present' ? 'Undo' : 'Mark Present'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startSubstitute(a)}
                                title="Send someone in their place"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                Substitute
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onViewPass(a)}
                            title="View QR Pass"
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                            aria-label={`View QR pass for ${a.name}`}
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          {!isClosed && (
                            <>
                              <button
                                type="button"
                                onClick={() => startEdit(a)}
                                title="Edit Attendee"
                                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                                aria-label={`Edit ${a.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onDeleteAttendee(a.id)}
                                title="Remove Attendee"
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                                aria-label={`Remove ${a.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
