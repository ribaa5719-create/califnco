# Califnco Admin Web

This is a separate React/Vite application for Vercel, not an Expo Router screen.
It authenticates with Firebase email/password and requires the signed-in token
to include the trusted `role: "admin"` claim. Firestore reads use the existing
admin-only rules; product, dealer, order, and service mutations use callable
Firebase Functions.

## Local development

1. Copy `.env.example` to `.env.local`.
2. Fill in the Firebase web app's `VITE_FIREBASE_*` configuration values for the
   existing Califnco Firebase project. These are Firebase client configuration,
   not Admin SDK credentials. Do not copy Razorpay, Cloudinary, or service
   account secrets into the Vite environment.
3. From this directory run `npm install`, then `npm run dev`.
4. Sign in with an account that has an administrator custom claim.

The Firebase project must have the deployed Firestore rules and the Cloud
Functions codebase. Image uploads also require the Cloudinary secrets configured
for Functions. If that provider is not configured, the dashboard displays the
upload error and does not fabricate an image URL.

## Vercel deployment

1. Import the repository in Vercel and set the project **Root Directory** to
   `admin-web`. If Vercel excludes sibling files from the build context, enable
   its setting to include files outside the root directory so the local
   `../packages/shared` dependency can be installed.
2. Use `npm run build` as the build command and `dist` as the output directory.
3. Add `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
   `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, and
   `VITE_FIREBASE_APP_ID` to the Vercel project environment. Set the project ID
   to `califnco-e0c99` for this deployment. Configure Preview and Production
   environments separately.
4. Restrict the Firebase API key to the approved web domains in Google Cloud,
   configure the Firebase Authentication authorized domains, and deploy the
   Firestore rules and Functions from a trusted operator environment.
5. Add an administrator only through a trusted Firebase Admin SDK environment.
   From the mobile project root, after verifying the root `.env` project ID and
   using Application Default Credentials, the explicit command is:

   ```powershell
   npm run admin:grant -- --project califnco-e0c99 --uid FIREBASE_AUTH_UID
   ```

   This command updates the existing user profile and custom claim. It is not
   run automatically by Vercel or by this implementation.

The dashboard cannot grant its own administrator claim. A signed-in user without
the claim is signed out and shown an access-denied message. Do not expose service
account keys, Razorpay secrets, or Cloudinary API secrets in Vercel client-side
environment variables.

## Test-mode payment API

The customer checkout backend is hosted as Node.js functions under `api/` in
this Vercel project. `POST /api/payments/create-link` verifies the Firebase ID
token and creates a Razorpay Test Mode Payment Link after recalculating prices
and reserving inventory in Firestore. `POST /api/payments/webhook` verifies
Razorpay's HMAC signature against the unmodified request body before updating
payment/order status or restoring stock.

Set `PAYMENTS_ALLOWED_ORIGINS` to a comma-separated list of exact Expo Web
origins (scheme, host, and port only). The create-link route answers the
authenticated browser preflight and rejects origins not in this list. Native
app requests do not use browser CORS. Set the Expo app's public
`EXPO_PUBLIC_PAYMENTS_API_BASE_URL` to this Vercel deployment's origin; use
HTTPS outside local development. Payment Links expire after 30 minutes, and
reserved stock is restored only after the signed terminal expiry webhook is
processed. Closing the payment page does not release stock.

Configure `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`,
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` as
server-side Vercel environment variables only. Set
`PAYMENTS_ALLOWED_ORIGINS` to the exact Expo Web origins for each Vercel
environment. Use `rzp_test_` credentials and a dedicated Firebase service
account. Never place service-account JSON or Razorpay secrets in this
repository, client-visible `VITE_*` variables, or mobile app settings.
This implementation does not deploy Firebase Functions or change Firestore
rules. Other existing callable functions still require a Firebase plan that
supports Cloud Functions.

Run the local API integration tests from the repository root with
`npm run test:vercel-payments`. The tests require only the Firebase Auth and Firestore emulators and a loopback
Razorpay mock; they use local placeholder credentials, remove service-account
environment variables, and do not contact production services.

## Included operations

- Dashboard summary for catalog, order, payment, dealer-review, and service data.
- Product search/category filtering, create/edit, inventory, and soft
  activation/deactivation.
- Signed Cloudinary uploads using a callable Function; the secret remains in
  Firebase Functions.
- Customer/dealer account search and dealer approval/rejection with retry-safe
  access-claim synchronization.
- Dealer-specific wholesale pricing through a callable Function.
- Order details, paid-order fulfillment transitions, unpaid cancellation, and
  payment records.
- Service booking status transitions through callable Functions.

Customer account suspension/deletion, refunds, and bulk reporting are not
implemented in this dashboard.
