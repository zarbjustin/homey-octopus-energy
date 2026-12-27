'use strict';

import type { Rate, ConsumptionRecord } from './rates';
import { productCodeFromTariff } from './rates';
import {
  JsonBody, parseRetryAfter, readJson, ResponseLimitError, withResponseTimeout,
} from './http';

const BASE_URL = 'https://api.octopus.energy/v1';
const MAX_PAGINATION_PAGES = 50;
const MIB = 1024 * 1024;
const PRODUCT_LIMITS = { pageRows: 1500, totalRows: 10000, bytes: 8 * MIB };
const RATE_LIMITS = { pageRows: 1500, totalRows: 50000, bytes: 12 * MIB };
const CONSUMPTION_LIMITS = { pageRows: 25000, totalRows: 100000, bytes: 16 * MIB };

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface Agreement {
  tariff_code: string;
  valid_from: string | null;
  valid_to: string | null;
}

export interface ElectricityMeterPoint {
  mpan: string;
  is_export?: boolean;
  meters: Array<{ serial_number: string }>;
  agreements: Agreement[];
}

export interface GasMeterPoint {
  mprn: string;
  meters: Array<{ serial_number: string }>;
  agreements: Agreement[];
}

export interface Property {
  electricity_meter_points?: ElectricityMeterPoint[];
  gas_meter_points?: GasMeterPoint[];
}

export interface Account {
  number: string;
  properties: Property[];
  balance?: number;
}

interface ProductTariffSummary {
  code?: string;
}

type RegionalTariffs = Record<string, Record<string, ProductTariffSummary>>;

export interface ProductDetails {
  code: string;
  single_register_electricity_tariffs?: RegionalTariffs;
  dual_register_electricity_tariffs?: RegionalTariffs;
  single_register_gas_tariffs?: RegionalTariffs;
}

export type FuelType = 'electricity' | 'gas';

/** A single discovered meter, flattened from the account response. */
export interface DiscoveredMeter {
  fuel: FuelType;
  /** MPAN (electricity) or MPRN (gas). */
  mpxn: string;
  serial: string;
  isExport: boolean;
  tariffCode: string | null;
  productCode: string | null;
}

export class OctopusApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'OctopusApiError';
  }
}

export interface OctopusClientOptions {
  apiKey: string;
  accountNumber?: string;
  baseUrl?: string;
  /** Max attempts for network and transient server failures. */
  maxRetries?: number;
  /** Per-request timeout in ms; a hung request would otherwise stall refreshes. */
  timeoutMs?: number;
  /** Override the fetch implementation (for testing). */
  fetchImpl?: typeof fetch;
}

/**
 * Thin, typed wrapper around the Octopus Energy REST API.
 * Auth is HTTP Basic with the API key as the username and a blank password.
 */
export class OctopusClient {

  private readonly apiKey: string;

  private readonly baseUrl: string;

  private readonly baseOrigin: string;

  private readonly maxRetries: number;

  private readonly timeoutMs: number;

  private readonly fetchImpl: typeof fetch;

  /** Short-TTL GET coalescing: dedupe identical concurrent requests and reuse an
   *  identical response for a few seconds so overlapping reads within one refresh
   *  cycle (e.g. monthly-cost + billing summary hitting the same consumption/rates/
   *  standing endpoints, or the two per-refresh carbon calls) cost one network
   *  request. TTL is far below any poll interval, so it is dedup — not a cache that
   *  changes cross-cycle freshness. Responses are cloned on return so a caller that
   *  mutates its result cannot corrupt a coalesced peer's copy. */
  private readonly getInflight = new Map<string, Promise<JsonBody<unknown>>>();

  private readonly getCache = new Map<string, { ts: number; body: JsonBody<unknown> }>();

  private readonly throttleScope: string | symbol;

  // Only actively throttled accounts have entries. A key repair keeps the same account cooldown.
  private static readonly cooldowns = new Map<string | symbol, number>();

  private static readonly GET_COALESCE_TTL_MS = 10_000;

