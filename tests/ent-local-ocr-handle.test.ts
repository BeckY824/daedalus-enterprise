/** 本机识图接口的共用外壳（T-1182）：开关 → 认人 → 权限 → 限次 → 限大小 → 只认图片 → 并发 → 识别。识别用替身，字节是编的 */
import { describe, it, expect, vi } from "vitest";
import { NextResponse } from "next/server";
import { 处理本机识图, 识图最大字节, type 识图依赖 } from "@/lib/local-ocr/handle";

const 图 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const 块 = [{ text: "转账成功", poly: [[10, 0], [100, 0], [100, 14], [10, 14]] }];
const 依 = (改: Partial<识图依赖> = {}): 识图依赖 => ({ 开着: () => true, 认人: async () => ({ id: "u1" }), 能用: async () => true, 记一次: () => true, 认图: async () => 块, ...改 });
const 请求 = (字节: Uint8Array = 图) => new Request("http://x/api", { method: "POST", body: 字节 as BodyInit });
const 认完 = async (_人: { id: string }, _字节: Uint8Array, 行们: string[] | null) => ({ 行们 });

describe("处理本机识图", () => {
  it("认出行", async () => {
    const res = await 处理本机识图(请求(), 依(), 认完);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, 行们: ["转账成功"] });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
  it("开关关 404；认人给的响应原样回；没权限 403；太快 429 —— 都不识别", async () => {
    const 认图 = vi.fn(async () => 块);
    const 码 = async (改: Partial<识图依赖>) => (await 处理本机识图(请求(), 依({ 认图, ...改 }), 认完)).status;
    expect(await 码({ 开着: () => false })).toBe(404);
    expect(await 码({ 认人: async () => NextResponse.json({}, { status: 401 }) })).toBe(401);
    expect(await 码({ 能用: async () => false })).toBe(403);
    expect(await 码({ 记一次: () => false })).toBe(429);
    expect(认图).not.toHaveBeenCalled();
  });
  it("空、太大 413；不是图片、PDF 415", async () => {
    const 码 = async (b: Uint8Array) => (await 处理本机识图(请求(b), 依(), 认完)).status;
    expect(await 码(new Uint8Array(0))).toBe(413);
    const 大 = new Uint8Array(识图最大字节 + 1); 大.set(图);
    expect(await 码(大)).toBe(413);
    expect(await 码(new TextEncoder().encode("%PDF-1.4 编造内容内容"))).toBe(415);
    expect(await 码(new TextEncoder().encode("hello world 编造"))).toBe(415);
  });
  it("同时最多 2 个，第 3 个 429；认完放位", async () => {
    let 放!: () => void;
    const 门 = new Promise<void>((r) => { 放 = r; });
    let 进 = 0;
    const 慢 = 依({ 认图: async () => { 进++; await 门; return 块; } });
    const 前两个 = [处理本机识图(请求(), 慢, 认完), 处理本机识图(请求(), 慢, 认完)];
    await vi.waitFor(() => expect(进).toBe(2));
    expect((await 处理本机识图(请求(), 慢, 认完)).status).toBe(429);
    放();
    expect((await Promise.all(前两个)).map((r) => r.status)).toEqual([200, 200]);
    expect((await 处理本机识图(请求(), 依(), 认完)).status).toBe(200);
  });
  it("识别抛错按没认出（行们 = null）", async () => {
    const res = await 处理本机识图(请求(), 依({ 认图: async () => { throw new Error("忙"); } }), 认完);
    expect(await res.json()).toEqual({ ok: true, 行们: null });
  });
});
