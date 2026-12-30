/** 飞书补推请求（Setting ent.feishuRepush）：只补「没推 / 失败」、推完删键、最多 20 个；fetch 全桩，不发真实请求 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { 飞书推送开关键, 清飞书推送令牌, 换推送队列 } from "@/packs/feishu/lib/feishu-push";
import { 处理重推请求, 补推请求键, 补推上限 } from "@/packs/feishu/lib/feishu-repush";
import { notify, 等通知推完 } from "@/lib/enterprise/notify";

const 令牌地址 = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const 回 = (j: unknown) => new Response(JSON.stringify(j), { status: 200, headers: { "Content-Type": "application/json" } });
let 发出: string[] = [];
let 序 = 0;

async function 通知(userId: string, feishuStatus: string) {
  return (await prisma.entNotice.create({ data: { userId, kind: "分配", title: "t", dedupeKey: `r${++序}`, feishuStatus } })).id;
}
async function 人() {
  return (await prisma.user.create({ data: { email: `rp${++序}@x`, name: "甲", title: "", role: "SALES", password: "x", feishuOpenId: "ou_jia" } })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  清飞书推送令牌();
  // 队列用假时钟：「睡」直接把时钟拨快，同人间隔不真等
  let 钟 = 0;
  换推送队列({ 现在: () => 钟, 睡: async (ms) => { 钟 += ms; } });
  发出 = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    if (url === 令牌地址) return 回({ code: 0, tenant_access_token: "tok", expire: 7200 });
    发出.push(String(init?.body ?? ""));
    return 回({ code: 0 });
  }));
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
  await setSetting(飞书推送开关键, true);
});
afterEach(() => {
  换推送队列();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("飞书补推请求", () => {
  it("键不存在 → 0，不发请求", async () => {
    expect(await 处理重推请求()).toBe(0);
    expect(发出.length).toBe(0);
  });

  it("没推 / 已推 / 失败：只补没推和失败，已推不重推；推完键被删；写审计", async () => {
    const u = await 人();
    const 没推 = await 通知(u, "没推");
    const 已推 = await 通知(u, "已推");
    const 失败 = await 通知(u, "失败");
    await setSetting(补推请求键, { ids: [没推, 已推, 失败] });
    expect(await 处理重推请求()).toBe(2);
    expect(发出.length).toBe(2);
    const 状态 = async (id: string) => (await prisma.entNotice.findUniqueOrThrow({ where: { id } })).feishuStatus;
    expect(await 状态(没推)).toBe("已推");
    expect(await 状态(失败)).toBe("已推");
    expect(await 状态(已推)).toBe("已推");
    expect(await prisma.setting.findUnique({ where: { key: 补推请求键 } })).toBeNull();
    expect((await prisma.auditLog.findFirstOrThrow({ where: { summary: "飞书补推 2 条" } })).entityId).toBe(补推请求键);
    expect(await 处理重推请求()).toBe(0); // 键已删，不会重复推
    expect(发出.length).toBe(2);
  });

  it("推送开关关着：补推的行照旧记「没推」，不发请求", async () => {
    const u = await 人();
    const a = await 通知(u, "失败");
    await setSetting(飞书推送开关键, false);
    await setSetting(补推请求键, { ids: [a] });
    await 处理重推请求();
    expect(发出.length).toBe(0);
    expect(await prisma.entNotice.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ feishuStatus: "没推", feishuError: "飞书推送没开" });
  });

  it("键值是坏 JSON → 返回 0、键已删、记日志", async () => {
    await prisma.setting.upsert({ where: { key: 补推请求键 }, update: { value: "{坏" }, create: { key: 补推请求键, value: "{坏" } });
    const 警告 = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await 处理重推请求()).toBe(0);
      expect(await prisma.setting.findUnique({ where: { key: 补推请求键 } })).toBeNull();
      expect(警告).toHaveBeenCalledWith("[飞书补推] 键格式不对，已删", "{坏");
    } finally {
      警告.mockRestore();
    }
    expect(发出.length).toBe(0);
  });

  it("超过 20 个只取前 20", async () => {
    const u = await 人();
    const ids: string[] = [];
    for (let i = 0; i < 补推上限 + 3; i++) ids.push(await 通知(u, "没推"));
    await setSetting(补推请求键, { ids });
    expect(await 处理重推请求()).toBe(补推上限);
    expect(await prisma.entNotice.count({ where: { feishuStatus: "没推" } })).toBe(3);
  });

  it("只记站内的：建行就记没推、写明只发站内；要合成再推的照旧待推（T-1246）", async () => {
    const u = await 人();
    await notify([u], { kind: "财务待办", title: "只记站内", key: "s1", 不推飞书: true });
    const 新记ids: string[] = [];
    await notify([u], { kind: "分配", title: "等合成", key: "s2", 不推飞书: true, 新记ids });
    await 等通知推完();
    const 行 = async (dedupeKey: string) => prisma.entNotice.findFirstOrThrow({ where: { userId: u, dedupeKey } });
    expect(await 行("s1")).toMatchObject({ feishuStatus: "没推", feishuError: "只发站内" });
    expect(await 行("s2")).toMatchObject({ feishuStatus: "待推", feishuError: null });
    expect(发出.length).toBe(0);
  });

  it("手动补推不把只发站内的推出去（T-1246）", async () => {
    const u = await 人();
    const ids: string[] = [];
    for (const 话 of ["只发站内", "点评进展提醒只发站内", "提成提醒只发站内", "静音记号不推送", "站内合并行不推（飞书走汇总）"]) {
      const id = await 通知(u, "没推");
      await prisma.entNotice.update({ where: { id }, data: { feishuError: 话 } });
      ids.push(id);
    }
    const 开关没开的 = await 通知(u, "没推");
    await prisma.entNotice.update({ where: { id: 开关没开的 }, data: { feishuError: "飞书推送没开" } });
    await setSetting(补推请求键, { ids: [...ids, 开关没开的] });
    expect(await 处理重推请求()).toBe(1);
    expect(发出.length).toBe(1);
    expect(await prisma.entNotice.count({ where: { id: { in: ids }, feishuStatus: "没推" } })).toBe(ids.length);
  });
});