  constructor(opts: OctopusClientOptions) {
    if (!opts.apiKey) throw new Error('An Octopus API key is required.');
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? BASE_URL).replace(/\/+$/, '');
    const parsedBase = new URL(this.baseUrl);
    if (parsedBase.protocol !== 'https:' && !opts.fetchImpl) {
      throw new Error('The Octopus API endpoint must use HTTPS.');
    }
    if (parsedBase.username || parsedBase.password) {
      throw new Error('The Octopus API endpoint must not contain credentials.');
    }
    this.baseOrigin = parsedBase.origin;
    this.throttleScope = opts.accountNumber ? `${this.baseOrigin}|${opts.accountNumber}` : Symbol('REST client');
    this.maxRetries = opts.maxRetries ?? 3;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /**
   * fetch with a hard timeout. Without this, a stalled socket leaves the
   * awaiting refresh pending forever, which (combined with the single-flight
   * guard in the device) permanently freezes all future price updates.
   */
  private async fetchWithTimeout<T>(url: string, init: RequestInit, consume: (res: Response) => Promise<T>): Promise<T> {
    return withResponseTimeout(this.fetchImpl, url, { ...init, redirect: 'manual' }, this.timeoutMs, consume);
  }

  private authHeader(): string {
    const token = Buffer.from(`${this.apiKey}:`).toString('base64');
    return `Basic ${token}`;
  }

