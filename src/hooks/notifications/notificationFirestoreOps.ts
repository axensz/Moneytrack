import {
  collection,
  doc,
  documentId,
  getDocs,
  limit as firestoreLimit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../../lib/firebaseDb';
import { RULE_SAFE_SIMPLE_WRITE_LIMIT } from '../../config/firestoreLimits';
import type { Notification } from '../../types/finance';
import { ensureDate } from '../../utils/dateUtils';
import { stripUndefined } from '../../utils/firestoreHelpers';
import { logger } from '../../utils/logger';
import {
  advanceVersionedNotification,
  getEventStageRank,
  isVersionedEventCandidate,
  isVersionedNotification,
} from '../../utils/notificationEventLifecycle';
import {
  decodeNotificationDocument,
  effectiveEventStageRank,
  generateNotificationDedupeDocId,
  isVersionedStoredDocument,
  MAX_NOTIFICATIONS,
  READ_PAGE_SIZE,
  releaseEventStageReservation,
  type EventStageState,
  type NotificationBatchOp,
  type StoredNotificationDocument,
} from './notificationStoreHelpers';

export async function readAllNotificationDocuments(
  userId: string | null
): Promise<StoredNotificationDocument[]> {
  if (!userId) return [];

  const notificationsRef = collection(db, `users/${userId}/notifications`);
  const documents: StoredNotificationDocument[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;

  while (true) {
    const pageQuery = cursor
      ? query(
          notificationsRef,
          orderBy(documentId()),
          startAfter(cursor),
          firestoreLimit(READ_PAGE_SIZE)
        )
      : query(
          notificationsRef,
          orderBy(documentId()),
          firestoreLimit(READ_PAGE_SIZE)
        );
    const snapshot = await getDocs(pageQuery);

    snapshot.docs.forEach((notificationDoc) => {
      const data = notificationDoc.data();
      documents.push({
        id: notificationDoc.id,
        isRead: data.isRead === true,
        createdAt: data.createdAt ? ensureDate(data.createdAt) : undefined,
        schemaVersion: data.schemaVersion,
        revision: data.revision,
        readRevision: data.readRevision,
      });
    });

    if (snapshot.docs.length < READ_PAGE_SIZE) break;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }

  return documents;
}

export async function commitNotificationBatches(
  userId: string,
  operations: readonly NotificationBatchOp[]
): Promise<void> {
  for (let i = 0; i < operations.length; i += RULE_SAFE_SIMPLE_WRITE_LIMIT) {
    const chunk = operations.slice(i, i + RULE_SAFE_SIMPLE_WRITE_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((op) => {
      const ref = doc(db, `users/${userId}/notifications`, op.id);
      if (op.type === 'delete') {
        batch.delete(ref);
      } else if (op.data) {
        batch.update(ref, op.data);
      }
    });
    await batch.commit();
  }
}

export async function pruneOldFirestoreNotifications(
  userId: string,
  cutoffDate: Date
): Promise<void> {
  try {
    const storedNotifications = await readAllNotificationDocuments(userId);
    const operations: NotificationBatchOp[] = storedNotifications
      .filter((notification) => (
        !isVersionedStoredDocument(notification)
        && notification.createdAt
        && notification.createdAt < cutoffDate
      ))
      .map((notification) => ({ type: 'delete' as const, id: notification.id }));

    await commitNotificationBatches(userId, operations);
    if (operations.length > 0) {
      logger.info(`Pruned ${operations.length} old notifications`);
    }
  } catch (error) {
    logger.error('Failed to prune old notifications', error);
  }
}

export async function dismissVersionedNotificationInFirestore(
  userId: string,
  id: string,
  revision: number,
  now: Date
): Promise<boolean> {
  const ref = doc(db, `users/${userId}/notifications`, id);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) return false;
    const persisted = { ...snapshot.data(), id } as Notification;
    if (!isVersionedNotification(persisted) || persisted.revision !== revision) return false;
    transaction.update(ref, { dismissedRevision: revision, dismissedAt: now });
    return true;
  });
}

async function commitVersionedFirestoreTransaction(
  userId: string,
  id: string,
  candidate: Notification,
  candidateStageRank: number
): Promise<{ written: boolean; stageRank: number }> {
  return runTransaction(db, async (transaction) => {
    const ref = doc(db, `users/${userId}/notifications`, id);
    const snapshot = await transaction.get(ref);
    const persisted = snapshot.exists()
      ? decodeNotificationDocument(id, snapshot.data() as Record<string, unknown>)
      : undefined;
    const nextPersisted = advanceVersionedNotification(persisted, candidate);
    if (nextPersisted === persisted) {
      return {
        written: false,
        stageRank: persisted ? getEventStageRank(persisted) ?? 0 : 0,
      };
    }

    transaction.set(ref, stripUndefined({ ...nextPersisted, id: undefined }));
    return { written: true, stageRank: candidateStageRank };
  });
}

