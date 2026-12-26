# Android and Google Play

Status: **no Android package has been built or tested.** The web app is installable as a PWA.

## Packaging

The planned route is a Trusted Web Activity (TWA): a small Android app that shows the live site full screen.

1. Deploy SchoolHub on its permanent HTTPS domain.
2. Install Bubblewrap (`npm i -g @bubblewrap/cli`) on a computer that can download the Android SDK.
3. Run `bubblewrap init --manifest https://YOUR-DOMAIN/manifest.webmanifest`. The package name cannot change after publishing.
4. Run `bubblewrap build`. Back up the signing key and its passwords, and never commit them.
5. Upload the `.aab` to a Play Console internal test track.

## Domain verification

The site must confirm that it trusts the app, or Android shows a browser bar. The server publishes `/.well-known/assetlinks.json` once these are set:

```
ANDROID_PACKAGE_NAME=your.package.name
ANDROID_SHA256_FINGERPRINTS=PLAY_SIGNING_SHA256,UPLOAD_KEY_SHA256
```

Take the first fingerprint from Play Console's app signing page. Until both are set the address returns 404. Then install from the test
track and confirm that no browser bar appears.

## Google Play Billing (not implemented)

A TWA can support Play purchases through Chrome's Digital Goods API and Payment Request, with Bubblewrap's Play Billing feature turned on.
Confirm that on a test device before building on it. All of this must be in place before subscriptions are switched on:

- Play Console products: monthly ₹199 and yearly ₹1,499, both auto-renewing.
- Trial start and end stored per school, and enforced by the server for all roles.
- Purchase tokens sent to the server, verified with the Google Play Developer API, tied to one school, and acknowledged.
- Real-time developer notifications for renewals, cancellations, grace periods, holds and refunds.
- Access decided only from verified server records, never from the phone.
- License-tester purchases covering buy, renew, cancel, expire and restore.
