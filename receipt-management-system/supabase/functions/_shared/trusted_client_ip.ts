export function trustedClientIp(
  requestHeaders: Headers,
  trustedProxyIps: string | undefined,
): string | null {
  if (!trustedProxyIps?.trim()) return null;

  const trusted = new Set(
    trustedProxyIps.split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );
  if (trusted.size === 0) return null;

  const forwarded = requestHeaders.get("x-forwarded-for");
  if (!forwarded) return null;

  const chain = forwarded.split(",").map((value) => value.trim()).filter(Boolean);
  if (chain.length === 0) return null;
  const nearestHop = chain[chain.length - 1];
  if (!trusted.has(nearestHop)) return null;

  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const value = chain[index];
    if (!trusted.has(value)) return isIpLiteral(value) ? value : null;
  }

  return null;
}

function isIpLiteral(value: string): boolean {
  if (/^[0-9a-f:.]+$/i.test(value) && value.includes(":")) {
    return true;
  }
  const octets = value.split(".");
  return octets.length === 4
    && octets.every((octet) => /^\d{1,3}$/.test(octet)
      && Number(octet) >= 0
      && Number(octet) <= 255);
}
