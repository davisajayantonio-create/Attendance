import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, RefreshCw, Search } from 'lucide-react';
import { AttendeeRecord, EventRecord } from '../types';
import { encodeAttendeePassPayload } from '../lib/rosterParser';

interface PrintPassesViewProps {
  event: EventRecord;
  attendees: AttendeeRecord[];
  onRegeneratePass: (attendeeId: string) => Promise<void>;
}

export const PrintPassesView: React.FC<PrintPassesViewProps> = ({
  event,
  attendees,
  onRegeneratePass,
}) => {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendees
      .filter(
        (a) =>
          !q ||
          a.name.toLowerCase().includes(q) ||
          a.organization.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [attendees, search]);

  const handleRegenerate = async (attendeeId: string) => {
    setBusyId(attendeeId);
    try {
      await onRegeneratePass(attendeeId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-[220px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter attendee passes..."
              className="w-full pl-9 pr-3 py-1.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {filtered.length} pass{filtered.length === 1 ? '' : 'es'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Print All Passes
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-14 px-6 text-center text-sm text-slate-500">
          Add attendees to your roster to generate printable individual QR passes.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2">
          {filtered.map((a) => {
            const payload = encodeAttendeePassPayload(a.eventId, a.id, a.passToken);
            const isBusy = busyId === a.id;
            return (
              <div
                key={a.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4 break-inside-avoid"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-[11px] font-medium text-slate-500 truncate">
                    {event.title}
                  </p>
                  <h3 className="font-display text-base font-bold text-slate-900 truncate">
                    {a.name}
                  </h3>
                  <p className="text-xs text-slate-600 truncate">
                    {a.organization || a.email || event.date}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[11px] font-mono text-slate-400">
                      {a.passToken.slice(0, 8)}
                    </span>
                    {event.status !== 'closed' && (
                      <button
                        type="button"
                        onClick={() => handleRegenerate(a.id)}
                        disabled={isBusy}
                        className="no-print inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Generate new QR pass"
                      >
                        <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                        New QR
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-2 bg-white border border-slate-200 rounded-lg shrink-0">
                  <QRCodeSVG value={payload} size={88} level="M" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
