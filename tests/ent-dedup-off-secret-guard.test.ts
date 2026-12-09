/**
 * 关着查重留痕的两把子密钥：生产环境拿到公开的开发回落密钥就拒绝（安全失败）；cookie 生产带 secure。
 * 另：详情页撤回入口取「最近一条换负责人记录」不信数组顺序。纯函数 + 假 cookie jar，不碰库。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readSecretStrict, 开发回落密钥 } from "@/lib/secret";
import { 最近一条kind } from "@/lib/owner-log";

const 强 = "x".repeat(40);
const sets: Array<{ name: string; value: string; opts: Record<string, unknown> }> = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string, opts: Record<string, unknown>) => { sets.push({ name, value, opts }); },
  }),
}));

afterEach(() => { vi.unstubAllEnvs(); sets.length = 0; });

describe("readSecretStrict", () => {
  it("生产环境：AUTH_SECRET 恰好是公开开发回落串 -> 抛错", () => {
    expect(() => readSecretStrict({ NODE_ENV: "production", AUTH_SECRET: 开发回落密钥 })).toThrow();
  });
  it("生产环境：没配 -> 抛错；配了强密钥 -> 原样返回", () => {
    expect(() => readSecretStrict({ NODE_ENV: "production" })).toThrow();
    expect(readSecretStrict({ NODE_ENV: "production", AUTH_SECRET: 强 })).toBe(强);
  });
  it("开发 / 测试环境：没配照旧退回开发回落密钥", () => {
    expect(readSecretStrict({ NODE_ENV: "development" })).toBe(开发回落密钥);
    expect(readSecretStrict({ NODE_ENV: "test" })).toBe(开发回落密钥);
  });
  it("两处派生子密钥在生产环境拿到开发回落串时抛错，测试环境不抛", async () => {
    const { 签无台账凭据 } = await import("@/lib/enterprise/dedup-off-pass");
    const { 查重键行 } = await import("@/lib/enterprise/repeat-inquiry-v1");
    const 参 = { userId: "u", customerId: "c", keyType: "phone", keyValue: "13800138000" };
    expect(() => 签无台账凭据(参)).not.toThrow();
    expect(() => 查重键行("13800138000")).not.toThrow();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", 开发回落密钥);
    expect(() => 签无台账凭据(参)).toThrow();
    expect(() => 查重键行("13800138000")).toThrow();
  });
});

describe("否记忆 cookie 的 secure", () => {
  it("生产环境带 secure，本地 http（非生产）不带", async () => {
    const { 记否 } = await import("@/lib/enterprise/dedup-off-pass");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", 强);
    await 记否("u1", "c1", "13800138000");
    expect(sets.at(-1)?.opts.secure).toBe(true);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("AUTH_SECRET", "");
    await 记否("u1", "c1", "13800138000");
    expect(sets.at(-1)?.opts.secure).toBe(false);
  });
});

describe("最近一条kind", () => {
  it("乱序给入仍按最新那条判", () => {
    expect(最近一条kind([
      { at: "2026-03-02T00:00:00.000Z", kind: "assign" },
      { at: "2026-03-03T00:00:00.000Z", kind: "undo" },
      { at: "2026-03-01T00:00:00.000Z", kind: "claim" },
    ])).toBe("undo");
  });
  it("空数组 undefined；同时刻取靠后的", () => {
    expect(最近一条kind([])).toBeUndefined();
    expect(最近一条kind([{ at: "2026-03-01T00:00:00.000Z", kind: "a" }, { at: "2026-03-01T00:00:00.000Z", kind: "b" }])).toBe("b");
  });
});
