/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Calendar,
  Lock,
  LogOut,
  Menu,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { auth, db } from './firebase';
import { handleFirestoreError, OperationType } from './lib/firestoreError';
import {
  addAttendeesBatch,
  assignAttendeeSubstitute,
  createEventWithCard,
  deleteAttendee,
  deleteEventWithData,
  deleteSelfCheckin,
  markAttendeePresent,
  regenerateAttendeePassToken,
  seedSampleEvent,
  undoAttendeeCheckIn,
  updateAttendeeDetails,
  updateEventWithCard,
} from './lib/eventService';
import {
  findBestAttendeeMatch,
  generateSafeId,
} from './lib/rosterParser';
import { AttendeeRecord, EventRecord, SelfCheckinRecord } from './types';
import { AuthGate } from './components/AuthGate';
import { EventFormModal } from './components/EventFormModal';
import { BulkAddModal } from './components/BulkAddModal';
import { AttendeePassModal } from './components/AttendeePassModal';
import { RosterView } from './components/RosterView';
import { EntranceQrView } from './components/EntranceQrView';
import { KioskScannerView } from './components/KioskScannerView';
import { PrintPassesView } from './components/PrintPassesView';
import { AttendeeSelfCheckIn } from './components/AttendeeSelfCheckIn';

type WorkspaceTab = 'roster' | 'entrance-qr' | 'kiosk' | 'passes';

