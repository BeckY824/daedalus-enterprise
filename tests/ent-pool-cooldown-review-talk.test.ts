/**
 * T-0771（E-978 第 5 条、E-1542、P-公海-04）：原负责人 90 天回避期内，复盘页「有效沟通」明细、「沟通」页签还列得出的行、X³ my_recap 的「最近聊了」收起正文；
 * 行数、条数照算。客户被别人领走后，他自己写的照样收，别人写的照给。名字、文字全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { dayjs } from "@/lib/utils";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 冷却设置键, 导入入池理由 } from "@/lib/enterprise/return-cooldown";
import { TOOLS } from "@/lib/agent/tools";
import { 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 最近几周 } from "@/packs/board/lib/eff-talk";
import { 系统, 超时自动转理由 } from "@/lib/project-core/timeout";
import { 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";

/** 北京 12 点 */
const 现在 = new Date("2001-06-30T04:00:00.000Z");
const 时 = 3600_000, 天 = 24 * 时;
const 前 = (毫秒: number) => new Date(现在.getTime() - 毫秒);
const 收起话 = 冷却内容不显示;
const 原 = "cd_prev", 接 = "cd_next", 上级 = "cd_boss", 管理员 = "cd_admin", 市场 = "cd_market";

let 序 = 0;
async function 造客户(负责人: string) {
  return (await prisma.customer.create({ data: { name: `编造客户${++序}`, phone: "", salesOwnerId: 负责人 } })).id;
}
async function 造项目(客户: string, 负责人: string, 补: Record<string, unknown> = {}) {
  return (await prisma.project.create({ data: { name: `编造项目${++序}`, customerId: 客户, ownerId: 负责人, creatorId: 接, phase: "线索", node: "潜客培育", ...补 } })).id;
}
async function 记(人: string, 客户: string, 项目: string | null, 文: string, 无效 = false) {
  const f = await prisma.followUp.create({ data: {
    createdAt: 前(200 * 天), // 都是放回以前写的（只收放回那一刻之前写的，T-0804）
    type: "PHONE", title: `题${文}`, content: 文, customerId: 客户, ownerId: 人, occurredAt: 前(时 + ++序 * 1000),
    ...(项目 ? { projectNode: { create: { projectId: 项目, node: "潜客培育" } } } : {}),
    ...(无效 ? { invalid: { create: { reason: "太短" } } } : {}),
  } });
  return f.id;
}
/** 放回留痕 + 现状：客户进公海、负责人清空 */
async function 客户放回(客户: string, 人: string, at: Date, 补: Record<string, unknown> = {}) {
  await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 人, fromOwnerId: 人, kind: "pool-release", at, reason: "回收原因：编造", ...补 } });
  await prisma.customerPool.create({ data: { customerId: 客户, userId: 人, at } });
  await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 管理员, poolPrevOwnerId: 人 } });
}
async function 客户归(客户: string, 人: string) {
  await prisma.customerPool.deleteMany({ where: { customerId: 客户 } });
  await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 人, poolPrevOwnerId: null } });
}
async function 项目放回(项目: string, 人: string, at: Date) {
  await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 人, fromOwnerId: 人, kind: "pool-release", at, toPhase: "线索", toNode: "潜客培育" } });
  await prisma.project.update({ where: { id: 项目 }, data: { ownerId: "", pooledAt: at, poolPrevOwnerId: 人 } });
}

