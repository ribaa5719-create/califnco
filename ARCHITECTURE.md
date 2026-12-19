# Califnco application architecture

## Applications and ownership

- The repository root is the Expo React Native TypeScript app for customer and
  dealer accounts. Expo Web is a client-rendered single-page app; the Android
  app is unaffected by this web rendering choice.
- `packages/shared/src/` holds dependency-free contracts consumed by both
  applications.
- `admin-web/` is a separate React/Vite application for Vercel. Admin routes
  and privileged controls do not belong in the mobile app.
- `n8n/` contains external Instagram content automation templates; the workflow
  is separate from both app runtimes and requires authorized credentials.

## Mobile code boundaries

- `src/app/` contains Expo Router screens and layouts.
- `src/components/` contains shared presentation components.
- `src/contexts/` owns authenticated session and cart state.
- `src/services/firebase/` adapts Firebase Auth, Firestore, Functions, and FCM
  to app workflows.
- `src/utils/` contains focused domain helpers and tests.
- `packages/shared/src/` defines product, role, money, dealer price, address,
  cart, order, payment, notification, and service contracts.

## Firestore data and security

- `users/{uid}` stores the customer/dealer profile; saved addresses and Android
  push tokens live under `users/{uid}/addresses/{addressId}` and
  `users/{uid}/devices/{deviceId}`.
- `products/{productId}` stores public catalog data and retail prices.
- `dealerPriceCatalog/{productId}` stores administrator-only wholesale
  templates. `dealerPrices/{dealerId}/products/{productId}` stores dealer-
  specific prices.
- `carts/{uid}` is owner-writable. `orders/{orderId}`, `payments/{paymentId}`,
  `serviceBookings/{bookingId}`, and `notifications/{notificationId}` are
  server-created and readable only by the owning user or an administrator.
- The admin role is trusted from the Firebase Auth custom claim
  `role: "admin"`; profile fields or client route guards do not grant privileges.
- `firestore.rules` is tested in the local emulator. Commerce writes are denied
  to clients and performed by trusted server backends using the Admin SDK.

## Trusted Cloud Functions

- Service booking creation validates a saved address and requested date.
- Admin-only Functions manage product availability/details, dealer approval
  and dealer-specific prices, order fulfillment, service status, and signed
  Cloudinary uploads.
- Firestore order and service updates trigger FCM notifications where Android
  device tokens are available.
- Firebase Cloud Functions require the Blaze plan. These Functions-backed
  service, admin-write, Cloudinary-signature, and push-delivery operations are
  not available on Spark; they must be migrated to another trusted backend or
  enabled only after a plan change. No client rule is relaxed to work around
  this limit.

## Mobile and admin clients

- Mobile Firestore product reads are limited to active products; the app filters
  the 50 sample products by search and category. Product cards and details have
  image fallbacks.
- Dealer wholesale reads require the authenticated dealer claim and approval;
  customers and unapproved dealers cannot read the nested price documents.
- Checkout relies on backend-verified payment state. The mobile app does not
  embed Razorpay secrets or decide that a payment succeeded.
- The separate `admin-web/` app verifies the Firebase admin custom claim before
  showing data. It reads admin-protected collections and calls Functions for
  privileged writes. It cannot grant its own admin role.

## Vercel payment API

- The Vercel project rooted at `admin-web/` also hosts Node.js payment API
  functions. The create-link handler verifies Firebase ID tokens with the
  Firebase Admin SDK, recalculates prices and stock from Firestore, and
  transactionally reserves inventory and creates order/payment records.
- The Razorpay webhook handler validates the HMAC using the raw request body,
  deduplicates events, and commits payment status changes or terminal-failure
  stock rollback transactionally.
- Firebase service-account JSON, Razorpay API secrets, and the Razorpay webhook
  secret are server-only Vercel Secrets. No Firestore rules are relaxed.
- The payment API's local integration suite uses only Auth/Firestore emulators
  and a loopback Razorpay mock. The Expo client calls the create-link endpoint
  with a Firebase ID token; Web origins are restricted by configured CORS.
  Payment Links expire after 30 minutes and stock is restored only after the
  signed terminal webhook. Browser dismissal leaves payment pending.
- The other exported Firebase Functions remain separate and are not deployable
  on Firebase Spark.
- The mobile client refreshes owner-readable order documents from Firestore;
  success is displayed only after the webhook writes the paid payment status.

## Product seeding and images

- `scripts/seed-products.ts` uses Firebase Admin Application Default
  Credentials and requires the target project ID to match the root `.env`.
- Normal seeding creates only missing product and dealer-template documents. It
  preserves all existing records and copies valid legacy wholesale values into
  missing templates without rewriting legacy records.
- `--images-only` repairs only missing or structurally invalid image arrays; it
  leaves valid image URLs intact.
- The 50 sample image URLs are distinct HTTPS Unsplash URLs. Cloudinary signed
  upload support is available for future/admin-managed images. The sample URLs
  have not been comprehensively checked for visual relevance or remote
  availability, and no images are uploaded during seeding.

## External integrations and deployment

- Razorpay remains Test Mode until trusted secrets and webhook configuration
  are supplied.
- Cloudinary uploads require server-side secrets configured for Firebase
  Functions. Firebase Storage is not used for product images.
- OpenStreetMap is used as the map-data/link provider; optional location
  permissions can be denied and manual address entry remains available.
- `google-services.json` is configured as Android's public Firebase client
  config. It contains no Admin credential; restrict its API key to the Android
  package and required APIs.
- FCM token registration is for Android native builds; server delivery depends
  on the Blaze-only Functions triggers. Web push is not claimed.
- The admin deployment, Firebase secret setup, and n8n workflow configuration
  are documented in the corresponding README files. These integrations have
  not been deployed or run with live credentials here.
