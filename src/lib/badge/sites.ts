import crypto from 'node:crypto';

/**
 * Registered sites.
 *
 * A customer registers the domain that will carry the badge, and gets back an
 * unguessable site id. The badge embeds that id; the verification page looks it
 * up and answers with aggregate numbers only — how many requests and how many
 * values have been masked for that account — so the seal is backed by real traffic
 * instead of a hardcoded image anyone could copy.
 *
 * Aggregates only. No payloads, no prompts, no visitor data, no per-request rows.
 */

export interface Site {
  id: string;
  accountId: string;
  label: string;
  domain: string;
  createdAt: string;
}

export const MAX_SITES_PER_ACCOUNT = 5;

function normaliseDomain(input: string): string {
  const raw = input.trim().toLowerCase();
  if (!raw) return '';
  try {
    const withScheme = raw.includes('://') ? raw : `https://${raw}`;
    const url = new URL(withScheme);
    return url.host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export class SiteStore {
  private sites: Site[] = [];

  create(accountId: string, input: { label?: string; domain?: string }): { ok: true; site: Site } | { ok: false; error: string } {
    const domain = normaliseDomain(input.domain ?? '');
    if (!domain) return { ok: false, error: 'Enter the domain that will show the badge, e.g. app.example.com' };

    if (this.sites.filter((site) => site.accountId === accountId).length >= MAX_SITES_PER_ACCOUNT) {
      return { ok: false, error: `Site limit reached (${MAX_SITES_PER_ACCOUNT}). Delete one first.` };
    }

    const site: Site = {
      id: `site_${crypto.randomBytes(9).toString('hex')}`,
      accountId,
      label: (input.label ?? '').trim().slice(0, 60) || domain,
      domain,
      createdAt: new Date().toISOString(),
    };
    this.sites.unshift(site);
    return { ok: true, site };
  }

  listForAccount(accountId: string): Site[] {
    return this.sites.filter((site) => site.accountId === accountId);
  }

  find(id: string): Site | null {
    if (typeof id !== 'string' || id.length < 8) return null;
    return this.sites.find((site) => site.id === id) ?? null;
  }

  remove(accountId: string, id: string): boolean {
    const index = this.sites.findIndex((site) => site.id === id && site.accountId === accountId);
    if (index === -1) return false;
    this.sites.splice(index, 1);
    return true;
  }

  /**
   * Re-seat a site from the browser mirror after a cold start.
   *
   * The id is preserved because it is already embedded in the customer's HTML:
   * re-registering under a new id would silently break every installed badge.
   */
  restoreSite(input: {
    id: string;
    accountId: string;
    label?: string;
    domain?: string;
    createdAt?: string;
  }): Site | null {
    if (typeof input.id !== 'string' || !input.id.startsWith('site_')) return null;
    if (this.find(input.id)) return this.find(input.id);

    const domain = normaliseDomain(input.domain ?? '');
    if (!domain) return null;
    if (this.sites.filter((site) => site.accountId === input.accountId).length >= MAX_SITES_PER_ACCOUNT) return null;

    const site: Site = {
      id: input.id,
      accountId: input.accountId,
      label: (input.label ?? '').trim().slice(0, 60) || domain,
      domain,
      createdAt: typeof input.createdAt === 'string' ? input.createdAt : new Date().toISOString(),
    };
    this.sites.unshift(site);
    return site;
  }

  /** Test helper. */
  reset(): void {
    this.sites = [];
  }
}

export const siteStore = new SiteStore();
