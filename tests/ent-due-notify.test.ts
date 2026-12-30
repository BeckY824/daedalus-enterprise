/**
 * 企业版到期提醒（lib/enterprise/due-notice.ts）。「现在」都当参数传，不等真实时钟；时刻一律写成带 +08:00 / Z 的真实瞬间。
 * 钉的是：今天到期提醒负责人，昨天逾期提醒负责人和直属上级（明天、前天及更早都不提醒，开机不轰炸）；北京 09:00 起、晚起来当天补；重复扫、重启不重发；改到期日再提醒；
 * 已完成 / 已结束 / 公海 / 已删 / 停用的人不提醒；卡点到期日不提醒；北京跨日；不是企业版、切换视图不发；挂在夜扫钟上且只挂这一处；飞书开着顺带推。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
// 这份用例数「一次渲染 / 一轮」的句数，或换了库连接串（指纹对不上）：关掉组织的跨请求缓存（11-28 F2，lib/request-memo.ts），照旧量渲染内的条数
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-due-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir, 视图中: false };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/enterprise/view-as", async (原) => ({
  ...(await 原<typeof import("@/lib/enterprise/view-as")>()),
  视图中跳过: async () => 临时.视图中,
}));

import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 到期提醒扫一遍, 钟上到期提醒, 忘掉到期提醒节流, 过了提醒时刻, 到期汇总文 } from "@/lib/enterprise/due-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌, 推通知们, 换推送队列, 等推送队列空 } from "@/packs/feishu/lib/feishu-push";
import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";
import { 北京日 } from "./helpers/beijing-date";

/** 北京时间的一个瞬间 */
const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
/**
 * 基准日（不写死年月日）：北京「今天往前 7 天」那一天当「今天」（原用例的 11-02），其余日期按它前后推几天；
 * 距基准(n) = 基准日 + n 天的 YYYY-MM-DD，用例里的「昨天 / 前天 / 8 天前」都按偏移算。
 */
const 基准零点 = Math.floor((Date.now() + 8 * 3600e3) / 86400e3) * 86400e3 - 7 * 86400e3;
const 距基准 = (n: number) => 北京日(new Date(基准零点 + n * 86400e3));
const 今早 = 京(`${距基准(0)} 10:00`);

let 甲: string, 乙: string, 丙: string, 客户: string, 序 = 0;
const 人 = async (email: string, feishuOpenId: string | null = null, active = true) =>
  (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", feishuOpenId, active } })).id;
const 新客户 = async (补: { salesOwnerId?: string } = {}) =>
  (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 补.salesOwnerId ?? 甲 } })).id;
const 计划 = (补: { plannedAt?: Date; plannedOn?: string | null; ownerId?: string; customerId?: string; done?: boolean; subject?: string } = {}) =>
  prisma.followPlan.create({
    data: {
      subject: 补.subject ?? "回访", plannedAt: 补.plannedAt ?? 今早, plannedOn: 补.plannedOn === undefined ? 距基准(0) : 补.plannedOn,
      customerId: 补.customerId ?? 客户, ownerId: 补.ownerId ?? 甲, done: 补.done ?? false,
    },
  });
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 甲, creatorId: 甲, ...补 } });
const 卡点 = async (projectId: string, 补: Record<string, unknown> = {}) =>
  prisma.entBlocker.create({
    data: {
      code: `KD${++序}`, title: "等报价", projectId, customerId: 客户, phase: "商机", type: "内部", impact: "中度", obstacle: "内部", description: "说明",
      dueDays: 3, dueAt: 京(`${距基准(0)} 14:00`), creatorId: 丙, ...补,
    },
  });
// T-0667：站内铃铛合成 1 行后，每条提醒落成「记号行」（键 dueitem:…，飞书照旧按它们推）；这里量的是记号行，合并行另在 tests/ent-due-merged-row.test.ts
const 通知们 = () => prisma.entNotice.findMany({ where: { dedupeKey: { not: { startsWith: "due-merged:" } } }, orderBy: [{ userId: "asc" }, { dedupeKey: "asc" }] });
const 钥匙们 = async () => (await 通知们()).map((n) => n.dedupeKey);

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  忘掉到期提醒节流();
  临时.视图中 = false;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  甲 = await 人("jia", "ou_jia");
  乙 = await 人("yi");
  丙 = await 人("bing");
  客户 = await 新客户();
});
afterEach(async () => {
  停夜扫();
  vi.useRealTimers();
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await (await import("@/lib/prisma")).defaultClient.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("条数多时分段查（SQLite 一句最多 999 个变量）", () => {
  it("1100 条今天到期：不报错，每条都发、水位照常挪；再扫不重发", async () => {
    const N = 1100;
    await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ name: `量客户${i}`, phone: `139${String(i).padStart(8, "0")}`, salesOwnerId: 甲 })) });
    const 客们 = await prisma.customer.findMany({ where: { name: { startsWith: "量客户" } }, select: { id: true } });
    expect(客们).toHaveLength(N);
    await prisma.followPlan.createMany({ data: 客们.map((c) => ({ subject: "量回访", plannedAt: 今早, plannedOn: 距基准(0), customerId: c.id, ownerId: 甲, done: false })) });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 到期提醒扫一遍(今早)).toBe(N);
    expect(err).not.toHaveBeenCalled();
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "dueitem:" } } })).toBe(N); // 记号行；另有 1 行铃铛合并行
    expect(await prisma.entNotice.count()).toBe(N + 1);
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  }, 120_000);
});

