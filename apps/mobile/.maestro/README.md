# Native critical flows (Maestro)

Real API, no mocks. Prerequisites:
- the API running with `pnpm --filter api dev` (see docs/LOCAL_DEVELOPMENT.md, frontend section);
- Metro in watch mode: `EXPO_PUBLIC_API_URL=http://localhost:3002 npx expo start` (do not set `CI=1`: it disables file watching);
- the test accounts `web-e2e-{explorer,club,admin}@example.com` with the password in `$E2E_PASSWORD`;
- Maestro, with a Java runtime (`JAVA_HOME` can point at Android Studio's bundled JBR);
- Android: `adb reverse tcp:8081 tcp:8081 && adb reverse tcp:3002 tcp:3002`.

| Flow | Covers |
|---|---|
| `explorer-session.yaml` | A02 validation and sign-in with secure tokens, E24 settings, E25 sessions, sign-out |
| `club-shell.yaml` | Club account routing and the no-club state |
| `admin-web-only.yaml` | FD-03: admins see the web-console screen |
| `rtl-language.yaml` | Arabic UI; in Expo Go the layout direction can't flip (G-13), so a restart notice shows |
| `arabic-dates.yaml` | FD-07 / G-16: Arabic relative times through the Intl polyfill, with Western digits |
| `gallery.yaml` | X03; asserts the glass implementation (`-e GLASS=liquid-glass` on iOS 26, `-e GLASS=blur` on Android 12+) |
| `j8/run.mjs` | J8 account lifecycle: E28 deletion into A09 and "Keep my account"; then a suspension through the admin API while the app is signed in, which signs it out with a neutral notice. |
| `profile/run.mjs` | The explorer's own screens: Profile tab (E22), edit profile (E23), interests (A06), my reviews (E21), people search (E15), connections (E17), club search (E05), stories (E14) and forgot password (A04, checked through the e2e mail outbox). |
| `club/run.mjs` | Club management from the dashboard: profile (C05), settings (C26), subscription (C25), team invitation (C24), review reply (C21), community pin (C15), message participants (C13), audience (C17), analytics (C22) and a campaign sent (C19/C20). |
| `j7/run.mjs` | J7 safety: report a post (E27), block from E16 into E26, report the blocked person's message from the read-only thread, unblock; the club hides and escalates in C16; the admin's removal goes through the API and the author is notified. |
| `j5/run.mjs` | J5 community and messaging: follow and request to join, approval in C14, like and comment, post with a photo in review, live messaging with the thread open (the club replies through the API meanwhile), and a club reply from its inbox. |
| `j6/run.mjs` | J6 moderation and appeal: the admin rejects an explorer's post image (API; admin is web-only), the explorer opens the notification into E29 and appeals, the admin approves the appeal (API), and E29 shows Approved. |
| `j4/run.mjs` | J4 session day: the club filters requests by session from the roster, rejects (the seat goes to the waitlist), approves, announces, removes a waitlist entry and cancels with a reason. Explorers act through the API. |
| `j3/run.mjs` | J3 club onboarding: register (A03 in the app on Android, API on iOS), create the club, verify with a photo upload and an information request, build location, activity and session, publish once verified and subscribed. Seeds a photo with `addMedia` (`assets/verification-document.png`). Android also needs `adb reverse tcp:9000 tcp:9000` for the local MinIO upload URLs. |
| `j2/run.mjs` | J2 waitlist offer: join, accept from the notification, decline, expired. Same setup as J1. Both scripts share `lib/e2e.mjs` (API seeding and the two guarded SQL helpers). |
| `offline/run.mjs` | P2.1 offline ticket: seeds an approved booking for the next day, saves the ticket while online (`open-ticket.yaml`), then **stops the e2e API process listening on port 3012** and starts the app cold (`cold-start.yaml`). The app shows the offline start screen and opens the saved ticket with the same code. Same setup as J1. It does not restart the API: start `scripts/e2e-api.mjs` again before running anything else, so run this journey last. |
| `j1/run.mjs` | J1 end to end: seeds a verified club through the API, then runs `j1/*.yaml` (request, approve, ticket, check-in, review) with API checks between flows. Needs the isolated e2e API (`scripts/e2e-api.mjs`, port 3012), Metro started with `EXPO_PUBLIC_API_URL=http://localhost:3012`, and on Android `adb reverse tcp:3012 tcp:3012`. It reads `apps/api/.env` to end the session with one SQL update on the local `hobbi_e2e` database, and refuses a non-local database. |

```bash
# iOS simulator (Expo Go)
maestro --device <udid> test .maestro/explorer-session.yaml \
  -e APP_ID=host.exp.Exponent -e APP_URL=exp://127.0.0.1:8081 -e PASSWORD="$E2E_PASSWORD"
# Android emulator (Expo Go)
maestro --device emulator-5554 test .maestro/explorer-session.yaml \
  -e APP_ID=host.exp.exponent -e APP_URL=exp://127.0.0.1:8081 -e PASSWORD="$E2E_PASSWORD"
```

```bash
# J1 (from apps/mobile)
E2E_PASSWORD=… node .maestro/j1/run.mjs --device <udid> --app-id host.exp.Exponent
E2E_PASSWORD=… node .maestro/j1/run.mjs --device emulator-5554 --app-id host.exp.exponent
```

Sign-in lands on the role's first tab (Discover for explorers, Requests for clubs). Explorers reach Settings from their Profile tab (`explorer-settings-subflow.yaml`); for clubs, Settings is a tab. The app language persists across runs; if a flow fails while the app is in Arabic, the next flows start in Arabic, so rerun `arabic-dates` (which switches back) or switch to English first.

With a development build, set `APP_ID` to the app id `com.hobbi.app` (FD-08) and `APP_URL` to `hobbi://`.
