import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins/admin";
import { jwt } from "better-auth/plugins/jwt";
import { getDB } from "./db.js";
import { accessControl, authRoles } from "./authPermissions.js";
import {
  AUTH_RATE_LIMIT,
  TRUSTED_IP_HEADERS,
  getAuthCookieAttributes,
} from "./auth-policy.js";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function getOrigin(name: string): string {
  try {
    const url = new URL(requiredEnv(name));
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error();
    }
    return url.origin;
  } catch {
    throw new Error(`${name} must be a valid HTTP(S) URL`);
  }
}

const betterAuthURL = getOrigin("BETTER_AUTH_URL");
const clientOrigin = getOrigin("CLIENT_URL");
const secret = requiredEnv("BETTER_AUTH_SECRET");

if (secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
}

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
  throw new Error(
    "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be configured"
  );
}

const isProduction = process.env.NODE_ENV === "production";
const useSecureCookies =
  isProduction || new URL(betterAuthURL).protocol === "https:";

export const auth = betterAuth({
  appName: "SellKoro",
  baseURL: betterAuthURL,
  secret,
  database: mongodbAdapter(getDB()),
  trustedOrigins: Array.from(new Set([clientOrigin, betterAuthURL])),
  rateLimit: AUTH_RATE_LIMIT,
  emailAndPassword: {
    enabled: true,
  },
  user: {
    additionalFields: {
      sellerStatus: {
        type: ["not_applied", "pending", "approved", "rejected"],
        required: false,
        defaultValue: "not_applied",
        input: false,
      },
      officialIdHash: {
        type: "string",
        required: false,
        input: false,
        returned: false,
      },
    },
  },
  ...(googleClientId && googleClientSecret
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
        },
      }
    : {}),
  plugins: [
    admin({
      ac: accessControl,
      roles: authRoles,
      defaultRole: "user",
      adminRoles: ["admin"],
    }),
    jwt({
      jwt: {
        issuer: betterAuthURL,
        audience: betterAuthURL,
        expirationTime: "15m",
        definePayload: ({ user }) => ({
          id: user.id,
          role: typeof user.role === "string" ? user.role : "user",
          sellerStatus:
            typeof user.sellerStatus === "string"
              ? user.sellerStatus
              : "not_applied",
        }),
      },
    }),
  ],
advanced: {
  ipAddress: {
    ipAddressHeaders: [...TRUSTED_IP_HEADERS],
  },
  useSecureCookies,
  defaultCookieAttributes: getAuthCookieAttributes(useSecureCookies),
},
});