const 明细 = async (看: string, 人 = 原, 状态: "" | "ok" | "bad" = "", 钟 = 现在) => {
  vi.setSystemTime(钟);
  忘掉企业版范围();
  return 以谁的身份(看, () => 有效沟通钻取of([人], { 人, 周们: 最近几周(现在, 4), 状态, 我: { id: 看, role: 看 === 管理员 ? "ADMIN" : "SALES" } }));
};
const 文们 = async (...a: Parameters<typeof 明细>) => (await 明细(...a)).行.map((x) => x.内容).sort();
const 页签 = async (看: string, 谁: string[]) => {
  忘掉企业版范围();
  return 以谁的身份(看, () => 复盘沟通of(谁, { 段: "all", now: dayjs(现在), 我: { id: 看, role: 看 === 管理员 ? "ADMIN" : "SALES" } }));
};
const 回顾 = async (看: string) => {
  忘掉企业版范围();
  const r = await 以谁的身份(看, async () => TOOLS.find((x) => x.name === "my_recap")!.run({ days: 7 }, { userId: 看, userName: 看, b: await getBusiness(), recordOffset: 0, proposals: [] }));
  return r.data as { 跟进笔数: number; 跟过的人: { 次数: number; 最近聊了: string }[] };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, bizRole] of [[上级, "sales_mgr"], [管理员, "admin"], [原, "sales"], [接, "sales"], [市场, "marketing_mgr"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: id === 管理员 ? "ADMIN" : "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, managerId: id === 原 || id === 接 ? 上级 : null } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("「有效沟通」明细", () => {
  it("客户放进公海：正文收起，有效、无效条数和行数与放出前一致；返回的数据里找不到原文", async () => {
    const c = await 造客户(原), p = await 造项目(c, 原);
    await 记(原, c, p, "密文一"); await 记(原, c, null, "密文二"); await 记(原, c, p, "密文三", true);
    const 数 = async () => Promise.all((["", "ok", "bad"] as const).map(async (s) => { const r = await 明细(原, 原, s); return [r.总数, r.行.length]; }));
    const 放前 = await 数();
    expect(放前).toEqual([[3, 3], [2, 2], [1, 1]]);
    expect(await 文们(原)).toContain("题密文一：密文一");
    await 客户放回(c, 原, 前(天)); await 项目放回(p, 原, 前(天));
    expect(await 数()).toEqual(放前);
    const r = await 明细(原);
    expect(r.行.map((x) => x.内容)).toEqual([收起话, 收起话, 收起话]);
    expect(r.行.map((x) => x.无效原因).filter(Boolean)).toEqual(["太短"]); // 固定选项，不是人写的
    expect(JSON.stringify(r)).not.toContain("密文");
  });

  it("按北京自然日：第 89 天末收起；第 90 天 0 点刚过、不足 90 × 24 小时给正文", async () => {
    const c = await 造客户(原);
    await 记(原, c, null, "正文");
    await 客户放回(c, 原, 前(0)); // 北京 12 点放回；第 90 天北京 0 点 = 放回后 89 天 12 小时
    const 零点 = 现在.getTime() + 89 * 天 + 12 * 时;
    expect(await 文们(原, 原, "", new Date(零点 - 1000))).toEqual([收起话]);
    expect(await 文们(原, 原, "", new Date(零点 + 1000))).toEqual(["题正文：正文"]);
  });

  it("没在冷却的人照旧：直属上级、系统管理员看得到", async () => {
    const c = await 造客户(原);
    await 记(原, c, null, "正文");
    await 客户放回(c, 原, 前(天));
    expect.soft(await 文们(上级)).toEqual(["题正文：正文"]);
    expect.soft(await 文们(管理员)).toEqual(["题正文：正文"]);
  });

  it("系统管理员自己放回的不收（回避豁免）", async () => {
    const c = await 造客户(管理员);
    await 记(管理员, c, null, "正文");
    await 客户放回(c, 管理员, 前(天));
    expect(await 文们(管理员, 管理员)).toEqual(["题正文：正文"]);
  });

  it("客户被别人领走：他自己写的仍收起", async () => {
    const c = await 造客户(原);
    await 记(原, c, null, "正文");
    await 客户放回(c, 原, 前(2 * 天)); await 客户归(c, 接);
    expect(await 文们(原)).toEqual([收起话]);
  });

  it("甲放回、乙领走又放回：甲仍在自己的 90 天内，照旧收起（P-公海-04 经手洗不掉，T-0771），乙也收起；再被领走，甲仍收起", async () => {
    const c = await 造客户(原), p = await 造项目(c, 原);
    await 记(原, c, null, "甲写客户"); await 记(原, c, p, "甲写项目"); await 记(接, c, p, "乙写");
    const 客户页 = async (看: string) => { 忘掉企业版范围(); return 以谁的身份(看, () => prisma.customer.count({ where: { id: c } })); };
    await 客户放回(c, 原, 前(3 * 天)); await 项目放回(p, 原, 前(3 * 天));
    expect([await 客户页(原), await 文们(原)]).toEqual([0, [收起话, 收起话]]);
    await 客户归(c, 接); await prisma.project.update({ where: { id: p }, data: { ownerId: 接, pooledAt: null } });
    await 客户放回(c, 接, 前(天)); await 项目放回(p, 接, 前(天));
    expect(await 文们(原)).toEqual([收起话, 收起话]);
    expect([await 客户页(接), await 文们(接, 接)]).toEqual([0, [收起话]]);
    await 客户归(c, 上级); await prisma.project.update({ where: { id: p }, data: { ownerId: 上级, pooledAt: null } });
    expect(await 文们(原)).toEqual([收起话, 收起话]);
  });

  it("上级代放（留痕操作人是上级）：原负责人收起，代放的上级照旧看得到", async () => {
    const c = await 造客户(原);
    await 记(原, c, null, "正文");
    await 客户放回(c, 原, 前(天), { userId: 上级 });
    expect(await 文们(原)).toEqual([收起话]);
    expect(await 文们(上级)).toEqual(["题正文：正文"]);
  });

  it("只有项目被别人领走、客户还是他的：这个项目上他自己写的收起，接手人写的和客户上的照给", async () => {
    const c = await 造客户(原), p = await 造项目(c, 原);
    await 记(原, c, p, "项目上"); await 记(原, c, null, "客户上"); await 记(接, c, p, "接手写");
    await 项目放回(p, 原, 前(天));
    await prisma.project.update({ where: { id: p }, data: { ownerId: 接, pooledAt: null, poolPrevOwnerId: null } });
    expect(await 文们(原)).toEqual([收起话, "题客户上：客户上"].sort());
    expect(await 文们(原, 接)).toEqual(["题接手写：接手写"]);
  });

  it("只放回一个项目、客户没进公海：只收这个项目的行，不管谁写的；同客户没挂项目的照给", async () => {
    const c = await 造客户(原), p = await 造项目(c, 原);
    await 记(原, c, p, "项目上"); await 记(原, c, null, "客户上"); await 记(接, c, p, "同事写");
    await 项目放回(p, 原, 前(天));
    expect(await 文们(原)).toEqual([收起话, "题客户上：客户上"].sort());
    expect(await 文们(原, 接)).toEqual([收起话]);
  });

  it("超时自动转给下一位（没进过公海）：收起；设置「超时转走也记」关着不收", async () => {
    const c = await 造客户(接), p = await 造项目(c, 接);
    await 记(原, c, p, "正文");
    await prisma.projectNodeLog.create({ data: { projectId: p, userId: 系统.id, fromOwnerId: 原, toOwnerId: 接, kind: "transfer", at: 前(天), reason: `${超时自动转理由}（编造）`, toPhase: "线索", toNode: "潜客培育" } });
    expect(await 文们(原)).toEqual([收起话]);
    await setSetting(冷却设置键, { 超时转走也记: false });
    invalidateSettingsCache();
    expect(await 文们(原)).toEqual(["题正文：正文"]);
  });

  it("原负责人是接手人的上级、客户被领走：自己写的收起，下属写的照给", async () => {
    const c = await 造客户(上级);
    await 记(上级, c, null, "上级写"); await 记(接, c, null, "下属写");
    await 客户放回(c, 上级, 前(天)); await 客户归(c, 接);
    expect(await 文们(上级, 上级)).toEqual([收起话]);
    expect(await 文们(上级, 接)).toEqual(["题下属写：下属写"]);
  });

  it("导入时放进公海、又成为负责人：不收", async () => {
    const 甲 = await 造客户(原), 乙 = await 造客户(原);
    await 记(原, 甲, null, "导入的"); await 记(原, 乙, null, "撤回的");
    await 客户放回(甲, 原, 前(天), { reason: 导入入池理由 });
    await 客户放回(乙, 原, 前(天)); await 客户归(乙, 原);
    expect(await 文们(原)).toEqual(["题导入的：导入的", "题撤回的：撤回的"].sort());
  });

  it("市场成员自己建的项目：只豁免项目那一层，客户也放回的照收", async () => {
    const 甲 = await 造客户(接), 乙 = await 造客户(市场);
    const 甲项 = await 造项目(甲, 市场, { creatorId: 市场 }), 乙项 = await 造项目(乙, 市场, { creatorId: 市场 });
    await 记(市场, 甲, 甲项, "只项目"); await 记(市场, 乙, 乙项, "连客户");
    await 项目放回(甲项, 市场, 前(天)); await 项目放回(乙项, 市场, 前(天)); await 客户放回(乙, 市场, 前(天));
    expect(await 文们(市场, 市场)).toEqual([收起话, "题只项目：只项目"].sort());
  });

  it("放出过 101 位客户：照样收", async () => {
    for (let i = 0; i < 101; i++) await 客户放回(await 造客户(原), 原, 前(天));
    const c = await 造客户(原);
    await 记(原, c, null, "正文");
    await 客户放回(c, 原, 前(天));
    expect(await 文们(原)).toEqual([收起话]);
  });
});

