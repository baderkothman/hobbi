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

```bash
# iOS simulator (Expo Go)
maestro --device <udid> test .maestro/explorer-session.yaml \
  -e APP_ID=host.exp.Exponent -e APP_URL=exp://127.0.0.1:8081 -e PASSWORD="$E2E_PASSWORD"
# Android emulator (Expo Go)
maestro --device emulator-5554 test .maestro/explorer-session.yaml \
  -e APP_ID=host.exp.exponent -e APP_URL=exp://127.0.0.1:8081 -e PASSWORD="$E2E_PASSWORD"
```

With a development build, set `APP_ID` to the app's bundle id (FD-08, not chosen yet) and `APP_URL` to `hobbi://`.