  private buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
    const absolute = /^https?:\/\//i.test(path);
    const separator = path.startsWith('/') ? '' : '/';
    const url = new URL(absolute ? path : `${this.baseUrl}${separator}${path}`);
    if (url.origin !== this.baseOrigin) {
      throw new Error('Refusing to send Octopus credentials to an unexpected origin.');
    }
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  /** Perform a GET with short-TTL coalescing (dedupe concurrent + brief reuse). */
  async get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
    const body = await this.getBody<T>(this.buildUrl(path, params));
    return OctopusClient.clone(body.value);
  }

  /** Internal callers treat the shared parse as read-only and clone only accepted rows. */
  private async getBody<T>(url: string, maxBytes = 4 * MIB, pageRows?: number): Promise<JsonBody<T>> {
    const key = `${maxBytes}|${pageRows ?? ''}|${url}`;
    const cached = this.getCache.get(key);
    if (cached && Date.now() - cached.ts < OctopusClient.GET_COALESCE_TTL_MS) return cached.body as JsonBody<T>;
    const inflight = this.getInflight.get(key);
    if (inflight) return inflight as Promise<JsonBody<T>>;
    const request = this.getUncached<T>(url, maxBytes)
      .then((body) => {
        if (pageRows !== undefined) OctopusClient.checkPage(body.value as Paginated<unknown>, pageRows);
        // Coalesce large pages in flight, but retain only small responses (64 x 128 KiB).
        if (body.bytes <= 128 * 1024) {
          this.getCache.set(key, { ts: Date.now(), body });
          if (this.getCache.size > 64) {
            const oldest = this.getCache.keys().next().value;
            if (oldest !== undefined) this.getCache.delete(oldest);
          }
        }
        return body;
      })
      .finally(() => this.getInflight.delete(key));
    this.getInflight.set(key, request);
    return request;
  }

  /** Structured clone so coalesced callers never share a mutable reference. */
  private static clone<T>(value: T): T {
    if (value === null || typeof value !== 'object') return value;
    const sc = (globalThis as { structuredClone?: (v: unknown) => unknown }).structuredClone;
    return (sc ? sc(value) : JSON.parse(JSON.stringify(value))) as T;
  }

  /** Perform a single GET request with auth, retry and typed error handling. */
  private async getUncached<T>(url: string, maxBytes: number): Promise<JsonBody<T>> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const remaining = (OctopusClient.cooldowns.get(this.throttleScope) ?? 0) - Date.now();
      if (remaining > 0) throw new OctopusApiError(429, 'Octopus API rate limited.', remaining);
      try {
        return await this.fetchWithTimeout(url, {
          method: 'GET',
          headers: {
            Authorization: this.authHeader(),
            Accept: 'application/json',
          },
        }, async (res) => {
          if (res.status >= 300 && res.status < 400) {
            throw new OctopusApiError(res.status, 'Octopus API redirects are not permitted.');
          }
          if (res.status === 401) {
            throw new OctopusApiError(401, 'Authentication failed — check your API key.');
          }
          if (res.status === 404) {
            throw new OctopusApiError(404, 'The requested Octopus resource was not found.');
          }
          if (res.status === 429 || res.status >= 500) {
            const retryAfter = res.headers?.get?.('retry-after') ?? null;
            const retryAfterMs = parseRetryAfter(retryAfter);
            if (res.status === 429) {
              const now = Date.now();
              const { cooldowns } = OctopusClient;
              for (const [scope, until] of cooldowns) if (until <= now) cooldowns.delete(scope);
              const until = now + Math.max(5 * 60_000, retryAfterMs ?? 0);
              cooldowns.set(this.throttleScope, Math.max(cooldowns.get(this.throttleScope) ?? 0, until));
            }
            throw new OctopusApiError(
              res.status,
              `Temporary Octopus API error (${res.status}).`,
              retryAfterMs,
            );
          }
          if (!res.ok) {
            throw new OctopusApiError(res.status, `Octopus API request failed (${res.status}).`, parseRetryAfter(res.headers?.get?.('retry-after') ?? null));
          }
          return readJson<T>(res, maxBytes);
        });
      } catch (err) {
        lastErr = err;
        const networkFailure = err instanceof TypeError
          || (err instanceof Error && err.name === 'AbortError');
        const transient = networkFailure || (err instanceof OctopusApiError && err.status >= 500 && err.retryAfterMs === undefined);
        if (!transient || attempt === this.maxRetries - 1) {
          if (networkFailure) {
            throw new OctopusApiError(0, 'The Octopus API request could not be completed.');
          }
          throw err;
        }
        const backoff = 2 ** attempt * 1000 + Math.floor(Math.random() * 250);
        await new Promise((resolve) => {
          globalThis.setTimeout(resolve, backoff);
        });
      }
    }
    throw lastErr;
  }

  /** Follow `next` links and return all results across pages. */
  async getAll<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T[]> {
    return this.getPages<T>(path, params, PRODUCT_LIMITS);
  }

  private async getPages<T>(
    path: string, params: Record<string, string | number | undefined> | undefined, limits: typeof PRODUCT_LIMITS,
  ): Promise<T[]> {
    const out: T[] = [];
    const seen = new Set<string>();
    const query = Number(params?.page_size) > limits.pageRows ? { ...params, page_size: limits.pageRows } : params;
    let url = this.buildUrl(path, query);
    let bytes = 0;
    for (;;) {
      if (seen.has(url)) throw new Error('Octopus API pagination returned a repeated page.');
      if (seen.size === MAX_PAGINATION_PAGES) throw new ResponseLimitError('Octopus API pagination exceeded the safety limit.');
      seen.add(url);
      const body = await this.getBody<Paginated<T>>(url, Math.min(4 * MIB, limits.bytes - bytes), limits.pageRows);
      bytes += body.bytes;
      const page = body.value;
      if (page.count > limits.totalRows || out.length + page.results.length > limits.totalRows) {
        throw new ResponseLimitError('Octopus API pagination exceeded the safety limit.');
      }
      for (const row of OctopusClient.clone(page.results)) out.push(row);
      if (page.next === null) return out;
      if (bytes === limits.bytes || out.length === limits.totalRows) throw new ResponseLimitError('Octopus API pagination exceeded the safety limit.');
      url = this.buildUrl(page.next);
    }
  }

  private static checkPage<T>(page: Paginated<T>, maxRows: number): void {
    if (!page || !Array.isArray(page.results) || !Number.isSafeInteger(page.count) || page.count < 0
      || (page.next !== null && (typeof page.next !== 'string' || !page.next.trim()))) {
      throw new SyntaxError('Octopus API returned an invalid paginated response.');
    }
    if (page.results.length > maxRows) throw new ResponseLimitError('Octopus API page exceeded the row safety limit.');
  }

  // --- Products ------------------------------------------------------------

  async listProducts(params: Record<string, string | number | undefined> = {}): Promise<Array<{
    code: string;
    display_name: string;
    direction: string;
    brand: string;
    is_variable: boolean;
    is_green: boolean;
    available_to: string | null;
  }>> {
    return this.getAll('/products/', { brand: 'OCTOPUS_ENERGY', ...params });
  }

  /**
   * Find the most relevant active product code whose display name contains the
   * given fragment (case-insensitive), preferring import + still-available ones.
   */
  async findProductCode(nameFragment: string): Promise<string | null> {
    const products = await this.listProducts();
    const frag = nameFragment.toLowerCase();
    const matches = products
      .filter((p) => (p.display_name || '').toLowerCase().includes(frag))
      .filter((p) => p.direction !== 'EXPORT')
      .filter((p) => p.available_to === null || new Date(p.available_to).getTime() > Date.now());
    if (!matches.length) return null;
    return matches[0].code;
  }

  async getProduct(productCode: string): Promise<ProductDetails> {
    return this.get<ProductDetails>(`/products/${encodeURIComponent(productCode)}/`);
  }

  /** Resolve an actual regional tariff code from the product response. */
  async tariffCodeForProduct(
    productCode: string,
    fuel: FuelType,
    region: string,
    registers: 1 | 2 = 1,
  ): Promise<string | null> {
    const product = await this.getProduct(productCode);
    let table: RegionalTariffs | undefined;
    if (fuel === 'gas') table = product.single_register_gas_tariffs;
    else if (registers === 2) table = product.dual_register_electricity_tariffs;
    else table = product.single_register_electricity_tariffs;
    const paymentMethods = table?.[`_${region.toUpperCase()}`];
    if (!paymentMethods) return null;
    for (const preferred of ['direct_debit_monthly', 'direct_debit_quarterly']) {
      const code = paymentMethods[preferred]?.code;
      if (code) return code;
    }
    return Object.values(paymentMethods).find((tariff) => tariff.code)?.code ?? null;
  }

  // --- Account -------------------------------------------------------------

  async getAccount(accountNumber: string): Promise<Account> {
    return this.get<Account>(`/accounts/${encodeURIComponent(accountNumber)}/`);
  }

  /**
   * Flatten the meters on an account into a simple list, picking each meter
   * point's currently-active agreement (valid_to null, else most recent).
   */
  async discoverMeters(accountNumber: string, onAccount?: (data: Account) => void): Promise<DiscoveredMeter[]> {
    const account = await this.getAccount(accountNumber);
    onAccount?.(account);
    const meters: DiscoveredMeter[] = [];
    for (const property of account.properties ?? []) {
      for (const mp of property.electricity_meter_points ?? []) {
        const tariffCode = OctopusClient.activeTariff(mp.agreements);
        for (const meter of mp.meters ?? []) {
          meters.push({
            fuel: 'electricity',
            mpxn: mp.mpan,
            serial: meter.serial_number,
            isExport: Boolean(mp.is_export),
            tariffCode,
            productCode: tariffCode ? productCodeFromTariff(tariffCode) : null,
          });
        }
      }
      for (const mp of property.gas_meter_points ?? []) {
        const tariffCode = OctopusClient.activeTariff(mp.agreements);
        for (const meter of mp.meters ?? []) {
          meters.push({
            fuel: 'gas',
            mpxn: mp.mprn,
            serial: meter.serial_number,
            isExport: false,
            tariffCode,
            productCode: tariffCode ? productCodeFromTariff(tariffCode) : null,
          });
        }
      }
    }
    return meters;
  }

  /** Choose the active agreement's tariff code (null valid_to wins, else latest). */
  static activeTariff(agreements: Agreement[] = []): string | null {
    if (!agreements.length) return null;
    const now = Date.now();
    const sorted = [...agreements].sort(
      (a, b) => new Date(b.valid_from ?? 0).getTime() - new Date(a.valid_from ?? 0).getTime(),
    );
    // Prefer an agreement that is active right now (started, not yet ended).
    const current = sorted.find((a) => {
      const from = a.valid_from ? new Date(a.valid_from).getTime() : -Infinity;
      const to = a.valid_to ? new Date(a.valid_to).getTime() : Infinity;
      return from <= now && to > now;
    });
    if (current) return current.tariff_code ?? null;
    // Otherwise fall back to the most recent agreement (latest valid_from).
    return sorted[0]?.tariff_code ?? null;
  }

  // --- Tariff prices -------------------------------------------------------

  async standardUnitRates(
    fuel: FuelType,
    productCode: string,
    tariffCode: string,
    params: { period_from?: string; period_to?: string; page_size?: number } = {},
  ): Promise<Rate[]> {
    const seg = fuel === 'electricity' ? 'electricity-tariffs' : 'gas-tariffs';
    return this.getPages<Rate>(
      `/products/${productCode}/${seg}/${tariffCode}/standard-unit-rates/`,
      { page_size: 1500, ...params }, RATE_LIMITS,
    );
  }

  /** Newest rate rows only, used when a narrow date filter omits a long-lived rate. */
  async latestStandardUnitRates(
    fuel: FuelType,
    productCode: string,
    tariffCode: string,
  ): Promise<Rate[]> {
    const seg = fuel === 'electricity' ? 'electricity-tariffs' : 'gas-tariffs';
    return this.latestRates(`/products/${productCode}/${seg}/${tariffCode}/standard-unit-rates/`);
  }

  /** Day or night unit rates for a two-register (Economy 7) electricity tariff. */
  async registerUnitRates(
    register: 'day' | 'night',
    productCode: string,
    tariffCode: string,
    params: { period_from?: string; period_to?: string; page_size?: number } = {},
  ): Promise<Rate[]> {
    return this.getPages<Rate>(
      `/products/${productCode}/electricity-tariffs/${tariffCode}/${register}-unit-rates/`,
      { page_size: 1500, ...params }, RATE_LIMITS,
    );
  }

  /** Newest Economy 7 register rows without following historical pagination. */
  async latestRegisterUnitRates(
    register: 'day' | 'night',
    productCode: string,
    tariffCode: string,
  ): Promise<Rate[]> {
    return this.latestRates(`/products/${productCode}/electricity-tariffs/${tariffCode}/${register}-unit-rates/`);
  }

  private async latestRates(path: string): Promise<Rate[]> {
    const { value: page } = await this.getBody<Paginated<Rate>>(this.buildUrl(path, { page_size: 200 }), 4 * MIB, 200);
    return OctopusClient.clone(page.results);
  }

  async standingCharges(
    fuel: FuelType,
    productCode: string,
    tariffCode: string,
    params: { period_from?: string; period_to?: string } = {},
  ): Promise<Rate[]> {
    const seg = fuel === 'electricity' ? 'electricity-tariffs' : 'gas-tariffs';
    return this.getPages<Rate>(
      `/products/${productCode}/${seg}/${tariffCode}/standing-charges/`,
      { page_size: 100, ...params }, RATE_LIMITS,
    );
  }

  // --- Consumption ---------------------------------------------------------

  async consumption(
    fuel: FuelType,
    mpxn: string,
    serial: string,
    params: {
      period_from?: string;
      period_to?: string;
      page_size?: number;
      order_by?: string;
      group_by?: string;
    } = {},
  ): Promise<ConsumptionRecord[]> {
    const meterPoint = encodeURIComponent(mpxn);
    const meterSerial = encodeURIComponent(serial);
    const base = fuel === 'electricity'
      ? `/electricity-meter-points/${meterPoint}/meters/${meterSerial}/consumption/`
      : `/gas-meter-points/${meterPoint}/meters/${meterSerial}/consumption/`;
    return this.getPages<ConsumptionRecord>(base, {
      page_size: 25000,
      order_by: 'period',
      ...params,
    }, CONSUMPTION_LIMITS);
  }
}