function getInitialCheckInParams(): { eventId: string; code: string } | null {
  const params = new URLSearchParams(window.location.search);
  const eventId = params.get('checkin')?.trim() || '';
  const code = params.get('code')?.trim() || '';
  if (eventId && code) {
    return { eventId, code };
  }
  return null;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [checkInRoute, setCheckInRoute] = useState<{ eventId: string; code: string } | null>(
    () => getInitialCheckInParams()
  );

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const [attendees, setAttendees] = useState<AttendeeRecord[]>([]);
  const [attendeesLoading, setAttendeesLoading] = useState(false);
  const [selfCheckins, setSelfCheckins] = useState<SelfCheckinRecord[]>([]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('roster');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Modals & Confirmation Dialogs
  const [eventModalMode, setEventModalMode] = useState<'create' | 'edit' | null>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [passModalAttendeeId, setPassModalAttendeeId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'close' | 'delete' | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);

  // Async error boundary trigger for Firestore listener/mutation errors
  const [asyncError, setAsyncError] = useState<Error | null>(null);
  if (asyncError) {
    throw asyncError;
  }

  const processedMatchIdsRef = useRef<Set<string>>(new Set());

  // 1. Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // 2. Subscribe to Organizer's Events
  useEffect(() => {
    if (!authReady || !user || checkInRoute) {
      if (authReady && !user) {
        setEvents([]);
        setEventsLoading(false);
      }
      return;
    }

    setEventsLoading(true);
    const path = 'events';
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as EventRecord))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis() ?? Date.now();
            const tb = b.createdAt?.toMillis() ?? Date.now();
            return tb - ta;
          });
        setEvents(list);
        setEventsLoading(false);
        setSelectedEventId((prev) => {
          if (prev && list.some((e) => e.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch (wrapped) {
          setAsyncError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return unsub;
  }, [authReady, user, checkInRoute]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  // 3. Subscribe to Attendees & Self-Check-Ins for Active Event
  useEffect(() => {
    if (!authReady || !user || !selectedEventId || checkInRoute) {
      setAttendees([]);
      setSelfCheckins([]);
      return;
    }

    setAttendeesLoading(true);
    processedMatchIdsRef.current.clear();

    const attendeesPath = `events/${selectedEventId}/attendees`;
    const attendeesQ = query(
      collection(db, attendeesPath),
      where('ownerId', '==', user.uid),
      limit(500)
    );

    const unsubAttendees = onSnapshot(
      attendeesQ,
      (snap) => {
        const rows = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as AttendeeRecord)
        );
        setAttendees(rows);
        setAttendeesLoading(false);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, attendeesPath);
        } catch (wrapped) {
          setAsyncError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    const selfPath = `events/${selectedEventId}/selfCheckins`;
    const selfQ = query(
      collection(db, selfPath),
      where('ownerId', '==', user.uid),
      limit(500)
    );

    const unsubSelf = onSnapshot(
      selfQ,
      (snap) => {
        const rows = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as SelfCheckinRecord)
        );
        setSelfCheckins(rows);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, selfPath);
        } catch (wrapped) {
          setAsyncError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return () => {
      unsubAttendees();
      unsubSelf();
    };
  }, [authReady, user, selectedEventId, checkInRoute]);

  // 4. Auto-sync incoming QR self-check-ins against pending roster attendees (tolerant matching + substitutes)
  useEffect(() => {
    if (!selectedEvent || selectedEvent.status === 'closed') return;
    if (selfCheckins.length === 0 || attendees.length === 0) return;

    const pendingAttendees = attendees.filter((a) => a.status === 'pending');
    if (pendingAttendees.length === 0) return;

    for (const sc of selfCheckins) {
      if (sc.replacingName) {
        const matchedOriginal = findBestAttendeeMatch(
          sc.replacingName,
          '',
          pendingAttendees
        );
        if (matchedOriginal && !processedMatchIdsRef.current.has(matchedOriginal.id)) {
          processedMatchIdsRef.current.add(matchedOriginal.id);
          void markAttendeePresent(selectedEvent.id, matchedOriginal.id, 'qr-self', {
            name: sc.attendeeName,
            email: sc.email,
          }).catch(() => {
            processedMatchIdsRef.current.delete(matchedOriginal.id);
          });
        }
        continue;
      }

      const matched = findBestAttendeeMatch(
        sc.attendeeName,
        sc.email,
        pendingAttendees
      );

      if (matched && !processedMatchIdsRef.current.has(matched.id)) {
        processedMatchIdsRef.current.add(matched.id);
        void (async () => {
          await markAttendeePresent(selectedEvent.id, matched.id, 'qr-self');
          if (!matched.email && sc.email) {
            await updateAttendeeDetails(selectedEvent.id, matched.id, {
              name: matched.name,
              email: sc.email,
              organization: matched.organization,
            });
          }
        })().catch(() => {
          processedMatchIdsRef.current.delete(matched.id);
        });
      }
    }
  }, [selectedEvent, attendees, selfCheckins]);

  // Mobile Entrance QR Check-In Route (Zero Login Required)
  if (checkInRoute) {
    return (
      <AttendeeSelfCheckIn
        eventId={checkInRoute.eventId}
        checkInCode={checkInRoute.code}
        onExitToOrganizer={
          user
            ? () => {
                const url = new URL(window.location.href);
                url.searchParams.delete('checkin');
                url.searchParams.delete('code');
                window.history.replaceState({}, '', url.pathname);
                setCheckInRoute(null);
              }
            : undefined
        }
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const presentCount = attendees.filter((a) => a.status === 'present').length;

  const handleConfirmEventAction = async () => {
    if (!selectedEvent || !confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction === 'close') {
        await updateEventWithCard(selectedEvent.id, { status: 'closed' });
      } else if (confirmAction === 'delete') {
        await deleteEventWithData(selectedEvent.id, user.uid);
        setSelectedEventId(null);
      }
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleLoadSampleEvent = async () => {
    if (!user.email) return;
    setSeedingSample(true);
    try {
      const id = await seedSampleEvent(user.uid, user.email);
      setSelectedEventId(id);
      setActiveTab('roster');
    } finally {
      setSeedingSample(false);
    }
  };

  const handleAcceptWalkIn = async (sc: SelfCheckinRecord) => {
    if (!selectedEvent) return;
    if (sc.replacingName) {
      await addAttendeesBatch(selectedEvent.id, user.uid, [
        { name: sc.replacingName, email: '', organization: 'Walk-In Substitute' },
      ]);
      return;
    }
    await addAttendeesBatch(selectedEvent.id, user.uid, [
      { name: sc.attendeeName, email: sc.email, organization: 'Walk-In QR' },
    ]);
  };

  const handleAcceptAllWalkIns = async (checkins: SelfCheckinRecord[]) => {
    if (!selectedEvent || checkins.length === 0) return;
    const items = checkins.map((sc) =>
      sc.replacingName
        ? { name: sc.replacingName, email: '', organization: 'Walk-In Substitute' }
        : { name: sc.attendeeName, email: sc.email, organization: 'Walk-In QR' }
    );
    await addAttendeesBatch(selectedEvent.id, user.uid, items);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (260px) */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-150 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              AttendFast
            </span>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 lg:hidden cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 pt-4 pb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Your Events</span>
            <button
              type="button"
              onClick={() => {
                setEventModalMode('create');
                setMobileSidebarOpen(false);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-1">
            {eventsLoading ? (
              <div className="space-y-2 px-2 pt-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : events.length === 0 ? (
              <p className="px-3 py-4 text-xs text-slate-500">
                No events created yet.
              </p>
            ) : (
              events.map((evt) => {
                const isSelected = evt.id === selectedEventId;
                return (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => {
                      setSelectedEventId(evt.id);
                      setMobileSidebarOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="text-sm font-medium truncate">{evt.title}</div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5 flex items-center gap-1.5">
                      <span className="truncate">{evt.date}</span>
                      {evt.status === 'closed' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 font-medium">Closed</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </nav>
        </div>

        {/* Account Footer */}
        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || 'Organizer'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: 3 zones */}
        <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Mobile menu + Context title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 lg:hidden cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-slate-900 truncate max-w-[220px] sm:max-w-xs">
              {selectedEvent ? selectedEvent.title : 'Events Workspace'}
            </span>
          </div>

          {/* Zone 2: Clean single-line view navigation links */}
          {selectedEvent && (
            <nav className="hidden md:flex items-center gap-6 h-full">
              {(
                [
                  { id: 'roster', label: 'Roster' },
                  { id: 'entrance-qr', label: 'Entrance QR' },
                  { id: 'kiosk', label: 'Kiosk Scanner' },
                  { id: 'passes', label: 'Print Passes' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-blue-700 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            {selectedEvent && selectedEvent.status !== 'closed' ? (
              <button
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Bulk Add Attendees
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEventModalMode('create')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Event
              </button>
            )}
          </div>
        </header>

        {/* Mobile View Tabs */}
        {selectedEvent && (
          <div className="no-print md:hidden bg-white border-b border-slate-200 px-4 flex items-center gap-4 overflow-x-auto">
            {(
              [
                { id: 'roster', label: 'Roster' },
                { id: 'entrance-qr', label: 'Entrance QR' },
                { id: 'kiosk', label: 'Kiosk Scanner' },
                { id: 'passes', label: 'Print Passes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-blue-700 text-slate-900'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {!selectedEvent ? (
            eventsLoading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
                Loading your events...
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-10 sm:p-14 text-center space-y-5 max-w-xl mx-auto mt-8">
                <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
                  <Calendar className="w-6 h-6" />
                </div>
                <div className="space-y-2">
                  <h1 className="font-display text-xl font-bold text-slate-900">
                    Create your first event roster
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Set up an event, paste your list of attendees, and generate instant QR check-in codes to eliminate manual sign-in sheets.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEventModalMode('create')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Create New Event
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleEvent}
                    disabled={seedingSample}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-slate-500" />
                    {seedingSample ? 'Creating Sample...' : 'Load Sample Event'}
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-6">
              {/* Event Header & Unboxed Metadata */}
              <div className="no-print flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <h1 className="font-display text-2xl font-bold text-slate-900 text-balance">
                    {selectedEvent.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{selectedEvent.date}</span>
                    {selectedEvent.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectedEvent.location}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        selectedEvent.status === 'closed'
                          ? 'text-slate-700 font-medium'
                          : 'text-green-700 font-medium'
                      }
                    >
                      {selectedEvent.status === 'closed' ? 'Closed (Read-only)' : 'Active'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {selectedEvent.status !== 'closed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEventModalMode('edit')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction('close')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Close Event
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmAction('delete')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-300 rounded-lg hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Active Workspace View */}
              {activeTab === 'roster' && (
                <RosterView
                  event={selectedEvent}
                  attendees={attendees}
                  selfCheckins={selfCheckins}
                  loading={attendeesLoading}
                  onOpenBulkAdd={() => setShowBulkModal(true)}
                  onQuickAdd={async (item) => {
                    await addAttendeesBatch(selectedEvent.id, user.uid, [item]);
                  }}
                  onMarkPresent={async (attendeeId, substitute) => {
                    await markAttendeePresent(selectedEvent.id, attendeeId, 'manual', substitute);
                  }}
                  onAssignSubstitute={async (attendeeId, substituteName, substituteEmail) => {
                    await assignAttendeeSubstitute(
                      selectedEvent.id,
                      attendeeId,
                      substituteName,
                      substituteEmail
                    );
                  }}
                  onUndoCheckIn={async (attendeeId) => {
                    await undoAttendeeCheckIn(selectedEvent.id, attendeeId);
                  }}
                  onUpdateAttendee={async (attendeeId, details) => {
                    await updateAttendeeDetails(selectedEvent.id, attendeeId, details);
                  }}
                  onDeleteAttendee={async (attendeeId) => {
                    await deleteAttendee(selectedEvent.id, attendeeId);
                  }}
                  onViewPass={(attendee) => setPassModalAttendeeId(attendee.id)}
                  onOpenEntranceQr={() => setActiveTab('entrance-qr')}
                  onAcceptWalkIn={handleAcceptWalkIn}
                  onAcceptAllWalkIns={handleAcceptAllWalkIns}
                  onMatchWalkInToAttendee={async (sc, targetAttendeeId) => {
                    const target = attendees.find((a) => a.id === targetAttendeeId);
                    if (target?.status === 'present') {
                      await assignAttendeeSubstitute(
                        selectedEvent.id,
                        targetAttendeeId,
                        sc.attendeeName,
                        sc.email
                      );
                    } else {
                      await markAttendeePresent(selectedEvent.id, targetAttendeeId, 'qr-self', {
                        name: sc.attendeeName,
                        email: sc.email,
                      });
                    }
                  }}
                  onDismissWalkIn={async (submissionId) => {
                    await deleteSelfCheckin(selectedEvent.id, submissionId);
                  }}
                />
              )}

              {activeTab === 'entrance-qr' && (
                <EntranceQrView
                  event={selectedEvent}
                  presentCount={presentCount}
                  totalCount={attendees.length}
                  onRegenerateCode={async () => {
                    await updateEventWithCard(selectedEvent.id, {
                      checkInCode: generateSafeId('', 10),
                    });
                  }}
                  onToggleSelfCheckIn={async (enabled) => {
                    await updateEventWithCard(selectedEvent.id, {
                      allowSelfCheckIn: enabled,
                    });
                  }}
                  onPreviewCheckIn={() => {
                    setCheckInRoute({
                      eventId: selectedEvent.id,
                      code: selectedEvent.checkInCode,
                    });
                  }}
                />
              )}

              {activeTab === 'kiosk' && (
                <KioskScannerView
                  event={selectedEvent}
                  attendees={attendees}
                  onCheckInAttendee={async (attendeeId, method, substitute) => {
                    await markAttendeePresent(selectedEvent.id, attendeeId, method, substitute);
                  }}
                  onAssignSubstitute={async (attendeeId, substituteName) => {
                    await assignAttendeeSubstitute(selectedEvent.id, attendeeId, substituteName);
                  }}
                />
              )}

              {activeTab === 'passes' && (
                <PrintPassesView
                  event={selectedEvent}
                  attendees={attendees}
                  onRegeneratePass={async (attendeeId) => {
                    await regenerateAttendeePassToken(selectedEvent.id, attendeeId);
                  }}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Create / Edit Event Modal */}
      {eventModalMode && (
        <EventFormModal
          mode={eventModalMode}
          initialEvent={eventModalMode === 'edit' && selectedEvent ? selectedEvent : undefined}
          onClose={() => setEventModalMode(null)}
          onSubmit={async (values) => {
            if (eventModalMode === 'create') {
              const { initialAttendees, ...eventValues } = values;
              const id = await createEventWithCard({
                ...eventValues,
                ownerId: user.uid,
                ownerEmail: user.email ?? '',
              });
              if (initialAttendees && initialAttendees.length > 0) {
                await addAttendeesBatch(id, user.uid, initialAttendees);
              }
              setSelectedEventId(id);
              setActiveTab('roster');
            } else if (selectedEvent) {
              const { initialAttendees: _ignored, ...eventValues } = values;
              await updateEventWithCard(selectedEvent.id, eventValues);
            }
          }}
        />
      )}

      {/* Bulk Add Modal */}
      {showBulkModal && selectedEvent && (
        <BulkAddModal
          existingAttendees={attendees}
          onClose={() => setShowBulkModal(false)}
          onImport={async (items) => {
            await addAttendeesBatch(selectedEvent.id, user.uid, items);
          }}
        />
      )}

      {/* Individual Attendee QR Pass Modal */}
      {passModalAttendeeId && selectedEvent && (() => {
        const liveAttendee = attendees.find((a) => a.id === passModalAttendeeId);
        if (!liveAttendee) return null;
        return (
          <AttendeePassModal
            eventTitle={selectedEvent.title}
            eventDate={selectedEvent.date}
            eventClosed={selectedEvent.status === 'closed'}
            attendee={liveAttendee}
            onRegeneratePass={async (attendeeId) => {
              await regenerateAttendeePassToken(selectedEvent.id, attendeeId);
            }}
            onClose={() => setPassModalAttendeeId(null)}
          />
        );
      })()}

      {/* Confirm Close / Delete Modal */}
      {confirmAction && selectedEvent && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {confirmAction === 'close'
                ? `Close "${selectedEvent.title}"?`
                : `Delete "${selectedEvent.title}"?`}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {confirmAction === 'close'
                ? 'Closing an event locks the attendance list and disables QR check-ins permanently. You can still export the CSV report.'
                : 'This permanently deletes the event and all attendee records. This action cannot be undone.'}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={handleConfirmEventAction}
                className={`px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-60 cursor-pointer ${
                  confirmAction === 'delete'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {confirmBusy
                  ? 'Processing...'
                  : confirmAction === 'close'
                  ? 'Close Event'
                  : 'Delete Event'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
