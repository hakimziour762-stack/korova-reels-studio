import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export function isAuthorized(request: NextRequest) {
  const configured = process.env.ADMIN_API_KEY;
  if (!configured) return process.env.NODE_ENV !== "production";
  const provided = request.headers.get("x-admin-key") || "";
  const left = Buffer.from(configured);
  const right = Buffer.from(provided);
  return left.length === right.length && timingSafeEqual(left, right);
}
