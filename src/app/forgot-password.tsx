import { Link } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PrimaryButton } from '@/components/ui/primary-button';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/hooks/use-theme';

export default function ForgotPasswordScreen() {
  const theme = useTheme();
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    setSent(false);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to send a password reset email. Try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <Text style={styles.eyebrow}>ACCOUNT RECOVERY</Text>
        <Text style={[styles.heading, { color: theme.text }]}>Reset your password</Text>
        <Text style={[styles.description, { color: theme.textSecondary }]}>
          Enter your account email and we’ll send a password reset link.
        </Text>
        <Text style={[styles.label, { color: theme.text }]}>Email</Text>
        <TextInput
          accessibilityLabel="Email"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={theme.textSecondary}
          style={[
            styles.input,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.backgroundSelected,
              color: theme.text,
            },
          ]}
          value={email}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        {sent ? (
          <Text accessibilityRole="status" style={styles.success}>
            If an account exists for this address, a reset email has been sent.
          </Text>
        ) : null}
        <PrimaryButton busy={busy} onPress={() => void submit()} title="Send reset link" />
        <Link href="/login" asChild>
          <Pressable accessibilityRole="link" style={styles.backLink}>
            <Text style={styles.linkText}>Back to sign in</Text>
          </Pressable>
        </Link>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 36,
    gap: 14,
  },
  eyebrow: {
    color: '#127C8A',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  heading: {
    fontSize: 28,
    fontWeight: '800',
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  error: {
    color: '#B42318',
    backgroundColor: '#FEECEB',
    borderRadius: 12,
    padding: 12,
  },
  success: {
    color: '#147A4A',
    backgroundColor: '#E4F6EE',
    borderRadius: 12,
    padding: 12,
  },
  backLink: {
    alignSelf: 'center',
    paddingVertical: 10,
  },
  linkText: {
    color: '#127C8A',
    fontSize: 14,
    fontWeight: '700',
  },
});