describe("今天到期才提醒", () => {
  it("跟进计划：给负责人，一条，点开有自己的项目去项目页、没有去客户页", async () => {
    const 有项目的客户 = await 新客户();
    const 他的 = await 项目({ customerId: 有项目的客户 });
    const a = await 计划({ customerId: 有项目的客户, subject: "带项目" });
    const b = await 计划({ subject: "不带项目" });
    expect(await 到期提醒扫一遍(今早)).toBe(2);
    const rows = await 通知们();
    expect(rows.map((n) => n.userId)).toEqual([甲, 甲]);
    const 那条 = (id: string) => rows.find((n) => n.dedupeKey === `dueitem:due:plan:${id}:${距基准(0)}`)!;
    expect(那条(a.id)).toMatchObject({ kind: "跟进到期", link: `/projects/${他的.id}?focus=plan:${a.id}`, title: "跟进计划今天到期：带项目" });
    expect(那条(b.id)).toMatchObject({ kind: "跟进到期", link: `/customers/${客户}?focus=plan:${b.id}` });
    expect(那条(b.id).body).toContain(`到期日 ${距基准(0)}`);
  });

  it("客户下的项目是别人的：不指过去（他不一定打得开），去客户页", async () => {
    await 项目({ ownerId: 乙 });
    const p = await 计划();
    await 到期提醒扫一遍(今早);
    expect((await 通知们())[0].link).toBe(`/customers/${客户}?focus=plan:${p.id}`);
  });

  it("负责人不是客户负责人、手上也没有进行中项目（客户详情他进不去）：去计划页，不指 404", async () => {
    const 乙的客户 = await 新客户({ salesOwnerId: 乙 });
    await 项目({ customerId: 乙的客户, result: "丢单" });
    const p = await 计划({ customerId: 乙的客户 });
    await 到期提醒扫一遍(今早);
    expect((await 通知们())[0].link).toBe(`/follow-ups/plans?focus=plan:${p.id}`); // T-1117：计划页也闪那一条
  });

  it("负责人不是客户负责人、有进行中项目：去项目", async () => {
    const 乙的客户 = await 新客户({ salesOwnerId: 乙 });
    const 他的 = await 项目({ customerId: 乙的客户 });
    const p = await 计划({ customerId: 乙的客户 });
    await 到期提醒扫一遍(今早);
    expect((await 通知们())[0].link).toBe(`/projects/${他的.id}?focus=plan:${p.id}`);
  });

  it("老计划没有 plannedOn：按 plannedAt 落在北京今天算", async () => {
    const a = await 计划({ plannedOn: null, plannedAt: 京(`${距基准(0)} 08:00`) });
    await 计划({ plannedOn: null, plannedAt: 京(`${距基准(1)} 08:00`) });
    const 昨天的 = await 计划({ plannedOn: null, plannedAt: 京(`${距基准(-1)} 08:00`) });
    await 到期提醒扫一遍(今早);
    expect((await 钥匙们()).sort()).toEqual([`dueitem:due:plan:${a.id}:${距基准(0)}`, `dueitem:overdue:plan:${昨天的.id}:${距基准(-1)}`].sort());
  });

  it("项目下一步：给项目负责人，指向项目", async () => {
    const p = await 项目({ ownerId: 乙, nextStepAt: 京(`${距基准(0)} 16:00`), nextStepText: "发方案" });
    await 到期提醒扫一遍(京(`${距基准(0)} 16:00`)); // F-062：到了下一步的时刻才发
    expect(await 通知们()).toMatchObject([{ userId: 乙, kind: "跟进到期", link: `/projects/${p.id}?focus=next`, dedupeKey: `dueitem:due:next:${p.id}:${距基准(0)}` }]);
    expect((await 通知们())[0].body).toContain("发方案");
  });

  it("卡点到期日这版不提醒（界面看不到这个日期，和「不设解决时限」的定稿冲突）", async () => {
    await 卡点((await 项目()).id, { status: "处理中", assigneeId: 乙 });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 通知们()).toEqual([]);
  });

  it("明天到期的不提醒", async () => {
    await 计划({ plannedOn: 距基准(1), plannedAt: 京(`${距基准(1)} 10:00`) });
    await 项目({ nextStepAt: 京(`${距基准(1)} 10:00`) });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 通知们()).toEqual([]);
  });

  it("历史逾期不补（一上线不轰炸）：去年的三种来源都不发；昨天的只发逾期这一档，不再发到期", async () => {
    for (const [日, 时] of [[距基准(-1), `${距基准(-1)} 10:00`], [距基准(-611), `${距基准(-611)} 10:00`]] as const) {
      await 计划({ plannedOn: 日, plannedAt: 京(时) });
      await 计划({ plannedOn: null, plannedAt: 京(时) });
      await 项目({ nextStepAt: 京(时) });
    }
    expect(await 到期提醒扫一遍(今早)).toBe(3);
    const 钥匙 = await 钥匙们();
    expect(钥匙).toHaveLength(3);
    expect(钥匙.every((k) => k!.startsWith("dueitem:overdue:") && k!.endsWith(`:${距基准(-1)}`))).toBe(true);
  });

  it("头一次扫（没有水位）：停没停过无从知道，只发今天的到期和昨天的逾期，更早的不补", async () => {
    const a = await 计划({ plannedOn: 距基准(0) });
    const 更早 = await 计划({ plannedOn: 距基准(-1), plannedAt: 京(`${距基准(-1)} 10:00`) });
    const 明天的 = await 计划({ plannedOn: 距基准(1), plannedAt: 京(`${距基准(1)} 10:00`) });
    await 到期提醒扫一遍(京(`${距基准(1)} 10:00`));
    expect((await 钥匙们()).sort()).toEqual([`dueitem:due:plan:${明天的.id}:${距基准(1)}`, `dueitem:overdue:plan:${a.id}:${距基准(0)}`].sort());
    expect((await 钥匙们()).some((k) => k!.includes(更早.id))).toBe(false);
  });
});

