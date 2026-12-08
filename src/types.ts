import { Timestamp } from 'firebase/firestore';

export type EventStatus = 'active' | 'closed';
export type AttendeeStatus = 'pending' | 'present';
export type CheckInMethod = 'none' | 'qr-kiosk' | 'qr-self' | 'manual';

export const FIELD_LIMITS = {
  TITLE_MAX: 120,
  DATE_MAX: 60,
  LOCATION_MAX: 160,
  DESCRIPTION_MAX: 400,
  EMAIL_MAX: 254,
  NAME_MAX: 120,
  ORG_MAX: 120,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
} as const;

export interface EventRecord {
  id: string;
  title: string;
  date: string;
  location: string;
  description: string;
  ownerId: string;
  ownerEmail: string;
  checkInCode: string;
  allowSelfCheckIn: boolean;
  status: EventStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface EventCardRecord {
  eventId: string;
  ownerId: string;
  title: string;
  date: string;
  location: string;
  allowSelfCheckIn: boolean;
  status: EventStatus;
}

export interface AttendeeRecord {
  id: string;
  eventId: string;
  ownerId: string;
  name: string;
  normalizedName: string;
  email: string;
  organization: string;
  passToken: string;
  status: AttendeeStatus;
  checkedInMethod: CheckInMethod;
  checkedInAt?: Timestamp | null;
  substituteName?: string;
  substituteEmail?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SelfCheckinRecord {
  id: string;
  eventId: string;
  ownerId: string;
  submissionId: string;
  attendeeName: string;
  normalizedName: string;
  email: string;
  replacingName: string;
  checkInCode: string;
  checkedInAt: Timestamp | null;
}

export interface ParsedAttendeeInput {
  name: string;
  email: string;
  organization: string;
  isDuplicate: boolean;
}
