import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { EventRecord } from '../types';
import { buildEntranceCheckInUrl } from '../lib/rosterParser';

interface EntranceQrViewProps {
  event: EventRecord;
  presentCount: number;
  totalCount: number;
  onRegenerateCode: () => Promise<void>;
  onToggleSelfCheckIn: (enabled: boolean) => Promise<void>;
  onPreviewCheckIn: () => void;
}

export const EntranceQrView: React.FC<EntranceQrViewProps> = ({
  event,
  presentCount,
  totalCount,
  onRegenerateCode,
  onToggleSelfCheckIn,
  onPreviewCheckIn,
}) => {
  const qrBoxRef = useRef<HTMLDivElement | null>(null);
  const [projectorMode, setProjectorMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regeneratedBanner, setRegeneratedBanner] = useState(false);

  const checkInUrl = buildEntranceCheckInUrl(event.id, event.checkInCode);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(checkInUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadPng = () => {
    const canvas = qrBoxRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const slug = event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'event';
    a.href = url;
    a.download = `${slug}-entrance-qr.png`;
    a.click();
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    setRegeneratedBanner(false);
    try {
      await onRegenerateCode();
      setRegeneratedBanner(true);
      setTimeout(() => setRegeneratedBanner(false), 4000);
    } finally {
      setRegenerating(false);
    }
  };

  if (projectorMode) {
    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-between p-8 sm:p-12">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-slate-500">
            AttendFast · Entrance Check-In
          </div>
          <button
            type="button"
            onClick={() => setProjectorMode(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <Minimize2 className="w-4 h-4" />
            Exit Full Screen
          </button>
        </div>

        <div className="text-center space-y-6 max-w-2xl">
          <div className="space-y-2">
            <h1 className="font-display text-3xl sm:text-5xl font-bold text-slate-900 text-balance">
              {event.title}
            </h1>
            <p className="text-base sm:text-lg text-slate-600">
              {[event.date, event.location].filter(Boolean).join(' · ')}
            </p>
          </div>

          <div className="inline-block p-6 bg-white border-2 border-slate-200 rounded-2xl">
            <QRCodeCanvas value={checkInUrl} size={300} level="M" includeMargin />
          </div>

          <p className="text-base sm:text-lg font-medium text-slate-800">
            Point your phone camera at the QR code to mark your attendance.
          </p>
        </div>

        <div className="text-sm text-slate-600 tabular-nums">
          Checked in: <span className="font-semibold text-slate-900">{presentCount}</span> of{' '}
          <span className="font-semibold text-slate-900">{totalCount}</span> registered
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col items-center text-center space-y-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Shared Event Entrance QR
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900 text-balance">
            {event.title}
          </h2>
          <p className="text-sm text-slate-600">
            {[event.date, event.location].filter(Boolean).join(' · ')}
          </p>
        </div>

        {!event.allowSelfCheckIn ? (
          <div className="py-12 px-6 bg-slate-50 border border-slate-200 rounded-xl max-w-sm w-full space-y-3">
            <p className="text-sm font-medium text-slate-800">
              Entrance QR self-check-in is currently paused.
            </p>
            <button
              type="button"
              onClick={() => onToggleSelfCheckIn(true)}
              disabled={event.status === 'closed'}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              Enable Entrance QR Check-In
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div
              ref={qrBoxRef}
              className="p-5 bg-white border border-slate-200 rounded-xl"
            >
              <QRCodeCanvas value={checkInUrl} size={240} level="M" includeMargin />
            </div>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              Active code: {event.checkInCode}
            </p>
          </div>
        )}

        <p className="text-sm text-slate-600 max-w-md">
          Display this single QR code at your check-in table or on a projector. Attendees scan it with their phone camera to enter their name and mark themselves present—no sign-in or signatures required.
        </p>

        <div className="no-print flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => setProjectorMode(true)}
            disabled={!event.allowSelfCheckIn}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            Projector Full Screen
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={!event.allowSelfCheckIn}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download PNG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!event.allowSelfCheckIn}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Poster
          </button>
        </div>
      </div>

      <div className="no-print lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Check-In Link & Controls
          </h3>
          <p className="text-xs text-slate-500">
            Share the direct URL, test the attendee flow, or issue a new QR code if the current one stops working.
          </p>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Direct Check-In URL
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={checkInUrl}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <button
            type="button"
            onClick={onPreviewCheckIn}
            disabled={!event.allowSelfCheckIn || event.status === 'closed'}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            Preview Attendee Phone Check-In
          </button>

          {event.status !== 'closed' && (
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={regenerating}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} />
                  {regenerating ? 'Generating New QR...' : 'Generate New QR Code'}
                </button>
                <p className="text-xs text-slate-500">
                  Use this if the previous QR code stops working or needs to be replaced. The old code will immediately stop accepting check-ins.
                </p>
              </div>

              {regeneratedBanner && (
                <p className="text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  New QR code generated ({event.checkInCode}). Previous QR links are now inactive.
                </p>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onToggleSelfCheckIn(!event.allowSelfCheckIn)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                >
                  {event.allowSelfCheckIn ? 'Pause Entrance QR' : 'Resume Entrance QR'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
