# Califnco Water Purifier Commerce

Califnco has a customer/dealer mobile app built with React Native, Expo Router,
and TypeScript; a separate React/Vite admin application in `admin-web`; Firebase
Authentication, Firestore, and callable Cloud Functions; Razorpay Test Mode;
and importable n8n Instagram workflow templates in `n8n/`.

## Project layout

- `src/app/` — Expo Router authentication, catalog, product, cart, checkout,
  order, address, service, and profile routes.
- `src/components/`, `src/contexts/`, `src/services/`, `src/utils/` — reusable
  app UI, auth/cart state, Firebase adapters, and domain helpers.
- `packages/shared/src/` — shared product, user, order, pricing, address, and
  service TypeScript contracts.
- `functions/src/index.ts` — remaining trusted service, dealer, product,
  Cloudinary-signature, order-administration, and push-notification operations.
- `admin-web/api/payments/` — Vercel Node.js Payment Link creation and signed
  webhook endpoints used by mobile checkout.
- `firestore.rules` — client read/write access controls. Commerce records and
  privileged mutations are server-owned.
- `admin-web/` — separate responsive React admin app for Vercel.
- `n8n/` — inactive workflow exports and setup instructions for AI content
  previews and approval-gated Instagram publishing.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for collection ownership and workflow
boundaries.

## Local mobile development

1. Use Node.js 22 and install dependencies with `npm install`.
2. Keep the root `.env` local and excluded from Git. It must define the Expo
   public Firebase client fields documented in `.env.example`.
3. Set `EXPO_PUBLIC_PAYMENTS_API_BASE_URL` in the local `.env` to the Vercel
   API origin reachable from the selected device. Use HTTPS except for a local
   development endpoint; this URL is public configuration, not a secret.
4. Start the web app with `npx expo start --web --clear --port 8081`, or run
   `npm run android` for a connected development build/emulator.
5. Firebase Admin tasks additionally require Application Default Credentials;
   the Firebase client `.env` values are not Admin credentials.

Expo Web uses client-rendered single-page output (`web.output: "single"`).
Server-side rendering is intentionally disabled because the installed Expo
CLI's Windows development SSR path can split React across Metro module
boundaries. This does not change the Android app.

Android builds use the public Firebase client configuration in
`google-services.json` via `android.googleServicesFile`. It is not a service
account credential; restrict its Google API key to the Android package and
required APIs in Google Cloud.

The root `npm run seed:products` is non-destructive: it creates missing product
and dealer-price-template documents and preserves existing documents.
`npm run seed:product-images` only repairs absent/invalid image arrays. Do not
run either against a production project unless an operator has verified the
target project and approved the write. The seeded wholesale values are
illustrative and must be replaced with actual business pricing.

For an explicitly approved seed run, sign in with Firebase Admin Application
Default Credentials (`gcloud auth application-default login`) and run
`npm run seed:products` from the project root. The script reads only the project
ID from `.env`, explicitly targets that project, and refuses to start if the
project ID is missing.

## Checks

```powershell
npx tsc --noEmit
npx expo lint
npx expo-doctor
npm test
npm run test:firestore-rules
npm run test:auth-registration
npm run test:vercel-payments
npx expo export --platform web
npm --prefix functions run build
npm --prefix admin-web run build
```

The Firestore rules test starts a local emulator using a demo project ID and
does not deploy rules or access project data. The emulator requires a compatible
Java runtime. The Functions emulator suite uses a loopback-only payment mock;
run it from PowerShell with:

```powershell
$env:RAZORPAY_MOCK_URL = "http://127.0.0.1:8765/v1/payment_links"
npm run test:functions-emulator
Remove-Item Env:RAZORPAY_MOCK_URL
```

The image URLs are verified for unique IDs and HTTPS in unit tests; external
host reachability and visual relevance are not guaranteed by that static check.

For an isolated browser authentication flow, start local Auth and Firestore
emulators with `npx firebase-tools@14.27.0 emulators:start --only auth,firestore
--project demo-califnco-auth`. In a second PowerShell terminal, set
`$env:EXPO_PUBLIC_FIREBASE_PROJECT_ID='demo-califnco-auth'` and
`$env:EXPO_PUBLIC_FIREBASE_EMULATOR_HOST='127.0.0.1'`, then start Expo with
`npx expo start --web --clear --port 8081`. The client refuses emulator mode
unless the project ID begins with `demo-`; do not set the emulator host in a
deployed app.

## External setup and limits

- Deploy `firestore.rules` and `functions/` only from an authorized operator
  environment. No deployment or production data write is performed by these
  instructions.
- Firebase Spark supports Firebase Authentication and Firestore, but not
  deploying or running Firebase Cloud Functions. The customer payment-link API
  is hosted separately on Vercel; service-booking creation, admin mutations,
  Cloudinary upload signatures, and FCM notification triggers still depend on
  Firebase Functions and therefore require Blaze or a separate secure backend.
  This project does not upgrade the Firebase plan; those features are not
  operational on Spark until migrated.
- After configuring the required Firebase secrets, the explicit project-targeted
  Windows command is
  `npx firebase-tools@14.27.0 deploy --only firestore:rules,functions --project califnco-e0c99`.
  The command is documented only; it was not run. Deploying the Functions
  portion requires Blaze; on Spark deploy only Firestore rules if needed.
- Configure these Firebase Functions secrets before enabling external
  operations: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
  `RAZORPAY_WEBHOOK_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
  `CLOUDINARY_API_SECRET`. Razorpay must use Test Mode keys; the backend rejects
  live Razorpay key IDs.
- Configure Cloudinary cloud name, API key, and API secret as Functions secrets
  to enable signed product uploads from the admin app.
- Set up Firebase Authentication authorized domains and grant the admin custom
  claim from a trusted environment. The admin app does not grant itself access.
- The admin app is deployed separately; follow
  [admin-web/README.md](./admin-web/README.md).
- The n8n workflow templates require Google Sheets, Gemini, image-generation,
  and authorized Meta Graph API credentials. Review and approve posts in Sheets
  before publishing; details are in [n8n/README.md](./n8n/README.md).
- Android development builds require Android Studio/SDK and can be launched with
  `npx expo run:android`. A cloud APK build requires an EAS account and a
  configured EAS project; no source upload or APK build was performed here.
- FCM token registration is configured for Android through
  `google-services.json`; server-side notification delivery still requires the
  `onDocumentUpdated` Functions triggers (Blaze). Web reports the platform
  limitation. Location capture is optional, uses device geolocation, and links
  to OpenStreetMap; manual address entry remains available.
- No APK, Vercel deployment, Firebase deployment, payment, real Instagram post,
  or Cloudinary upload has been produced or tested in this workspace.
