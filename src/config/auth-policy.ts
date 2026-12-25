export interface AuthRateLimitRule {
  window: number;
  max: number;
}

export interface AuthRateLimitConfig {
  enabled: boolean;
  window: number;
  max: number;
  customRules: Record<string, AuthRateLimitRule>;
}

/**
 * Better Auth enables a 3-requests/10s default on /sign-in* and /sign-up* in
 * production, which rejects legitimate retries from shared networks. These
 * rules keep per-client-IP brute-force protection with a workable window.
 */
export const AUTH_RATE_LIMIT: AuthRateLimitConfig = {
  enabled: true,
  window: 60,
  max: 120,
  customRules: {
    "/sign-in/email": { window: 60, max: 10 },
    "/sign-in/*": { window: 60, max: 20 },
    "/sign-up/email": { window: 60, max: 8 },
    "/sign-up/*": { window: 60, max: 20 },
    "/change-password": { window: 60, max: 10 },
    "/change-email": { window: 60, max: 10 },
    "/request-password-reset": { window: 60, max: 5 },
  },
};

/** Render is behind Cloudflare; cf-connecting-ip is a single edge-set client IP. */
export const TRUSTED_IP_HEADERS = ["cf-connecting-ip"] as const;

export function getAuthCookieAttributes(useSecureCookies: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "none" | "lax";
} {
  return {
    httpOnly: true,
    secure: useSecureCookies,
    sameSite: useSecureCookies ? "none" : "lax",
  };
}
