import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://example.test";

function loadWorker(cacheControl = "public, max-age=31536000, immutable") {
  const listeners = new Map<string, (event: unknown) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    match: (request: Request) => entries.get(request.url)?.clone(),
    put: async (request: Request, response: Response) => { entries.set(request.url, response); },
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: async () => ["aiword-v3", "aiword-v4", "unrelated"],
    delete: vi.fn(async () => true),
  };
  const fetch = vi.fn(async () => new Response("asset", { headers: { "cache-control": cacheControl } }));
  const claim = vi.fn();
  runInNewContext(source, { URL, caches, fetch, self: {
    location: new URL(origin), clients: { claim }, addEventListener: listeners.set.bind(listeners),
  } });
  const request = (path: string) => {
    let result: Promise<Response> | undefined;
    listeners.get("fetch")!({ request: new Request(new URL(path, origin)), respondWith: (value: Promise<Response>) => { result = value; } });
    return result;
  };
  return { listeners, fetch, caches, claim, request };
}

describe("静态资源缓存", () => {
  it("每次从网络取未加哈希的开发脚本、热更新与页面", () => {
    const worker = loadWorker();
    for (const path of ["/_next/static/chunks/app/%5Bseg%5D/ai/page.js", "/_next/static/chunks/webpack.js?v=1",
      "/_next/static/webpack/abcdef123456.webpack.hot-update.json", "/login", "/api/me", "https://other.test/_next/static/css/abcdef123456.css"]) {
      expect(worker.request(path), path).toBeUndefined();
    }
    expect(worker.caches.open).not.toHaveBeenCalled();
  });
  it("带哈希的正式资源按 URL 复用，尊重 no-store", async () => {
    for (const path of ["/_next/static/chunks/app/%5Bseg%5D/ai/page-1234abcd5678.js", "/_next/static/css/abcdef123456.css", "/_next/static/media/123456789abc-s.p.woff2"]) {
      const worker = loadWorker();
      expect(await (await worker.request(path))?.text()).toBe("asset");
      await worker.request(path);
      expect(worker.fetch).toHaveBeenCalledTimes(1);
    }
    const worker = loadWorker("no-store");
    await worker.request("/_next/static/chunks/app-abcdef123456.js");
    await worker.request("/_next/static/chunks/app-abcdef123456.js");
    expect(worker.fetch).toHaveBeenCalledTimes(2);
  });
  it("升级时淘汰本应用的旧缓存", async () => {
    const worker = loadWorker();
    let activation: Promise<void> | undefined;
    worker.listeners.get("activate")!({ waitUntil: (value: Promise<void>) => { activation = value; } });
    await activation;
    expect(worker.caches.delete.mock.calls).toEqual([["aiword-v3"]]);
    expect(worker.claim).toHaveBeenCalledOnce();
  });
});
