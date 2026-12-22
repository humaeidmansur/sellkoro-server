import type {
  Request,
  Response,
  NextFunction,
} from "express";

export function verifyAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const user = (req as Request & { user?: { role: string } }).user;

  if (!user) {
    res.status(401).json({
      message: "Please log in first",
    });
    return;
  }

  if (user.role !== "admin") {
    res.status(403).json({
      message: "Admin access is required",
    });
    return;
  }

  next();
}