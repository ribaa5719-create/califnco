import { Link } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/ui/primary-button';
import { useTheme } from '@/hooks/use-theme';

type AuthFormMode = 'login' | 'register';
type AuthFormField = 'fullName' | 'email' | 'password' | 'confirmPassword';
type AuthFormValues = Record<AuthFormField, string>;
type FieldErrors = Partial<Record<AuthFormField, string>>;
type RequestedRole = 'customer' | 'dealer';

interface AuthFormProps {
  mode: AuthFormMode;
  initialError?: string | null;
  onSubmit: (
    values: Pick<AuthFormValues, 'fullName' | 'email' | 'password'> & {
      requestedRole: RequestedRole;
    }
  ) => Promise<void>;
}

interface AuthFieldProps {
  label: string;
  value: string;
  placeholder: string;
  error?: string;
  onChangeText: (value: string) => void;
  secure?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
}

function AuthField({
  label,
  value,
  placeholder,
  error,
  onChangeText,
  secure = false,
  keyboardType,
  autoCapitalize = 'none',
}: AuthFieldProps) {
  const theme = useTheme();
  const [passwordVisible, setPasswordVisible] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <View
        style={[
          styles.inputShell,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: error ? '#D92D20' : theme.backgroundSelected,
          },
        ]}>
        <TextInput
          accessibilityLabel={label}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          keyboardType={keyboardType}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.textSecondary}
          returnKeyType="done"
          secureTextEntry={secure && !passwordVisible}
          style={[styles.input, { color: theme.text }]}
          value={value}
        />
        {secure ? (
          <Pressable
            accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setPasswordVisible((visible) => !visible)}
            style={styles.passwordToggle}>
            <Text style={styles.passwordToggleText}>{passwordVisible ? 'Hide' : 'Show'}</Text>
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function AuthForm({ mode, initialError, onSubmit }: AuthFormProps) {
  const theme = useTheme();
  const [values, setValues] = useState<AuthFormValues>({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requestedRole, setRequestedRole] = useState<RequestedRole>('customer');
  const isRegistration = mode === 'register';

  function updateField(field: AuthFormField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setServerError(null);
  }

  function validate(): boolean {
    const errors: FieldErrors = {};
    const email = values.email.trim();

    if (isRegistration && !values.fullName.trim()) {
      errors.fullName = 'Enter your full name.';
    }
    if (!email) {
      errors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!values.password) {
      errors.password = 'Enter your password.';
    } else if (isRegistration && values.password.length < 6) {
      errors.password = 'Use at least 6 characters.';
    }
    if (isRegistration && !values.confirmPassword) {
      errors.confirmPassword = 'Confirm your password.';
    } else if (isRegistration && values.confirmPassword !== values.password) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit() {
    setServerError(null);
    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
        requestedRole,
      });
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Unable to continue. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoidingView}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.container}>
            <View style={styles.brandRow}>
              <View style={styles.brandMark}>
                <Text style={styles.brandInitial}>C</Text>
              </View>
              <Text style={[styles.brandName, { color: theme.text }]}>CALIFNCO</Text>
            </View>

            <Text style={styles.eyebrow}>PURE WATER. EVERY DAY.</Text>
            <Text style={[styles.heading, { color: theme.text }]}>
              {isRegistration ? 'Create your account' : 'Welcome back'}
            </Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              {isRegistration
                ? 'Sign up to get started with Califnco.'
                : 'Sign in to continue to your Califnco account.'}
            </Text>

            <View style={styles.form}>
              {isRegistration ? (
                <AuthField
                  autoCapitalize="words"
                  error={fieldErrors.fullName}
                  label="Full name"
                  onChangeText={(value) => updateField('fullName', value)}
                  placeholder="Your name"
                  value={values.fullName}
                />
              ) : null}
              {isRegistration ? (
                <View style={styles.accountType}>
                  <Text style={[styles.label, { color: theme.text }]}>Account type</Text>
                  <View style={styles.accountTypeOptions}>
                    {(['customer', 'dealer'] as const).map((role) => (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: requestedRole === role }}
                        key={role}
                        onPress={() => setRequestedRole(role)}
                        style={[
                          styles.accountTypeOption,
                          requestedRole === role && styles.accountTypeOptionActive,
                        ]}>
                        <Text
                          style={[
                            styles.accountTypeText,
                            requestedRole === role && styles.accountTypeTextActive,
                          ]}>
                          {role === 'customer' ? 'Customer' : 'Dealer'}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {requestedRole === 'dealer' ? (
                    <Text style={[styles.accountTypeNote, { color: theme.textSecondary }]}>
                      Dealer access and wholesale prices require approval.
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <AuthField
                autoCapitalize="none"
                error={fieldErrors.email}
                keyboardType="email-address"
                label="Email"
                onChangeText={(value) => updateField('email', value)}
                placeholder="you@example.com"
                value={values.email}
              />
              <AuthField
                error={fieldErrors.password}
                label="Password"
                onChangeText={(value) => updateField('password', value)}
                placeholder="Enter your password"
                secure
                value={values.password}
              />
              {isRegistration ? (
                <AuthField
                  error={fieldErrors.confirmPassword}
                  label="Confirm password"
                  onChangeText={(value) => updateField('confirmPassword', value)}
                  placeholder="Re-enter your password"
                  secure
                  value={values.confirmPassword}
                />
              ) : null}
              {!isRegistration ? (
                <Link href="/forgot-password" asChild>
                  <Pressable accessibilityRole="link" style={styles.forgotPassword}>
                    <Text style={styles.footerLink}>Forgot password?</Text>
                  </Pressable>
                </Link>
              ) : null}
            </View>

            {serverError || initialError ? (
              <Text accessibilityRole="alert" style={styles.formError}>
                {serverError ?? initialError}
              </Text>
            ) : null}

            <PrimaryButton
              busy={isSubmitting}
              onPress={handleSubmit}
              title={isRegistration ? 'Create account' : 'Sign in'}
              style={styles.submitButton}
            />

            <View style={styles.footer}>
              <Text style={[styles.footerText, { color: theme.textSecondary }]}>
                {isRegistration ? 'Already have an account? ' : 'New to Califnco? '}
              </Text>
              <Link href={isRegistration ? '/login' : '/register'} asChild>
                <Pressable accessibilityRole="link">
                  <Text style={styles.footerLink}>
                    {isRegistration ? 'Sign in' : 'Create account'}
                  </Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  container: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 36,
  },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandInitial: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
  },
  brandName: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2,
  },
  eyebrow: {
    color: '#127C8A',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 10,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
  form: {
    gap: 18,
    marginTop: 30,
  },
  accountType: {
    gap: 8,
  },
  accountTypeOptions: {
    flexDirection: 'row',
    gap: 10,
  },
  accountTypeOption: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D9E3E7',
    backgroundColor: '#FFFFFF',
  },
  accountTypeOptionActive: {
    borderColor: '#127C8A',
    backgroundColor: '#E8F4F4',
  },
  accountTypeText: {
    color: '#475467',
    fontSize: 13,
    fontWeight: '700',
  },
  accountTypeTextActive: {
    color: '#127C8A',
  },
  accountTypeNote: {
    fontSize: 12,
    lineHeight: 18,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    paddingVertical: 2,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  inputShell: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  input: {
    flex: 1,
    minHeight: 52,
    paddingVertical: 10,
    fontSize: 15,
  },
  passwordToggle: {
    paddingLeft: 12,
    paddingVertical: 8,
  },
  passwordToggleText: {
    color: '#127C8A',
    fontSize: 13,
    fontWeight: '700',
  },
  fieldError: {
    color: '#B42318',
    fontSize: 12,
  },
  formError: {
    color: '#B42318',
    backgroundColor: '#FEECEB',
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 18,
  },
  submitButton: {
    marginTop: 22,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginTop: 24,
  },
  footerText: {
    fontSize: 14,
  },
  footerLink: {
    color: '#127C8A',
    fontSize: 14,
    fontWeight: '700',
  },
});
