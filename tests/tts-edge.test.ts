import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeEdge, retryWait, synthesizeEdge } from "@/lib/tts/edge";

const LIMITED = "Edge TTS WebSocket error: Unexpected server response: 429";
const edge = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("msedge-tts", () => ({
  OUTPUT_FORMAT: { AUDIO_24KHZ_48KBITRATE_MONO_MP3: "mp3" },
  MsEdgeTTS: class {
    setMetadata() { return edge.connect(); }
    toStream() { return { audioStream: (async function* () { yield Buffer.from("mp3"); })() }; }
    close() {}
  },
}));
// 连接按槽位缓存在模块里，上一个用例连上的要先关掉，不然这一个不会再握手
beforeEach(() => { closeEdge(); vi.useFakeTimers(); edge.connect.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

/** 立刻挂上结果处理，再快进计时器，免得拒绝先于 await 变成未处理 */
async function run(fast: boolean) {
  const t0 = Date.now();
  const r = synthesizeEdge("hello", "en-US-AriaNeural", "+0%", 1, fast).then((b) => b.toString(), (e: Error) => e.message);
  await vi.runAllTimersAsync();
  return { result: await r, ms: Date.now() - t0 };
}

describe("Edge 合成的重试", () => {
  it("握手连着被限流几次，后面连上了就成功", async () => {
    for (let i = 0; i < 6; i++) edge.connect.mockRejectedValueOnce(new Error(LIMITED));
    edge.connect.mockResolvedValue(undefined);
    expect((await run(true)).result).toBe("mp3");
    expect(edge.connect).toHaveBeenCalledTimes(7);
  });
  it("一直被限流：按需合成试 7 次就放弃，报的是 429", async () => {
    edge.connect.mockRejectedValue(new Error(LIMITED));
    const r = await run(true);
    expect(r.result).toBe(LIMITED);
    expect(edge.connect).toHaveBeenCalledTimes(7);
    expect(r.ms).toBeLessThan(12_000);
  });
  it("别的错误次数照旧：按需 2 次、批量 3 次", async () => {
    edge.connect.mockRejectedValue(new Error("socket hang up"));
    await run(true);
    expect(edge.connect).toHaveBeenCalledTimes(2);
    edge.connect.mockClear();
    await run(false);
    expect(edge.connect).toHaveBeenCalledTimes(3);
  });
  it("按需合成超过总时限不再开新的一轮，批量不受限", () => {
    const n = { limited: 1, failed: 1, elapsed: 11_800 };
    expect(retryWait(new Error(LIMITED), true, n)).toBeNull();
    expect(retryWait(new Error(LIMITED), false, n)).toBe(1_000);
  });
});
