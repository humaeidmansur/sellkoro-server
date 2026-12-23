import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  createSellerApplication,
  deletePendingSellerApplication,
  findLatestSellerApplication,
  findPendingSellerApplication,
  findSellerApplicationById,
  listPendingSellerApplications,
  returnApplicationToPending,
  transitionPendingApplication,
  updateUserSellerState,
  type IdentityDocumentType,
  type SellerApplication,
} from "./model.js";
import {
  decryptIdentityDocument,
  encryptIdentityDocument,
} from "./identityDocument.js";

const MAX_PENDING_LIMIT = 100;

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function getAuthenticatedUserId(req: Request): string | undefined {
  const userId = req.user?.sub;
  return isObjectId(userId) ? userId : undefined;
}

function rolesFromRequest(req: Request): string[] {
  return (
    req.user?.role
      ?.split(",")
      .map((role) => role.trim())
      .filter(Boolean) ?? []
  );
}

function getApplicationId(value: unknown): ObjectId | undefined {
  if (!isObjectId(value)) return undefined;
  return new ObjectId(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function publicApplication(application: SellerApplication) {
  return {
    id: application._id.toHexString(),
    businessName: application.businessName,
    businessDescription: application.businessDescription,
    status: application.status,
    rejectionReason: application.rejectionReason,
    reviewedAt: application.reviewedAt,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

function adminApplicationSummary(application: SellerApplication) {
  return {
    id: application._id.toHexString(),
    userId: application.userId,
    businessName: application.businessName,
    businessDescription: application.businessDescription,
    status: application.status,
    createdAt: application.createdAt,
  };
}

function duplicateKey(error: unknown): boolean {
  return (
    isRecord(error) &&
    "code" in error &&
    error.code === 11000
  );
}

export async function submitSellerApplication(
  req: Request,
  res: Response
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    res.status(401).json({ message: "A valid authenticated user is required" });
    return;
  }

  if (!rolesFromRequest(req).includes("user")) {
    res.status(403).json({ message: "Only regular users may apply" });
    return;
  }

  if (!isRecord(req.body)) {
    res.status(400).json({ message: "Application data is required" });
    return;
  }

  const allowedFields = new Set([
    "businessName",
    "businessDescription",
    "identityDocument",
  ]);
  if (Object.keys(req.body).some((key) => !allowedFields.has(key))) {
    res.status(400).json({ message: "Application contains unsupported fields" });
    return;
  }

  const { businessName, businessDescription, identityDocument } = req.body;
  if (
    typeof businessName !== "string" ||
    businessName.trim().length < 2 ||
    businessName.trim().length > 120
  ) {
    res.status(400).json({
      message: "Business name must be between 2 and 120 characters",
    });
    return;
  }

  if (
    typeof businessDescription !== "string" ||
    businessDescription.trim().length < 20 ||
    businessDescription.trim().length > 2000
  ) {
    res.status(400).json({
      message: "Business description must be between 20 and 2000 characters",
    });
    return;
  }

  if (
    !isRecord(identityDocument) ||
    Object.keys(identityDocument).some(
      (key) => key !== "type" && key !== "number"
    )
  ) {
    res.status(400).json({
      message: "Identity document type and number are required",
    });
    return;
  }

  const documentType = identityDocument.type;
  const documentNumber =
    typeof identityDocument.number === "string"
      ? identityDocument.number.trim()
      : "";
  if (
    (documentType !== "nid" &&
      documentType !== "passport" &&
      documentType !== "other") ||
    documentNumber.length < 4 ||
    documentNumber.length > 128
  ) {
    res.status(400).json({
      message: "Identity document information is invalid",
    });
    return;
  }

  let createdApplication: SellerApplication | undefined;
  try {
    if (await findPendingSellerApplication(userId)) {
      res.status(409).json({
        message: "A pending seller application already exists",
      });
      return;
    }

    createdApplication = await createSellerApplication({
      userId,
      businessName: businessName.trim(),
      businessDescription: businessDescription.trim(),
      identityDocumentType: documentType as IdentityDocumentType,
      identityDocumentEncrypted: encryptIdentityDocument(
        documentType,
        documentNumber
      ),
    });

    const updatedUser = await updateUserSellerState(
      userId,
      "user",
      "pending"
    );
    if (!updatedUser) {
      await deletePendingSellerApplication(createdApplication._id);
      res.status(409).json({
        message: "Your account cannot submit a seller application",
      });
      return;
    }

    res.status(201).json({
      application: publicApplication(createdApplication),
    });
  } catch (error: unknown) {
    if (createdApplication) {
      try {
        await deletePendingSellerApplication(createdApplication._id);
      } catch {
        console.error("Could not clean up failed seller application submission");
      }
    }
    if (duplicateKey(error)) {
      res.status(409).json({
        message: "A pending seller application already exists",
      });
      return;
    }
    console.error("Seller application submission failed");
    res.status(500).json({ message: "Could not submit seller application" });
  }
}

export async function getMySellerApplication(
  req: Request,
  res: Response
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    res.status(401).json({ message: "A valid authenticated user is required" });
    return;
  }

  try {
    const application = await findLatestSellerApplication(userId);
    if (!application) {
      res.status(404).json({ message: "Seller application not found" });
      return;
    }
    res.status(200).json({ application: publicApplication(application) });
  } catch {
    console.error("Seller application lookup failed");
    res.status(500).json({ message: "Could not retrieve seller application" });
  }
}

export async function getPendingSellerApplications(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    const applications = await listPendingSellerApplications(MAX_PENDING_LIMIT);
    res.status(200).json({
      applications: applications.map(adminApplicationSummary),
    });
  } catch {
    console.error("Pending seller application lookup failed");
    res.status(500).json({ message: "Could not retrieve applications" });
  }
}

export async function getSellerApplicationDetails(
  req: Request,
  res: Response
): Promise<void> {
  const id = getApplicationId(req.params.id);
  if (!id) {
    res.status(400).json({ message: "Invalid seller application ID" });
    return;
  }

  try {
    const application = await findSellerApplicationById(id);
    if (!application) {
      res.status(404).json({ message: "Seller application not found" });
      return;
    }

    const identityDocument = decryptIdentityDocument(
      application.identityDocumentEncrypted
    );
    res.status(200).json({
      application: {
        ...adminApplicationSummary(application),
        status: application.status,
        reviewedBy: application.reviewedBy,
        reviewedAt: application.reviewedAt,
        rejectionReason: application.rejectionReason,
        identityDocument,
      },
    });
  } catch {
    console.error("Seller application detail lookup failed");
    res.status(500).json({
      message: "Could not retrieve seller application details",
    });
  }
}

async function reviewSellerApplication(
  req: Request,
  res: Response,
  status: "approved" | "rejected"
): Promise<void> {
  const id = getApplicationId(req.params.id);
  if (!id) {
    res.status(400).json({ message: "Invalid seller application ID" });
    return;
  }

  const reviewerId = getAuthenticatedUserId(req);
  if (!reviewerId) {
    res.status(401).json({ message: "A valid authenticated admin is required" });
    return;
  }

  let rejectionReason: string | undefined;
  if (status === "rejected") {
    if (req.body !== undefined && !isRecord(req.body)) {
      res.status(400).json({ message: "Invalid rejection details" });
      return;
    }
    const body = isRecord(req.body) ? req.body : {};
    if (Object.keys(body).some((key) => key !== "reason")) {
      res.status(400).json({ message: "Invalid rejection details" });
      return;
    }
    if (body.reason !== undefined) {
      if (
        typeof body.reason !== "string" ||
        body.reason.trim().length === 0 ||
        body.reason.trim().length > 1000
      ) {
        res.status(400).json({
          message: "Rejection reason must be between 1 and 1000 characters",
        });
        return;
      }
      rejectionReason = body.reason.trim();
    }
  }

  try {
    const application = await findSellerApplicationById(id);
    if (!application) {
      res.status(404).json({ message: "Seller application not found" });
      return;
    }
    if (application.userId === reviewerId) {
      res.status(403).json({
        message: "You cannot review your own seller application",
      });
      return;
    }
    if (application.status !== "pending") {
      res.status(409).json({
        message: "Seller application has already been processed",
      });
      return;
    }

    const transitioned = await transitionPendingApplication(
      id,
      status,
      reviewerId,
      rejectionReason
    );
    if (!transitioned) {
      res.status(409).json({
        message: "Seller application has already been processed",
      });
      return;
    }

    const updatedUser = await updateUserSellerState(
      application.userId,
      status === "approved" ? "seller" : "user",
      status
    );
    if (!updatedUser) {
      await returnApplicationToPending(id);
      res.status(409).json({
        message: "Applicant account changed; application was not processed",
      });
      return;
    }

    res.status(200).json({
      application: {
        id: application._id.toHexString(),
        userId: application.userId,
        status,
        reviewedAt: new Date(),
      },
    });
  } catch {
    console.error(`Seller application ${status} operation failed`);
    try {
      await returnApplicationToPending(id);
    } catch {
      console.error("Could not restore seller application pending status");
    }
    res.status(500).json({
      message: `Could not ${status === "approved" ? "approve" : "reject"} seller application`,
    });
  }
}

export async function approveSellerApplication(
  req: Request,
  res: Response
): Promise<void> {
  await reviewSellerApplication(req, res, "approved");
}

export async function rejectSellerApplication(
  req: Request,
  res: Response
): Promise<void> {
  await reviewSellerApplication(req, res, "rejected");
}
