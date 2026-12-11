const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type ApiResponse<T> = {
  data?: T;
};

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${apiBaseUrl}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    }).then(async (response) => {
      if (!response.ok) return null;
      const refreshed = await response.json() as ApiResponse<{ accessToken: string; user: unknown }>;
      const nextToken = refreshed.data?.accessToken;
      if (!nextToken) return null;
      window.localStorage.setItem("estatezen_token", nextToken);
      if (refreshed.data?.user) window.localStorage.setItem("estatezen_user", JSON.stringify(refreshed.data.user));
      return nextToken;
    }).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = window.localStorage.getItem("estatezen_token");
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);

  const request = () => fetch(`${apiBaseUrl}${path}`, { ...init, headers, credentials: "include" });
  const response = await request();
  const noRefresh = [
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/refresh",
    "/api/auth/verify-email",
    "/api/auth/verification/resend",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
  ].includes(path);
  if (response.status !== 401 || noRefresh) return response;

  const nextToken = await refreshAccessToken();
  if (!nextToken) {
    window.localStorage.removeItem("estatezen_token");
    window.localStorage.removeItem("estatezen_user");
    return response;
  }
  headers.set("Authorization", `Bearer ${nextToken}`);
  return request();
}

export async function logout(): Promise<void> {
  try {
    const response = await fetch(`${apiBaseUrl}/api/auth/logout`, { method: "POST", credentials: "include" });
    if (!response.ok) throw new Error("The server could not invalidate the current session.");
  } finally {
    window.localStorage.removeItem("estatezen_token");
    window.localStorage.removeItem("estatezen_user");
  }
}
