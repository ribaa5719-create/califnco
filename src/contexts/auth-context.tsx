import type { AppRole } from '@califnco/shared';
import {
  getIdTokenResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';

import { initializeFirebaseClient } from '@/services/firebase/client';
import { registerWithEmailAndPassword } from '@/services/firebase/registration';

type MobileRole = Exclude<AppRole, 'admin'>;

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  displayName: string;
  role: MobileRole;
  dealerApproved: boolean;
  requestedRole: Exclude<AppRole, 'admin'>;
  dealerStatus: 'not-requested' | 'pending' | 'approved' | 'rejected';
}

interface AuthContextValue {
  user: AuthenticatedUser | null;
  isLoading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  register: (
    fullName: string,
    email: string,
    password: string,
    requestedRole: Exclude<AppRole, 'admin'>
  ) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const firebaseErrorMessages: Record<string, string> = {
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/operation-not-allowed': 'Email and password sign-in is not enabled for this Firebase project.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
  'auth/user-disabled': 'This account has been disabled. Contact support.',
  'auth/user-not-found': 'No account was found for this email.',
  'auth/weak-password': 'Choose a stronger password with at least 6 characters.',
  'auth/wrong-password': 'Email or password is incorrect.',
};

function getErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && firebaseErrorMessages[code]) {
      return firebaseErrorMessages[code];
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

function getDisplayName(user: FirebaseUser): string {
  return user.displayName?.trim() || user.email?.split('@')[0] || 'Califnco customer';
}

async function getSession(user: FirebaseUser): Promise<AuthenticatedUser> {
  const tokenResult = await getIdTokenResult(user);
  const role: MobileRole = tokenResult.claims.role === 'dealer' ? 'dealer' : 'customer';
  const { firestore } = initializeFirebaseClient();
  const profileSnapshot = await getDoc(doc(firestore, 'users', user.uid));
  const profile = profileSnapshot.data();
  const requestedRole =
    profile?.requestedRole === 'dealer' ? 'dealer' : 'customer';
  const dealerApproved = role === 'dealer' && tokenResult.claims.dealerApproved === true;
  const storedDealerStatus = profile?.dealerStatus;
  const dealerStatus =
    dealerApproved || storedDealerStatus === 'approved'
      ? 'approved'
      : storedDealerStatus === 'pending' || storedDealerStatus === 'rejected'
        ? storedDealerStatus
        : requestedRole === 'dealer'
          ? 'pending'
          : 'not-requested';

  return {
    uid: user.uid,
    email: user.email,
    displayName: getDisplayName(user),
    role,
    dealerApproved,
    requestedRole,
    dealerStatus,
  };
}

function getAuthOrThrow(auth: Auth | null, authError: string | null): Auth {
  if (!auth) {
    throw new Error(authError ?? 'Firebase Authentication is not ready. Try again shortly.');
  }

  return auth;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncUser = useCallback(async (firebaseUser: FirebaseUser) => {
    setUser(await getSession(firebaseUser));
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};

    void Promise.resolve()
      .then(() => {
        if (!active) {
          return;
        }
        const firebaseAuth = initializeFirebaseClient().auth;
        setAuth(firebaseAuth);
        unsubscribe = onAuthStateChanged(firebaseAuth, (firebaseUser) => {
          if (active) {
            setAuthError(null);
            if (!firebaseUser) {
              setUser(null);
              setIsLoading(false);
              return;
            }

            setIsLoading(true);
            void syncUser(firebaseUser)
              .catch((error: unknown) => {
                if (active) {
                  setUser(null);
                  setAuthError(getErrorMessage(error));
                }
              })
              .finally(() => {
                if (active) {
                  setIsLoading(false);
                }
              });
          }
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthError(getErrorMessage(error));
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [syncUser]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const firebaseAuth = getAuthOrThrow(auth, authError);
      setAuthError(null);

      try {
        const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
        await syncUser(credential.user);
      } catch (error) {
        const message = getErrorMessage(error);
        throw new Error(message);
      }
    },
    [auth, authError, syncUser]
  );

  const register = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      requestedRole: Exclude<AppRole, 'admin'>
    ) => {
      const firebaseAuth = getAuthOrThrow(auth, authError);
      setAuthError(null);

      try {
        const { firestore } = initializeFirebaseClient();
        const firebaseUser = await registerWithEmailAndPassword(
          firebaseAuth,
          firestore,
          {
            fullName,
            email,
            password,
            requestedRole,
          }
        );
        await syncUser(firebaseUser);
      } catch (error) {
        const message = getErrorMessage(error);
        throw new Error(message);
      }
    },
    [auth, authError, syncUser]
  );

  const requestPasswordReset = useCallback(
    async (email: string) => {
      const firebaseAuth = getAuthOrThrow(auth, authError);
      setAuthError(null);

      try {
        await sendPasswordResetEmail(firebaseAuth, email.trim());
      } catch (error) {
        const message = getErrorMessage(error);
        setAuthError(message);
        throw new Error(message);
      }
    },
    [auth, authError]
  );

  const signOut = useCallback(async () => {
    const firebaseAuth = getAuthOrThrow(auth, authError);
    setAuthError(null);

    try {
      await firebaseSignOut(firebaseAuth);
      setUser(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setAuthError(message);
      throw new Error(message);
    }
  }, [auth, authError]);

  return (
    <AuthContext.Provider
      value={{ user, isLoading, authError, signIn, register, requestPasswordReset, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }

  return context;
}
