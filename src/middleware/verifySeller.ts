import type { NextFunction, Request, Response } from "express";

export function verifySeller(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({
      message: "Please log in first",
    });
    return;
  }

  const roles = req.user.role
    ?.split(",")
    .map((role) => role.trim());

  const isAdmin = roles?.includes("admin") ?? false;
  const isApprovedSeller =
    roles?.includes("seller") && req.user.sellerStatus === "approved";

  if (!isAdmin && !isApprovedSeller) {
    res.status(403).json({
      message: "Seller access is required",
    });
    return;
  }

  next();
}
