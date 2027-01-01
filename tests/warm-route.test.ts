/**
 * T-0629 轮换重启预热入口：只认本机直连；经 nginx 来的（带转发头 / Host 是对外地址）、少了 X-Crm-Warm 的一律 404；
 * 节流：同时只跑一次、10 秒内不重跑；回的里没有业务字段。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { 是本机预热请求, 预热占位, 预热收尾, 重置预热节流 } from "@/lib/warm-guard";

const 本机 = (extra: Record<string, string> = {}) => new Headers({ host: "127.0.0.1:3001", "x-crm-warm": "1", ...extra });

describe("预热守门", () => {
  it("本机直连 + 标记头 + Host 对得上端口 = 放行", () => {
    expect(是本机预热请求(本机(), "3001")).toBe(true);
    expect(是本机预热请求(new Headers({ host: "localhost:3001", "x-crm-warm": "1" }), "3001")).toBe(true);
  });
  it("Next 补头后的本机请求（x-forwarded-* 指向本机）放行", () => {
    const h = 本机({ "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "127.0.0.1:3001", "x-forwarded-port": "3001", "x-forwarded-proto": "http" });
    expect(是本机预热请求(h, "3001")).toBe(true);
    expect(是本机预热请求(本机({ "x-forwarded-for": "::ffff:127.0.0.1", "x-forwarded-host": "127.0.0.1:3001" }), "3001")).toBe(true);
  });
  it("经 nginx 来的（Host 是域名 / XFF 外网 / 转发 host 对不上 / 链式 XFF / x-real-ip）都拒", () => {
    expect(是本机预热请求(new Headers({ host: "crm.example.com", "x-forwarded-for": "9.9.9.9", "x-forwarded-host": "crm.example.com", "x-crm-warm": "1" }), "3001")).toBe(false);
    // 客户端伪造 Host 为本机，nginx 的 $host 不带端口，转发 host 对不上
    expect(是本机预热请求(本机({ "x-forwarded-for": "9.9.9.9", "x-forwarded-host": "127.0.0.1" }), "3001")).toBe(false);
    expect(是本机预热请求(本机({ "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "127.0.0.1" }), "3001")).toBe(false);
    expect(是本机预热请求(本机({ "x-forwarded-for": "127.0.0.1, 9.9.9.9" }), "3001")).toBe(false);
    expect(是本机预热请求(本机({ "x-forwarded-for": "9.9.9.9" }), "3001")).toBe(false);
    expect(是本机预热请求(本机({ "x-real-ip": "127.0.0.1" }), "3001")).toBe(false);
    expect(是本机预热请求(本机({ forwarded: "for=1.2.3.4" }), "3001")).toBe(false);
  });
  it("Host 是对外地址、端口不对、没标记头、PORT 没设都拒", () => {
    expect(是本机预热请求(new Headers({ host: "crm.example.com", "x-crm-warm": "1" }), "3001")).toBe(false);
    expect(是本机预热请求(new Headers({ host: "127.0.0.1:3002", "x-crm-warm": "1" }), "3001")).toBe(false);
    expect(是本机预热请求(new Headers({ host: "127.0.0.1:3001" }), "3001")).toBe(false);
    expect(是本机预热请求(本机(), undefined)).toBe(false);
    expect(是本机预热请求(本机(), "abc")).toBe(false);
  });
});

describe("预热节流", () => {
  beforeEach(() => 重置预热节流());
  it("跑着时再来 = 忙；收尾后 10 秒内 = 刚跑过；过了 10 秒又能跑", () => {
    expect(预热占位(1_000)).toBeNull();
    expect(预热占位(1_001)).toBe("忙");
    预热收尾(2_000);
    expect(预热占位(5_000)).toBe("刚跑过");
    expect(预热占位(12_001)).toBeNull();
    预热收尾(12_500);
  });
});

describe("预热路由", () => {
  beforeEach(() => 重置预热节流());
  it("不是本机直连 = 404 且不回任何内容", async () => {
    process.env.PORT = "3001";
    const { POST } = await import("@/app/api/internal/warm/route");
    const res = await POST(new Request("http://crm.example.com/api/internal/warm", { method: "POST", headers: { host: "crm.example.com", "x-forwarded-for": "9.9.9.9", "x-crm-warm": "1" } }));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });
});

describe("预热装载登录后页面共用模块（不建账号、不查业务数据）", () => {
  it("装载后这些模块都在已装载清单里，且逐个回耗时", async () => {
    const { 装载预热模块, 已装载模块, 预热模块 } = await import("@/lib/enterprise/warm-modules");
    const r = await 装载预热模块();
    expect(Object.keys(r).sort()).toEqual(预热模块.map(([n]) => n).sort());
    expect(已装载模块()).toEqual(Object.entries(r).filter(([, v]) => v.ok).map(([k]) => k).sort());
    expect(已装载模块()).toEqual(expect.arrayContaining(["auth", "business", "currency"]));
  });
});
