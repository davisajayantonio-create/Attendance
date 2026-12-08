import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  ArrowLeftRight,
  Camera,
  CameraOff,
  CheckCircle2,
  QrCode,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AttendeeRecord, EventRecord, FIELD_LIMITS } from '../types';
import {
  decodeAttendeePassPayload,
  encodeAttendeePassPayload,
  formatCheckInTime,
} from '../lib/rosterParser';
import { playCheckInChime } from '../lib/sound';

interface KioskScannerViewProps {
  event: EventRecord;
  attendees: AttendeeRecord[];
  onCheckInAttendee: (
    attendeeId: string,
    method: 'qr-kiosk' | 'manual',
    substitute?: { name: string }
  ) => Promise<void>;
  onAssignSubstitute: (attendeeId: string, substituteName: string) => Promise<void>;
}

interface ScanResultBanner {
  type: 'success' | 'already' | 'error';
  title: string;
  subtitle: string;
  attendeeId?: string;
  attendeeName?: string;
}

export const KioskScannerView: React.FC<KioskScannerViewProps> = ({
  event,
  attendees,
  onCheckInAttendee,
  onAssignSubstitute,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{ payload: string; time: number }>({ payload: '', time: 0 });
  const processingRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [banner, setBanner] = useState<ScanResultBanner | null>(null);
  const [bannerSubOpen, setBannerSubOpen] = useState(false);
  const [bannerSubName, setBannerSubName] = useState('');

  const [manualCode, setManualCode] = useState('');
  const [tapSearch, setTapSearch] = useState('');
  const [simAttendeeId, setSimAttendeeId] = useState('');

  // Quick-tap substitute state
  const [tapSubId, setTapSubId] = useState<string | null>(null);
  const [tapSubName, setTapSubName] = useState('');
  const [tapBusyId, setTapBusyId] = useState<string | null>(null);

  const isClosed = event.status === 'closed';

  const processQrPayload = useCallback(
    async (rawPayload: string) => {
      if (processingRef.current) return;

      const now = Date.now();
      if (
        lastDecodedRef.current.payload === rawPayload &&
        now - lastDecodedRef.current.time < 2500
      ) {
        return;
      }
      lastDecodedRef.current = { payload: rawPayload, time: now };

      setBannerSubOpen(false);
      setBannerSubName('');

      const decoded = decodeAttendeePassPayload(rawPayload);
      if (!decoded) {
        if (!muted) playCheckInChime('error');
        setBanner({
          type: 'error',
          title: 'Unrecognized QR Code',
          subtitle: 'Please scan an AttendFast attendee pass for this event.',
        });
        return;
      }

      if (decoded.eventId !== event.id) {
        if (!muted) playCheckInChime('error');
        setBanner({
          type: 'error',
          title: 'Wrong Event Pass',
          subtitle: 'This QR pass belongs to a different event.',
        });
        return;
      }

      const match = attendees.find(
        (a) => a.id === decoded.attendeeId && a.passToken === decoded.passToken
      );

      if (!match) {
        if (!muted) playCheckInChime('error');
        setBanner({
          type: 'error',
          title: 'Pass Not Found',
          subtitle: 'No matching attendee exists on this event roster.',
        });
        return;
      }

      if (match.status === 'present') {
        if (!muted) playCheckInChime('already');
        setBanner({
          type: 'already',
          title: `${match.name} is already checked in`,
          subtitle: match.substituteName
            ? `Attended by ${match.substituteName} · ${formatCheckInTime(match.checkedInAt)}`
            : `Recorded at ${formatCheckInTime(match.checkedInAt)}`,
          attendeeId: match.id,
          attendeeName: match.name,
        });
        return;
      }

      if (isClosed) {
        setBanner({
          type: 'error',
          title: 'Event is closed',
          subtitle: 'Re-open or create an active event to check in attendees.',
        });
        return;
      }

      processingRef.current = true;
      try {
        await onCheckInAttendee(match.id, 'qr-kiosk');
        if (!muted) playCheckInChime('success');
        setBanner({
          type: 'success',
          title: `Checked in: ${match.name}`,
          subtitle: [
            match.organization,
            match.email,
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          ]
            .filter(Boolean)
            .join(' · '),
          attendeeId: match.id,
          attendeeName: match.name,
        });
      } catch {
        if (!muted) playCheckInChime('error');
        setBanner({
          type: 'error',
          title: 'Check-in failed',
          subtitle: 'Please try scanning again.',
        });
      } finally {
        processingRef.current = false;
      }
    },
    [attendees, event.id, isClosed, muted, onCheckInAttendee]
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const scanFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width > 0 && height > 0) {
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          const code = jsQR(imageData.data, width, height, {
            inversionAttempts: 'dontInvert',
          });
          if (code && code.data) {
            void processQrPayload(code.data);
          }
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanFrame);
  }, [processQrPayload]);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      rafRef.current = requestAnimationFrame(scanFrame);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to access camera. Check browser permissions.';
      setCameraError(msg);
      stopCamera();
    }
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const tapFiltered = useMemo(() => {
    const q = tapSearch.trim().toLowerCase();
    return attendees
      .filter((a) => {
        if (!q) return a.status === 'pending';
        return (
          a.name.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.organization.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 20);
  }, [attendees, tapSearch]);

  const handleManualCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    void processQrPayload(manualCode.trim());
    setManualCode('');
  };

  const handleSimulateScan = () => {
    const target = attendees.find((a) => a.id === simAttendeeId);
    if (!target) return;
    const payload = encodeAttendeePassPayload(event.id, target.id, target.passToken);
    void processQrPayload(payload);
  };

  const handleSaveBannerSubstitute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banner?.attendeeId || !bannerSubName.trim()) return;
    await onAssignSubstitute(banner.attendeeId, bannerSubName.trim());
    setBanner({
      type: 'success',
      title: `Recorded substitute for ${banner.attendeeName}`,
      subtitle: `Attended by ${bannerSubName.trim()}`,
    });
    setBannerSubOpen(false);
    setBannerSubName('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Camera QR Scanner */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Kiosk Pass Scanner
            </h2>
            <p className="text-xs text-slate-500">
              Hold an attendee&apos;s QR pass in front of the camera for instant check-in.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="p-2 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
              title={muted ? 'Unmute chime' : 'Mute chime'}
              aria-label={muted ? 'Unmute chime' : 'Mute chime'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            {cameraActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <CameraOff className="w-4 h-4" />
                Stop Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={startCamera}
                disabled={isClosed}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Start Camera Scanner
              </button>
            )}
          </div>
        </div>

        {/* Status Banner */}
        {banner && (
          <div
            className={`px-4 py-3 rounded-lg border space-y-2.5 ${
              banner.type === 'success'
                ? 'bg-green-50 border-green-200 text-green-900'
                : banner.type === 'already'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      banner.type === 'already' ? 'text-amber-700' : 'text-red-700'
                    }`}
                  />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{banner.title}</p>
                  <p className="text-xs opacity-90 mt-0.5">{banner.subtitle}</p>
                </div>
              </div>

              {banner.attendeeId && !isClosed && !bannerSubOpen && (
                <button
                  type="button"
                  onClick={() => setBannerSubOpen(true)}
                  className="text-xs font-medium underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Substitute?
                </button>
              )}
            </div>

            {bannerSubOpen && banner.attendeeId && (
              <form onSubmit={handleSaveBannerSubstitute} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.NAME_MAX}
                  value={bannerSubName}
                  onChange={(e) => setBannerSubName(e.target.value)}
                  placeholder={`Person attending for ${banner.attendeeName}...`}
                  className="flex-1 min-w-0 px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-md"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer"
                >
                  Save Substitute
                </button>
              </form>
            )}
          </div>
        )}

        {/* Camera Viewport */}
        <div className="relative aspect-[16/10] bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {cameraActive ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 border-2 border-white/80 rounded-xl shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
            </div>
          ) : (
            <div className="text-center px-6 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center mx-auto">
                <QrCode className="w-5 h-5" />
              </div>
              <p className="text-sm text-slate-300 max-w-xs mx-auto">
                {cameraError
                  ? cameraError
                  : 'Camera is paused. Click "Start Camera Scanner" to scan attendee QR passes.'}
              </p>
            </div>
          )}
        </div>

        {/* Manual Code / Hardware Barcode Wedge + Simulator */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <form onSubmit={handleManualCodeSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Paste or USB-scan pass code..."
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              Verify
            </button>
          </form>

          {attendees.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={simAttendeeId}
                onChange={(e) => setSimAttendeeId(e.target.value)}
                aria-label="Test QR scan for attendee"
                className="flex-1 min-w-0 px-2.5 py-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Simulate scan for attendee...</option>
                {attendees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.status})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!simAttendeeId}
                onClick={handleSimulateScan}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                Test Scan
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Walk-Up Quick Tap Check-In & Substitutions */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Quick Name Check-In
          </h2>
          <p className="text-xs text-slate-500">
            Tap Check In, or record a substitute if someone came in their place.
          </p>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={tapSearch}
            onChange={(e) => setTapSearch(e.target.value)}
            placeholder="Type name to check in..."
            className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-[380px] overflow-y-auto">
          {tapFiltered.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              {attendees.length === 0
                ? 'No attendees added to this event yet.'
                : tapSearch
                ? 'No matching attendees found.'
                : 'Everyone on the roster is already checked in.'}
            </div>
          ) : (
            tapFiltered.map((a) => {
              const isSubbing = tapSubId === a.id;
              const isTapBusy = tapBusyId === a.id;
              return (
                <div key={a.id} className="px-3.5 py-2.5 space-y-2 hover:bg-slate-50">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{a.name}</p>
                      {(a.organization || a.email) && (
                        <p className="text-xs text-slate-500 truncate">
                          {a.organization || a.email}
                        </p>
                      )}
                    </div>
                    {a.status === 'present' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {a.substituteName ? `Sub: ${a.substituteName}` : 'Present'}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isClosed || isTapBusy}
                          onClick={async () => {
                            setTapBusyId(a.id);
                            try {
                              await onCheckInAttendee(a.id, 'manual');
                              if (!muted) playCheckInChime('success');
                              setBanner({
                                type: 'success',
                                title: `Checked in: ${a.name}`,
                                subtitle: 'Marked present via Quick Name Check-In',
                                attendeeId: a.id,
                                attendeeName: a.name,
                              });
                            } catch {
                              if (!muted) playCheckInChime('error');
                              setBanner({
                                type: 'error',
                                title: 'Check-in failed',
                                subtitle: `Unable to check in ${a.name}. Please try again.`,
                              });
                            } finally {
                              setTapBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {isTapBusy ? 'Saving...' : 'Check In'}
                        </button>
                        <button
                          type="button"
                          disabled={isClosed || isTapBusy}
                          onClick={() => {
                            setTapSubId(isSubbing ? null : a.id);
                            setTapSubName('');
                          }}
                          title="Someone came in their place"
                          className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                          aria-label={`Record substitute for ${a.name}`}
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isSubbing && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!tapSubName.trim() || isTapBusy) return;
                        setTapBusyId(a.id);
                        try {
                          await onCheckInAttendee(a.id, 'manual', {
                            name: tapSubName.trim(),
                          });
                          if (!muted) playCheckInChime('success');
                          setBanner({
                            type: 'success',
                            title: `Substitute checked in for ${a.name}`,
                            subtitle: `Attended by ${tapSubName.trim()}`,
                          });
                          setTapSubId(null);
                          setTapSubName('');
                        } catch {
                          if (!muted) playCheckInChime('error');
                          setBanner({
                            type: 'error',
                            title: 'Check-in failed',
                            subtitle: `Unable to record substitute for ${a.name}. Please try again.`,
                          });
                        } finally {
                          setTapBusyId(null);
                        }
                      }}
                      className="flex items-center gap-1.5 pt-1"
                    >
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.NAME_MAX}
                        value={tapSubName}
                        onChange={(e) => setTapSubName(e.target.value)}
                        placeholder={`Substitute name for ${a.name}...`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        autoFocus
                      />
                      <button
                        type="submit"
                        disabled={isTapBusy}
                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        {isTapBusy ? 'Saving...' : 'Confirm'}
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
