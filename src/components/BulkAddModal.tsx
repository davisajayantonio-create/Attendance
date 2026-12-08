import React, { useMemo, useRef, useState } from 'react';
import { Upload, X, FileSpreadsheet } from 'lucide-react';
import { AttendeeRecord } from '../types';
import { parseBulkAttendees } from '../lib/rosterParser';

interface BulkAddModalProps {
  existingAttendees: AttendeeRecord[];
  onClose: () => void;
  onImport: (items: { name: string; email: string; organization: string }[]) => Promise<void>;
}

const SAMPLE_PASTE = `Name, Email, Organization
Alex Rivera, alex.rivera@example.com, Product Design
Jordan Lee, jordan.lee@example.com, Engineering
Taylor Morgan, taylor.morgan@example.com, Operations
Samira Patel, , Marketing
Chris Evans`;

export const BulkAddModal: React.FC<BulkAddModalProps> = ({
  existingAttendees,
  onClose,
  onImport,
}) => {
  const [rawText, setRawText] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(
    () => parseBulkAttendees(rawText, existingAttendees),
    [rawText, existingAttendees]
  );

  const duplicateCount = parsed.filter((p) => p.isDuplicate).length;
  const readyItems = skipDuplicates ? parsed.filter((p) => !p.isDuplicate) : parsed;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSubmit = async () => {
    if (readyItems.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      await onImport(
        readyItems.map(({ name, email, organization }) => ({
          name,
          email,
          organization,
        }))
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import attendees.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 id="bulk-modal-title" className="font-display text-base font-semibold text-slate-900">
              Bulk Add Attendees
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste names from Excel, Google Sheets, or CSV — one person per line.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.tsv"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload CSV / TXT
              </button>
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_PASTE)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Insert Example Format
              </button>
            </div>

            <span className="text-xs text-slate-500">
              Supports: <span className="font-mono text-slate-700">Name</span> or{' '}
              <span className="font-mono text-slate-700">Name, Email, Organization</span>
            </span>
          </div>

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Paste your attendee list here, e.g.:\nJordan Lee, jordan@company.com, Engineering\nMaya Lin, maya@company.com, Design\nSamir Patel`}
            className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 focus:bg-white"
            autoFocus
          />

          {parsed.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700 tabular-nums">
                  <span className="font-semibold text-slate-900">{readyItems.length}</span> ready to import
                  {duplicateCount > 0 && (
                    <>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-amber-700">
                        {duplicateCount} duplicate{duplicateCount === 1 ? '' : 's'} detected
                      </span>
                    </>
                  )}
                </div>
                {duplicateCount > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="w-3.5 h-3.5 text-blue-700 rounded border-slate-300"
                    />
                    Skip duplicates
                  </label>
                )}
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                {parsed.slice(0, 50).map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className={`px-4 py-2 text-xs flex items-center justify-between gap-4 ${
                      item.isDuplicate && skipDuplicates ? 'opacity-45 bg-slate-50' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="font-medium text-slate-900 truncate">{item.name}</span>
                      {item.email && (
                        <span className="text-slate-500 font-mono truncate">{item.email}</span>
                      )}
                      {item.organization && (
                        <span className="text-slate-500 truncate">{item.organization}</span>
                      )}
                    </div>
                    {item.isDuplicate && (
                      <span className="text-amber-700 shrink-0">Duplicate</span>
                    )}
                  </div>
                ))}
                {parsed.length > 50 && (
                  <div className="px-4 py-2 text-xs text-slate-500 bg-slate-50">
                    Showing first 50 of {parsed.length} parsed entries.
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={importing || readyItems.length === 0}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer tabular-nums"
          >
            {importing
              ? 'Importing...'
              : `Import ${readyItems.length} Attendee${readyItems.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
