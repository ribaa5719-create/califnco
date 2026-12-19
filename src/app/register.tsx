import { router } from 'expo-router';

import { AuthForm } from '@/components/auth/auth-form';
import { useAuth } from '@/contexts/auth-context';

export default function RegisterScreen() {
  const { authError, register } = useAuth();

  return (
    <AuthForm
      mode="register"
      initialError={authError}
      onSubmit={async ({ fullName, email, password, requestedRole }) => {
        await register(fullName, email, password, requestedRole);
        router.replace('/home');
      }}
    />
  );
}
