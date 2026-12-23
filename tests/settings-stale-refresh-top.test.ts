/**
 * T-0932：离开 60 秒以上回设置页，第一次点另一栏会跳回页顶。
 * 用 Next 自己的路由模块跑（只把发请求换成假的）：点栏目 = 原生 replaceState（树不变），接着后台刷新。
 * 钟用注入的数，不真等。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import { 地址歪了, 建对齐刷, 建空了刷, 该兜底刷新 } from "@/lib/page-fresh";

/* eslint-disable @typescript-eslint/no-explicit-any */
const O = "http://set.test";
const 取 = createRequire(import.meta.url);
const R = "next/dist/client/components/";
const 原环境 = { ...process.env };
const 原全局: Record<string, unknown> = {};
const 原载 = (Module as any)._load;
let N: any;
let 重试: any[] = [];
let 请求: string[] = [];

const 树 = (rsc: string) => ({
  t: { s: "", h: 0, d: { r: "根", p: true, v: null }, c: new Map([["children", { s: "settings", d: { r: "层", p: true, v: null }, c: new Map([["children", { s: "__PAGE__", d: { r: rsc, p: true, v: null } }]]) }]]) },
  h: { r: "头", p: true, v: null },
});

beforeAll(() => {
  const g = globalThis as any;
  for (const [k, v] of Object.entries({ location: new URL(`${O}/settings?tab=profile`), window: g, document: {}, history: { state: null }, addEventListener: () => {} })) {
    原全局[k] = Object.getOwnPropertyDescriptor(g, k);
    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  }
  g.next = {};
  Object.assign(process.env, { __NEXT_CLIENT_ROUTER_DYNAMIC_STALETIME: "300", __NEXT_CLIENT_ROUTER_STATIC_STALETIME: "60" });
  (Module as any)._load = function (id: string, ...余: unknown[]) {
    if (/fetch-server-response$/.test(id)) {
      return {
        fetchServerResponse: async (地: URL | string) => {
          const u = new URL(地);
          请求.push(u.search);
          return { transportData: 树(`页${u.search}`), canonicalUrl: u, renderedSearch: u.search, couldBeIntercepted: false, supportsPerSegmentPrefetching: false, dynamicStaleTime: -1, isResponsePartial: true, staticStageResponse: null, runtimePrefetchStream: null, responseHeaders: null, debugInfo: null, revealAfter: null };
        },
        createFetch() {},
        processFetch() {},
      };
    }
    if (/use-action-queue$/.test(id)) return { dispatchAppRouterAction: (a: unknown) => 重试.push(a), dispatchGestureState() {} };
    return 原载.call(this, id, ...余);
  };
  N = {
    ...取(`${R}router-reducer/create-initial-router-state.js`),
    ...取(`${R}router-reducer/reducers/restore-reducer.js`),
    ...取(`${R}router-reducer/reducers/refresh-reducer.js`),
    ...取(`${R}router-reducer/reducers/server-patch-reducer.js`),
    ...取(`${R}router-reducer/router-reducer-types.js`),
    navigate: 取(`${R}app-router-state.js`).navigate,
  };
});
afterAll(() => {
  (Module as any)._load = 原载;
  process.env = 原环境;
  delete (globalThis as any).next;
  for (const [k, d] of Object.entries(原全局)) {
    if (d) Object.defineProperty(globalThis, k, d as PropertyDescriptor);
    else delete (globalThis as any)[k];
  }
});

const 静 = () => new Promise((r) => setTimeout(r, 20));
function 开页() {
  重试 = [];
  请求 = [];
  const L = new URL(`${O}/settings?tab=profile`);
  let s: any = N.createInitialRouterState({
    navigatedAt: Date.now(), initialFlightStreamForCache: null, location: L,
    initialRSCPayload: { c: ["", "settings"], t: 树(`页${L.search}`), q: L.search, i: false, S: false, s: undefined, l: undefined, r: null, p: null, d: undefined },
  });
  const 址 = () => new URL(s.canonicalUrl, O);
  let 跳顶 = false;
  const 收 = async () => {
    await 静();
    while (重试.length) {
      s = N.serverPatchReducer(s, 重试.shift());
      if (s.scrollRef.scrollRef?.current) 跳顶 = true;
      await 静();
    }
  };
  return {
    点: (栏: string) => { s = N.restoreReducer(s, { url: new URL(`${O}/settings?tab=${栏}`), historyState: { tree: s.tree, renderedSearch: s.renderedSearch } }); },
    换: async (h: string) => { s = await N.navigate(s, new URL(h, O), 址(), s.renderedSearch, s.root, s.tree, s.nextUrl, 0, N.ScrollBehavior.NoScroll, "replace"); await 收(); },
    刷: async () => { s = N.refreshReducer(s, { type: N.ACTION_REFRESH }); await 收(); },
    歪: () => 地址歪了({ __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: s.tree, renderedSearch: s.renderedSearch } }, 址().search),
    现址: () => s.canonicalUrl as string,
    树查询: () => s.renderedSearch as string,
    跳顶: () => 跳顶,
  };
}
type 页 = ReturnType<typeof 开页>;

