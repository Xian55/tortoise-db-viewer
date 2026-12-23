// Minimal S3 client for Cloudflare R2 -- just enough to PUT/HEAD/LIST/DELETE, signed with
// AWS SigV4 using node:crypto. No SDK and no `aws` CLI dependency: the CLI spawns a
// process per call, which is unusable for a 3.5k-file tile pyramid, and pulling in
// @aws-sdk would add ~15 MB of devDependency for four HTTP verbs.
//
// R2 speaks the S3 API at https://<account>.r2.cloudflarestorage.com/<bucket>/<key>
// with region "auto".

import { createHash, createHmac } from "node:crypto";

const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");
const hmac = (key, str) => createHmac("sha256", key).update(str, "utf8").digest();

const encodePart = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) =>
  `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** S3 canonical URI: percent-encode each segment, keep the separators. */
const encodePath = (p) => p.split("/").map(encodePart).join("/");

/** SigV4 canonical query: sorted by key, every key and value percent-encoded. */
export const canonicalQuery = (params) =>
  Object.keys(params).sort().map((k) => `${encodePart(k)}=${encodePart(String(params[k]))}`).join("&");

const unxml = (s) => s.replace(/&(lt|gt|quot|apos|#34|#39|amp);/g, (_, e) =>
  ({ lt: "<", gt: ">", quot: '"', "#34": '"', apos: "'", "#39": "'", amp: "&" })[e]);

/**
 * Build the SigV4 Authorization header value. Exported (rather than living inside the
 * class) so it can be checked against the published AWS test vectors -- getting this
 * subtly wrong shows up only as a 403 from R2, which is a miserable thing to debug.
 */
export function signatureV4({
  method, canonicalPath, headers, payloadHash, amzDate,
  accessKeyId, secretAccessKey, region, service, query = "",
}) {
  const dateStamp = amzDate.slice(0, 8);
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = String(v).trim();
  const names = Object.keys(lower).sort();
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [method, canonicalPath, query, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonicalRequest)].join("\n");
  let k = hmac(`AWS4${secretAccessKey}`, dateStamp);
  k = hmac(k, region);
  k = hmac(k, service);
  k = hmac(k, "aws4_request");
  const signature = createHmac("sha256", k).update(stringToSign, "utf8").digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

export class R2 {
  /** @param {{accountId?:string, endpoint?:string, accessKeyId:string, secretAccessKey:string, bucket:string}} o */
  constructor({ accountId, endpoint, accessKeyId, secretAccessKey, bucket }) {
    this.origin = endpoint || `https://${accountId}.r2.cloudflarestorage.com`;
    this.host = new URL(this.origin).host;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.bucket = bucket;
    this.region = "auto";
    this.service = "s3";
  }

  #auth(method, canonicalPath, headers, payloadHash, amzDate, query) {
    return signatureV4({
      method, canonicalPath, headers, payloadHash, amzDate, query,
      accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey,
      region: this.region, service: this.service,
    });
  }

  #req(method, key, body, extraHeaders = {}, params = {}) {
    const canonicalPath = `/${encodePath(this.bucket)}${key ? `/${encodePath(key)}` : ""}`;
    const query = canonicalQuery(params);
    const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const payloadHash = sha256hex(body ?? Buffer.alloc(0));
    const headers = {
      host: this.host,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      ...extraHeaders,
    };
    if (body) headers["content-length"] = String(body.length);
    headers.Authorization = this.#auth(method, canonicalPath, headers, payloadHash, amzDate, query);
    return fetch(`${this.origin}${canonicalPath}${query && `?${query}`}`, { method, headers, body });
  }

  /** PUT one object. Throws with the R2 error body on non-2xx. */
  async put(key, body, { contentType, cacheControl } = {}) {
    const extra = {};
    if (contentType) extra["content-type"] = contentType;
    if (cacheControl) extra["cache-control"] = cacheControl;
    const res = await this.#req("PUT", key, body, extra);
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      // A bare "403 AccessDenied" is indistinguishable between four very different
      // causes, and the one that actually bites is a token that has since expired:
      // thousands of uploads succeed, then every PUT fails at once an hour later.
      const hint = res.status !== 403 ? "" : [
        "",
        "  403 from R2 usually means one of:",
        "    * the API token EXPIRED (they can carry a TTL) or was rolled -- by far the",
        "      likeliest when writes worked minutes ago; re-create it, re-export the vars",
        "    * the token is Object READ-only, or scoped to a different bucket",
        "    * the bucket or prefix has a lock/retention rule, which blocks OVERWRITING",
        "      an existing object just as it blocks deleting one",
        "    * the machine clock drifted far enough to invalidate the signature",
        "  Discriminator: PUT a brand-new key. Succeeds while an overwrite fails means",
        "  retention; both failing means the token.",
      ].join("\n");
      throw new Error(`PUT ${key} -> ${res.status} ${res.statusText}: ${detail}${hint}`);
    }
    return true;
  }

  /** HEAD one object -> {status, size} (status 404 when absent). */
  async head(key) {
    const res = await this.#req("HEAD", key, null);
    return { status: res.status, size: Number(res.headers.get("content-length") || 0) };
  }

  /**
   * Every key under a prefix -> its ETag, unquoted. For an object written by one PUT the
   * ETag IS the MD5 of its bytes (checked against live objects), which makes this a
   * content index of the bucket that cannot drift from it.
   */
  async list(prefix) {
    const out = new Map();
    for (let token; ;) {
      const res = await this.#req("GET", "", null, {}, {
        "list-type": 2, "max-keys": 1000, prefix, ...(token && { "continuation-token": token }),
      });
      const xml = await res.text();
      if (!res.ok) throw new Error(`LIST ${prefix} -> ${res.status} ${res.statusText}: ${xml.slice(0, 300)}`);
      for (const [, c] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = /<Key>([\s\S]*?)<\/Key>/.exec(c)[1], etag = /<ETag>([\s\S]*?)<\/ETag>/.exec(c)[1];
        out.set(unxml(key), unxml(etag).replace(/"/g, ""));
      }
      if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) return out;
      token = unxml(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)[1]);
    }
  }

  /** DELETE one object (S3 answers 204 whether or not it existed). */
  async delete(key) {
    const res = await this.#req("DELETE", key, null);
    if (!res.ok) throw new Error(`DELETE ${key} -> ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`);
  }
}

/** Read R2 credentials from the environment, with a clear error listing what's missing. */
export function r2FromEnv(bucket = process.env.R2_BUCKET || "tortoise-db-viewer") {
  // R2_ENDPOINT replaces the account host -- how the tests point this at a local server.
  const need = [process.env.R2_ENDPOINT ? "R2_ENDPOINT" : "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"];
  const missing = need.filter((n) => !process.env[n]);
  if (missing.length) {
    throw new Error(`missing env: ${missing.join(", ")}\n`
      + `Create an R2 API token (Cloudflare dashboard -> R2 -> Manage API tokens ->\n`
      + `Create token, "Object Read & Write" on the ${bucket} bucket). It gives you an\n`
      + `Access Key ID + Secret Access Key; the Account ID is on the R2 overview page.`);
  }
  return new R2({
    accountId: process.env.R2_ACCOUNT_ID,
    endpoint: process.env.R2_ENDPOINT,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket,
  });
}
