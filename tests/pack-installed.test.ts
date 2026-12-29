/** 装机清单（T-1704）：CRM_PACKS_OFF 列出没装的包；不设 = 全装 */
import { 企业版根目录 } from "@/lib/enterprise/nav";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";
import { 装着 } from "@/packs/installed";
import { 没装的, 读没装 } from "@/lib/packs-off";
import { 键的包, 页面没装 } from "@/lib/pack-keys";
import { 全部key } from "@/lib/capability-data";
import { 授权允许, 能力有效 } from "@/lib/capability";
import { register } from "../src/instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const 五包 = ["财务", "教练", "飞书", "渠道", "看板"] as const;
const 设 = (v: string) => vi.stubEnv("CRM_PACKS_OFF", v);
const 判全部 = () => 全部key.map((k) => [授权允许(k), 能力有效(k, true), 能力有效(k, undefined, false)].join());

describe("读清单", () => {
  it.each([undefined, null, "", ",", " ，, "])("%j = 全装，能力判断和不设时一样", (v) => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PACKS_OFF", undefined);
    const 原样 = 判全部();
    if (typeof v === "string") 设(v);
    expect(读没装(v).没装.size).toBe(0);
    expect(五包.every(装着)).toBe(true);
    expect(判全部()).toEqual(原样);
  });

  it("逗号、中文逗号、空格都认；写错的名字当没写", () => {
    const { 没装, 不认得 } = 读没装("财务，飞书 渠道,财物");
    expect([...没装]).toEqual(["财务", "飞书", "渠道"]);
    expect(不认得).toEqual(["财物"]);
  });
});

describe("能力键", () => {
  it.each(五包)("只没装「%s」：它的键全关（开关开着也关），别的不变", (包) => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    设("");
    const 原样 = 判全部();
    设(包);
    expect(五包.filter((p) => !装着(p))).toEqual([包]);
    const 现 = 判全部();
    全部key.forEach((k, i) => expect(现[i], k).toBe(键的包[k] === 包 ? "false,false,false" : 原样[i]));
    expect(全部key.some((k) => 键的包[k] === 包)).toBe(true);
  });

  it("归包的键都是登记过的键", () => {
    expect(Object.keys(键的包).filter((k) => !(全部key as readonly string[]).includes(k))).toEqual([]);
  });
});

describe("浏览器读 html 属性", () => {
  it("有 document 时照属性判，不看环境变量；属性变了重算", () => {
    设("财务");
    const dataset: { packsOff?: string } = {};
    vi.stubGlobal("document", { documentElement: { dataset } });
    expect(没装的().size).toBe(0);
    dataset.packsOff = "飞书";
    expect([...没装的()]).toEqual(["飞书"]);
  });
});

describe("启动时", () => {
  it("有不认得的名字记一句，不拦启动；都认得不记", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_TELEMETRY", "0");
    vi.stubEnv("CRM_REQ_LOG", "0");
    const 记 = vi.spyOn(console, "error").mockImplementation(() => {});
    // 只验清单那一句：后面起钟、读库的部分不在本件
    vi.doMock("../src/lib/antd-css-disk", () => ({ 装样式落盘: () => {} }));
    vi.doMock("../src/lib/capability-license", () => ({ 接上能力授权: async () => {} }));
    vi.doMock("../src/lib/capability-store", () => ({ 载入能力开关: async () => {} }));
    vi.doMock("../src/lib/settings", () => ({ 设置原值们: async () => {} }));
    vi.doMock("../src/lib/jobs", () => ({ 起后台任务: async () => {} }));
    const 清单话 = () => 记.mock.calls.map((c) => String(c[0])).filter((s) => s.startsWith("装机清单"));
    设("财务");
    await register();
    expect(清单话()).toEqual([]);
    设("财务,财物");
    await register();
    expect(清单话()).toEqual(["装机清单里有不认得的包：财物"]);
  });
});

describe("页面地址", () => {
  const 密 = "pack-installed-test-secret-0123456789";
  const 请求 = async (路径: string, 登录: boolean) => {
    const 票 = await new SignJWT({ uid: "u1" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode(密));
    return new NextRequest(`http://crm.test${路径}`, 登录 ? { headers: { cookie: `crm_session=${票}` } } : undefined);
  };

  it("整段前缀比", () => {
    设("渠道");
    expect(["/channels", "/channels/1"].map(页面没装)).toEqual([true, true]);
    expect(["/channels-x", "/invoicing", "/"].map(页面没装)).toEqual([false, false, false]);
  });

  it("没装：登录了 404，没登录照旧去登录页；装着照常放行", async () => {
    vi.stubEnv("AUTH_SECRET", 密);
    vi.resetModules();
    const { proxy: 代理 } = await import("../src/proxy"); // 密钥是模块加载时读的
    设("财务");
    expect((await 代理(await 请求("/invoicing", true))).status).toBe(404);
    const 未登录 = await 代理(await 请求("/invoicing", false));
    expect(未登录.headers.get("location")).toContain("/login");
    expect((await 代理(await 请求("/channels", true))).status).toBe(200);
    设("");
    expect((await 代理(await 请求("/invoicing", true))).status).toBe(200);
  });
});

describe("入口跟着收", () => {
  it("左栏：没装的包那一项不出；装着一项不少、次序不变", () => {
    const 键 = () => 企业版根目录("客户", "财务", true, true, true, true).map((x) => x.key);
    设("");
    expect(键()).toEqual(["/dashboard", "/customers", "/pool", "/overview", "/channels", "/invoicing", "/shipping", "/coach-desk", "/skill-score", "/script-library"]);
    设("看板,渠道,财务");
    expect(键()).toEqual(["/dashboard", "/customers", "/pool", "/coach-desk", "/skill-score", "/script-library"]);
  });
});
