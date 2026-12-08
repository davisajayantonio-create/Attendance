import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { EventRecord, FIELD_LIMITS } from '../types';
import { parseBulkAttendees } from '../lib/rosterParser';

interface EventFormModalProps {
  mode: 'create' | 'edit';
  initialEvent?: EventRecord;
  onClose: () => void;
  onSubmit: (values: {
    title: string;
    date: string;
    location: string;
    description: string;
    allowSelfCheckIn: boolean;
    initialAttendees?: { name: string; email: string; organization: string }[];
  }) => Promise<void>;
}

export const EventFormModal: React.FC<EventFormModalProps> = ({
  mode,
  initialEvent,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState(initialEvent?.title ?? '');
  const [date, setDate] = useState(
    initialEvent?.date ??
      new Date().toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
  );
  const [location, setLocation] = useState(initialEvent?.location ?? '');
  const [description, setDescription] = useState(initialEvent?.description ?? '');
  const [allowSelfCheckIn, setAllowSelfCheckIn] = useState(
    initialEvent?.allowSelfCheckIn ?? true
  );
  const [rosterText, setRosterText] = useState('');
  const [showMoreOptions, setShowMoreOptions] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedInitial = useMemo(
    () => (mode === 'create' ? parseBulkAttendees(rosterText, []) : []),
    [mode, rosterText]
  );
  const readyCount = parsedInitial.filter((p) => !p.isDuplicate).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter an event name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const initialAttendees =
        mode === 'create'
          ? parsedInitial
              .filter((p) => !p.isDuplicate)
              .map(({ name, email, organization }) => ({
                name,
                email,
                organization,
              }))
          : undefined;

      await onSubmit({
        title: title.trim(),
        date: date.trim() || 'Today',
        location: location.trim(),
        description: description.trim(),
        allowSelfCheckIn,
        initialAttendees,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save event.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <h2 id="event-modal-title" className="font-display text-base font-semibold text-slate-900">
            {mode === 'create' ? 'Create Event & Roster' : 'Edit Event Settings'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <label htmlFor="evt-title" className="block text-sm font-medium text-slate-700">
              Event Name
            </label>
            <input
              id="evt-title"
              type="text"
              required
              maxLength={FIELD_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Monthly Staff Meeting"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="evt-date" className="block text-sm font-medium text-slate-700">
                Date & Time
              </label>
              <input
                id="evt-date"
                type="text"
                required
                maxLength={FIELD_LIMITS.DATE_MAX}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                placeholder="e.g., Dec 12 · 9:00 AM"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="evt-location" className="block text-sm font-medium text-slate-700">
                Location <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="evt-location"
                type="text"
                maxLength={FIELD_LIMITS.LOCATION_MAX}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., Room 204"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          {mode === 'create' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="evt-roster" className="block text-sm font-medium text-slate-700">
                  Paste Attendee List <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                {readyCount > 0 && (
                  <span className="text-xs font-medium text-blue-700 tabular-nums">
                    {readyCount} attendee{readyCount === 1 ? '' : 's'} ready
                  </span>
                )}
              </div>
              <textarea
                id="evt-roster"
                rows={4}
                value={rosterText}
                onChange={(e) => setRosterText(e.target.value)}
                placeholder={`Paste one name per line (or Name, Email, Team):\nJordan Lee\nMaya Lin\nSamir Patel`}
                className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>
          )}

          {!showMoreOptions ? (
            <button
              type="button"
              onClick={() => setShowMoreOptions(true)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-2 cursor-pointer"
            >
              More event options (notes & QR settings)
            </button>
          ) : (
            <div className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="evt-desc" className="block text-sm font-medium text-slate-700">
                  Notes (Optional)
                </label>
                <textarea
                  id="evt-desc"
                  rows={2}
                  maxLength={FIELD_LIMITS.DESCRIPTION_MAX}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short agenda or check-in instructions..."
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 resize-none"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowSelfCheckIn}
                  onChange={(e) => setAllowSelfCheckIn(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-blue-700 border-slate-300 rounded focus:ring-blue-600"
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-slate-900">
                    Allow phone self-check-in via Entrance QR
                  </span>
                  <span className="block text-xs text-slate-600">
                    Attendees scan one door QR code with their phone to mark themselves present.
                  </span>
                </span>
              </label>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving
                ? 'Creating...'
                : mode === 'create'
                ? readyCount > 0
                  ? `Create Event & Add ${readyCount}`
                  : 'Create Event'
                : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
