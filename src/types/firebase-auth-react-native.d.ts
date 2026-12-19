import 'firebase/auth';

// The React Native runtime exports this helper, but firebase/auth's aggregate declarations omit it.
declare module 'firebase/auth' {
  export function getReactNativePersistence(
    storage: typeof import('@react-native-async-storage/async-storage').default
  ): import('firebase/auth').Persistence;
}
