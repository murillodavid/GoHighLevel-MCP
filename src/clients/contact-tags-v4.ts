/** Pure contracts for the read-only tag catalog. Never log raw provider diagnostics. */
import { STATUS_CODES } from "node:http";

export const V4_TAGS_PATH = "/contact-tags";
export type TagPageArgs = { limit?: number; pageToken?: string };
export type TagPage = {
  tags: { id: string; name: string; locationId?: string }[];
  total: number;
  nextPageToken?: string;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function tagPageParams(args: unknown): TagPageArgs {
  if (!record(args) || Object.keys(args).some(k => k !== "limit" && k !== "pageToken")) {
    throw new Error("Use only limit and pageToken for the tag catalog");
  }
  const { limit = 100, pageToken } = args;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("limit must be an integer from 1 to 100");
  }
  if (pageToken !== undefined && (typeof pageToken !== "string" || !pageToken)) {
    throw new Error("pageToken must be a nonempty opaque string");
  }
  return pageToken === undefined ? { limit } : { limit, pageToken };
}

export function tagPage(data: unknown, params: TagPageArgs, locationId: string): TagPage {
  if (!record(data) || !Array.isArray(data.tags) || data.tags.length > (params.limit ?? 100)
      || typeof data.total !== "number" || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new Error("Invalid HighLevel tag page");
  }
  const tags = data.tags.map(tag => {
    if (!record(tag) || typeof tag.id !== "string" || !tag.id || typeof tag.name !== "string") {
      throw new Error("Invalid HighLevel tag");
    }
    if (tag.locationId !== undefined && tag.locationId !== locationId) {
      throw new Error("Tag location does not match the configured location");
    }
    return { id: tag.id, name: tag.name, ...(tag.locationId !== undefined ? { locationId } : {}) };
  });
  const cursor = data.nextPageToken;
  if (cursor === undefined) return { tags, total: data.total };
  if (typeof cursor !== "string" || !cursor || cursor === params.pageToken) {
    throw new Error("Invalid or repeated HighLevel page token");
  }
  return { tags, total: data.total, nextPageToken: cursor };
}

const knownCodes = new Set(["RESOURCE_NOT_FOUND", "VALIDATION_ERROR", "BAD_REQUEST", "UNAUTHORIZED",
  "FORBIDDEN", "RATE_LIMIT_EXCEEDED", "INTERNAL_SERVER_ERROR"]);

export class HighLevelV4Error extends Error {
  readonly code: string;
  readonly details: Record<string, string>;
  readonly hasResolution: boolean;

  constructor(readonly status: number | undefined, body: unknown) {
    const e = record(body) && record(body.error) ? body.error : {};
    const code = typeof e.code === "string" && knownCodes.has(e.code) ? e.code : "API_ERROR";
    const details = record(e.details) ? e.details : {};
    super(`HighLevel v4 (${status ?? "transport"}): ${code} / ${STATUS_CODES[status ?? 0] ?? "Request failed"}`);
    this.name = "HighLevelV4Error";
    this.code = code;
    this.details = Object.fromEntries(["resource", "identifier", "messages"]
      .filter(k => Object.prototype.hasOwnProperty.call(details, k)).map(k => [k, "[redacted]"]));
    this.hasResolution = typeof e.resolution === "string";
  }
}
