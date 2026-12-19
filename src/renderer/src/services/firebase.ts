import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { firebaseConfig, isFirebaseConfigured } from '../../../../firebase-config.js';

export type AuthUserInfo = {
  uid: string;
  isAnonymous: boolean;
  displayName: string;
  email: string;
  photoURL: string;
  providerIds: string[];
};

let firebaseApp: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;
let authPromise: Promise<string> | null = null;

if (isFirebaseConfigured) {
  firebaseApp = initializeApp(firebaseConfig);
  auth = getAuth(firebaseApp);
  db = getFirestore(firebaseApp);
  void getRedirectResult(auth).catch(() => undefined);
} else {
  console.warn('Firebase is not configured. Fill firebase-config.js before joining rooms.');
}

function mapAuthUser(user: User | null): AuthUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    isAnonymous: user.isAnonymous,
    displayName: user.displayName ?? '',
    email: user.email ?? '',
    photoURL: user.photoURL ?? '',
    providerIds: user.providerData.map((p) => p.providerId),
  };
}

export function formatFirebaseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('auth/configuration-not-found')) {
    return 'В Firebase Console не включён Authentication (Get started → Anonymous / Google / Email).';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'В Firebase Console → Authentication → Sign-in method нужно включить выбранный способ входа.';
  }
  if (raw.includes('auth/popup-closed-by-user') || raw.includes('auth/cancelled-popup-request')) {
    return 'Вход через Google отменён.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'Домен не добавлен в Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Неверный текущий пароль или email.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'Этот email уже используется другим аккаунтом.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Пароль слишком короткий (минимум 6 символов).';
  }
  if (raw.includes('auth/requires-recent-login')) {
    return 'Для смены данных требуется ввести текущий пароль.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Некорректный формат email.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Нет прав Firestore: обновите правила из firestore.rules и нажмите Publish.';
  }
  return raw;
}

export function subscribeAuthUser(callback: (user: AuthUserInfo | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => undefined;
  }
  return onAuthStateChanged(auth, (user) => {
    callback(mapAuthUser(user));
  });
}

export async function ensureAnonymousAuth(): Promise<string> {
  if (!auth) {
    throw new Error('Firebase не настроен. Проверьте firebase-config.js.');
  }
  if (auth.currentUser) {
    return auth.currentUser.uid;
  }
  if (!authPromise) {
    const firebaseAuth = auth;
    authPromise = new Promise<string>((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(
        firebaseAuth,
        (user) => {
          unsubscribe();
          if (user) {
            resolve(user.uid);
            return;
          }
          signInAnonymously(firebaseAuth)
            .then((credential) => resolve(credential.user.uid))
            .catch((error) => {
              authPromise = null;
              reject(new Error(formatFirebaseError(error)));
            });
        },
        (error) => {
          unsubscribe();
          authPromise = null;
          reject(new Error(formatFirebaseError(error)));
        },
      );
    });
  }
  return authPromise;
}

export async function signInAsGuest(): Promise<AuthUserInfo> {
  if (!auth) {
    throw new Error('Firebase не настроен. Проверьте firebase-config.js.');
  }
  if (auth.currentUser?.isAnonymous) {
    return mapAuthUser(auth.currentUser)!;
  }
  if (auth.currentUser) {
    await signOut(auth);
  }
  authPromise = null;
  const cred = await signInAnonymously(auth).catch((error) => {
    throw new Error(formatFirebaseError(error));
  });
  authPromise = Promise.resolve(cred.user.uid);
  return mapAuthUser(cred.user)!;
}

export async function signInWithEmailAccount(email: string, password: string): Promise<AuthUserInfo> {
  if (!auth) {
    throw new Error('Firebase не настроен. Проверьте firebase-config.js.');
  }
  const userCred = await signInWithEmailAndPassword(auth, email.trim(), password).catch((err) => {
    throw new Error(formatFirebaseError(err));
  });
  authPromise = Promise.resolve(userCred.user.uid);
  return mapAuthUser(userCred.user)!;
}

export async function registerWithEmailAccount(
  email: string,
  password: string,
  displayName: string,
): Promise<AuthUserInfo> {
  if (!auth) {
    throw new Error('Firebase не настроен. Проверьте firebase-config.js.');
  }
  const userCred = await createUserWithEmailAndPassword(auth, email.trim(), password).catch((err) => {
    throw new Error(formatFirebaseError(err));
  });
  if (displayName.trim()) {
    await updateProfile(userCred.user, { displayName: displayName.trim().slice(0, 32) }).catch(() => undefined);
  }
  authPromise = Promise.resolve(userCred.user.uid);
  return mapAuthUser(userCred.user)!;
}

export async function updateFirebaseDisplayName(displayName: string): Promise<void> {
  if (!auth?.currentUser) return;
  const clean = displayName.trim().slice(0, 32);
  if (!clean) return;
  await updateProfile(auth.currentUser, { displayName: clean }).catch((err) => {
    throw new Error(formatFirebaseError(err));
  });
}

export async function changeFirebaseEmail(newEmail: string, currentPassword: string): Promise<void> {
  const user = auth?.currentUser;
  if (!user || !user.email) {
    throw new Error('Смена email доступна для аккаунтов с входом по email и паролю.');
  }
  if (!currentPassword) {
    throw new Error('Введите текущий пароль для подтверждения.');
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, cred);
    await verifyBeforeUpdateEmail(user, newEmail.trim());
  } catch (err) {
    throw new Error(formatFirebaseError(err));
  }
}

export async function changeFirebasePassword(newPassword: string, currentPassword: string): Promise<void> {
  const user = auth?.currentUser;
  if (!user || !user.email) {
    throw new Error('Смена пароля доступна для аккаунтов с входом по email и паролю.');
  }
  if (!currentPassword) {
    throw new Error('Введите текущий пароль для подтверждения.');
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPassword);
  } catch (err) {
    throw new Error(formatFirebaseError(err));
  }
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  if (!auth) {
    throw new Error('Firebase не настроен.');
  }
  await sendPasswordResetEmail(auth, email.trim()).catch((err) => {
    throw new Error(formatFirebaseError(err));
  });
}

export async function signInWithGoogleAccount(): Promise<AuthUserInfo> {
  if (!auth) {
    throw new Error('Firebase не настроен. Проверьте firebase-config.js.');
  }

  if (window.bunker?.signInWithGoogle) {
    const res = await window.bunker.signInWithGoogle({
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      appId: firebaseConfig.appId,
    });
    if (!res.ok) {
      if (res.cancelled) throw new Error('Вход через Google отменён.');
      throw new Error(res.error ?? 'Не удалось войти через Google.');
    }
    const credential = GoogleAuthProvider.credential(res.idToken ?? null, res.accessToken ?? null);
    const userCred = await signInWithCredential(auth, credential).catch((err) => {
      throw new Error(formatFirebaseError(err));
    });
    authPromise = Promise.resolve(userCred.user.uid);
    return mapAuthUser(userCred.user)!;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const userCred = await signInWithPopup(auth, provider);
    authPromise = Promise.resolve(userCred.user.uid);
    return mapAuthUser(userCred.user)!;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (
      raw.includes('auth/popup-blocked') ||
      raw.includes('auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, provider);
      throw new Error('Перенаправление на вход через Google...');
    }
    throw new Error(formatFirebaseError(err));
  }
}

export async function signOutToGuest(): Promise<void> {
  if (!auth) return;
  authPromise = null;
  await signOut(auth);
  await ensureAnonymousAuth().catch(() => undefined);
}

export { auth, db, firebaseApp, isFirebaseConfigured };
