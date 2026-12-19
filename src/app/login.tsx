import { router } from 'expo-router';

import { AuthForm } from '@/components/auth/auth-form';
import { useAuth } from '@/contexts/auth-context';

export default function LoginScreen() {
  const { authError, signIn } = useAuth();

  return (
    <AuthForm
      mode="login"
      initialError={authError}
      onSubmit={async ({ email, password }) => {
        await signIn(email, password);
        router.replace('/home');
      }}
    />
  );
}