describe("「沟通」页签", () => {
  it("还列得出的行收正文、附件数 0；总数、行数不变；别人和上级照旧", async () => {
    // 客户放回过、项目已在下属手里：原负责人（上级）的那一圈仍列得出
    const c = await 造客户(上级), p = await 造项目(c, 接);
    const 我写 = await 记(上级, c, p, "上级写"); await 记(接, c, p, "下属写");
    await prisma.attachment.create({ data: { followUpId: 我写, name: "编造.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 上级 } });
    const 改前 = await 页签(上级, [上级, 接]);
    expect(改前.行.map((x) => [x.标题, x.附件]).sort()).toEqual([["题上级写", 1], ["题下属写", 0]]);
    await 客户放回(c, 上级, 前(天)); await 客户归(c, 接);
    const r = await 页签(上级, [上级, 接]);
    expect([r.总数, r.行.length]).toEqual([改前.总数, 改前.行.length]);
    expect(r.行.map((x) => [x.标题, x.内容, x.附件]).sort()).toEqual([["", 收起话, 0], ["题下属写", "下属写", 0]]);
    for (const 看 of [接, 管理员]) {
      const 别 = await 页签(看, [接]);
      expect.soft([别.总数, 别.行.map((x) => x.内容).sort()]).toEqual([2, ["上级写", "下属写"]]);
    }
  });
});

describe("X³ my_recap 的「最近聊了」", () => {
  it("只放回项目、客户还在手里：收起，笔数照算；没放回的照给", async () => {
    const c = await 造客户(原), p = await 造项目(c, 原), 另 = await 造客户(原);
    await 记(原, 另, null, "另一位"); await 记(原, c, null, "客户上"); await 记(原, c, p, "密文");
    // 最近一条是没挂项目的，也不能把项目上的带出来；反过来最近一条在项目上时收起
    await prisma.followUp.updateMany({ where: { content: "密文" }, data: { occurredAt: 前(1000) } });
    expect((await 回顾(原)).跟过的人.map((x) => x.最近聊了).sort()).toEqual(["题另一位", "题密文"].sort());
    await 项目放回(p, 原, 前(天));
    const r = await 回顾(原);
    expect(r.跟进笔数).toBe(3);
    expect(r.跟过的人.map((x) => [x.次数, x.最近聊了]).sort()).toEqual([[1, "题另一位"], [2, 收起话]].sort());
    expect(JSON.stringify(r)).not.toContain("密文");
  });
});
