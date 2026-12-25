import "dotenv/config";
import { closeDB, connectDB, getDB } from "../config/db.js";
import {
  reconcileAdministrator,
  validateAdminProvisioningInput,
} from "../config/admin-provisioning.js";

/**
 * One-time administrative provisioning helper.
 *
 * Run server-side with secrets supplied only at runtime (never committed):
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_OFFICIAL_ID=... npm run provision:admin
 *
 * Idempotent: an existing account with the same normalized email is never
 * duplicated; only its admin role, hashed Official ID and credential password
 * are reconciled. No secrets, hashes or passwords are logged.
 */
async function main(): Promise<void> {
  const validation = validateAdminProvisioningInput({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    officialId: process.env.ADMIN_OFFICIAL_ID,
    name: process.env.ADMIN_NAME,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  await connectDB();
  try {
    const result = await reconcileAdministrator(getDB(), validation.value);
    console.log(JSON.stringify({ status: "ok", ...result }));
  } finally {
    await closeDB();
  }
}

main().catch((error: unknown) => {
  console.error("Administrator provisioning failed:", error instanceof Error ? error.message : "unknown error");
  process.exit(1);
});
