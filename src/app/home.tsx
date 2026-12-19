import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';

import { AuthLoadingScreen } from '@/components/auth/loading-screen';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/hooks/use-theme';
import {
  registerForFcmToken,
  saveFcmToken,
} from '@/services/firebase/push-notifications';

export default function HomeScreen() {
  const { authError, isLoading, signOut, user } = useAuth();
  const theme = useTheme();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState<string | null>(null);
  const [isRegisteringNotifications, setIsRegisteringNotifications] = useState(false);

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  async function handleSignOut() {
    setLogoutError(null);
    setIsSigningOut(true);

    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Unable to sign out. Try again.');
    } finally {
      setIsSigningOut(false);
    }
  }

  async function handleEnableNotifications(userId: string) {
    setNotificationMessage(null);
    setIsRegisteringNotifications(true);
    try {
      const token = await registerForFcmToken();
      await saveFcmToken(userId, token);
      setNotificationMessage('Order and service notifications are enabled on this Android device.');
    } catch (error) {
      setNotificationMessage(
        error instanceof Error
          ? error.message
          : 'Push notifications are unavailable. You can still check updates in your order history.'
      );
    } finally {
      setIsRegisteringNotifications(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Text style={styles.brandInitial}>C</Text>
          </View>
          <Text style={[styles.brandName, { color: theme.text }]}>CALIFNCO</Text>
        </View>

        <View style={[styles.welcomeCard, { backgroundColor: theme.backgroundElement }]}>
          <Text style={styles.eyebrow}>YOUR ACCOUNT</Text>
          <Text style={[styles.heading, { color: theme.text }]}>Welcome,</Text>
          <Text style={[styles.name, { color: theme.text }]} numberOfLines={2}>
            {user.displayName}
          </Text>
          <View style={styles.roleBadge}>
            <Text style={styles.roleText}>{user.role === 'dealer' ? 'Dealer' : 'Customer'}</Text>
          </View>
          <Text style={[styles.accountEmail, { color: theme.textSecondary }]}>{user.email}</Text>
        </View>

        {user.requestedRole === 'dealer' && !user.dealerApproved ? (
          <Text style={styles.notice}>
            {user.dealerStatus === 'approved'
              ? 'Your dealer account is approved. Sign out and back in to refresh dealer access.'
              : user.dealerStatus === 'rejected'
                ? 'Your dealer request was not approved. You can continue shopping at retail prices.'
                : 'Your dealer application is pending review. Retail pricing remains active until approval.'}
          </Text>
        ) : null}
        {authError ? (
          <Text accessibilityRole="alert" style={styles.notice}>
            {authError}
          </Text>
        ) : null}
        {logoutError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {logoutError}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/catalog')}
          style={({ pressed }) => [styles.catalogButton, pressed && styles.pressed]}>
          <Text style={styles.catalogButtonText}>Explore the product catalogue</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/cart')}
          style={({ pressed }) => [styles.cartButton, pressed && styles.pressed]}>
          <Text style={styles.cartButtonText}>View your cart</Text>
        </Pressable>

        <View style={styles.accountActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/orders')}
            style={styles.accountAction}>
            <Text style={styles.accountActionText}>Order history</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/services')}
            style={styles.accountAction}>
            <Text style={styles.accountActionText}>Book a service</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/addresses')}
            style={styles.accountAction}>
            <Text style={styles.accountActionText}>Saved addresses</Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: isRegisteringNotifications,
            busy: isRegisteringNotifications,
          }}
          disabled={isRegisteringNotifications}
          onPress={() => void handleEnableNotifications(user.uid)}
          style={({ pressed }) => [
            styles.notificationButton,
            pressed && styles.pressed,
            isRegisteringNotifications && styles.disabled,
          ]}>
          <Text style={styles.notificationButtonText}>
            {isRegisteringNotifications ? 'Enabling notifications…' : 'Enable order notifications'}
          </Text>
        </Pressable>
        {notificationMessage ? (
          <Text accessibilityRole="alert" style={styles.notificationMessage}>
            {notificationMessage}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSigningOut, busy: isSigningOut }}
          disabled={isSigningOut}
          onPress={handleSignOut}
          style={({ pressed }) => [styles.signOutButton, pressed && styles.pressed]}>
          <Text style={styles.signOutText}>{isSigningOut ? 'Signing out…' : 'Sign out'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 36,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandInitial: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
  },
  brandName: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2,
  },
  welcomeCard: {
    borderRadius: 24,
    padding: 24,
  },
  eyebrow: {
    color: '#127C8A',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 16,
  },
  heading: {
    fontSize: 28,
    fontWeight: '600',
  },
  name: {
    fontSize: 32,
    fontWeight: '800',
    marginTop: 4,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    marginTop: 20,
    borderRadius: 99,
    backgroundColor: '#DDF3F1',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  roleText: {
    color: '#116B72',
    fontSize: 13,
    fontWeight: '700',
  },
  accountEmail: {
    fontSize: 14,
    marginTop: 14,
  },
  notice: {
    color: '#805B00',
    backgroundColor: '#FFF5D6',
    borderRadius: 12,
    padding: 12,
    marginTop: 18,
  },
  error: {
    color: '#B42318',
    backgroundColor: '#FEECEB',
    borderRadius: 12,
    padding: 12,
    marginTop: 18,
  },
  signOutButton: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#127C8A',
    marginTop: 12,
  },
  catalogButton: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    backgroundColor: '#127C8A',
    marginTop: 24,
  },
  catalogButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  cartButton: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D9E3E7',
    marginTop: 12,
  },
  cartButtonText: {
    color: '#475467',
    fontSize: 15,
    fontWeight: '700',
  },
  accountActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  accountAction: {
    flexGrow: 1,
    minWidth: '30%',
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D9E3E7',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  accountActionText: {
    color: '#475467',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  notificationButton: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: '#E8F4F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  notificationButtonText: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  notificationMessage: {
    color: '#475467',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 8,
    textAlign: 'center',
  },
  disabled: { opacity: 0.6 },
  signOutText: {
    color: '#127C8A',
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
});
