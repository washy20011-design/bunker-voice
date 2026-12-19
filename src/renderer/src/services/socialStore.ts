import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';

export type SocialUser = {
  uid: string;
  displayName: string;
  displayNameLower: string;
  photoURL: string;
  statusText: string;
  updatedAt: number;
};

export type SocialGroup = {
  id: string;
  name: string;
  roomId: string;
  memberUids: string[];
  memberNames: string[];
  createdBy: string;
  createdAt: number;
};

export type SocialMessage = {
  id: string;
  senderUid: string;
  senderName: string;
  senderPhoto: string;
  text: string;
  replyTo?: { senderName: string; preview: string } | null;
  forwardedFrom?: string | null;
  createdAt: number;
};

const FRIENDS_STORAGE_KEY = 'bunker-friends-v1';
const GROUPS_STORAGE_KEY = 'bunker-groups-v1';
const LOCAL_MSGS_PREFIX = 'bunker-social-msgs-';

export function makeDmRoomId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `DM-${sorted[0].slice(0, 8)}-${sorted[1].slice(0, 8)}`;
}

export function makeDmConvId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `dm_${sorted[0]}_${sorted[1]}`;
}

export function loadLocalFriends(): SocialUser[] {
  try {
    const raw = localStorage.getItem(FRIENDS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SocialUser[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalFriends(list: SocialUser[]): void {
  try {
    localStorage.setItem(FRIENDS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalGroups(): SocialGroup[] {
  try {
    const raw = localStorage.getItem(GROUPS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SocialGroup[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalGroups(list: SocialGroup[]): void {
  try {
    localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalSocialMessages(convId: string): SocialMessage[] {
  try {
    const raw = localStorage.getItem(LOCAL_MSGS_PREFIX + convId);
    return raw ? (JSON.parse(raw) as SocialMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalSocialMessages(convId: string, msgs: SocialMessage[]): void {
  try {
    localStorage.setItem(LOCAL_MSGS_PREFIX + convId, JSON.stringify(msgs.slice(-200)));
  } catch {
    // ignore storage errors
  }
}

export async function publishMyUserProfile(user: {
  uid: string;
  displayName: string;
  photoURL?: string;
  statusText?: string;
}): Promise<void> {
  if (!db || !isFirebaseConfigured || !user.uid || !user.displayName.trim()) return;
  const cleanName = user.displayName.trim().slice(0, 32);
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName: cleanName,
        displayNameLower: cleanName.toLowerCase(),
        photoURL: user.photoURL || '',
        statusText: user.statusText || 'В сети',
        updatedAt: Date.now(),
      },
      { merge: true },
    );
  } catch {
    // Firestore rules may reject offline/anon writes; fail silently
  }
}

export async function searchUsersByNickname(
  rawQuery: string,
  excludeUid?: string,
): Promise<SocialUser[]> {
  const q = rawQuery.trim().toLowerCase();
  if (!q || !db || !isFirebaseConfigured) return [];
  try {
    const usersCol = collection(db, 'users');
    const snap = await getDocs(
      query(
        usersCol,
        where('displayNameLower', '>=', q),
        where('displayNameLower', '<=', `${q}\uf8ff`),
        limit(20),
      ),
    );
    const out: SocialUser[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Partial<SocialUser>;
      if (!d.uid || !d.displayName) return;
      if (excludeUid && d.uid === excludeUid) return;
      out.push({
        uid: d.uid,
        displayName: d.displayName,
        displayNameLower: d.displayNameLower || d.displayName.toLowerCase(),
        photoURL: d.photoURL || '',
        statusText: d.statusText || 'В сети',
        updatedAt: d.updatedAt || Date.now(),
      });
    });
    return out;
  } catch {
    return [];
  }
}

export async function addFriendEntry(myUid: string, friend: SocialUser): Promise<SocialUser[]> {
  const current = loadLocalFriends();
  const exists = current.some((f) => f.uid === friend.uid);
  const next = exists ? current.map((f) => (f.uid === friend.uid ? friend : f)) : [friend, ...current];
  saveLocalFriends(next);

  if (db && isFirebaseConfigured && myUid) {
    try {
      await setDoc(doc(db, 'users', myUid, 'friends', friend.uid), friend, { merge: true });
    } catch {
      // keep local copy if offline
    }
  }
  return next;
}

export async function createGroupConversation(
  myUid: string,
  myName: string,
  groupName: string,
  members: SocialUser[],
): Promise<SocialGroup> {
  const cleanName = groupName.trim().slice(0, 40) || 'Новая группа';
  const id = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const roomId = `GRP-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const memberUids = Array.from(new Set([myUid, ...members.map((m) => m.uid)]));
  const memberNames = Array.from(new Set([myName, ...members.map((m) => m.displayName)]));
  const group: SocialGroup = {
    id,
    name: cleanName,
    roomId,
    memberUids,
    memberNames,
    createdBy: myUid,
    createdAt: Date.now(),
  };

  const next = [group, ...loadLocalGroups()];
  saveLocalGroups(next);

  if (db && isFirebaseConfigured && myUid) {
    try {
      await setDoc(doc(db, 'socialGroups', id), group);
    } catch {
      // keep local group if offline
    }
  }
  return group;
}

export function subscribeFriends(
  myUid: string,
  callback: (friends: SocialUser[]) => void,
): Unsubscribe {
  callback(loadLocalFriends());
  if (!db || !isFirebaseConfigured || !myUid) return () => undefined;
  try {
    return onSnapshot(
      collection(db, 'users', myUid, 'friends'),
      (snap) => {
        const list: SocialUser[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as Partial<SocialUser>;
          if (d.uid && d.displayName) {
            list.push({
              uid: d.uid,
              displayName: d.displayName,
              displayNameLower: d.displayNameLower || d.displayName.toLowerCase(),
              photoURL: d.photoURL || '',
              statusText: d.statusText || 'В сети',
              updatedAt: d.updatedAt || Date.now(),
            });
          }
        });
        const merged = list.length > 0 ? list : loadLocalFriends();
        saveLocalFriends(merged);
        callback(merged);
      },
      () => undefined,
    );
  } catch {
    return () => undefined;
  }
}

export function subscribeGroups(
  myUid: string,
  callback: (groups: SocialGroup[]) => void,
): Unsubscribe {
  callback(loadLocalGroups());
  if (!db || !isFirebaseConfigured || !myUid) return () => undefined;
  try {
    const q = query(collection(db, 'socialGroups'), where('memberUids', 'array-contains', myUid));
    return onSnapshot(
      q,
      (snap) => {
        const list: SocialGroup[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as Partial<SocialGroup>;
          if (d.id && d.name && d.roomId) {
            list.push({
              id: d.id,
              name: d.name,
              roomId: d.roomId,
              memberUids: d.memberUids || [],
              memberNames: d.memberNames || [],
              createdBy: d.createdBy || myUid,
              createdAt: d.createdAt || Date.now(),
            });
          }
        });
        list.sort((a, b) => b.createdAt - a.createdAt);
        const merged = list.length > 0 ? list : loadLocalGroups();
        saveLocalGroups(merged);
        callback(merged);
      },
      () => undefined,
    );
  } catch {
    return () => undefined;
  }
}

export function subscribeConversationMessages(
  convId: string,
  callback: (msgs: SocialMessage[]) => void,
): Unsubscribe {
  callback(loadLocalSocialMessages(convId));
  if (!db || !isFirebaseConfigured || !convId) return () => undefined;
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(150),
    );
    return onSnapshot(
      q,
      (snap) => {
        const msgs: SocialMessage[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as Partial<SocialMessage>;
          if (!d.text && !d.forwardedFrom) return;
          msgs.push({
            id: docSnap.id,
            senderUid: d.senderUid || '',
            senderName: d.senderName || 'Участник',
            senderPhoto: d.senderPhoto || '',
            text: d.text || '',
            replyTo: d.replyTo || null,
            forwardedFrom: d.forwardedFrom || null,
            createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
          });
        });
        saveLocalSocialMessages(convId, msgs);
        callback(msgs);
      },
      () => undefined,
    );
  } catch {
    return () => undefined;
  }
}

export async function sendConversationMessage(
  convId: string,
  msg: Omit<SocialMessage, 'id' | 'createdAt'>,
): Promise<void> {
  const localMsg: SocialMessage = {
    ...msg,
    id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
  };
  const prev = loadLocalSocialMessages(convId);
  saveLocalSocialMessages(convId, [...prev, localMsg]);

  if (db && isFirebaseConfigured && convId) {
    try {
      await addDoc(collection(db, 'conversations', convId, 'messages'), {
        ...msg,
        createdAt: Date.now(),
        ts: serverTimestamp(),
      });
    } catch {
      // local message already saved
    }
  }
}
