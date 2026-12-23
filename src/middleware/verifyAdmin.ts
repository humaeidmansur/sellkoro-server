import type {
  Request,
  Response,
  NextFunction,
} from "express";

function userHasRole(role: string | undefined, expectedRole: string): boolean {
  return role?.split(",").map((item) => item.trim()).includes(expectedRole) ?? false;
}

export function verifyAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const user = req.user;

  if (!user) {
    res.status(401).json({
      message: "Please log in first",
    });
    return;
  }

  if (!userHasRole(user.role, "admin")) {
    res.status(403).json({
      message: "Admin access is required",
    });
    return;
  }

  next();
}
