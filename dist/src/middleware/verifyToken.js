import { createRemoteJWKSet, jwtVerify, } from "jose";
let JWKS;
function getJWKS() {
    if (JWKS)
        return JWKS;
    if (!process.env.BETTER_AUTH_URL) {
        throw new Error("BETTER_AUTH_URL is not configured");
    }
    const baseURL = new URL(process.env.BETTER_AUTH_URL);
    JWKS = createRemoteJWKSet(new URL("/api/auth/jwks", baseURL));
    return JWKS;
}
export async function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        res.status(401).json({
            message: "Authorization token is required",
        });
        return;
    }
    const [scheme, token, extra] = authHeader.trim().split(/\s+/);
    if (scheme !== "Bearer" || !token || extra) {
        res.status(401).json({
            message: "Use: Bearer <token>",
        });
        return;
    }
    try {
        const baseURL = new URL(process.env.BETTER_AUTH_URL);
        const { payload } = await jwtVerify(token, getJWKS(), {
            issuer: baseURL.origin,
            audience: baseURL.origin,
            algorithms: ["EdDSA"],
        });
        req.user = payload;
        next();
    }
    catch (error) {
        console.error("JWT verification failed:", error instanceof Error ? error.message : "Unknown verification error");
        res.status(401).json({
            message: "Invalid or expired token",
        });
    }
}
