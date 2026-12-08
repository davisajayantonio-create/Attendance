import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Check, Copy, Download, RefreshCw, X } from 'lucide-react';
import { AttendeeRecord } from '../types';
import { encodeAttendeePassPayload } from '../lib/rosterParser';

interface AttendeePassModalProps {
  eventTitle: string;
  eventDate: string;
  eventClosed: boolean;
  attendee: AttendeeRecord;
  onRegeneratePass: (attendeeId: string) => Promise<void>;
  onClose: () => void;
}

export const AttendeePassModal: React.FC<AttendeePassModalProps> = ({
  eventTitle,
  eventDate,
  eventClosed,
  attendee,
  onRegeneratePass,
  onClose,
}) => {
  const qrWrapperRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regeneratedMsg, setRegeneratedMsg] = useState(false);

  const payload = encodeAttendeePassPayload(
    attendee.eventId,
    attendee.id,
    attendee.passToken
  );

  const handleDownload = () => {
    const canvas = qrWrapperRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const safeName = attendee.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'pass';
    a.href = url;
    a.download = `${safeName}-qr-pass.png`;
    a.click();
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    setRegeneratedMsg(false);
    try {
      await onRegeneratePass(attendee.id);
      setRegeneratedMsg(true);
      setTimeout(() => setRegeneratedMsg(false), 3500);
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pass-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 id="pass-modal-title" className="font-display text-sm font-semibold text-slate-900">
            Attendee QR Pass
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

        <div className="p-6 flex flex-col items-center text-center space-y-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-500">{eventTitle} · {eventDate}</p>
            <h3 className="font-display text-lg font-bold text-slate-900">{attendee.name}</h3>
            {(attendee.organization || attendee.email) && (
              <p className="text-xs text-slate-600">
                {[attendee.organization, attendee.email].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div
              ref={qrWrapperRef}
              className="p-4 bg-white border border-slate-200 rounded-xl"
            >
              <QRCodeCanvas value={payload} size={200} level="M" includeMargin />
            </div>
            <p className="text-[11px] font-mono text-slate-400">
              Pass ID: {attendee.passToken.slice(0, 8)}
            </p>
          </div>

          {regeneratedMsg && (
            <p className="w-full text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
              New QR pass generated. Previous pass is now invalid.
            </p>
          )}

          <div className="w-full space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save PNG
              </button>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
            </div>

            {!eventClosed && (
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={regenerating}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                {regenerating ? 'Generating...' : 'Generate New QR Pass'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
