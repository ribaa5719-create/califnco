import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export function NotificationBridge() {
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      if (!data) {
        return;
      }
      const type = data.type;
      const referenceId = data.referenceId;

      if (type === 'order' || type === 'payment') {
        if (typeof referenceId === 'string') {
          router.push({ pathname: '/orders/[id]', params: { id: referenceId } });
        } else {
          router.push('/orders');
        }
      } else if (type === 'service') {
        router.push('/services');
      }
    });

    return () => subscription.remove();
  }, []);

  return null;
}