describe("服务停过：开机从上次扫到的那天补到现在", () => {
  const 上级是 = async (managerId: string | null, 下属 = 甲) => {
    await prisma.entMember.upsert({ where: { userId: 下属 }, update: { managerId }, create: { userId: 下属, managerId } });
  };
  const 某天计划 = (日: string, 补: Record<string, unknown> = {}) => 计划({ plannedOn: 日, plannedAt: 京(`${日} 10:00`), subject: `回访${日}`, ...补 });

  it("停两天（3 号、4 号）后 5 号开机：2 号的逾期、3 号 4 号到期的都按「已逾期」补，写的是真实到期日；5 号的照常发到期", async () => {
    await 上级是(乙);
    const 二 = await 某天计划(距基准(0));
    const 三 = await 某天计划(距基准(1));
    const 四 = await 某天计划(距基准(2));
    const 五 = await 某天计划(距基准(3));
    const 三下一步 = await 项目({ nextStepAt: 京(`${距基准(1)} 15:00`) });
    const 停机时做完的 = await 某天计划(距基准(1), { done: true });
    // 2 号正常扫过：2 号的到期发了
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 10:00`))).toBe(1);
    await prisma.entNotice.deleteMany();

    // 3 号、4 号服务停着；5 号开机
    await 到期提醒扫一遍(京(`${距基准(3)} 10:00`));
    const rows = await 通知们();
    expect([...new Set(rows.map((n) => n.dedupeKey))].sort()).toEqual(
      [
        `dueitem:overdue:plan:${二.id}:${距基准(0)}`,
        `dueitem:overdue:plan:${三.id}:${距基准(1)}`,
        `dueitem:overdue:plan:${四.id}:${距基准(2)}`,
        `dueitem:overdue:next:${三下一步.id}:${距基准(1)}`,
        `dueitem:due:plan:${五.id}:${距基准(3)}`,
      ].sort(),
    );
    expect(rows.some((n) => n.dedupeKey!.includes(停机时做完的.id))).toBe(false);
    // 文案不说错日子：补的那几条不说「今天到期」，到期日写它自己的那天
    const 那条 = (key: string) => rows.find((n) => n.dedupeKey === key && n.userId === 甲)!;
    expect(那条(`dueitem:overdue:plan:${三.id}:${距基准(1)}`)).toMatchObject({ kind: "跟进逾期", title: `跟进计划已逾期：回访${距基准(1)}` });
    expect(那条(`dueitem:overdue:plan:${三.id}:${距基准(1)}`).body).toContain(`到期日 ${距基准(1)}`);
    expect(那条(`dueitem:overdue:plan:${四.id}:${距基准(2)}`).body).toContain(`到期日 ${距基准(2)}`);
    expect(那条(`dueitem:overdue:next:${三下一步.id}:${距基准(1)}`).body).toContain(`到期日 ${距基准(1)}`);
    expect(rows.filter((n) => n.title.includes("今天到期")).map((n) => n.dedupeKey)).toEqual([`dueitem:due:plan:${五.id}:${距基准(3)}`]);
    // 逾期照旧带上级，到期只发本人
    expect(rows.filter((n) => n.userId === 乙)).toHaveLength(4);

    // 补过一遍就不再补：当天再扫、第二天扫都不重发
    const 数 = rows.length;
    expect(await 到期提醒扫一遍(京(`${距基准(3)} 10:05`))).toBe(0);
    await 到期提醒扫一遍(京(`${距基准(4)} 10:00`));
    expect((await 钥匙们()).filter((k) => !k!.endsWith(`:${距基准(3)}`))).toHaveLength(数 - 1);
  });

  it("停了很久：最多往回补 7 天，更早的不发（不刷屏）", async () => {
    await 到期提醒扫一遍(京(`${距基准(-23)} 10:00`));
    const 八天前 = await 某天计划(距基准(-5));
    const 七天前 = await 某天计划(距基准(-4));
    await 到期提醒扫一遍(京(`${距基准(3)} 10:00`));
    expect(await 钥匙们()).toEqual([`dueitem:overdue:plan:${七天前.id}:${距基准(-4)}`]);
    expect(八天前.id).toBeTruthy();
  });

  it("没停过（天天扫）：还是只发昨天的逾期，和原来一样", async () => {
    await 到期提醒扫一遍(京(`${距基准(2)} 10:00`));
    await 某天计划(距基准(1)); // 前天到期，4 号扫的时候还没有这条（事后补录的旧日期不算漏）
    const 昨 = await 某天计划(距基准(2));
    await prisma.entNotice.deleteMany();
    await 到期提醒扫一遍(京(`${距基准(3)} 10:00`));
    expect(await 钥匙们()).toEqual([`dueitem:overdue:plan:${昨.id}:${距基准(2)}`]);
  });

  it("补的那一遍有来源没扫成：水位不往前挪，下一遍接着补", async () => {
    await 到期提醒扫一遍(京(`${距基准(0)} 10:00`));
    const 三 = await 某天计划(距基准(1));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const 坏 = vi.spyOn(prisma.followPlan, "findMany").mockRejectedValue(new Error("库忙"));
    expect(await 到期提醒扫一遍(京(`${距基准(3)} 10:00`))).toBe(0);
    坏.mockRestore();
    expect(await 到期提醒扫一遍(京(`${距基准(3)} 10:05`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:overdue:plan:${三.id}:${距基准(1)}`]);
  });

  it("切换视图期间跳过的那一遍不算扫过：水位不动", async () => {
    await 到期提醒扫一遍(京(`${距基准(0)} 10:00`));
    const 三 = await 某天计划(距基准(1));
    临时.视图中 = true;
    await 到期提醒扫一遍(京(`${距基准(3)} 10:00`));
    临时.视图中 = false;
    expect(await 到期提醒扫一遍(京(`${距基准(4)} 10:00`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:overdue:plan:${三.id}:${距基准(1)}`]);
  });
});

describe("昨天逾期：负责人 + 直属上级", () => {
  const 上级是 = async (managerId: string | null, 下属 = 甲) => {
    await prisma.entMember.upsert({ where: { userId: 下属 }, update: { managerId }, create: { userId: 下属, managerId } });
  };
  const 收件人 = async () => (await 通知们()).map((n) => n.userId).sort();
  const 昨天计划 = (补: Record<string, unknown> = {}) => 计划({ plannedOn: 距基准(-1), plannedAt: 京(`${距基准(-1)} 10:00`), subject: "回访", ...补 });
  const 昨天 = 京(`${距基准(-1)} 10:00`);

  it("跟进计划：负责人和上级各一条，kind 跟进逾期，上级看得出是谁的", async () => {
    await 上级是(乙);
    const a = await 昨天计划();
    expect(await 到期提醒扫一遍(今早)).toBe(2);
    expect(await 收件人()).toEqual([甲, 乙].sort());
    for (const n of await 通知们()) {
      expect(n).toMatchObject({ kind: "跟进逾期", title: "跟进计划已逾期：回访", dedupeKey: `dueitem:overdue:plan:${a.id}:${距基准(-1)}`, link: `/customers/${客户}?focus=plan:${a.id}` });
      expect(n.body).toContain(`到期日 ${距基准(-1)}`);
      expect(n.body).toContain("负责人：jia");
      expect(n.body).not.toContain("已停用");
    }
  });

  it("负责人已停用：上级那条写明先交接再办（T-1499）；在职的不写", async () => {
    await 上级是(乙);
    await 昨天计划();
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    await 到期提醒扫一遍(今早);
    const 上级的 = (await 通知们()).filter((n) => n.userId === 乙);
    expect(上级的).toHaveLength(1);
    expect(上级的[0].body).toContain("负责人：jia（已停用，先到「离职交接」交给接手人，再由 TA 办）");
  });

  it("项目下一步：负责人和上级各一条，指向项目", async () => {
    await 上级是(乙);
    const p = await 项目({ nextStepAt: 昨天, nextStepText: "发方案" });
    expect(await 到期提醒扫一遍(今早)).toBe(2);
    expect(await 收件人()).toEqual([甲, 乙].sort());
    for (const n of await 通知们()) {
      expect(n).toMatchObject({ kind: "跟进逾期", title: `项目下一步已逾期：${p.name}`, dedupeKey: `dueitem:overdue:next:${p.id}:${距基准(-1)}`, link: `/projects/${p.id}?focus=next` });
      expect(n.body).toContain("发方案");
      expect(n.body).toContain("负责人：jia");
    }
  });

  it("今天到期的只发负责人，上级不收", async () => {
    await 上级是(乙);
    await 计划({ plannedOn: 距基准(0) });
    await 项目({ nextStepAt: 今早 });
    expect(await 到期提醒扫一遍(今早)).toBe(2);
    expect((await 通知们()).every((n) => n.userId === 甲)).toBe(true);
  });

  it("同一条只报一次：当天重复扫不重发，第二天也不再报", async () => {
    await 上级是(乙);
    await 昨天计划();
    await 项目({ nextStepAt: 昨天 });
    expect(await 到期提醒扫一遍(今早)).toBe(4);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 15:00`))).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(1)} 10:00`))).toBe(0);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "dueitem:" } } })).toBe(4);
  });

  it("前天及更早的不报", async () => {
    await 上级是(乙);
    await 计划({ plannedOn: 距基准(-2), plannedAt: 京(`${距基准(-2)} 10:00`) });
    await 项目({ nextStepAt: 京(`${距基准(-2)} 23:59`) });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("口径同到期：已完成、已结束、项目在公海、客户在公海、回收站里的都不报", async () => {
    await 上级是(乙);
    await 昨天计划({ done: true });
    await 项目({ nextStepAt: 昨天, result: "丢单" });
    await 项目({ nextStepAt: 昨天, pooledAt: 今早 });
    const 公海客户 = await 新客户();
    await prisma.customerPool.create({ data: { customerId: 公海客户 } });
    await 昨天计划({ customerId: 公海客户 });
    await 项目({ nextStepAt: 昨天, customerId: 公海客户 });
    await 项目({ nextStepAt: 昨天, deletedAt: 今早 });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 通知们()).toEqual([]);
  });

  it("没有上级不报错，只发负责人；没有 EntMember 行也一样", async () => {
    await 昨天计划();
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(await 收件人()).toEqual([甲]);
    await 上级是(null, 乙);
    await 项目({ ownerId: 乙, nextStepAt: 昨天 });
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(await 收件人()).toEqual([甲, 乙].sort());
  });

  it("上级停用不发，只发负责人", async () => {
    await 上级是(乙);
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    await 昨天计划();
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(await 收件人()).toEqual([甲]);
  });

  it("负责人停用：改发他停用前的直属上级（同三态 T12，审核 11-18 通知 P2-7；原来谁都不发）", async () => {
    await 上级是(乙);
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    await 昨天计划();
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(await 收件人()).toEqual([乙]);
  });

  it("上级就是负责人自己：不重复", async () => {
    await 上级是(甲);
    await 昨天计划();
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(await 收件人()).toEqual([甲]);
  });

  it("读组织出错：这一遍只发负责人；下一遍补上级，负责人不重发", async () => {
    await 上级是(乙);
    await 昨天计划();
    const 读 = vi.spyOn(prisma.user, "findMany").mockRejectedValueOnce(new Error("库忙"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await 到期提醒扫一遍(今早)).toBe(1);
      expect(await 收件人()).toEqual([甲]);
      expect(错).toHaveBeenCalled();
    } finally {
      读.mockRestore();
      错.mockRestore();
    }
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 10:05`))).toBe(1);
    expect(await 收件人()).toEqual([甲, 乙].sort());
  });

  it("改了到期日又逾期：可以再报（key 带到期日）", async () => {
    const p = await 项目({ nextStepAt: 昨天 });
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepAt: 京(`${距基准(2)} 10:00`) } });
    expect(await 到期提醒扫一遍(京(`${距基准(3)} 10:00`))).toBe(1);
    expect((await 钥匙们()).sort()).toEqual([`dueitem:overdue:next:${p.id}:${距基准(-1)}`, `dueitem:overdue:next:${p.id}:${距基准(2)}`].sort());
  });
});