/** 同 PageFreshness：离开 70 秒回来，点一栏触发 60 秒兜底 */
async function 后台刷(p: 页, 先对齐: boolean, 对齐后?: () => void) {
  const 上次 = 1_000_000;
  const 现在 = 上次 + 70_000;
  expect(该兜底刷新(上次, 现在)).toBe(true);
  let 活: Promise<void> = Promise.resolve();
  let 完 = false;
  const 齐 = 建对齐刷({ 歪: p.歪, 现址: p.现址, 换: (址) => { 完 = false; 活 = p.换(址); }, 刷: () => { 完 = true; 活 = p.刷(); } });
  建空了刷({
    忙: () => false, 现在: () => 现在, 刷: 先对齐 ? 齐.刷 : () => { 完 = true; 活 = p.刷(); }, 取导航取: () => undefined, 合并跳过: () => false,
    记刷: () => {}, 设钟: () => 0, 清钟: () => {}, 重试毫秒: 5000, 最多等毫秒: 120_000,
  })(现在, "/settings?tab=org");
  await 活;
  对齐后?.();
  for (let i = 0; i < 5 && !完; i++) { 齐.齐完(); await 活; }
  expect(完).toBe(true);
}

describe("设置页点栏目后来一次后台刷新（T-0932）", () => {
  it("复现：不对齐直接刷，Next 按默认滚动重试，页面跳回顶部", async () => {
    const p = 开页();
    p.点("org");
    expect(p.歪()).toBe(true);
    await 后台刷(p, false);
    expect(p.跳顶()).toBe(true);
  });
  it("先对齐再刷：不跳顶，地址仍带栏目，树和地址一致；再点回原栏再刷也不跳", async () => {
    const p = 开页();
    p.点("org");
    await 后台刷(p, true);
    expect(p.跳顶()).toBe(false);
    expect(p.现址()).toBe("/settings?tab=org");
    expect(p.树查询()).toBe("?tab=org");
    p.点("profile");
    await 后台刷(p, true);
    expect(p.跳顶()).toBe(false);
    expect(p.现址()).toBe("/settings?tab=profile");
  });
  it("对齐答完前又点了别的栏：按新地址再对齐，不跳顶", async () => {
    const p = 开页();
    p.点("org");
    await 后台刷(p, true, () => p.点("password"));
    expect(p.跳顶()).toBe(false);
    expect(p.现址()).toBe("/settings?tab=password");
    expect(请求).toContain("?tab=password");
  });
  it("没改过地址：直接刷，不多发对齐", async () => {
    const p = 开页();
    await 后台刷(p, true);
    expect(请求).toEqual(["?tab=profile"]);
  });
  it("接线：后台刷新走对齐刷，比的是 Next 认的查询串，不是地址栏", () => {
    const s = fs.readFileSync("src/components/PageFreshness.tsx", "utf8");
    expect(s).toContain("刷: () => 对齐刷.current?.刷()");
    expect(s).toContain("地址歪了(window.history.state, 认的查询.current)");
    expect(s).toContain("scroll: false");
  });
  it("一直对不齐：同一地址只试一次就刷，不循环；读不到 Next 的记录当对得上", () => {
    const 记: string[] = [];
    const 齐 = 建对齐刷({ 歪: () => true, 现址: () => "/settings?tab=org", 换: () => 记.push("换"), 刷: () => 记.push("刷") });
    齐.刷(); 齐.齐完(); 齐.齐完();
    expect(记).toEqual(["换", "刷"]);
    expect(地址歪了(null, "?tab=org")).toBe(false);
    expect(地址歪了({ __PRIVATE_NEXTJS_INTERNALS_TREE: { renderedSearch: "?a=%E5%BB%BA" } }, "?a=建")).toBe(false);
  });
});
