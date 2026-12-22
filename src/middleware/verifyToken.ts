import type {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  createRemoteJWKSet,
  jwtVerify,
} from "jose";

let JWKS: ReturnType<typeof createRemoteJWKSet> | undefined;

function getJWKS() {
  if (JWKS) return JWKS;

  if (!process.env.CLIENT_URL) {
    throw new Error("CLIENT_URL is not configured");
  }

  const clientURL = process.env.CLIENT_URL.replace(/\/+$/, "");

  JWKS = createRemoteJWKSet(
    new URL(`${clientURL}/api/auth/jwks`)
  );

  return JWKS;
}

export async function verifyToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    res.status(401).json({
      message: "Authorization token is required",
    });
    return;
  }

  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    res.status(401).json({
      message: "Use: Bearer <token>",
    });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, getJWKS());

    (req as Request & { user: typeof payload }).user = payload;

    next();
  } catch (error: unknown) {
    console.error(
      "JWT verification failed:",
      error instanceof Error ? error.message : error
    );

    res.status(401).json({
      message: "Invalid or expired token",
    });
  }
}