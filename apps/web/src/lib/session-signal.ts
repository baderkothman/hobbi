/**
 * Browser-only signal between the query cache and the UI: a 401 means "session expired" only if
 * this tab had a signed-in account; otherwise the visitor was simply never signed in.
 */
let signedIn = false;
const listeners = new Set<() => void>();

export const sessionSignal = {
  setSignedIn(value: boolean) {
    signedIn = value;
  },
  /** Called by the query cache on any 401. */
  unauthenticated() {
    if (signedIn) listeners.forEach((listener) => listener());
  },
  onExpired(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
