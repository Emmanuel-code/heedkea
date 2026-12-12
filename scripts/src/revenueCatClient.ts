/**
 * Minimal RevenueCat REST API v2 client (fetch-based).
 *
 * Replaces the undeclared `@replit/revenuecat-sdk` phantom dependency, which
 * was never in scripts/package.json and broke the root typecheck. The
 * function signatures mirror the generated SDK the seed script was written
 * against: each call resolves to `{ data, error }` instead of throwing on
 * HTTP errors, so existing error handling in seedRevenueCat.ts keeps working.
 *
 * Docs: https://www.revenuecat.com/docs/api-v2
 */

const BASE_URL = "https://api.revenuecat.com/v2";

export interface RcError {
  type: string;
  message: string;
  status: number;
}

export type RcResult<T> = { data: T; error: null } | { data: null; error: RcError };

export interface Project { id: string; name: string }
export interface App { id: string; type: string; name?: string }
export interface Product { id: string; store_identifier: string; app_id: string }
export interface Entitlement { id: string; lookup_key: string }
export interface Offering { id: string; lookup_key: string; is_current?: boolean }
export interface Package { id: string; lookup_key: string }
export interface ListResponse<T> { items: T[] }

export interface CreateProductData {
  body: {
    store_identifier: string;
    app_id: string;
    type: string;
    display_name: string;
    subscription?: { duration: string };
    title?: string;
  };
}

export class RevenueCatClient {
  constructor(private readonly apiKey: string) {}

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number>
  ): Promise<RcResult<T>> {
    const qs = query
      ? "?" + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()
      : "";
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}${path}${qs}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      return {
        data: null,
        error: { type: "network_error", message: e instanceof Error ? e.message : String(e), status: 0 },
      };
    }
    const text = await res.text();
    let parsed: any = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
    if (!res.ok) {
      return {
        data: null,
        error: {
          type: parsed?.type ?? "http_error",
          message: parsed?.message ?? `RevenueCat API ${method} ${path} failed (${res.status})`,
          status: res.status,
        },
      };
    }
    return { data: parsed as T, error: null };
  }

  /** SDK-style generic POST used by the seed script for test-store prices. */
  async post<T>(opts: { url: string; path: Record<string, string>; body?: unknown }): Promise<RcResult<T>> {
    let path = opts.url;
    for (const [k, v] of Object.entries(opts.path)) {
      path = path.replace(`{${k}}`, encodeURIComponent(v));
    }
    return this.request<T>("POST", path, opts.body);
  }
}

interface CallOpts {
  client: RevenueCatClient;
  path?: Record<string, string>;
  query?: Record<string, string | number>;
  body?: unknown;
}

const enc = encodeURIComponent;

export function listProjects(o: CallOpts) {
  return o.client.request<ListResponse<Project>>("GET", "/projects", undefined, o.query);
}
export function createProject(o: CallOpts) {
  return o.client.request<Project>("POST", "/projects", o.body);
}
export function listApps(o: CallOpts) {
  return o.client.request<ListResponse<App>>("GET", `/projects/${enc(o.path!.project_id)}/apps`, undefined, o.query);
}
export function createApp(o: CallOpts) {
  return o.client.request<App>("POST", `/projects/${enc(o.path!.project_id)}/apps`, o.body);
}
export function listAppPublicApiKeys(o: CallOpts) {
  return o.client.request<ListResponse<{ key: string }>>(
    "GET",
    `/projects/${enc(o.path!.project_id)}/apps/${enc(o.path!.app_id)}/public_api_keys`
  );
}
export function listProducts(o: CallOpts) {
  return o.client.request<ListResponse<Product>>("GET", `/projects/${enc(o.path!.project_id)}/products`, undefined, o.query);
}
export function createProduct(o: CallOpts) {
  return o.client.request<Product>("POST", `/projects/${enc(o.path!.project_id)}/products`, o.body);
}
export function listEntitlements(o: CallOpts) {
  return o.client.request<ListResponse<Entitlement>>("GET", `/projects/${enc(o.path!.project_id)}/entitlements`, undefined, o.query);
}
export function createEntitlement(o: CallOpts) {
  return o.client.request<Entitlement>("POST", `/projects/${enc(o.path!.project_id)}/entitlements`, o.body);
}
export function attachProductsToEntitlement(o: CallOpts) {
  return o.client.request(
    "POST",
    `/projects/${enc(o.path!.project_id)}/entitlements/${enc(o.path!.entitlement_id)}/actions/attach_products`,
    o.body
  );
}
export function listOfferings(o: CallOpts) {
  return o.client.request<ListResponse<Offering>>("GET", `/projects/${enc(o.path!.project_id)}/offerings`, undefined, o.query);
}
export function createOffering(o: CallOpts) {
  return o.client.request<Offering>("POST", `/projects/${enc(o.path!.project_id)}/offerings`, o.body);
}
export function updateOffering(o: CallOpts) {
  return o.client.request<Offering>(
    "PATCH",
    `/projects/${enc(o.path!.project_id)}/offerings/${enc(o.path!.offering_id)}`,
    o.body
  );
}
export function listPackages(o: CallOpts) {
  return o.client.request<ListResponse<Package>>(
    "GET",
    `/projects/${enc(o.path!.project_id)}/offerings/${enc(o.path!.offering_id)}/packages`,
    undefined,
    o.query
  );
}
export function createPackages(o: CallOpts) {
  return o.client.request<Package>(
    "POST",
    `/projects/${enc(o.path!.project_id)}/offerings/${enc(o.path!.offering_id)}/packages`,
    o.body
  );
}
export async function attachProductsToPackage(o: CallOpts) {
  const primary = await o.client.request(
    "POST",
    `/projects/${enc(o.path!.project_id)}/packages/${enc(o.path!.package_id)}/actions/attach_products`,
    o.body
  );
  if (!primary.error || primary.error.status !== 404 || !o.path!.offering_id) return primary;
  // Fallback path shape used by some API versions.
  return o.client.request(
    "POST",
    `/projects/${enc(o.path!.project_id)}/offerings/${enc(o.path!.offering_id)}/packages/${enc(o.path!.package_id)}/actions/attach_products`,
    o.body
  );
}

export async function getUncachableRevenueCatClient(): Promise<RevenueCatClient> {
  const key = process.env.REVENUECAT_SECRET_KEY;
  if (!key) {
    throw new Error(
      "REVENUECAT_SECRET_KEY is not set.\n" +
      "Set it as a secret: the value should start with 'sk_' and comes from\n" +
      "RevenueCat Dashboard → Project Settings → API Keys → Secret keys."
    );
  }
  return new RevenueCatClient(key);
}
