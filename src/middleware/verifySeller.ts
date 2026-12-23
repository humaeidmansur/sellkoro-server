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

  if (!roles?.includes("seller") && !roles?.includes("admin")) {
    res.status(403).json({
      message: "Seller access is required",
    });
    return;
  }

  next();
}
