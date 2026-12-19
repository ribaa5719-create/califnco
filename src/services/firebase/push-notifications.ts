import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { doc, setDoc } from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

export async function registerForFcmToken(): Promise<string> {
  if (Platform.OS !== 'android') {
    throw new Error('FCM device-token registration is only supported on Android.');
  }

  await Notifications.setNotificationChannelAsync('orders-and-service', {
    name: 'Orders and service updates',
    importance: AndroidImportance.DEFAULT,
  });

  const currentPermission = await Notifications.getPermissionsAsync();
  const permission =
    currentPermission.status === 'granted'
      ? currentPermission
      : await Notifications.requestPermissionsAsync();

  if (permission.status !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const devicePushToken = await Notifications.getDevicePushTokenAsync();
  return devicePushToken.data;
}

export async function saveFcmToken(userId: string, token: string): Promise<void> {
  if (!userId || !token) {
    throw new Error('A signed-in user and valid device token are required.');
  }
  const { firestore } = initializeFirebaseClient();
  const deviceId = encodeURIComponent(token);
  await setDoc(doc(firestore, 'users', userId, 'devices', deviceId), {
    token,
    platform: 'android',
    updatedAt: new Date().toISOString(),
  });
}
