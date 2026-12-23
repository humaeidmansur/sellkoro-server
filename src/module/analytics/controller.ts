import type { Request, Response } from "express";
import {
  getAdminOverview,
  getAdminProducts,
  getAdminSales,
  getAdminUsers,
  getSellerOverview,
  getSellerProducts,
  getSellerSales,
  type AnalyticsRange,
  type TrendInterval,
} from "./model.js";

function isValidUserId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function parseDate(value: unknown, endOfDate: boolean): Date | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > 40) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!dateOnly && !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  if (dateOnly && endOfDate) date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function parseRange(req: Request): AnalyticsRange | undefined {
  const rawFrom = req.query.from;
  const rawTo = req.query.to;
  const from = parseDate(rawFrom, false);
  const to = parseDate(rawTo, true);
  if (from === null || to === null) return undefined;
  if (from && to && from >= to) return undefined;
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

function rangeResponse(range: AnalyticsRange) {
  return {
    from: range.from?.toISOString() ?? null,
    to: range.to?.toISOString() ?? null,
  };
}

function parseInterval(req: Request): TrendInterval | undefined {
  const value = req.query.interval;
  if (value === undefined) return "day";
  if (typeof value !== "string") return undefined;
  return value === "day" || value === "week" || value === "month"
    ? value
    : undefined;
}

function validRequest(
  req: Request,
  res: Response,
  withInterval = false
): { range: AnalyticsRange; interval?: TrendInterval } | undefined {
  const range = parseRange(req);
  const interval = withInterval ? parseInterval(req) : undefined;
  if (!range || (withInterval && !interval)) {
    res.status(400).json({
      success: false,
      message: "Invalid date range or trend interval",
    });
    return undefined;
  }
  return { range, ...(interval ? { interval } : {}) };
}

async function adminAnalytics(
  req: Request,
  res: Response,
  load: (range: AnalyticsRange, interval?: TrendInterval) => Promise<unknown>,
  withInterval = false
): Promise<void> {
  const parsed = validRequest(req, res, withInterval);
  if (!parsed) return;
  try {
    const data = await load(parsed.range, parsed.interval);
    res.status(200).json({
      success: true,
      data,
      dateRange: rangeResponse(parsed.range),
    });
  } catch {
    console.error("Admin analytics query failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve analytics",
    });
  }
}

async function sellerAnalytics(
  req: Request,
  res: Response,
  load: (
    sellerId: string,
    range: AnalyticsRange,
    interval?: TrendInterval
  ) => Promise<unknown>,
  withInterval = false
): Promise<void> {
  const sellerId = req.user?.sub;
  if (!isValidUserId(sellerId)) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated seller is required",
    });
    return;
  }
  const parsed = validRequest(req, res, withInterval);
  if (!parsed) return;
  try {
    const data = await load(sellerId, parsed.range, parsed.interval);
    res.status(200).json({
      success: true,
      data,
      dateRange: rangeResponse(parsed.range),
    });
  } catch {
    console.error("Seller analytics query failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve analytics",
    });
  }
}

export async function adminOverview(req: Request, res: Response): Promise<void> {
  await adminAnalytics(req, res, (range) => getAdminOverview(range));
}

export async function adminSales(req: Request, res: Response): Promise<void> {
  await adminAnalytics(
    req,
    res,
    (range, interval) => getAdminSales(range, interval!),
    true
  );
}

export async function adminUsers(req: Request, res: Response): Promise<void> {
  await adminAnalytics(
    req,
    res,
    (range, interval) => getAdminUsers(range, interval!),
    true
  );
}

export async function adminProducts(
  req: Request,
  res: Response
): Promise<void> {
  await adminAnalytics(req, res, (range) => getAdminProducts(range));
}

export async function sellerOverview(
  req: Request,
  res: Response
): Promise<void> {
  await sellerAnalytics(req, res, (sellerId, range) =>
    getSellerOverview(sellerId, range)
  );
}

export async function sellerSales(
  req: Request,
  res: Response
): Promise<void> {
  await sellerAnalytics(
    req,
    res,
    (sellerId, range, interval) => getSellerSales(sellerId, range, interval!),
    true
  );
}

export async function sellerProducts(
  req: Request,
  res: Response
): Promise<void> {
  await sellerAnalytics(req, res, (sellerId, range) =>
    getSellerProducts(sellerId, range)
  );
}