export interface AddNotificationInput {
  userId: string | null;
  notification: Omit<Notification, 'id' | 'createdAt'>;
  firestoreNotificationsRef: React.MutableRefObject<Notification[]>;
  localNotificationsRef: React.MutableRefObject<Notification[]>;
  eventStageStatesRef: React.MutableRefObject<Map<string, EventStageState>>;
  setLocalNotifications: React.Dispatch<React.SetStateAction<Notification[]>>;
}

function tryReserveEventStage(input: {
  current: Notification | undefined;
  candidate: Notification;
  states: Map<string, EventStageState>;
}) {
  const { current, candidate, states } = input;
  const candidateStageRank = getEventStageRank(candidate);
  if (candidateStageRank === null) return null;

  const eventKey = candidate.eventKey!;
  const rawStageRank = current ? getEventStageRank(current) ?? 0 : 0;
  let stageState = states.get(eventKey);
  if (!stageState) {
    stageState = { confirmed: rawStageRank, pending: new Map() };
    states.set(eventKey, stageState);
  } else {
    stageState.confirmed = Math.max(stageState.confirmed, rawStageRank);
  }

  const reactivatesCurrent = current?.lifecycleStatus === 'resolved'
    && candidate.lifecycleStatus !== 'resolved'
    && candidateStageRank === rawStageRank;
  const shouldSkip = reactivatesCurrent
    ? stageState.pending.size > 0 || stageState.confirmed > rawStageRank
    : candidateStageRank <= effectiveEventStageRank(stageState);
  if (shouldSkip) return null;

  const reservation = Symbol(eventKey);
  stageState.pending.set(reservation, candidateStageRank);
  return { eventKey, rawStageRank, candidateStageRank, stageState, reservation };
}

async function addVersionedNotification(
  input: AddNotificationInput,
  now: Date
): Promise<boolean> {
  const {
    userId, notification, firestoreNotificationsRef, localNotificationsRef,
    eventStageStatesRef, setLocalNotifications,
  } = input;
  const currentList = userId ? firestoreNotificationsRef.current : localNotificationsRef.current;
  const current = currentList.find((existing) => (
    isVersionedNotification(existing) && existing.eventKey === notification.eventKey
  ));
  const candidate = { ...notification, createdAt: now, updatedAt: now } as Notification;
  delete candidate.revision;

  const reserved = tryReserveEventStage({
    current, candidate, states: eventStageStatesRef.current,
  });
  if (!reserved) return false;

  const { eventKey, rawStageRank, candidateStageRank, stageState, reservation } = reserved;
  const release = (confirmedStageRank?: number) => releaseEventStageReservation({
    states: eventStageStatesRef.current,
    eventKey, state: stageState, reservation, rawStageRank, confirmedStageRank,
  });

  const next = advanceVersionedNotification(current, candidate);
  if (next === current) {
    release();
    return false;
  }

  const id = current?.id ?? generateNotificationDedupeDocId(notification);
  if (userId) {
    try {
      const result = await commitVersionedFirestoreTransaction(
        userId, id, candidate, candidateStageRank
      );
      release(result.stageRank);
      return result.written;
    } catch (error) {
      release();
      throw error;
    }
  }

  const stored: Notification = { ...next, id };
  const updated = [stored, ...localNotificationsRef.current.filter((existing) => existing.id !== id)]
    .slice(0, MAX_NOTIFICATIONS);
  localNotificationsRef.current = updated;
  setLocalNotifications(updated);
  release(candidateStageRank);
  return true;
}

export async function executeAddNotification(input: AddNotificationInput): Promise<boolean> {
  const {
    userId,
    notification,
    firestoreNotificationsRef,
    localNotificationsRef,
    setLocalNotifications,
  } = input;
  const now = new Date();
  if (isVersionedEventCandidate(notification as Notification)) {
    return addVersionedNotification(input, now);
  }

  const docId = generateNotificationDedupeDocId(notification);
  if (userId) {
    try {
      if (firestoreNotificationsRef.current.some(n => n.id === docId)) return false;
      await setDoc(doc(db, `users/${userId}/notifications`, docId), {
        ...notification,
        createdAt: now,
      });
      return true;
    } catch (error) {
      logger.error('Failed to add notification', error);
      throw error;
    }
  }

  if (localNotificationsRef.current.some(n => n.id === docId)) return false;
  const newNotification: Notification = { ...notification, id: docId, createdAt: now };
  const updated = [newNotification, ...localNotificationsRef.current].slice(0, MAX_NOTIFICATIONS);
  setLocalNotifications(updated);
  return true;
}
