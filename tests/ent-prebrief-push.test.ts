/**
 * 见客户前 1 小时提醒（T-0738，prebrief-push.ts）。时钟固定注入，偏移从基派生，不写日历日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 桩 = vi.hoisted(() => ({ 坏项目: "", 去向次: 0 }));
vi.mock("@/lib/biz-core/project-page-where", async (o) => {
  const m = await o<typeof import("@/lib/biz-core/project-page-where")>();
  return {
    ...m,
    项目页去向: async (...a: Parameters<typeof m.项目页去向>) => {
      桩.去向次++;
      if (a[1] === 桩.坏项目) throw new Error("坏行");
      return m.项目页去向(...a);
    },
  };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 写能力开关 } from "@/lib/capability-store";
import { 注入授权读取 } from "@/lib/capability";
import { 钟上见面提醒 } from "@/lib/enterprise/prebrief-push";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 指定回复提醒扫一遍 } from "@/lib/enterprise/reply-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

const 基 = new Date(Date.now());
const 分 = (n: number) => new Date(基.getTime() + n * 60_000);
let 序 = 0, 甲: string, 乙: string;

const 人 = async (name: string) => {
  const u = await prisma.user.create({ data: { email: `${name}@t`, password: "x", name, role: "SALES" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return u.id;
};
const 造 = async (改: { at?: Date; 钟点?: boolean; method?: string; done?: boolean; 无项目?: boolean } = {}) => {
  const c = await prisma.customer.create({ data: { name: `客${++序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 甲 } });
  const 项目 = 改.无项目 ? null : await prisma.project.create({ data: { customerId: c.id, name: `项${序}`, phase: "线索", node: "潜客培育", ownerId: 甲, creatorId: 甲 } });
  const 计划 = await prisma.followPlan.create({
    data: { subject: "主题不进标题", plannedAt: 改.at ?? 分(60), plannedHasTime: 改.钟点 ?? true, method: 改.method ?? "上门拜访", done: 改.done ?? false, customerId: c.id, ownerId: 甲 },
  });
  return { c, 项目, 计划 };
};
const 收到 = (userId = 甲) => prisma.entNotice.findMany({ where: { userId, kind: "见面提醒" }, orderBy: { createdAt: "asc" } });
/** 早一小时先走一遍，把打开时刻记在过去 */
const 早已打开 = () => 钟上见面提醒(分(-120));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  await 写能力开关("prebrief", true);
  await 写能力开关("prebrief-push", true);
  await setSetting(规则.按组织看客户.key, true); // 关着时人人看得到所有客户
  忘掉企业版范围();
  甲 = await 人("甲");
  乙 = await 人("乙");
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("见面提醒", () => {
  it("提前 61 分钟不发、60 分钟发一条、下一分钟不重发；标题带客户和方式、不带主题，链到项目", async () => {
    await 早已打开();
    const { c, 项目 } = await 造();
    expect(await 钟上见面提醒(分(-1))).toBe(0);
    expect(await 钟上见面提醒(分(0))).toBe(1);
    expect(await 钟上见面提醒(分(1))).toBe(0);
    const [条] = await 收到();
    expect(条!.title).toContain(`和${c.name}的上门拜访`);
    expect(条!.title).toContain("1 小时后");
    expect(条!.title).not.toContain("主题不进标题");
    expect(条!.link).toBe(`/projects/${项目!.id}`);
  });

  it("没填钟点、电话沟通、已完成、公海、停用的人、无项目、过了开始时间 = 不发", async () => {
    await 早已打开();
    await 造({ 钟点: false });
    await 造({ method: "电话沟通" });
    await 造({ done: true });
    await 造({ 无项目: true });
    await 造({ at: 分(0) });
    const 公海 = await 造();
    await prisma.customerPool.create({ data: { customerId: 公海.c.id } });
    expect(await 钟上见面提醒(分(0))).toBe(0);
    await 造();
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    expect(await 钟上见面提醒(分(0))).toBe(0);
  });

  it("刚打开时已过提醒点的不补", async () => {
    await 造({ at: 分(30) });
    expect(await 钟上见面提醒(分(0))).toBe(0);
    expect(await 钟上见面提醒(分(1))).toBe(0);
  });

  it("关掉再开，起点重记", async () => {
    await 早已打开();
    await 写能力开关("prebrief-push", false);
    await 钟上见面提醒(分(-100));
    await 写能力开关("prebrief-push", true);
    await 造({ at: 分(30) });
    expect(await 钟上见面提醒(分(0))).toBe(0);
  });

  it("开关关、速览关 = 不发", async () => {
    await 早已打开();
    await 造();
    await 写能力开关("prebrief-push", false);
    expect(await 钟上见面提醒(分(0))).toBe(0);
    await 写能力开关("prebrief-push", true);
    await 写能力开关("prebrief", false);
    expect(await 钟上见面提醒(分(0))).toBe(0);
  });

  it("改期到新时间再发一次；换负责人后发给现任", async () => {
    await 早已打开();
    const { c, 项目, 计划 } = await 造();
    expect(await 钟上见面提醒(分(0))).toBe(1);
    await prisma.followPlan.update({ where: { id: 计划.id }, data: { plannedAt: 分(120) } });
    expect(await 钟上见面提醒(分(60))).toBe(1);
    await prisma.followPlan.update({ where: { id: 计划.id }, data: { plannedAt: 分(180), ownerId: 乙 } });
    await prisma.project.update({ where: { id: 项目!.id }, data: { ownerId: 乙 } });
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 乙 } });
    expect(await 钟上见面提醒(分(120))).toBe(1);
    expect((await 收到(乙)).length).toBe(1);
    expect((await 收到()).length).toBe(2);
  });

  // 推到飞书收不回：下面几条先垫一条发得出去的对照，再看不该收的人一条都没有
  /** 计划记在甲名下、挂着指定项目；客户和项目各归谁由参数定 */
  const 造给 = async (客户归: string, 项目归: string) => {
    const x = await 造();
    await prisma.customer.update({ where: { id: x.c.id }, data: { salesOwnerId: 客户归 } });
    await prisma.project.update({ where: { id: x.项目!.id }, data: { ownerId: 项目归, creatorId: 项目归 } });
    await prisma.followPlan.update({ where: { id: x.计划.id }, data: { projectId: x.项目!.id } });
    return x;
  };
  const 只发给了对照 = async (对照项目: string) => {
    expect(await 钟上见面提醒(分(0))).toBe(1);
    expect((await 收到()).map((n) => n.link)).toEqual([`/projects/${对照项目}`]);
    expect(await 收到(乙)).toEqual([]);
  };

  it("本人打不开项目 = 不发", async () => {
    await 早已打开();
    const 对照 = await 造给(甲, 甲);
    await 造给(乙, 乙);
    await 只发给了对照(对照.项目!.id);
  });

  it("只管项目、看不到客户 = 不发", async () => {
    await 早已打开();
    const 对照 = await 造给(甲, 甲);
    await 造给(乙, 甲);
    await 只发给了对照(对照.项目!.id);
  });

  it("客户和项目转走后，计划还记在旧负责人名下 = 不发（挂没挂项目都不发）", async () => {
    await 早已打开();
    const 对照 = await 造给(甲, 甲);
    await 造给(乙, 乙);
    const 没挂 = await 造();
    await prisma.customer.update({ where: { id: 没挂.c.id }, data: { salesOwnerId: 乙 } });
    await prisma.project.update({ where: { id: 没挂.项目!.id }, data: { ownerId: 乙, creatorId: 乙 } });
    await 只发给了对照(对照.项目!.id);
  });

  it("授权文件不含见面提醒 = 开关开着也不发；含了才发", async () => {
    await 早已打开();
    await 造();
    const 授权 = (启用功能: string[]) => 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: 基.toISOString() } }) as never);
    const 还原没含 = 授权(["prebrief"]);
    expect(await 钟上见面提醒(分(0))).toBe(0);
    还原没含();
    // 没含的那一遍清了起点，重记到更早
    await 早已打开();
    const 还原含了 = 授权(["prebrief", "prebrief-push"]);
    expect(await 钟上见面提醒(分(0))).toBe(1);
    还原含了();
  });
});

