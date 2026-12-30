/**
 * Operator URL validation to guard against Server-Side Request Forgery (SSRF)
 * when configuring UPSTREAM_BASE_URL.
 *
 * Security notes:
 * - Only http: and https: protocols are allowed.
 * - Embedded credentials (user:pass@host) are rejected.
 * - Loopback, private RFC1918, link-local, and cloud metadata endpoints are blocked.
 * - Upstream URLs come strictly from operator environment configuration, never
 *   from untrusted request bodies or headers.
 */

function isPrivateOrLocalIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & AWS/GCP metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 carrier-grade NAT
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata' ||
    lower === '::1' ||
    lower === '0:0:0:0:0:0:0:1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true;
  }

  // IPv4 literal check
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower)) {
    return isPrivateOrLocalIPv4(lower);
  }

  // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
      return isPrivateOrLocalIPv4(mapped);
    }
  }

  return false;
}

export function validateUpstreamBaseUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; reason: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, reason: 'Upstream URL is empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Upstream URL is not a valid absolute URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Upstream URL must use http:// or https://.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Upstream URL must not contain embedded credentials.' };
  }

  if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      reason: 'Upstream URL points to a blocked local, private, or metadata destination.',
    };
  }

  return { ok: true, url: parsed };
}

export function buildUpstreamCompletionsUrl(baseUrl: URL): string {
  const normalized = baseUrl.toString().replace(/\/+$/, '');
  if (normalized.endsWith('/chat/completions')) {
    return normalized;
  }
  if (normalized.endsWith('/v1')) {
    return `${normalized}/chat/completions`;
  }
  return `${normalized}/v1/chat/completions`;
}
