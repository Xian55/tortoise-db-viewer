// scripts/sync-json.mjs against an in-memory S3: what gets sent, what does not, and what a
// failed or interrupted run leaves behind. The signature itself is checked against the
// example AWS publishes, since a server that recomputes it with our own code proves nothing.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalQuery, signatureV4 } from "./r2.mjs";

const SCRIPT = join(import.meta.dir, "..", "sync-json.mjs");
const md5 = (b) => createHash("md5").update(b).digest("hex");
const objects = new Map();
let log = [], reject = () => 0;

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url), key = decodeURIComponent(url.pathname).replace(/^\/bucket\/?/, "");
    log.push(`${req.method} ${key || url.searchParams.get("prefix")}`);
    const status = await reject(req.method, key);
    if (status) return new Response("<Error/>", { status });
    if (req.method === "PUT") { objects.set(key, Buffer.from(await req.arrayBuffer())); return new Response(""); }
    if (req.method === "DELETE") { objects.delete(key); return new Response(null, { status: 204 }); }
    // Pages of 3, with a token that has to survive XML escaping and URL encoding.
    const all = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix"))).sort();
    const from = Number((url.searchParams.get("continuation-token") || "0").replace("&+/=", "")), more = all.length > from + 3;
    return new Response(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${all.slice(from, from + 3).map((k) =>
      `<Contents><Key>${k}</Key><ETag>&quot;${md5(objects.get(k))}&quot;</ETag></Contents>`).join("")}${
      more ? `<NextContinuationToken>${from + 3}&amp;+/=</NextContinuationToken>` : ""}</ListBucketResult>`);
  },
});
const dir = mkdtempSync(join(tmpdir(), "sync-json-"));
afterAll(() => { server.stop(true); rmSync(dir, { recursive: true, force: true }); });

const write = (files) => {
  rmSync(dir, { recursive: true, force: true });
  for (const [k, v] of Object.entries(files)) { mkdirSync(join(dir, k, ".."), { recursive: true }); writeFileSync(join(dir, k), v); }
};
async function sync(...args) {
  log = [];
  const p = Bun.spawn([process.execPath, SCRIPT, dir, "api", ...args], {
    stdout: "pipe", stderr: "pipe",
    env: { ...process.env, R2_ENDPOINT: server.url.origin, R2_BUCKET: "bucket", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" },
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err, writes: log.filter((l) => !l.startsWith("GET")).sort() };
}
const tree = (n, hash = "a") => ({
  ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`i/${i + 1}.json`, `{"id":${i + 1}}`])),
  "n/7.json": "{}", "manifest.json": `{"hash":"${hash}"}`,
});
beforeEach(() => { objects.clear(); reject = () => 0; });

test("signs a query string the way AWS documents it", () => {
  const empty = createHash("sha256").update("").digest("hex");
  expect(signatureV4({
    method: "GET", canonicalPath: "/", query: canonicalQuery({ prefix: "J", "max-keys": 2 }), payloadHash: empty,
    headers: { host: "examplebucket.s3.amazonaws.com", "x-amz-content-sha256": empty, "x-amz-date": "20130524T000000Z" },
    amzDate: "20130524T000000Z", region: "us-east-1", service: "s3",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  })).toEndWith("Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
});

test("uploads everything once, then a matching manifest costs one request", async () => {
  write(tree(25));
  const first = await sync();
  expect(first.code).toBe(0);
  expect(objects.size).toBe(27);
  expect(log.at(-1)).toBe("PUT api/manifest.json");
  await sync();
  expect(log).toEqual(["GET api/manifest.json"]);
});

test("sends a change that kept its length, removes what is gone, touches nothing else", async () => {
  write(tree(25)); await sync();
  objects.set("maps/1.webp", Buffer.from("not ours"));
  const next = tree(24, "b"); next["i/13.json"] = '{"id":99}';
  write(next);
  expect((await sync()).writes).toEqual(["DELETE api/i/25.json", "PUT api/i/13.json", "PUT api/manifest.json"]);
  expect(objects.has("maps/1.webp")).toBe(true);
});

test("a failed file keeps the old manifest, and the next run sends only that file", async () => {
  write(tree(5)); reject = (m, k) => (m === "PUT" && k === "api/i/3.json" ? 403 : 0);
  const failed = await sync();
  expect(failed.code).toBe(1);
  expect(objects.has("api/manifest.json")).toBe(false);
  reject = () => 0;
  expect((await sync()).writes).toEqual(["PUT api/i/3.json", "PUT api/manifest.json"]);
});

test("a throttled request is retried", async () => {
  write(tree(3)); let n = 0; reject = (m) => (m === "PUT" && n++ < 2 ? 503 : 0);
  const r = await sync();
  expect(r.code).toBe(0);
  expect(r.out).toContain("2 throttled and retried");
  expect(objects.size).toBe(5);
});

test("a spent budget leaves the rest for the next run without failing the deploy", async () => {
  write(tree(5)); reject = (m) => (m === "PUT" ? Bun.sleep(40).then(() => 0) : 0);
  const r = await sync("--concurrency", "1", "--budget", "0.06");
  expect(r.code).toBe(0);
  expect(r.out).toContain("::warning::");
  expect(r.writes.length).toBeGreaterThan(0);
  expect(r.writes.length).toBeLessThan(6);
  expect(objects.has("api/manifest.json")).toBe(false);
  expect((await sync()).code).toBe(0);
  expect(objects.size).toBe(7);
});

test("a build that lost most of its rows deletes nothing", async () => {
  for (let i = 1; i <= 1500; i++) objects.set(`api/i/${i}.json`, Buffer.from("{}"));
  write(tree(3));
  const r = await sync();
  expect(r.code).toBe(1);
  expect(r.out).toContain("refusing to delete");
  expect(r.writes).toEqual([]);
});

test("refuses a prefix R2 holds the only copy of", async () => {
  const p = Bun.spawn([process.execPath, SCRIPT, dir, "maps"], { stdout: "ignore", stderr: "ignore" });
  expect(await p.exited).toBe(1);
});
