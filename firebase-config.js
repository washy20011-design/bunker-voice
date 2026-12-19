// Fill these values from Firebase Console > Project settings > Web app.
// Firestore rules must restrict access to authenticated/authorized room members.
export const firebaseConfig = {
  apiKey: 'AIzaSyB_wMsevxvxkNmuuI6MAcG8g9KMRI4sS-c',
  authDomain: 'bunker-10.firebaseapp.com',
  projectId: 'bunker-10',
  storageBucket: 'bunker-10.firebasestorage.app',
  messagingSenderId: '453904789550',
  appId: '1:453904789550:web:c10405b337dc0fdc5c2fbf',
  measurementId: 'G-9XFTX66H5F',
};

export const isFirebaseConfigured = !Object.entries(firebaseConfig)
  .filter(([key]) => key !== 'measurementId')
  .some(([, value]) => !value || value.startsWith('YOUR_'));
