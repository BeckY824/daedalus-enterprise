/**
 * T-0932：设置页保存后跳回页顶——响应头先到、内容慢慢流回来，内容收完 Next 才换树归零。
 * 只假了 window 和钟（注入的数，不真等）；响应是真的流式 Response，读它的一方照 Next 等内容收完才归零。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type 听 = (e?: unknown) => void;
let 钟 = 0;
let 听们: Map<string, Set<听>>;
let 发出: { 答: (r: Response) => void; 断: (e: Error) => void }[];
let 窗: { scrollY: number; location: { pathname: string }; fetch: typeof fetch };
let 模: typeof import("@/lib/settings-save-scroll");
let 放: () => void;

const 发生 = (名: string) => 听们.get(名)?.forEach((f) => f());
const 滚到 = (y: number) => { 窗.scrollY = y; 发生("scroll"); };
const 人滚到 = (y: number) => { 发生("wheel"); 滚到(y); };
const 静 = () => new Promise((r) => setImmediate(r));

beforeEach(async () => {
  钟 = 1_000;
  听们 = new Map();
  发出 = [];
  vi.spyOn(Date, "now").mockImplementation(() => 钟);
  vi.resetModules();
  窗 = {
    scrollY: 0,
    location: { pathname: "/settings" },
    fetch: (() => new Promise<Response>((答, 断) => 发出.push({ 答, 断 }))) as unknown as typeof fetch,
    addEventListener: (名: string, f: 听) => { 听们.set(名, (听们.get(名) ?? new Set()).add(f)); },
    removeEventListener: (名: string, f: 听) => { 听们.get(名)?.delete(f); },
    scrollTo: (o: { top: number }) => 滚到(o.top),
  } as unknown as typeof 窗;
  vi.stubGlobal("window", 窗);
  模 = await import("@/lib/settings-save-scroll");
  放 = 模.守保存位置();
});
afterEach(() => { 放(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** 点保存：请求发出去。头到 = 响应头先回来；收完 = 内容才收完，Next 换树、滚动归零 */
function 保存() {
  发生("pointerdown");
  const p = 窗.fetch("/settings", { method: "POST", headers: { "next-action": "a" }, body: "" });
  const 口 = 发出.at(-1)!;
  let 流!: ReadableStreamDefaultController<Uint8Array>;
  const 应 = new Response(new ReadableStream<Uint8Array>({ start: (c) => { 流 = c; } }));
  const 换树 = p.then((r) => r.text()).then(() => 滚到(0));
  换树.catch(() => {});
  return {
    p, 应,
    头到: async () => { 口.答(应); await 静(); },
    收完: async () => { 流.enqueue(new TextEncoder().encode("新页")); 流.close(); await 换树; },
    失败: async () => { 口.答(new Response("错", { status: 500 })); await 静(); },
    断网: async () => { 口.断(new Error("断了")); await 静(); },
  };
}

describe("设置页保存后内容慢慢回来（T-0932）", () => {
  it.each([500, 8_000, 40_000])("响应头到了 %i 毫秒后内容才收完：放回原位", async (慢) => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    钟 += 慢;
    await 甲.收完();
    expect(窗.scrollY).toBe(1300);
  });
  it("一次保存只放一次", async () => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    await 甲.收完();
    滚到(0);
    expect(窗.scrollY).toBe(0);
  });
  it("过了总上限：不再守", async () => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    钟 += 模.守位毫秒 + 1;
    await 甲.收完();
    expect(窗.scrollY).toBe(0);
  });
  it.each(["wheel", "pointerdown", "keydown", "touchmove"])("等内容时人动过（%s）：不放回", async (动) => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    钟 += 8_000;
    发生(动);
    await 甲.收完();
    expect(窗.scrollY).toBe(0);
  });
  it("等内容时换了页、点去别的栏：不放回", async () => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    窗.location.pathname = "/customers";
    await 甲.收完();
    expect(窗.scrollY).toBe(0);
    窗.location.pathname = "/settings";
    人滚到(1300);
    const 乙 = 保存();
    await 乙.头到();
    模.不守了();
    await 乙.收完();
    expect(窗.scrollY).toBe(0);
  });
});

describe("几次保存叠在一起（T-0932）", () => {
  it("第一次内容还没收完又存第二次，第一次先换树、第二次还没答：两次都放回第二次的位置", async () => {
    人滚到(1300);
    const 甲 = 保存();
    await 甲.头到();
    人滚到(2100);
    const 乙 = 保存();
    钟 += 8_000;
    await 甲.收完();
    expect(窗.scrollY).toBe(2100);
    await 乙.头到();
    钟 += 8_000;
    await 乙.收完();
    expect(窗.scrollY).toBe(2100);
  });
  it("两次都答了、内容先后收完：两次都放回", async () => {
    人滚到(1300);
    const 甲 = 保存(), 乙 = 保存();
    await 甲.头到();
    await 乙.头到();
    钟 += 8_000;
    await 甲.收完();
    expect(窗.scrollY).toBe(1300);
    await 乙.收完();
    expect(窗.scrollY).toBe(1300);
  });
});

describe("不影响保存本身（T-0932）", () => {
  it("响应原样交给 Next，没被读过", async () => {
    人滚到(1300);
    const p = 窗.fetch("/settings", { method: "POST", headers: { "next-action": "a" }, body: "" });
    const 应 = new Response("新页");
    发出.at(-1)!.答(应);
    const 收 = await p;
    expect(收).toBe(应);
    expect(收.bodyUsed).toBe(false);
  });
  it("保存失败或断网：错照样抛给调用方，之后不守", async () => {
    人滚到(1300);
    await 保存().失败();
    滚到(0);
    expect(窗.scrollY).toBe(0);
    人滚到(1300);
    const 乙 = 保存();
    const 错 = expect(乙.p).rejects.toThrow("断了");
    await 乙.断网();
    await 错;
    滚到(0);
    expect(窗.scrollY).toBe(0);
  });
});