describe("不该提醒的", () => {
  it("已完成的计划", async () => {
    await 计划({ done: true });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("已结束的项目：下一步不提醒", async () => {
    await 项目({ result: "丢单", nextStepAt: 今早 });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("公海的项目：下一步不提醒", async () => {
    await 项目({ pooledAt: 京(`${距基准(-3)} 10:00`), nextStepAt: 今早 });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("客户在公海：计划、项目下一步都不提醒", async () => {
    await 计划();
    await 项目({ nextStepAt: 今早 });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动" } });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("客户、项目进了回收站：不提醒", async () => {
    const 要删的客户 = await 新客户();
    await 计划({ customerId: 要删的客户 });
    const 已删 = await 项目({ nextStepAt: 今早 });
    await prisma.customer.update({ where: { id: 要删的客户 }, data: { deletedAt: 今早 } });
    await prisma.project.update({ where: { id: 已删.id }, data: { deletedAt: 今早 } });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("停用的负责人不收", async () => {
    await 计划({ ownerId: await 人("走了", null, false) });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
  });

  it("不是企业版：一条不写", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    await 计划();
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 通知们()).toEqual([]);
  });

  it("切换视图期间（只读预览）不扫", async () => {
    临时.视图中 = true;
    await 计划();
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 通知们()).toEqual([]);
  });
});

describe("只提醒一次", () => {
  it("重复扫不重复；进程重启（节流记号没了、库还在）也不重发", async () => {
    await 计划();
    await 项目({ nextStepAt: 今早 });
    expect(await 到期提醒扫一遍(今早)).toBe(2);
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    忘掉到期提醒节流();
    expect(await 钟上到期提醒(京(`${距基准(0)} 15:00`))).toBe(0);
    expect(await 通知们()).toHaveLength(2);
  });

  it("重复的那遍不撞唯一键：只查不写", async () => {
    await 计划();
    await 到期提醒扫一遍(今早);
    const 写 = vi.spyOn(prisma.entNotice, "upsert");
    await 到期提醒扫一遍(今早);
    expect(写).not.toHaveBeenCalled();
  });

  it("改了到期日，再到期可以再提醒；同一天改来改去不重发", async () => {
    const a = await 计划();
    await 到期提醒扫一遍(今早);
    // 改到后天：明天不提醒，后天提醒
    await prisma.followPlan.update({ where: { id: a.id }, data: { plannedOn: 距基准(2), plannedAt: 京(`${距基准(2)} 10:00`) } });
    expect(await 到期提醒扫一遍(京(`${距基准(1)} 10:00`))).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(2)} 10:00`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:due:plan:${a.id}:${距基准(0)}`, `dueitem:due:plan:${a.id}:${距基准(2)}`]);
    // 又改回 11-04 当天的别的钟点：还是这一天，不重发
    await prisma.followPlan.update({ where: { id: a.id }, data: { plannedAt: 京(`${距基准(2)} 18:00`) } });
    expect(await 到期提醒扫一遍(京(`${距基准(2)} 11:00`))).toBe(0);
  });

  it("白天才改成今天到期的：下一遍提醒", async () => {
    await 到期提醒扫一遍(今早);
    const a = await 计划();
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 15:00`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:due:plan:${a.id}:${距基准(0)}`]);
  });
});

