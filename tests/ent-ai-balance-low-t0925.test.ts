/**
 * T-0925 AI 余额低于提醒线：默认关；满 30 分钟才查；低于才发、回到线上再低再发；查不到当不知道；只有能管设置的人看得见、改得了。
 * fetch 打桩，不连真接口；时刻一律注入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 我: "", 库坏: null as null | (() => Promise<never>) }));
// 库坏 有值时，Setting 的读走它（装写库失败 / 卡住）
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  return { ...m, prisma: new Proxy(m.prisma, { get: (t, p) => (p === "setting" && mocks.库坏 ? new Proxy(m.prisma.setting, { get: (s, k) => (k === "findUnique" ? mocks.库坏 : Reflect.get(s, k)) }) : Reflect.get(t, p)) }) };
});
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<typeof import("@/lib/enterprise/switch")>()), 企业版: () => true }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), requireUser: async () => (await import("@/lib/prisma")).prisma.user.findUniqueOrThrow({ where: { id: mocks.我 } }) }));

import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 余额提醒键, 查余额提醒, 查余额地址, 查间隔, 取余额, 改提醒线, 读余额提醒, 钟上余额提醒 } from "@/lib/enterprise/ai-balance-low";
import { 读余额提醒Action, 设余额提醒Action } from "@/app/(app)/settings/ai-balance-low-actions";

const T = 1_000_000_000;
const 改的人 = { id: "x", name: "x" };
const 个人 = (n: unknown) => ({ success: true, message: "", data: { api_key_type: "personal", personal_balance: n } });
const 通知 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "ai-balance-low:" } } });
let 管: string, 不管: string, 只读: string, 销售: string;
let 上游: ReturnType<typeof vi.fn>, 警告: ReturnType<typeof vi.spyOn>;
const 回 = (body: unknown, status = 200) => 上游.mockImplementation(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

beforeEach(async () => {
  mocks.库坏 = null;
  await resetDb();
  await prisma.setting.deleteMany({ where: { key: 余额提醒键 } });
  invalidateSettingsCache();
  vi.stubEnv("LLM_API_KEY", "test-key");
  vi.stubEnv("LLM_BASE_URL", "https://api.b.ai/v1");
  上游 = vi.fn();
  vi.stubGlobal("fetch", 上游);
  警告 = vi.spyOn(console, "warn").mockImplementation(() => {});
  const 人 = async (email: string, bizRole: string, noSettings = false) => {
    const { id } = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, noSettings } });
    return id;
  };
  管 = await 人("boss", "director");
  不管 = await 人("boss2", "director", true);
  只读 = await 人("admin", "admin");
  销售 = await 人("sales", "sales");
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("认地址和回包", () => {
  it.each([
    ["https://api.b.ai/v1", "https://api.b.ai/v1/balance"], ["https://b.ai/v1/", "https://b.ai/v1/balance"],
   
    ["https://api.bairouter.io/v1", "https://api.bairouter.io/v1/balance"], ["https://API.BAIROUTER.IO/v1/", "https://api.bairouter.io/v1/balance"],
    ["http://api.bairouter.io/v1", null], ["https://evil-bairouter.io/v1", null], ["https://api.bairouter.io.example.com/v1", null], ["https://x.api.bairouter.io/v1", null], ["https://x.b.ai/v1", null],
    ["https://example.com/api.bairouter.io/v1", null], ["https://api.bairouter.io@example.com/v1", null],
    ["http://api.b.ai/v1", null], ["https://evil-b.ai/v1", null], ["https://api.b.ai.example.com/v1", null], ["https://api.deepseek.com", null], ["", null],
  ])("%s → %s", (base, 要) => expect(查余额地址(base)).toBe(要));

  it.each([
    [个人(0), 0], [个人(5), 5], [个人("5"), null], [个人(undefined), null], [{ ...个人(5), success: false }, null], [null, null], ["x", null], [{ success: true }, null],
    [{ data: { personal_balance: 6 } }, 6], [{ success: true, data: { personal_balance: "6" } }, null], [{ success: true, data: { balance: 6 } }, null], [{ success: true, data: { api_key_type: "org", personal_balance: 6 } }, null],
    [{ success: true, data: { api_key_type: "team", team: { team_role: "admin", team_balance: 7, member_quota_limit: 1 } } }, 7],
    [{ success: true, data: { api_key_type: "team", team: { team_role: "member", member_quota_used: 3 } } }, null],
  ])("%j → %s", (j, 要) => expect(取余额(j)).toBe(要));
});

describe("查和提醒", () => {
  it("没设（默认）、设了又清空：不发请求", async () => {
    expect(await 查余额提醒(T)).toBe("没开");
    await 改提醒线(改的人, 100);
    await 改提醒线(改的人, null);
    expect(await 查余额提醒(T)).toBe("没开");
    expect(上游).not.toHaveBeenCalled();
  });

  it.each(["https://api.b.ai", "https://api.bairouter.io"])("%s：高于、正好等于不提醒，低 1 才提醒；一直低只一条；回到线上再低才有第二条；只发能管设置的人", async (源) => {
    vi.stubEnv("LLM_BASE_URL", `${源}/v1`);
    await 改提醒线(改的人, 100);
    const 序 = [[101, "够", 0], [100, "够", 0], [99, "低", 1], [1, "低", 1], [100, "够", 1], [99, "低", 2]] as const;
    for (const [i, [余, 果, 条]] of 序.entries()) {
      回(个人(余));
      expect(await 查余额提醒(T + i * 查间隔), `第 ${i} 次余额 ${余}`).toBe(果);
      expect(await 通知(), `第 ${i} 次余额 ${余}`).toHaveLength(条);
    }
    expect((await 通知()).every((n) => n.userId === 管)).toBe(true);
    const [地址, 请求] = 上游.mock.calls[0];
    expect(地址).toBe(`${源}/v1/balance`);
    expect(请求.headers).toEqual({ authorization: "Bearer test-key" });
  });

  it("满 30 分钟才查；几个进程同时到点只查一次", async () => {
    await 改提醒线(改的人, 100);
    回(个人(1));
    await Promise.all([查余额提醒(T), 查余额提醒(T), 查余额提醒(T)]);
    expect(上游).toHaveBeenCalledTimes(1);
    expect(await 查余额提醒(T + 查间隔 - 1)).toBe("没到点");
    expect(上游).toHaveBeenCalledTimes(1);
    await 查余额提醒(T + 查间隔);
    expect(上游).toHaveBeenCalledTimes(2);
    expect(await 通知()).toHaveLength(1);
  });

  it.each(["https://api.b.ai", "https://api.bairouter.io"])("%s 查不到（报错、格式变了、连不上）：不提醒、不清「低了」的记号；第一次没查到就写明，查到了就清；日志不带余额和密钥", async (源) => {
    vi.stubEnv("LLM_BASE_URL", `${源}/v1`);
    await 改提醒线(改的人, 100);
    回(个人(98));
    await 查余额提醒(T);
    const 起 = T + 查间隔;
    回({ success: false, message: "余额 98 test-key" }, 403);
    expect((await 读余额提醒()).查不到).toBe(false);
    expect(await 查余额提醒(起)).toBe("不知道");
    expect((await 读余额提醒()).查不到).toBe(true);
    for (const 坏 of ["<html>", { success: true, data: { api_key_type: "personal", balance: 98 } }]) {
      回(坏);
      await prisma.setting.update({ where: { key: 余额提醒键 }, data: { value: JSON.stringify({ ...JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 余额提醒键 } })).value), 上次查: 起 }) } });
      expect(await 查余额提醒(起 + 查间隔)).toBe("不知道");
    }
    上游.mockRejectedValue(new Error("test-key"));
    await 查余额提醒(起 + 2 * 查间隔);
    expect((await 读余额提醒()).查不到).toBe(true);
    回(个人(98));
    await 查余额提醒(起 + 3 * 查间隔);
    expect((await 读余额提醒()).查不到).toBe(false);
    expect(await 通知()).toHaveLength(1);
    const 日志 = JSON.stringify(警告.mock.calls);
    expect(日志).toContain("403");
    expect(日志).not.toMatch(/98|test-key/);
  });

  it("查的这会儿改了提醒线：旧线的结果不算，下一次按新线", async () => {
    await 改提醒线(改的人, 100);
    上游.mockImplementationOnce(async () => { await 改提醒线(改的人, 10); return new Response(JSON.stringify(个人(50))); });
    await 查余额提醒(T);
    expect(await 通知()).toHaveLength(0);
    回(个人(50));
    expect(await 查余额提醒(T + 60_000)).toBe("够");
  });

  it("域名不认识：不发请求，日志写明没查到，满 30 分钟才再写一次；设置页说查不到；换成认识的马上查；钟上调从不抛", async () => {
    await 改提醒线(改的人, 100);
    vi.stubEnv("LLM_BASE_URL", "https://relay.example.com/v1");
    expect(await 查余额提醒(T)).toBe("域名不认识");
    expect(await 查余额提醒(T + 查间隔 - 1)).toBe("没到点");
    expect(await 查余额提醒(T + 查间隔)).toBe("域名不认识");
    expect(警告).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(警告.mock.calls)).toContain("域名不认识");
    expect(JSON.stringify(警告.mock.calls)).not.toContain("test-key");
    expect(await 读余额提醒()).toEqual({ 线: 100, 能查: false, 查不到: false });
    expect(上游).not.toHaveBeenCalled();
    vi.stubEnv("LLM_BASE_URL", "https://api.bairouter.io/v1");
    回(个人(1));
    expect(await 查余额提醒(T + 查间隔 + 60_000)).toBe("低");
    mocks.库坏 = () => Promise.reject(new Error("库锁住了"));
    await expect(钟上余额提醒(T)).resolves.toBeUndefined();
    mocks.库坏 = null;
  });
});

describe("谁看得见、改得了", () => {
  it("能管设置的系统管理员能看能改并留痕；别人看是 null、改被拒", async () => {
    for (const id of [不管, 只读, 销售]) {
      mocks.我 = id;
      expect(await 读余额提醒Action()).toBeNull();
      expect((await 设余额提醒Action(5)).ok).toBe(false);
    }
    expect(await prisma.setting.count({ where: { key: 余额提醒键 } })).toBe(0);
    mocks.我 = 管;
    expect(await 读余额提醒Action()).toEqual({ 线: null, 能查: true, 查不到: false });
    for (const 坏 of [0, -1, 1.5, "5"]) expect((await 设余额提醒Action(坏 as number)).ok, String(坏)).toBe(false);
    expect(await 设余额提醒Action(5)).toEqual({ ok: true });
    expect((await 读余额提醒Action())?.线).toBe(5);
    expect(await prisma.auditLog.count({ where: { entityId: 余额提醒键, userId: 管 } })).toBe(1);
  });
});
