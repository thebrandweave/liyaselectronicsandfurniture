export function isValidOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;

  const allowed = new Set<string>();

  try {
    allowed.add(new URL(req.url).origin);
  } catch {
    // ignore malformed URL
  }

  const forwardedHost = req.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();

  if (host) {
    if (forwardedProto) {
      allowed.add(`${forwardedProto}://${host}`);
    } else {
      allowed.add(`https://${host}`);
      allowed.add(`http://${host}`);
    }
  }

  if (process.env.APP_URL) {
    try {
      allowed.add(new URL(process.env.APP_URL).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  return allowed.has(origin);
}

export function isSecureRequest(req: Request): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;

  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (forwardedProto) {
    return forwardedProto === "https";
  }

  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}
