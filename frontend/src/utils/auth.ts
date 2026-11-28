
const TOKEN_KEY = "workguard_token";
const USER_KEY = "workguard_user";

// Remove authentication left by older versions.
function clearLegacyAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// Save authentication for the current browser tab.
export function saveAuth(
  token: string,
  user: unknown
): void {
  clearLegacyAuth();

  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(
    USER_KEY,
    JSON.stringify(user)
  );
}

// Retrieve the current tab's token.
export function getToken(): string | null {
  clearLegacyAuth();

  return sessionStorage.getItem(TOKEN_KEY);
}

// Retrieve the current tab's user.
export function getSavedUser<T>(): T | null {
  const user = sessionStorage.getItem(USER_KEY);

  if (!user) return null;

  try {
    return JSON.parse(user) as T;
  } catch {
    clearAuth();
    return null;
  }
}

// Clear authentication.
export function clearAuth(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);

  clearLegacyAuth();
}

// Attach authentication to API requests.
export function authHeaders(
  additionalHeaders: Record<string, string> = {}
): Record<string, string> {
  const token = getToken();

  return {
    ...additionalHeaders,
    ...(token
      ? { Authorization: `Bearer ${token}` }
      : {}),
  };
}
