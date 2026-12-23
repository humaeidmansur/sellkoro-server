import { ObjectId, type OptionalId } from "mongodb";
import { getDB } from "../../config/db.js";

export type SellerApplicationStatus = "pending" | "approved" | "rejected";
export type SellerStatus =
  | "not_applied"
  | "pending"
  | "approved"
  | "rejected";
export type IdentityDocumentType = "nid" | "passport" | "other";

export interface SellerApplication {
  _id: ObjectId;
  userId: string;
  businessName: string;
  businessDescription: string;
  identityDocumentType: IdentityDocumentType;
  identityDocumentEncrypted: string;
  status: SellerApplicationStatus;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface NewSellerApplication {
  userId: string;
  businessName: string;
  businessDescription: string;
  identityDocumentType: IdentityDocumentType;
  identityDocumentEncrypted: string;
}

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    indexSetup = (async () => {
      const collection = getDB().collection<SellerApplication>(
        "sellerApplications"
      );
      await Promise.all([
        collection.createIndex(
          { userId: 1 },
          {
            name: "seller_applications_one_pending_per_user",
            unique: true,
            partialFilterExpression: { status: "pending" },
          }
        ),
        collection.createIndex(
          { status: 1, createdAt: -1 },
          { name: "seller_applications_status_createdAt" }
        ),
        collection.createIndex(
          { userId: 1, createdAt: -1 },
          { name: "seller_applications_user_createdAt" }
        ),
      ]).then(() => undefined);
    })().catch((error: unknown) => {
      indexSetup = undefined;
      throw error;
    });
  }

  await indexSetup;
}

export async function findPendingSellerApplication(
  userId: string
): Promise<SellerApplication | null> {
  await ensureIndexes();
  return getDB()
    .collection<SellerApplication>("sellerApplications")
    .findOne({ userId, status: "pending" });
}

export async function createSellerApplication(
  application: NewSellerApplication
): Promise<SellerApplication> {
  await ensureIndexes();
  const now = new Date();
  const document: Omit<SellerApplication, "_id"> = {
    ...application,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDB()
    .collection<OptionalId<SellerApplication>>("sellerApplications")
    .insertOne(document);

  return { ...document, _id: result.insertedId };
}

export async function deletePendingSellerApplication(
  id: ObjectId
): Promise<void> {
  await getDB()
    .collection<SellerApplication>("sellerApplications")
    .deleteOne({ _id: id, status: "pending" });
}

export async function findLatestSellerApplication(
  userId: string
): Promise<SellerApplication | null> {
  await ensureIndexes();
  return getDB()
    .collection<SellerApplication>("sellerApplications")
    .findOne({ userId }, { sort: { createdAt: -1 } });
}

export async function listPendingSellerApplications(
  limit: number
): Promise<SellerApplication[]> {
  await ensureIndexes();
  return getDB()
    .collection<SellerApplication>("sellerApplications")
    .find(
      { status: "pending" },
      { projection: { identityDocumentEncrypted: 0 } }
    )
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export async function findSellerApplicationById(
  id: ObjectId
): Promise<SellerApplication | null> {
  await ensureIndexes();
  return getDB()
    .collection<SellerApplication>("sellerApplications")
    .findOne({ _id: id });
}

export async function transitionPendingApplication(
  id: ObjectId,
  status: Exclude<SellerApplicationStatus, "pending">,
  reviewedBy: string,
  rejectionReason?: string
): Promise<boolean> {
  await ensureIndexes();
  const result = await getDB()
    .collection<SellerApplication>("sellerApplications")
    .updateOne(
      { _id: id, status: "pending" },
      {
        $set: {
          status,
          reviewedBy,
          reviewedAt: new Date(),
          updatedAt: new Date(),
          ...(status === "rejected" && rejectionReason
            ? { rejectionReason }
            : {}),
        },
      }
    );

  return result.modifiedCount === 1;
}

export async function returnApplicationToPending(
  id: ObjectId
): Promise<void> {
  await getDB()
    .collection<SellerApplication>("sellerApplications")
    .updateOne(
      { _id: id, status: { $in: ["approved", "rejected"] } },
      {
        $set: { status: "pending", updatedAt: new Date() },
        $unset: { reviewedBy: "", reviewedAt: "", rejectionReason: "" },
      }
    );
}

export async function updateUserSellerState(
  userId: string,
  role: "user" | "seller",
  sellerStatus: SellerStatus
): Promise<boolean> {
  if (!ObjectId.isValid(userId) || !/^[0-9a-fA-F]{24}$/.test(userId)) {
    return false;
  }

  const result = await getDB().collection("user").updateOne(
    { _id: new ObjectId(userId), role: "user" },
    { $set: { role, sellerStatus, updatedAt: new Date() } }
  );

  return result.matchedCount === 1;
}