describe("见面提醒：合并、兜错、不重判", () => {
  // 拦在飞书接口这一层：发出去几条、写了什么
  let 网: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    // 飞书发送队列按 Date.now 限速，钟停着第二条永远排不上：这一段钟照走，扫描时刻仍由参数注入
    vi.useRealTimers();
    清飞书推送令牌();
    网 = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("/auth/") ? { code: 0, tenant_access_token: "tok", expire: 7200 } : { code: 0, data: { message_id: "om_1" } })));
    vi.stubGlobal("fetch", 网);
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "test-only");
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    await prisma.user.update({ where: { id: 甲 }, data: { feishuOpenId: "ou_jia" } });
    await setSetting(飞书推送开关键, true);
    invalidateSettingsCache();
  });
  afterEach(async () => {
    await 等通知推完();
    vi.unstubAllGlobals();
  });
  const 发出的 = () =>
    网.mock.calls
      .filter(([url]) => String(url).includes("/im/v1/messages"))
      .map(([, init]) => {
        const c = JSON.parse(JSON.parse(String((init as { body: string }).body)).content) as { zh_cn: { title: string; content: { text?: string }[][] } };
        return { 标题: c.zh_cn.title, 正文: c.zh_cn.content.flat().map((x) => x.text ?? "").join("") };
      });
  const 钟点 = () => 时刻转北京墙钟(分(60))!.slice(11);
  const 一轮扫 = async (干: () => Promise<unknown>) => { await 在一轮里(干); await 等通知推完(); };

  it("单独一条：飞书发原文", async () => {
    await 早已打开();
    await 造();
    await 一轮扫(() => 钟上见面提醒(分(0)));
    const [条] = await 收到();
    expect(发出的().map((m) => m.标题)).toEqual([条!.title]);
  });

  it("同一轮两条见面提醒：飞书 1 条，正文写得出几点见谁；站内逐条", async () => {
    await 早已打开();
    const a = await 造();
    const b = await 造({ method: "线上会议" });
    await 一轮扫(() => 钟上见面提醒(分(0)));
    expect(发出的()).toHaveLength(1);
    expect(发出的()[0]!.正文).toContain(`${钟点()} 和${a.c.name}的上门拜访`);
    expect(发出的()[0]!.正文).toContain(`${钟点()} 和${b.c.name}的线上会议`);
    expect((await 收到()).length).toBe(2);
  });

  it("同一轮见面提醒 + 指定回复：飞书只 1 条，正文仍写得出几点见谁", async () => {
    await 早已打开();
    const a = await 造();
    const b = await 造();
    const x = await 造({ method: "电话沟通" });
    await prisma.project.update({ where: { id: x.项目!.id }, data: { replyStartAt: 分(20) } });
    await 一轮扫(async () => { await 指定回复提醒扫一遍(分(0)); await 钟上见面提醒(分(0)); });
    expect(发出的()).toHaveLength(1);
    expect(发出的()[0]!.正文).toContain(`${钟点()} 和${a.c.name}的上门拜访`);
    expect(发出的()[0]!.正文).toContain(`${钟点()} 和${b.c.name}的上门拜访`);
  });

  it("排前面的一条判权限出错：后面那条照发", async () => {
    await 早已打开();
    const 坏 = await 造({ at: 分(50) });
    await 造({ at: 分(60) });
    桩.坏项目 = 坏.项目!.id;
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await 钟上见面提醒(分(0))).toBe(1);
      expect(错).toHaveBeenCalled();
    } finally {
      桩.坏项目 = "";
      错.mockRestore();
    }
  });

  it("已发过的不再重判权限", async () => {
    await 早已打开();
    for (let i = 0; i < 3; i++) await 造();
    expect(await 钟上见面提醒(分(0))).toBe(3);
    桩.去向次 = 0;
    for (let n = 1; n <= 3; n++) await 钟上见面提醒(分(n));
    expect(桩.去向次).toBe(0);
  });
});