describe("提醒时点与北京跨日", () => {
  it("北京 09:00 起算：08:59 不发，09:00 发；晚起来当天 23:50 也补发", async () => {
    expect(过了提醒时刻(京(`${距基准(0)} 08:59`))).toBe(false);
    expect(过了提醒时刻(京(`${距基准(0)} 09:00`))).toBe(true);
    await 计划();
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 08:59`))).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 23:50`))).toBe(1);
  });

  it("「今天」按北京日历，不按 UTC：UTC 还是 1 号、北京已是 2 号上午的提醒 2 号的", async () => {
    const a = await 计划({ plannedOn: 距基准(0) });
    const 昨天的 = await 计划({ plannedOn: 距基准(-1), plannedAt: 京(`${距基准(-1)} 10:00`) });
    // 北京 11-02 00:30 / 08:59：2 号了，但没到时点
    expect(await 到期提醒扫一遍(new Date(`${距基准(-1)}T16:30:00Z`))).toBe(0);
    expect(await 到期提醒扫一遍(new Date(`${距基准(0)}T00:59:00Z`))).toBe(0);
    // 北京 11-02 09:00 = UTC 01:00
    expect(await 到期提醒扫一遍(new Date(`${距基准(0)}T01:00:00Z`))).toBe(2);
    expect((await 钥匙们()).sort()).toEqual([`dueitem:due:plan:${a.id}:${距基准(0)}`, `dueitem:overdue:plan:${昨天的.id}:${距基准(-1)}`].sort());
  });

  it("北京 23:59:59 算当天、次日 00:00 算明天（下一步按瞬间存的）", async () => {
    const 当天 = await 项目({ nextStepAt: new Date(`${距基准(0)}T15:59:59Z`) });
    await 项目({ nextStepAt: new Date(`${距基准(0)}T16:00:00Z`) });
    const 零点那个 = await 项目({ nextStepAt: new Date(`${距基准(-1)}T16:00:00Z`) }); // 北京 11-02 00:00
    const 昨天的 = await 项目({ nextStepAt: new Date(`${距基准(-1)}T15:59:59Z`) }); // 北京 11-01 23:59:59，算昨天
    await 到期提醒扫一遍(new Date(`${距基准(0)}T15:59:59Z`)); // 北京 23:59:59：F-062 起项目下一步到时刻才发，当天最晚那个也到了
    expect((await 钥匙们()).sort()).toEqual([`dueitem:due:next:${零点那个.id}:${距基准(0)}`, `dueitem:due:next:${当天.id}:${距基准(0)}`, `dueitem:overdue:next:${昨天的.id}:${距基准(-1)}`].sort());
  });

  it("UTC 同一天、北京已跨日（UTC 11-02 16:30 = 北京 11-03 00:30）：还没到 3 号的时点不发；到点后 2 号的不再发到期，只发逾期", async () => {
    const a = await 计划({ plannedOn: 距基准(0) });
    expect(await 到期提醒扫一遍(new Date(`${距基准(0)}T16:30:00Z`))).toBe(0);
    expect(await 到期提醒扫一遍(new Date(`${距基准(1)}T01:00:00Z`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:overdue:plan:${a.id}:${距基准(0)}`]);
  });
});

describe("钟与出错", () => {
  it("挂在夜扫钟上：到时点发，每分钟来一次但隔 5 分钟才再扫", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(京(`${距基准(0)} 08:58`));
    await 计划();
    启动夜扫();
    const 走一分钟 = async () => { await vi.advanceTimersByTimeAsync(60_000); await 夜扫在跑(); };
    await 走一分钟(); // 08:59
    expect(await 通知们()).toEqual([]);
    await 走一分钟(); // 09:00
    expect(await 通知们()).toHaveLength(1);
    // 09:01 建的：这一遍还在节流里，09:05 才到
    await 计划({ subject: "后来改的" });
    await 走一分钟();
    expect(await 通知们()).toHaveLength(1);
    for (let i = 0; i < 4; i++) await 走一分钟();
    expect(await 通知们()).toHaveLength(2);
  });

  it("只从钟上触发：src 里除了 nightly.ts 没有别处引用（页面、动作碰不到，切换视图也就触发不到）", () => {
    const 根 = path.resolve(__dirname, "../src");
    const 引用了 = (fs.readdirSync(根, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("generated"))
      .filter((f) => fs.readFileSync(path.join(根, f), "utf8").includes("enterprise/due-notice"));
    expect(引用了.map((f) => f.replaceAll("\\", "/"))).toEqual(["lib/project/nightly.ts"]);
  });

  it("一处来源出错：只记日志、不抛，别的来源照发", async () => {
    await 计划();
    const p = await 项目({ nextStepAt: 今早 });
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 查 = vi.spyOn(prisma.followPlan, "findMany").mockRejectedValueOnce(new Error("库忙"));
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    expect(查).toHaveBeenCalled();
    expect(错).toHaveBeenCalled();
    expect(await 钥匙们()).toEqual([`dueitem:due:next:${p.id}:${距基准(0)}`]);
  });
});

describe("飞书", () => {
  const 回 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("开关关着：只有站内，一次 fetch 都不发", async () => {
    await 计划();
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await 通知们())[0].feishuStatus).toBe("没推");
  });

  it("开关开着：顺带推给绑了飞书的负责人", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test/");
    await setSetting(飞书推送开关键, true);
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } }),
    );
    await 计划();
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    expect((await 通知们())[0].feishuStatus).toBe("已推");
    const 发 = fetchMock.mock.calls.find((c) => String(c[0]).includes("/im/v1/messages"))!;
    expect(JSON.parse((发[1] as { body: string }).body).receive_id).toBe("ou_jia");
  });
});

describe("飞书按人合成（E-496）：站内逐条，飞书同一人同一轮一条", () => {
  const 回 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const 昨天计划 = (补: Record<string, unknown> = {}) => 计划({ plannedOn: 距基准(-1), plannedAt: 京(`${距基准(-1)} 10:00`), subject: "回访", ...补 });
  const 开飞书 = async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test/");
    await setSetting(飞书推送开关键, true);
    await prisma.user.update({ where: { id: 乙 }, data: { feishuOpenId: "ou_yi" } });
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } }),
    );
  };
  const 发出的 = () =>
    fetchMock.mock.calls
      .filter((c) => String(c[0]).includes("/im/v1/messages"))
      .map((c) => JSON.parse((c[1] as { body: string }).body) as { receive_id: string; content: string });
  const 上级是 = (managerId: string, 下属 = 甲) => prisma.entMember.upsert({ where: { userId: 下属 }, update: { managerId }, create: { userId: 下属, managerId } });

  it("一人多条（到期 + 逾期）：站内 N 条，飞书 1 条汇总，状态都记已推", async () => {
    await 开飞书();
    await 计划({ subject: "到期甲" });
    await 计划({ subject: "到期乙" });
    await 昨天计划({ subject: "逾期甲" });
    await 项目({ nextStepAt: 今早, nextStepText: "报价" });
    expect(await 到期提醒扫一遍(今早)).toBe(4);
    await 等通知推完();
    const 行们 = await 通知们();
    expect(行们).toHaveLength(4);
    expect(行们.every((n) => n.feishuStatus === "已推" && n.feishuError?.includes("合并进 1 条汇总（共 4 条）"))).toBe(true);
    const 飞 = 发出的();
    expect(飞).toHaveLength(1);
    expect(飞[0].receive_id).toBe("ou_jia");
    expect(飞[0].content).toContain("今天 4 条跟进到期 / 逾期");
  });

  it("钟上（外层已开一轮）：到期 / 逾期提醒不自己发，和同一人同一轮别类的钟上提醒合成 1 条；站内各自逐条", async () => {
    await 开飞书();
    await 计划({ subject: "到期甲" });
    await 昨天计划({ subject: "逾期甲" });
    const 别类 = { 种: "别类", 类名: "别类提醒", kind: "指定回复", 文: (c: readonly unknown[]) => ({ 标题: `别${c.length}`, 正文: "x", 链接: null }) };
    await 在一轮里(async (轮) => {
      await 到期提醒扫一遍(今早);
      await 轮.记([甲], 别类, "别一", { kind: "指定回复", title: "别一", body: "", link: null, key: "别一" });
      expect(发出的()).toHaveLength(0);
    });
    await 等通知推完();
    expect(await 通知们()).toHaveLength(3);
    const 飞 = 发出的();
    expect(飞).toHaveLength(1);
    expect(飞[0].receive_id).toBe("ou_jia");
    expect(飞[0].content).toContain("3 条通知");
    expect(飞[0].content).toContain("跟进到期 / 逾期 2 条");
  });

  it("只有 1 条：照旧发单条原文，不是汇总", async () => {
    await 开飞书();
    await 计划({ subject: "只一条" });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    const 飞 = 发出的();
    expect(飞).toHaveLength(1);
    expect(飞[0].content).toContain("跟进计划今天到期：只一条");
    expect((await 通知们())[0].feishuError ?? "").not.toContain("汇总");
  });

  it("上级收下属逾期：多条合成 1 条「下属 N 条」，下属本人另合 1 条；站内各逐条", async () => {
    await 开飞书();
    await 上级是(乙);
    await 昨天计划({ subject: "a" });
    await 昨天计划({ subject: "b" });
    await 昨天计划({ subject: "c" });
    expect(await 到期提醒扫一遍(今早)).toBe(6);
    await 等通知推完();
    expect(await 通知们()).toHaveLength(6);
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    const 给乙 = 飞.find((m) => m.receive_id === "ou_yi")!;
    expect(给乙.content).toContain("下属 3 条跟进已逾期");
    expect(给乙.content).toContain("涉及 1 位");
    expect(飞.find((m) => m.receive_id === "ou_jia")!.content).toContain("3 条跟进已逾期");
  });

  it("同一人既有自己的又收下属的：合成 1 条、分两段（本人一段、下属一段）", async () => {
    await 开飞书();
    await 上级是(乙);
    await 昨天计划({ subject: "下属1" });
    await 昨天计划({ subject: "下属2" });
    await 计划({ ownerId: 乙, subject: "乙到期1" });
    await 计划({ ownerId: 乙, subject: "乙到期2" });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    const 给乙 = 发出的().filter((m) => m.receive_id === "ou_yi");
    expect(给乙).toHaveLength(1);
    expect(给乙[0].content).toContain("今天 2 条跟进到期");
    expect(给乙[0].content).toContain("下属 2 条已逾期");
    expect(给乙[0].content).toContain("你的下属有 2 条跟进已逾期");
    expect(给乙[0].content).toContain("今天有 2 条跟进到期");
    expect((await 通知们()).filter((n) => n.userId === 乙)).toHaveLength(4);
  });

  it("汇总一律带完整链接 /follow-ups/plans（本人、下属都带）", async () => {
    await 开飞书();
    await 上级是(乙);
    await 昨天计划({ subject: "a" });
    await 昨天计划({ subject: "b" });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    for (const m of 飞) expect(m.content).toContain("https://crm.example.test/follow-ups/plans");
  });

  it("合成模式同一天重扫：飞书仍只 1 条，站内行数不变", async () => {
    await 开飞书();
    await 计划({ subject: "a" });
    await 计划({ subject: "b" });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    忘掉到期提醒节流();
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    await 等通知推完();
    expect(发出的()).toHaveLength(1);
    expect(await 通知们()).toHaveLength(2);
  });

  it("飞书发失败：这一组的行都记「失败」，站内一行不少", async () => {
    await 开飞书();
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 99991, msg: "boom" }),
    );
    await 计划({ subject: "a" });
    await 计划({ subject: "b" });
    await 计划({ subject: "c" });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    const 行们 = await 通知们();
    expect(行们).toHaveLength(3);
    expect(行们.every((n) => n.feishuStatus === "失败")).toBe(true);
  });

  it("汇总在队列里按「跟进逾期」的先后（2）排：同一轮超时未跟进先出、到期汇总后出", async () => {
    await 开飞书();
    const 记: { 收件人: string; 先后: number }[] = [];
    const 队 = 换推送队列({ 每秒: 100, 同人间隔毫秒: 1500, 记: (x) => 记.push({ 收件人: x.收件人, 先后: x.先后 }) });
    await 计划({ subject: "a" });
    await 计划({ subject: "b" });
    // 先占住 ou_jia 的同人间隔，让后面两条都排着
    void 队.入队([{ 收件人: "ou_jia", 先后: 0, 跑: async () => {}, 过期: async () => {} }]);
    await 到期提醒扫一遍(今早);
    await vi.waitFor(() => expect(队.排着).toBeGreaterThanOrEqual(1), { timeout: 10_000 });
    const 超时 = await prisma.entNotice.create({ data: { userId: 甲, kind: "超时未跟进", title: "超时", body: "", dedupeKey: "ot1" } });
    void 推通知们([超时.id]);
    await vi.waitFor(() => expect(队.排着).toBe(2), { timeout: 10_000 });
    await 等通知推完();
    await 等推送队列空();
    expect(记.map((x) => x.先后)).toEqual([0, 0, 2]);
  });

  it("同一客户多条只列一次，计数照总条数；名字不带「」", () => {
    const 条们 = [
      { rowId: "1", 名: "甲客户", 日: 距基准(1), 到期: false, 属主: "u" },
      { rowId: "2", 名: "甲客户", 日: 距基准(-1), 到期: false, 属主: "u" },
      { rowId: "3", 名: "乙客户", 日: 距基准(0), 到期: false, 属主: "u" },
    ];
    const { 标题, 正文 } = 到期汇总文(条们);
    expect(标题).toBe("3 条跟进已逾期");
    expect(正文.match(/^\d+\. /gm)).toHaveLength(2);
    expect(正文).toContain(`1. 甲客户（到期日 ${距基准(-1)}）`);
    expect(正文).not.toContain("「");
  });

  it("队列里不再有逐条：多条时发出的飞书消息数 = 人数，站内一行不少", async () => {
    await 开飞书();
    for (let i = 0; i < 6; i++) await 计划({ subject: `批${i}` });
    await 到期提醒扫一遍(今早);
    await 等通知推完();
    expect(await 通知们()).toHaveLength(6);
    expect(发出的()).toHaveLength(1);
  });

  it("汇总文：超过 5 条列最早 5 个并写「等 N 条」；名字打码", () => {
    const 条们 = Array.from({ length: 7 }, (_, i) => ({ rowId: `r${i}`, 名: i === 0 ? "客户 13812345678" : `客户${i}`, 日: `${距基准(i - 1)}`, 到期: i > 4, 属主: "u" }));
    const { 标题, 正文 } = 到期汇总文(条们);
    expect(标题).toBe("今天 7 条跟进到期 / 逾期");
    expect(正文).toContain("等 7 条");
    expect(正文).not.toContain("13812345678");
    expect(正文.match(/^\d+\. /gm)).toHaveLength(5);
    expect(正文).toContain("点开进跟进计划页处理");
    expect(正文).not.toContain("站内通知逐条");
  });
});

describe("F-062：项目下一步按有效时刻发（默认北京 08:30，可设时刻）", () => {
  it("老数据北京 00:00 = 08:30：08:29 不发、08:30 发", async () => {
    const p = await 项目({ nextStepAt: 京(`${距基准(0)} 00:00`) });
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 08:29`))).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 08:30`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:due:next:${p.id}:${距基准(0)}`]);
  });

  it("设了 15:00：14:59 不发、15:00 发；同日改成别的钟点不重发", async () => {
    const p = await 项目({ nextStepAt: 京(`${距基准(0)} 15:00`) });
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 14:59`))).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 15:00`))).toBe(1);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepAt: 京(`${距基准(0)} 17:00`) } });
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 17:05`))).toBe(0);
    expect(await 钥匙们()).toEqual([`dueitem:due:next:${p.id}:${距基准(0)}`]);
  });

  it("08:30–09:00 只发项目下一步；计划和昨天逾期那档等 09:00", async () => {
    await 计划();
    const 昨 = await 项目({ nextStepAt: 京(`${距基准(-1)} 10:00`) });
    const 今 = await 项目({ nextStepAt: 京(`${距基准(0)} 08:30`) });
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 08:45`))).toBe(1);
    expect(await 钥匙们()).toEqual([`dueitem:due:next:${今.id}:${距基准(0)}`]);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 09:00`))).toBe(2); // 计划到期 + 昨天逾期
    expect((await 钥匙们()).some((k) => k === `dueitem:overdue:next:${昨.id}:${距基准(-1)}`)).toBe(true);
  });
});
