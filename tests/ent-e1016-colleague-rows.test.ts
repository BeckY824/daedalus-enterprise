/**
 * E-1016（Even 12-08 选 A）：客户页项目区、「历史变更」弹窗，客户负责人本人看到同事项目一行行
 * （项目名、到哪一步、负责人、最近推进、在推 / 已结束；只看、无链接）；别的角色现状不变。
 * 时间：用注入的时钟，期望值从输入时间算，不写日历日期 / 年份字面量
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import type { 项目区数据 } from "@/app/(app)/customers/[id]/ProjectZone";
import { 同事项目区 } from "@/app/(app)/customers/[id]/ColleagueProjectRows";
import { 读项目区, 客户页项目列表, 客户负责人看的同事项目 } from "@/app/(app)/customers/[id]/project-zone";
import { 历史项目们 } from "@/app/(app)/customers/[id]/history-data";
import { 读项目历史们 } from "@/app/(app)/customers/[id]/history-actions";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, role = "SALES", managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 区 = async (u: 人, c: string): Promise<项目区数据 | null> => {
  const el = (await 以(u, () => CustomerPage({ params: Promise.resolve({ id: c }), searchParams: Promise.resolve({}) } as never))) as ReactElement<{ 项目数据: 项目区数据 | null }>;
  return el.props.项目数据;
};

let 甲: 人, 乙: 人, 丁: 人, 上级: 人, 销管: 人, 总管: 人, 管理员: 人;
let 客户: string, 我的: string, 同事在推: string, 同事结束: string, 公海项目: string;
const 基准 = new Date();
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  总管 = await 造人("zong", "director");
  上级 = await 造人("up", "sales_mgr");
  销管 = await 造人("smgr", "sales_mgr");
  管理员 = await 造人("adm", "admin", "ADMIN");
  甲 = await 造人("jia", "sales", "SALES", 上级.id);
  乙 = await 造人("yi", "sales");
  丁 = await 造人("ding", "channel_ops");
  客户 = (await prisma.customer.create({ data: { name: "合并客户", phone: "13900000011", salesOwnerId: 甲.id } })).id;
  const 建 = (name: string, ownerId: string, x: object = {}) => prisma.project.create({ data: { name, customerId: 客户, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", updatedAt: 基准, ...x } }).then((p) => p.id);
  我的 = await 建("我在推的项目", 甲.id);
  同事在推 = await 建("别组在推的项目", 乙.id, { creatorId: 丁.id });
  同事结束 = await 建("别线结束的项目", 乙.id, { creatorId: 丁.id, result: "丢单" });
  公海项目 = await 建("公海里的项目", "", { creatorId: 丁.id, pooledAt: 基准 });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("E-1016 P-看-12 客户页项目区：客户负责人看到同事项目一行行", () => {
  it("客户负责人：别组、别线的在推和已结束都列，写项目名、到哪一步、负责人、最近推进、在推 / 已结束；公海里的不列；页签不含它们", async () => {
    const r = (await 区(甲, 客户))!;
    // 项目公海里的项目谁都看得到（领取用），照旧是页签，不进这份名单
    expect(r.页签们.map((t) => t.id).sort()).toEqual([我的, 公海项目].sort());
    const 行 = r.同事项目行!;
    expect(行.map((x) => x.id).sort()).toEqual([同事在推, 同事结束].sort());
    const 在推行 = 行.find((x) => x.id === 同事在推)!;
    expect(在推行).toMatchObject({ 名: "别组在推的项目", 节点: "需求确认", 负责人: 乙.name, 在推: true });
    expect(行.find((x) => x.id === 同事结束)).toMatchObject({ 名: "别线结束的项目", 节点: "丢单", 负责人: 乙.name, 在推: false });
    expect(r.同事项目共).toBe(2);
    expect(JSON.stringify(行)).not.toContain("公海里的项目");
    // 只给这几格：没有金额、联系人、链接
    expect(Object.keys(在推行).sort()).toEqual(["id", "在推", "名", "时间", "节点", "负责人"].sort());
  });

  it("上级、销售管理、总管理、系统管理员、项目负责人本人：不是客户负责人，不给这份名单（现状不变）", async () => {
    for (const u of [上级, 销管, 总管, 管理员, 乙]) {
      const r = await 区(u, 客户).catch(() => null);
      expect(r?.同事项目行, u.name).toBeUndefined();
    }
  });

  it("客户在公海里：不给名单", async () => {
    await prisma.customerPool.create({ data: { customerId: 客户 } });
    const r = await 区(甲, 客户).catch(() => null);
    expect(r?.同事项目行).toBeUndefined();
  });

  it("受限客户详情（不数锁）也不给名单", async () => {
    const 列表 = await 以(甲, () => 客户页项目列表(甲 as never, 客户));
    const r = await 以(甲, () => 读项目区(甲 as never, 客户, 列表, null, { 不数锁: true, 客户负责人: true }));
    expect(r.同事项目行).toBeUndefined();
    expect(r.锁数).toBe(0);
  });

  it("时间：今年写 MM-DD，别的年写 YYYY-MM-DD（从输入时钟算）；删了的、仅记录用的不列；项目名空写 —", async () => {
    await prisma.project.update({ where: { id: 同事在推 }, data: { name: "  " } });
    await prisma.project.create({ data: { name: "已删的", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "需求确认", deletedAt: 基准 } });
    const 同年 = await 以(甲, () => 客户负责人看的同事项目(客户, [我的], 基准));
    expect(同年.行们.find((x) => x.id === 同事在推)).toMatchObject({ 名: "—", 时间: 时刻转北京墙钟(基准)!.slice(5, 10) });
    expect(同年.行们.map((x) => x.名)).not.toContain("已删的");
    const 隔年 = await 以(甲, () => 客户负责人看的同事项目(客户, [我的], new Date(基准.getTime() + 400 * 86_400_000)));
    expect(隔年.行们[0].时间).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("超过一屏只列前若干个，共数照实", async () => {
    for (let i = 0; i < 25; i++) await prisma.project.create({ data: { name: `多${i}`, customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "需求确认" } });
    const r = await 以(甲, () => 客户负责人看的同事项目(客户, [我的], 基准));
    expect(r.共).toBe(27);
    expect(r.行们).toHaveLength(20);
  });

  it("画出来：一行一个项目、纯文字，没有链接；有锁时不再画「同事项目 N」；多于名单写「等共 N 个」", async () => {
    const r = (await 区(甲, 客户))!;
    const html = renderToStaticMarkup(同事项目区({ 们: r.同事项目行, 共: 5 }) as ReactElement);
    expect(html).not.toMatch(/<a[ >]/);
    expect(html).not.toContain("href");
    expect(html.match(/project-zone-colleague-row/g)).toHaveLength(2);
    expect(html).toContain("别组在推的项目");
    expect(html).toContain(乙.name);
    expect(html).toContain("在推");
    expect(html).toContain("已结束");
    expect(html).toContain("等共 5 个");
    expect(renderToStaticMarkup((同事项目区({ 们: [], 共: 0 }) ?? null) as ReactElement)).toBe("");
  });
});

describe("E-1016 P-看-12 P-界面-62「历史变更」弹窗：同类计数一并改", () => {
  it("客户负责人：看到同事项目一行行（变更不显示）；别的角色仍只给个数", async () => {
    const 号 = Object.assign(<T extends string | null>(p: T): T => p, { 在公海: false });
    const 我 = await 以(甲, () => 历史项目们(甲 as never, 客户, 号, { 客户负责人: true }));
    expect(我.同事项目行?.map((x) => x.名).sort()).toEqual(["别组在推的项目", "别线结束的项目"].sort());
    expect(我.项目们.map((p) => p.id)).toContain(我的);
    expect(我.项目们.map((p) => p.id)).not.toContain(同事在推);
    const 上 = await 以(上级, () => 历史项目们(上级 as never, 客户, 号));
    expect(上.同事项目行).toBeUndefined();
    expect(上.看不到).toBeGreaterThanOrEqual(0);
  });

  it("读项目历史们（弹窗的取数动作）：客户负责人本人才带名单", async () => {
    const 我 = await 以(甲, () => 读项目历史们(客户));
    if (!我.ok) throw new Error("应取到");
    expect(我.同事项目行?.length).toBe(2);
    for (const u of [上级, 销管, 总管, 管理员, 乙]) {
      const r = await 以(u, () => 读项目历史们(客户));
      expect("同事项目行" in r ? r.同事项目行 : undefined, u.name).toBeUndefined();
    }
  });
});
