import { AttendeeRecord, FIELD_LIMITS, ParsedAttendeeInput } from '../types';

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

export function generateSafeId(prefix = '', length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = prefix ? `${prefix}_` : '';
  for (let i = 0; i < length; i++) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

export function normalizeAttendeeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function stripNamePunctuation(value: string): string {
  return normalizeAttendeeName(value).replace(/[^a-z0-9\s]/g, '');
}

export function findBestAttendeeMatch(
  queryName: string,
  queryEmail: string,
  candidates: AttendeeRecord[]
): AttendeeRecord | undefined {
  const email = queryEmail.trim().toLowerCase();
  if (email) {
    const emailHit = candidates.find(
      (a) => a.email && a.email.trim().toLowerCase() === email
    );
    if (emailHit) return emailHit;
  }

  const norm = normalizeAttendeeName(queryName);
  if (!norm) return undefined;

  const exactHit = candidates.find((a) => normalizeAttendeeName(a.name) === norm);
  if (exactHit) return exactHit;

  const stripped = stripNamePunctuation(queryName);
  if (!stripped) return undefined;

  const strippedHit = candidates.find(
    (a) => stripNamePunctuation(a.name) === stripped
  );
  if (strippedHit) return strippedHit;

  // Unambiguous first+last token match (e.g. "John A Smith" vs "John Smith")
  const tokens = stripped.split(' ').filter(Boolean);
  if (tokens.length >= 2) {
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    const partialMatches = candidates.filter((a) => {
      const cTokens = stripNamePunctuation(a.name).split(' ').filter(Boolean);
      return cTokens.length >= 2 && cTokens[0] === first && cTokens[cTokens.length - 1] === last;
    });
    if (partialMatches.length === 1) return partialMatches[0];
  }

  return undefined;
}

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function splitDelimitedLine(line: string, delimiter: ',' | '\t' | ';'): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((part) => part.trim());
  }
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function parseBulkAttendees(
  rawText: string,
  existingAttendees: AttendeeRecord[]
): ParsedAttendeeInput[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const existingEmailSet = new Set(
    existingAttendees.map((a) => a.email.trim().toLowerCase()).filter(Boolean)
  );
  const existingNameSet = new Set(
    existingAttendees.map((a) => normalizeAttendeeName(a.name))
  );
  const seenInBatch = new Set<string>();

  const parsed: ParsedAttendeeInput[] = [];

  lines.forEach((line, index) => {
    const delimiter: ',' | '\t' | ';' = line.includes('\t')
      ? '\t'
      : line.includes(';')
      ? ';'
      : ',';
    const cols = splitDelimitedLine(line, delimiter).filter((c) => c !== '');
    if (cols.length === 0) return;

    // Skip common CSV header row on first line
    if (index === 0) {
      const firstLower = cols[0].toLowerCase();
      if (
        firstLower === 'name' ||
        firstLower === 'full name' ||
        firstLower === 'attendee' ||
        firstLower === 'attendee name'
      ) {
        return;
      }
    }

    let name = '';
    let email = '';
    let organization = '';

    if (cols.length === 1) {
      name = cols[0];
    } else if (cols.length === 2) {
      if (looksLikeEmail(cols[1])) {
        name = cols[0];
        email = cols[1].toLowerCase();
      } else if (looksLikeEmail(cols[0])) {
        email = cols[0].toLowerCase();
        name = cols[1];
      } else {
        name = cols[0];
        organization = cols[1];
      }
    } else {
      name = cols[0];
      if (looksLikeEmail(cols[1])) {
        email = cols[1].toLowerCase();
        organization = cols.slice(2).join(' · ');
      } else if (looksLikeEmail(cols[2])) {
        organization = cols[1];
        email = cols[2].toLowerCase();
      } else {
        organization = cols.slice(1).join(' · ');
      }
    }

    const cleanName = clampString(name, FIELD_LIMITS.NAME_MAX);
    const cleanEmail = clampString(email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
    const cleanOrg = clampString(organization, FIELD_LIMITS.ORG_MAX);

    if (!cleanName) return;

    const norm = normalizeAttendeeName(cleanName);
    const batchKey = cleanEmail ? `e:${cleanEmail}` : `n:${norm}`;

    const isDuplicate =
      seenInBatch.has(batchKey) ||
      (cleanEmail ? existingEmailSet.has(cleanEmail) : existingNameSet.has(norm));

    seenInBatch.add(batchKey);

    parsed.push({
      name: cleanName,
      email: cleanEmail,
      organization: cleanOrg,
      isDuplicate,
    });
  });

  return parsed;
}

export function encodeAttendeePassPayload(
  eventId: string,
  attendeeId: string,
  passToken: string
): string {
  return `AF1:${eventId}:${attendeeId}:${passToken}`;
}

export interface DecodedPassPayload {
  eventId: string;
  attendeeId: string;
  passToken: string;
}

export function decodeAttendeePassPayload(raw: string): DecodedPassPayload | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith('AF1:')) {
    const parts = trimmed.split(':');
    if (parts.length === 4 && parts[1] && parts[2] && parts[3]) {
      return {
        eventId: parts[1],
        attendeeId: parts[2],
        passToken: parts[3],
      };
    }
  }
  try {
    const url = new URL(trimmed);
    const passParam = url.searchParams.get('pass');
    if (passParam) {
      const parts = passParam.split(':');
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        return {
          eventId: parts[0],
          attendeeId: parts[1],
          passToken: parts[2],
        };
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

export function buildEntranceCheckInUrl(eventId: string, checkInCode: string): string {
  const origin = window.location.origin;
  const params = new URLSearchParams({
    checkin: eventId,
    code: checkInCode,
  });
  return `${origin}/?${params.toString()}`;
}

export function formatCheckInTime(ts?: { toDate: () => Date } | null): string {
  if (!ts) return '—';
  const d = ts.toDate();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatMethodLabel(method: AttendeeRecord['checkedInMethod']): string {
  switch (method) {
    case 'qr-kiosk':
      return 'QR Scan';
    case 'qr-self':
      return 'QR Self';
    case 'manual':
      return 'Manual';
    default:
      return '—';
  }
}

export function exportAttendeesCsv(eventTitle: string, attendees: AttendeeRecord[]): void {
  const headers = [
    'Name',
    'Email',
    'Organization',
    'Status',
    'Substitute Name',
    'Substitute Email',
    'Method',
    'Checked In At',
  ];
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const rows = attendees.map((a) => [
    escape(a.name),
    escape(a.email),
    escape(a.organization),
    escape(
      a.status === 'present'
        ? a.substituteName
          ? 'Present (Substituted)'
          : 'Present'
        : 'Pending'
    ),
    escape(a.substituteName ?? ''),
    escape(a.substituteEmail ?? ''),
    escape(formatMethodLabel(a.checkedInMethod)),
    escape(a.checkedInAt ? a.checkedInAt.toDate().toISOString() : ''),
  ]);

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = eventTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'event';
  link.href = url;
  link.download = `${slug}-attendance.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
