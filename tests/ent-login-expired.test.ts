/** 登录失效认一处（T-1082 / T-1076）：401 才算，问不到、别的状态照原话 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { 跑出原因 } from "@/lib/confirm-result";
import { 登录失效话, 失效话 } from "@/lib/login-expired";

const 回 = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
afterEach(() => vi.unstubAllGlobals());

describe("登录失效", () => {
  it("确认组件：动作抛错且 401 = 写登录已失效；200 照原话", async () => {
    回(401);
    expect(await 跑出原因(() => { throw new Error("boom"); })).toBe(失效话);
    回(200);
    expect(await 跑出原因(() => { throw new Error("这条不能删"); })).toBe("这条不能删");
  });
  it("问不到不算失效", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await 登录失效话()).toBeNull();
  });
});
