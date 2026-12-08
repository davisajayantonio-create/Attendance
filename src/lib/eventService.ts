import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  AttendeeRecord,
  CheckInMethod,
  EventCardRecord,
  EventStatus,
  FIELD_LIMITS,
} from '../types';
import { handleFirestoreError, OperationType } from './firestoreError';
import { clampString, generateSafeId, normalizeAttendeeName } from './rosterParser';

export interface CreateEventInput {
  title: string;
  date: string;
  location: string;
  description: string;
  allowSelfCheckIn: boolean;
  ownerId: string;
  ownerEmail: string;
}

export async function createEventWithCard(input: CreateEventInput): Promise<string> {
  const eventId = generateSafeId('evt', 14);
  const checkInCode = generateSafeId('', 10);
  const title = clampString(input.title, FIELD_LIMITS.TITLE_MAX) || 'Untitled Event';
  const date = clampString(input.date, FIELD_LIMITS.DATE_MAX) || 'Today';
  const location = clampString(input.location, FIELD_LIMITS.LOCATION_MAX);
  const description = clampString(input.description, FIELD_LIMITS.DESCRIPTION_MAX);
  const ownerEmail = clampString(input.ownerEmail, FIELD_LIMITS.EMAIL_MAX);

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'events', eventId), {
    title,
    date,
    location,
    description,
    ownerId: input.ownerId,
    ownerEmail,
    checkInCode,
    allowSelfCheckIn: input.allowSelfCheckIn,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'eventCards', eventId), {
    eventId,
    ownerId: input.ownerId,
    title,
    date,
    location,
    allowSelfCheckIn: input.allowSelfCheckIn,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
    return eventId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${eventId}`);
  }
}

export async function updateEventWithCard(
  eventId: string,
  updates: {
    title?: string;
    date?: string;
    location?: string;
    description?: string;
    allowSelfCheckIn?: boolean;
    checkInCode?: string;
    status?: EventStatus;
  }
): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const eventPatch: Record<string, unknown> = { updatedAt: now };
  const cardPatch: Record<string, unknown> = { updatedAt: now };

  if (updates.title !== undefined) {
    const val = clampString(updates.title, FIELD_LIMITS.TITLE_MAX) || 'Untitled Event';
    eventPatch.title = val;
    cardPatch.title = val;
  }
  if (updates.date !== undefined) {
    const val = clampString(updates.date, FIELD_LIMITS.DATE_MAX) || 'Today';
    eventPatch.date = val;
    cardPatch.date = val;
  }
  if (updates.location !== undefined) {
    const val = clampString(updates.location, FIELD_LIMITS.LOCATION_MAX);
    eventPatch.location = val;
    cardPatch.location = val;
  }
  if (updates.description !== undefined) {
    eventPatch.description = clampString(updates.description, FIELD_LIMITS.DESCRIPTION_MAX);
  }
  if (updates.allowSelfCheckIn !== undefined) {
    eventPatch.allowSelfCheckIn = updates.allowSelfCheckIn;
    cardPatch.allowSelfCheckIn = updates.allowSelfCheckIn;
  }
  if (updates.checkInCode !== undefined) {
    eventPatch.checkInCode = updates.checkInCode;
  }
  if (updates.status !== undefined) {
    eventPatch.status = updates.status;
    cardPatch.status = updates.status;
  }

  batch.update(doc(db, 'events', eventId), eventPatch);
  batch.update(doc(db, 'eventCards', eventId), cardPatch);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function deleteEventWithData(eventId: string, ownerId: string): Promise<void> {
  try {
    const attendeesSnap = await getDocs(
      query(
        collection(db, 'events', eventId, 'attendees'),
        where('ownerId', '==', ownerId),
        limit(500)
      )
    );
    const selfCheckinsSnap = await getDocs(
      query(
        collection(db, 'events', eventId, 'selfCheckins'),
        where('ownerId', '==', ownerId),
        limit(500)
      )
    );

    const refsToDelete = [
      ...attendeesSnap.docs.map((d) => d.ref),
      ...selfCheckinsSnap.docs.map((d) => d.ref),
    ];

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunk = refsToDelete.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'events', eventId));
    finalBatch.delete(doc(db, 'eventCards', eventId));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `events/${eventId}`);
  }
}

export async function addAttendeesBatch(
  eventId: string,
  ownerId: string,
  items: { name: string; email: string; organization: string }[]
): Promise<number> {
  if (items.length === 0) return 0;

  let added = 0;
  try {
    for (let i = 0; i < items.length; i += 400) {
      const chunk = items.slice(i, i + 400);
      const batch = writeBatch(db);
      const now = serverTimestamp();

      chunk.forEach((item) => {
        const cleanName = clampString(item.name, FIELD_LIMITS.NAME_MAX);
        if (!cleanName) return;

        const attendeeId = generateSafeId('att', 14);
        const passToken = generateSafeId('', 14);
        const cleanEmail = clampString(item.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
        const cleanOrg = clampString(item.organization, FIELD_LIMITS.ORG_MAX);

        batch.set(doc(db, 'events', eventId, 'attendees', attendeeId), {
          eventId,
          ownerId,
          name: cleanName,
          normalizedName: normalizeAttendeeName(cleanName),
          email: cleanEmail,
          organization: cleanOrg,
          passToken,
          status: 'pending',
          checkedInMethod: 'none',
          createdAt: now,
          updatedAt: now,
        });
        added++;
      });

      await batch.commit();
    }
    return added;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${eventId}/attendees`);
  }
}

