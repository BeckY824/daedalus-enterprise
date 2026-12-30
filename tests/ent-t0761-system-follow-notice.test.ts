/**
 * T-0761 系统代写的沟通挂项目（E-1514 第 9 条）：录入人自己负责着这位客户唯一的在推项目、客户另有负责人时，
 * 重复咨询走「没有可推的项目负责人」那一支——沟通挂到在推项目上，回给录入人的话、给负责人的通知都要照实说挂到了哪个，
 * 而且收到通知的负责人自己看得到这条沟通。数据是编的；时间都从注入的「现在」往前算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 看全部 } from "@/lib/team-scope";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 清飞书推送令牌, 飞书推送开关键 } from "@/packs/feishu/lib/feishu-push";
import { 走重复咨询分支, 记沉睡材料, 已挂项目话 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 跨客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";

type 人 = { id: string; name: string };
const 造人 = async (key: string, name: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name };
};
let 负责人: 人, 录入人: 人, 客户: string;
const 建项目 = (name: string, ownerId: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求", bizLine: "内贸", ...补 } });
const 走 = async (材料: { 渠道: string; 原文: string } = { 渠道: "编的渠道", 原文: "又来问报价" }) => {
  忘掉企业版范围();
  const r = await 以谁的身份(录入人.id, () => 走重复咨询分支(录入人, 客户, "测试", new Date(), 材料));
  await 等通知推完();
  忘掉企业版范围();
  return r;
};
const 那条 = () => prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: { contains: "来源：重复咨询" } }, include: { projectNode: true } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2000-03-15T03:00:00Z")); // 固定时钟：北京周三上午，工作时间内
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = await 造人("o", "小甲", "sales");
  录入人 = await 造人("m", "小丙", "sales");
  客户 = (await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); 清飞书推送令牌(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("重复咨询：客户名下只剩录入人自己的在推项目", () => {
  const 负责人看得到 = (id: string) => 以谁的身份(负责人.id, async () => prisma.followUp.count({ where: { AND: [{ id }, (await 跨客户跟进可见条件({ id: 负责人.id, role: "SALES" })) ?? {}] } }));

  it("负责人已进组：沟通挂到那个项目，回给录入人的话和负责人的通知都写明项目名，负责人看得到", async () => {
    const p = await 建项目("编的项目甲", 录入人.id);
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 负责人.id, inviteStatus: "JOINED" } });
    const r = await 走();
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    const f = await 那条();
    expect(f.projectNode?.projectId).toBe(p.id);
    expect(r.提示).toContain("「编的项目甲」");
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 负责人.id, kind: "重复咨询" } });
    expect(通知.title).toContain("「编的项目甲」");
    expect(await 负责人看得到(f.id)).toBe(1);
  });

  it("负责人看不到那个项目：照挂（E-1513 第 9 条：一个在推项目都没有的才留在客户上），通知不写项目名、只说记在同事的项目里，正文只带录入人、渠道，原文找录入人看", async () => {
    const p = await 建项目("编的项目甲", 录入人.id);
    const r = await 走({ 渠道: "编的渠道", 原文: "又来问报价，回电 13800000001" });
    const f = await 那条();
    expect(f.projectNode?.projectId).toBe(p.id);
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 负责人.id, kind: "重复咨询" } });
    expect(`${通知.title}${通知.body}`).not.toContain("编的项目甲");
    expect(通知.title).toContain("已记在同事在推项目的沟通里");
    expect(通知.body).toContain("编的渠道");
    expect(通知.body).toContain("小丙");
    expect(通知.body).toContain("原文找录入人看");
    expect(通知.body).not.toContain("又来问报价");
    expect(通知.body).not.toContain("13800000001");
    // 录入人自己负责这个项目：回给他的话写名
    expect(r.提示).toContain("「编的项目甲」");
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "FollowUp", entityId: f.id } });
    expect(审.detail).toContain("编的项目甲");
    // 他看不到那条沟通，只有通知能告诉他：同一天隔一小时又来问，另发一条，不被同一天的键吞掉
    await prisma.entRepeatEntry.updateMany({ data: { createdAt: new Date(Date.now() - 3600_000) } });
    await 走({ 渠道: "编的渠道", 原文: "再问一次交期" });
    expect(await prisma.entNotice.count({ where: { userId: 负责人.id, kind: "重复咨询" } })).toBe(2);
    expect(await prisma.entNotice.count({ where: { body: { contains: "再问一次交期" } } })).toBe(0);
  });

  it("原文里有人名、公司名、邮箱：站内通知和真推到飞书的正文都不带原文，也不写看不到的项目名", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "test-only");
    await setSetting(飞书推送开关键, true);
    清飞书推送令牌();
    await prisma.user.update({ where: { id: 负责人.id }, data: { feishuOpenId: "ou_test" } });
    const 发出: string[] = [];
    vi.stubGlobal("fetch", async (url: unknown, init?: { body?: unknown }) => {
      if (String(url).includes("/im/v1/messages")) 发出.push(String(init?.body));
      return new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200, data: { message_id: "om_test" } }), { status: 200 });
    });
    await 建项目("编的项目甲", 录入人.id);
    await 走({ 渠道: "编的渠道", 原文: "我是编名张三，编造科技公司的，邮箱 bianzao@example.test，想问报价" });
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 负责人.id, kind: "重复咨询" } });
    expect(发出).toHaveLength(1);
    expect(发出[0]).toContain("原文找录入人看");
    for (const 文 of [`${通知.title}${通知.body}`, 发出[0]]) for (const 词 of ["编名张三", "编造科技公司", "bianzao", "想问报价", "编的项目甲"]) expect(文).not.toContain(词);
  });

  it("10 分钟内重复确认：说刚刚已记过，不说没有在推的项目，也不多记一条", async () => {
    await 建项目("编的项目甲", 录入人.id);
    await 走();
    const r = await 走();
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    expect(r.提示).toContain("刚刚已记过");
    expect(r.提示).not.toContain("没有在推的项目");
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: 负责人.id, kind: "重复咨询" } })).toBe(1);
  });

  it("一个在推项目都没有：照旧记在客户上", async () => {
    await 建项目("编的项目甲", 录入人.id, { result: "丢单" });
    const r = await 走();
    expect((await 那条()).projectNode).toBeNull();
    expect(r.提示).toContain("记在客户沟通里");
  });
});

describe("重复咨询主路：几个在推项目挂最近在跟的，不按项目改动时间", () => {
  const 天前 = (n: number) => new Date(Date.now() - n * 86400_000);
  const 记一条 = async (projectId: string, occurredAt: Date) => {
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "聊过报价", customerId: 客户, ownerId: 负责人.id, occurredAt } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: "明确需求" } });
  };

  it("甲昨天有沟通但很久没改、乙今天改过几个月没沟通：挂甲、推给甲的负责人", async () => {
    const 甲负责 = await 造人("p1", "小丁", "sales");
    const 甲 = await 建项目("编的项目甲", 甲负责.id, { updatedAt: 天前(60) });
    const 乙 = await 建项目("编的项目乙", 负责人.id, { updatedAt: 天前(0) });
    await 记一条(甲.id, 天前(1));
    await 记一条(乙.id, 天前(90));
    await 走();
    expect((await 那条()).projectNode?.projectId).toBe(甲.id);
    expect(await prisma.entRepeatTodo.findFirstOrThrow()).toMatchObject({ projectId: 甲.id, ownerId: 甲负责.id });
  });

  it("在推项目超过 20 个：最近在跟的那个改动最早，也挑得到", async () => {
    const 甲 = await 建项目("编的项目甲", 负责人.id, { updatedAt: 天前(200) });
    await 记一条(甲.id, 天前(1));
    for (let i = 1; i <= 21; i++) await 建项目(`编的项目${i}`, 负责人.id, { updatedAt: 天前(1 + i) });
    await 走();
    expect((await 那条()).projectNode?.projectId).toBe(甲.id);
  });
});

describe("回给录入人的话：看得到那个项目才写名", () => {
  it("活跃支：项目负责人停用了（没人可推）、录入人看不到它 → 只说记在在推项目里，不露名", async () => {
    const 停 = await 造人("q", "小戊", "sales");
    const p = await 建项目("编的项目丙", 停.id);
    await prisma.user.update({ where: { id: 停.id }, data: { active: false } });
    const r = await 走();
    expect((await 那条()).projectNode?.projectId).toBe(p.id);
    expect(r.提示).not.toContain("编的项目丙");
    expect(r.提示).toContain("已记在在推项目里");
  });

  it("沉睡支：录入人看不到的只回挂了、不回名；外面包了看全部也一样；看得到的回名", async () => {
    const p = await 建项目("编的项目丙", 负责人.id);
    const 记 = () => { 忘掉企业版范围(); return 以谁的身份(录入人.id, () => 看全部(() => 记沉睡材料(录入人, 客户, null, 录入人.id, "测试", {}, new Date()))); };
    const 果 = await 记();
    expect((await 那条()).projectNode?.projectId).toBe(p.id);
    expect(果).toEqual({ 挂项目: null, 挂了: true });
    expect(已挂项目话(果)).toBe("这次咨询已记在在推项目里");
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 录入人.id, inviteStatus: "JOINED" } });
    const 果2 = await 记();
    expect(果2).toEqual({ 挂项目: "编的项目丙", 挂了: true });
    expect(已挂项目话(果2)).toContain("「编的项目丙」");
  });
});
