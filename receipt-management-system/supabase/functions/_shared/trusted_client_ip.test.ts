import { trustedClientIp } from "./trusted_client_ip.ts";

function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, got ${String(actual)}.`);
}

Deno.test("uses the client address from a trusted proxy chain", () => {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.10, 198.51.100.20",
  });
  assertEquals(trustedClientIp(headers, "198.51.100.20"), "203.0.113.10");
});

Deno.test("rejects forwarded headers when no trusted proxies are configured", () => {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.10",
  });
  assertEquals(trustedClientIp(headers, undefined), null);
});

Deno.test("does not accept spoofed forwarded client values", () => {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.10",
  });
  assertEquals(trustedClientIp(headers, "198.51.100.20"), null);
});