export async function markAttendeePresent(
  eventId: string,
  attendeeId: string,
  method: Exclude<CheckInMethod, 'none'>,
  substitute?: { name: string; email?: string }
): Promise<void> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  const subName = substitute?.name ? clampString(substitute.name, FIELD_LIMITS.NAME_MAX) : '';
  const subEmail = substitute?.email
    ? clampString(substitute.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX)
    : '';

  try {
    const payload: Record<string, unknown> = {
      status: 'present',
      checkedInMethod: method,
      checkedInAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (subName) {
      payload.substituteName = subName;
      payload.substituteEmail = subEmail;
    }
    await updateDoc(doc(db, 'events', eventId, 'attendees', attendeeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignAttendeeSubstitute(
  eventId: string,
  attendeeId: string,
  substituteName: string,
  substituteEmail = ''
): Promise<void> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  const cleanSub = clampString(substituteName, FIELD_LIMITS.NAME_MAX);
  const cleanEmail = clampString(substituteEmail.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
  try {
    await updateDoc(doc(db, 'events', eventId, 'attendees', attendeeId), {
      substituteName: cleanSub,
      substituteEmail: cleanEmail,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateAttendeePassToken(
  eventId: string,
  attendeeId: string
): Promise<string> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  const nextToken = generateSafeId('', 14);
  try {
    await updateDoc(doc(db, 'events', eventId, 'attendees', attendeeId), {
      passToken: nextToken,
      updatedAt: serverTimestamp(),
    });
    return nextToken;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function undoAttendeeCheckIn(
  eventId: string,
  attendeeId: string
): Promise<void> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'attendees', attendeeId), {
      status: 'pending',
      checkedInMethod: 'none',
      checkedInAt: deleteField(),
      substituteName: '',
      substituteEmail: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAttendeeDetails(
  eventId: string,
  attendeeId: string,
  details: { name: string; email: string; organization: string }
): Promise<void> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  const cleanName = clampString(details.name, FIELD_LIMITS.NAME_MAX);
  if (!cleanName) return;

  try {
    await updateDoc(doc(db, 'events', eventId, 'attendees', attendeeId), {
      name: cleanName,
      normalizedName: normalizeAttendeeName(cleanName),
      email: clampString(details.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX),
      organization: clampString(details.organization, FIELD_LIMITS.ORG_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAttendee(eventId: string, attendeeId: string): Promise<void> {
  const path = `events/${eventId}/attendees/${attendeeId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'attendees', attendeeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteSelfCheckin(eventId: string, submissionId: string): Promise<void> {
  const path = `events/${eventId}/selfCheckins/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'selfCheckins', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchEventCard(eventId: string): Promise<EventCardRecord | null> {
  const path = `eventCards/${eventId}`;
  try {
    const snap = await getDoc(doc(db, 'eventCards', eventId));
    if (!snap.exists()) return null;
    return snap.data() as EventCardRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitSelfCheckinReceipt(
  eventId: string,
  ownerId: string,
  attendeeName: string,
  email: string,
  replacingName: string,
  checkInCode: string
): Promise<string> {
  const submissionId = generateSafeId('chk', 16);
  const path = `events/${eventId}/selfCheckins/${submissionId}`;
  const cleanName = clampString(attendeeName, FIELD_LIMITS.NAME_MAX) || 'Guest';
  const cleanReplacing = clampString(replacingName, FIELD_LIMITS.NAME_MAX);
  const cleanEmail = clampString(email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);

  try {
    await setDoc(doc(db, 'events', eventId, 'selfCheckins', submissionId), {
      eventId,
      ownerId,
      submissionId,
      attendeeName: cleanName,
      normalizedName: normalizeAttendeeName(cleanName),
      email: cleanEmail,
      replacingName: cleanReplacing,
      checkInCode: clampString(checkInCode, 32),
      checkedInAt: serverTimestamp(),
    });
    return submissionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function seedSampleEvent(ownerId: string, ownerEmail: string): Promise<string> {
  const eventId = await createEventWithCard({
    title: 'Product Engineering Quarterly Briefing',
    date: 'Today · 10:00 AM',
    location: 'Main Auditorium, Floor 3',
    description: 'Quarterly roadmap alignment and architecture review.',
    allowSelfCheckIn: true,
    ownerId,
    ownerEmail,
  });

  await addAttendeesBatch(eventId, ownerId, [
    { name: 'Elena Rostova', email: 'elena.rostova@example.com', organization: 'Platform Core' },
    { name: 'Marcus Vance', email: 'marcus.vance@example.com', organization: 'Design Systems' },
    { name: 'Priya Nair', email: 'priya.nair@example.com', organization: 'Data Infrastructure' },
    { name: 'David Kim', email: 'david.kim@example.com', organization: 'Mobile Client' },
    { name: 'Sofia Alvarez', email: 'sofia.alvarez@example.com', organization: 'Security & Trust' },
    { name: 'Liam OConnor', email: 'liam.oconnor@example.com', organization: 'Developer Experience' },
    { name: 'Hannah Abbott', email: 'hannah.abbott@example.com', organization: 'Product Operations' },
    { name: 'Noah Takahashi', email: 'noah.takahashi@example.com', organization: 'Cloud Reliability' },
  ]);

  return eventId;
}
