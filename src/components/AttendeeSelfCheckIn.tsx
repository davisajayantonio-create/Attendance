import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  MapPin,
  UserCheck,
  Users,
} from 'lucide-react';
import { fetchEventCard, submitSelfCheckinReceipt } from '../lib/eventService';
import { EventCardRecord, FIELD_LIMITS } from '../types';

interface AttendeeSelfCheckInProps {
  eventId: string;
  checkInCode: string;
  onExitToOrganizer?: () => void;
}

interface StoredReceipt {
  name: string;
  email?: string;
  replacingName?: string;
  timeLabel: string;
}

export const AttendeeSelfCheckIn: React.FC<AttendeeSelfCheckInProps> = ({
  eventId,
  checkInCode,
  onExitToOrganizer,
}) => {
  const storageKey = `attendfast_receipt_${eventId}`;

  const [loading, setLoading] = useState(true);
  const [eventCard, setEventCard] = useState<EventCardRecord | null>(null);
  const [checkInMode, setCheckInMode] = useState<'self' | 'substitute'>('self');

  const [attendeeName, setAttendeeName] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [replacingName, setReplacingName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [checkedInSuccess, setCheckedInSuccess] = useState<StoredReceipt | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as StoredReceipt) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const card = await fetchEventCard(eventId);
        if (cancelled) return;
        setEventCard(card);
        if (!card) {
          setError('This event check-in link could not be found.');
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('Missing or insufficient permissions')) {
            setError('QR self-check-in is currently paused by the organizer.');
          } else {
            setError('Unable to load event details. Please try again.');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  const handleConfirmPresence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventCard) return;

    const finalName = attendeeName.trim();
    const finalEmail = attendeeEmail.trim().toLowerCase();
    const finalReplacing = checkInMode === 'substitute' ? replacingName.trim() : '';

    if (!finalName) {
      setError('Please enter your full name.');
      return;
    }
    if (finalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
      setError('Please enter a valid email address or leave it blank.');
      return;
    }
    if (checkInMode === 'substitute' && !finalReplacing) {
      setError('Please enter the name of the person you are replacing.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await submitSelfCheckinReceipt(
        eventId,
        eventCard.ownerId,
        finalName,
        finalEmail,
        finalReplacing,
        checkInCode
      );
      const receipt: StoredReceipt = {
        name: finalName,
        email: finalEmail || undefined,
        replacingName: finalReplacing || undefined,
        timeLabel: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };
      try {
        localStorage.setItem(storageKey, JSON.stringify(receipt));
      } catch {
        // Ignore storage errors
      }
      setCheckedInSuccess(receipt);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('Missing or insufficient permissions')) {
        setError(
          'This QR code is expired or inactive. Please scan the newest Entrance QR code.'
        );
      } else {
        setError('Unable to record check-in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetReceipt = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setCheckedInSuccess(null);
    setAttendeeName('');
    setAttendeeEmail('');
    setReplacingName('');
    setError(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto pt-4 flex items-center justify-between gap-4">
        <span className="font-display text-base font-bold text-slate-900">AttendFast</span>
        {onExitToOrganizer && (
          <button
            type="button"
            onClick={onExitToOrganizer}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Organizer View
          </button>
        )}
      </div>

      <main className="max-w-md w-full mx-auto my-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        {loading ? (
          <div className="py-12 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm text-slate-500">Loading event check-in...</p>
          </div>
        ) : checkedInSuccess ? (
          <div className="py-4 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-green-50 text-green-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                You&apos;re Checked In
              </h1>
              <p className="text-base text-slate-700 font-medium">
                {checkedInSuccess.name} · {checkedInSuccess.timeLabel}
              </p>
              {checkedInSuccess.email && (
                <p className="text-xs font-mono text-slate-500">{checkedInSuccess.email}</p>
              )}
              {checkedInSuccess.replacingName && (
                <p className="text-sm text-slate-600">
                  In place of <span className="font-medium">{checkedInSuccess.replacingName}</span>
                </p>
              )}
            </div>

            {eventCard && (
              <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                <p className="font-medium text-slate-700">{eventCard.title}</p>
                <p>{[eventCard.date, eventCard.location].filter(Boolean).join(' · ')}</p>
              </div>
            )}

            <button
              type="button"
              onClick={handleResetReceipt}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-2 cursor-pointer"
            >
              Check in another person on this phone
            </button>
          </div>
        ) : !eventCard || eventCard.status === 'closed' || !eventCard.allowSelfCheckIn ? (
          <div className="py-4 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-amber-600 mx-auto" />
            <h1 className="font-display text-lg font-bold text-slate-900">
              Check-In Unavailable
            </h1>
            <p className="text-sm text-slate-600">
              {error ||
                (eventCard?.status === 'closed'
                  ? 'This event has closed.'
                  : 'Self-check-in via Entrance QR is currently paused by the organizer.')}
            </p>
          </div>
        ) : (
          <form onSubmit={handleConfirmPresence} className="space-y-5">
            <div className="space-y-2 pb-4 border-b border-slate-100">
              <h1 className="font-display text-2xl font-bold text-slate-900 text-balance">
                {eventCard.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {eventCard.date}
                </span>
                {eventCard.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {eventCard.location}
                  </span>
                )}
              </div>
            </div>

            {/* Self vs Substitute Mode Toggle */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setCheckInMode('self');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  checkInMode === 'self'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                For Myself
              </button>
              <button
                type="button"
                onClick={() => {
                  setCheckInMode('substitute');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  checkInMode === 'substitute'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                Replacing Someone
              </button>
            </div>

            {checkInMode === 'substitute' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="replacing-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Who couldn&apos;t make it?
                </label>
                <input
                  id="replacing-name"
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.NAME_MAX}
                  value={replacingName}
                  onChange={(e) => setReplacingName(e.target.value)}
                  placeholder="Registered person's name"
                  className="w-full px-4 py-3 text-base text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  autoFocus
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="self-name" className="block text-sm font-medium text-slate-700">
                {checkInMode === 'substitute' ? 'Your Name' : 'Your Full Name'}
              </label>
              <input
                id="self-name"
                type="text"
                name="name"
                autoComplete="name"
                required
                maxLength={FIELD_LIMITS.NAME_MAX}
                value={attendeeName}
                onChange={(e) => setAttendeeName(e.target.value)}
                placeholder="Type your name"
                className="w-full px-4 py-3 text-base text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                autoFocus={checkInMode === 'self'}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="self-email" className="block text-sm font-medium text-slate-700">
                Email <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="self-email"
                type="email"
                name="email"
                autoComplete="email"
                maxLength={FIELD_LIMITS.EMAIL_MAX}
                value={attendeeEmail}
                onChange={(e) => setAttendeeEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-4 py-3 text-base text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {error && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 px-4 text-base font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting
                ? 'Checking In...'
                : checkInMode === 'substitute'
                ? 'Check In as Substitute'
                : 'Mark Me Present'}
            </button>
          </form>
        )}
      </main>

      <footer className="max-w-md w-full mx-auto pb-4 text-center text-xs text-slate-400">
        No account or signature needed
      </footer>
    </div>
  );
};
