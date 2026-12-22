/**
 * 豁免（T-0737 甲，lib/enterprise/lead-giveup.ts）：归付费、每人每月次数可设、没开自动分配时退回待分配。钉的是：
 *   - 次数按设置算，序号写进 month 列（第 2 次起「月#2」），旧行照认；用满以后整个 migrations 目录重跑不报错
 *   - 两人 / 两条同时用最后一次只成一次；同一条连点只占一次；转不出去退次数
 *   - 没授权（有授权文件但没买）：规则存着开也没有入口、动作被拒；没有授权文件的（现状）由规则开关定
 *   - 旧字（主动放弃（豁免））和新字的转让痕，回收起点判法一样
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 不设配额key, 月份 } from "@/lib/enterprise/lead-assign";
import { 注入授权读取, type 授权状态 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 是超时自动转痕, 算回收起点的留痕, 系统 } from "@/lib/project/timeout";
import * as 豁 from "@/lib/enterprise/lead-giveup";
import { 设豁免次数 } from "@/app/(app)/settings/exempt-actions";
import { 设规则 } from "@/app/(app)/settings/org-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 是工作日 } from "@/lib/enterprise/cn-workday";
import { 北京日 } from "./helpers/beijing-date";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
/** 基准日：前天往前第一个工作日、且日号在 11–20（用例里往前往后几分钟都在同一个月） */
let 基 = new Date(Date.now() - 2 * 86400e3);
while (!是工作日(北京日(基)) || +北京日(基).slice(8) < 11 || +北京日(基).slice(8) > 20) 基 = new Date(基.getTime() - 86400e3);
const 基日 = 北京日(基);
const 当月 = 基日.slice(0, 7);
const 下月 = 北京日(new Date(京(`${当月}-28 12:00`).getTime() + 5 * 86400e3)).slice(0, 7);
const 点 = (分: number) => new Date(京(`${基日} 10:00`).getTime() + 分 * 60_000);

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序 = 0;
async function 分来的(谁: 人, 分于: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 谁.id } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: 谁.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", createdAt: 分于 } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 谁.id, fromUserId: 市场.id, byUserId: 市场.id, line: "内贸", month: 月份(分于), way: "自动分配", createdAt: 分于, counted: true } });
  return p.id;
}
const 豁免 = (u: 人, id: string, 现在: Date) => 以(u, () => 豁.放弃线索(u as never, id, "外出", null, 现在));
const 设次数 = async (n: unknown) => { await setSetting("enterprise.lead_giveup.monthly", n); invalidateSettingsCache(); };
const 行们 = (u: 人) => prisma.entLeadGiveUp.findMany({ where: { userId: u.id }, orderBy: { month: "asc" } });
const 主 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 授权 = (启用功能: string[], 试验田 = false): 授权状态 => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: 点(0).toISOString(), 试验田 } });
let 还原们: (() => void)[] = [];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  市场 = await 造人("mkt", "SALES", "marketing_mgr");
  甲 = await 造人("jia", "SALES", "sales", "内贸");
  乙 = await 造人("yi", "SALES", "sales", "内贸");
  丙 = await 造人("bing", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  for (const k of [规则.按组织看客户.key, 规则.线索分配.key, 规则.主动放弃.key, 不设配额key]) await setSetting(k, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止", [市场.id]: "禁止" });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { for (const f of 还原们) f(); 还原们 = []; vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("每月次数", () => {
  it("次数 2：两次成、第三次拒并写 2 次；序号进 month 列；下月 1 日 0 点（北京）又能用", async () => {
    await 设次数(2);
    const ids = [await 分来的(甲, 点(0)), await 分来的(甲, 点(1)), await 分来的(甲, 点(2))];
    expect(await 豁免(甲, ids[0], 点(10))).toMatchObject({ ok: true });
    expect(await 豁免(甲, ids[1], 点(11))).toMatchObject({ ok: true });
    const r = await 豁免(甲, ids[2], 点(12));
    expect(r.ok ? "" : r.error).toContain("2 次");
    expect(await 主(ids[2])).toBe(甲.id);
    expect((await 行们(甲)).map((x) => x.month)).toEqual([当月, `${当月}#2`]);
    const 新 = await 分来的(甲, 京(`${下月}-01 00:00`));
    expect(await 豁免(甲, 新, 京(`${下月}-01 00:00`))).toMatchObject({ ok: true });
  });

  it("没设 = 1；旧行（month 不带 #）算用过一次；从 2 改回 1、已用 1 次的当月不能再用；坏值按 1", async () => {
    await prisma.entLeadGiveUp.create({ data: { userId: 甲.id, month: 当月, projectId: "old", reason: "外出", toUserId: 乙.id, createdAt: 点(-60) } });
    const id = await 分来的(甲, 点(0));
    expect(await 豁免(甲, id, 点(1))).toMatchObject({ ok: false });
    for (const 坏 of [0, 11, 1.5, "3", null]) {
      await 设次数(坏);
      expect(await 豁免(甲, id, 点(2)), String(坏)).toMatchObject({ ok: false });
    }
    await 设次数(2);
    expect(await 以(甲, () => 豁.放弃资格(甲 as never, id, 点(3)))).toMatchObject({ 可: true, 次: { 上限: 2, 已用: 1 } });
    expect(await 豁免(甲, id, 点(3))).toMatchObject({ ok: true });
  });

  it("设次数：只有总管理能改；1–10 的整数；基于旧值的后存的被拦；操作日志记前后值", async () => {
    expect(await 以(甲, () => 设豁免次数(2, 1))).toMatchObject({ ok: false });
    for (const 坏 of [0, 11, 1.5]) expect(await 以(总管, () => 设豁免次数(坏, 1)), String(坏)).toMatchObject({ ok: false });
    expect(await 以(总管, () => 设豁免次数(3, 1))).toEqual({ ok: true });
    const 后 = await 以(总管, () => 设豁免次数(2, 1));
    expect(后.ok ? "" : 后.error).toContain("刷新");
    expect(await 以(甲, () => 豁.本月豁免次(甲.id, 点(0)))).toMatchObject({ 上限: 3, 已用: 0 });
    const 志 = await prisma.auditLog.findMany({ where: { entityId: "enterprise.lead_giveup.monthly" } });
    expect(志).toHaveLength(1);
    expect(JSON.parse(志[0].detail!)).toMatchObject({ 前: 1, 后: 3 });
  });

  it("只剩最后一次、两条同时点：只成一条，另一条说用完了", async () => {
    await 设次数(2);
    await prisma.entLeadGiveUp.create({ data: { userId: 甲.id, month: 当月, projectId: "old", reason: "外出", toUserId: 乙.id, createdAt: 点(-60) } });
    const a = await 分来的(甲, 点(0)), b = await 分来的(甲, 点(1));
    const rs = await Promise.all([豁免(甲, a, 点(5)), 豁免(甲, b, 点(5))]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.map((r) => (r.ok ? "" : r.error)).join("")).toContain("用完");
    expect(await 行们(甲)).toHaveLength(2);
    expect([await 主(a), await 主(b)].filter((x) => x === 甲.id)).toHaveLength(1);
  });

  it("同一条同时点两次：只占一次；记接手人那步没写成的占位过 1 分钟不再挡", async () => {
    await 设次数(3);
    const a = await 分来的(甲, 点(0));
    const rs = await Promise.all([豁免(甲, a, 点(5)), 豁免(甲, a, 点(5))]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(await 行们(甲)).toHaveLength(1);
    const b = await 分来的(甲, 点(1));
    await prisma.entLeadGiveUp.create({ data: { userId: 甲.id, month: `${当月}#2`, projectId: b, reason: "外出", createdAt: 点(6) } });
    const r = await 豁免(甲, b, 点(6));
    expect(r.ok ? "" : r.error).toContain("正在转");
    expect(await 豁免(甲, b, 点(8))).toMatchObject({ ok: true });
  });

  it("转不出去：退次数，有人能接了再点还能用", async () => {
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [市场.id]: "禁止", [乙.id]: "禁止", [丙.id]: "禁止" });
    const a = await 分来的(甲, 点(0));
    expect(await 豁免(甲, a, 点(5))).toMatchObject({ ok: false });
    expect(await 行们(甲)).toHaveLength(0);
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [市场.id]: "禁止" });
    invalidateSettingsCache();
    expect(await 豁免(甲, a, 点(6))).toMatchObject({ ok: true });
  });

  it("用满 2 次的库：migrations 整个重跑一遍（同容器启动）不报错、行数不变；旧代码的查法仍认得出用过", async () => {
    await 设次数(2);
    for (const i of [0, 1]) expect(await 豁免(甲, await 分来的(甲, 点(i)), 点(10 + i))).toMatchObject({ ok: true });
    const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "exempt-mig-"));
    const 库 = path.join(目录, "copy.db");
    await prisma.$executeRawUnsafe(`VACUUM INTO '${库}'`);
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const db = new DatabaseSync(库);
    try {
      for (const 遍 of [1, 2]) for (const f of fs.readdirSync("migrations").filter((x) => x.endsWith(".sql")).sort()) {
        try { db.exec(fs.readFileSync(path.join("migrations", f), "utf8")); }
        catch (e) { if (!/duplicate column name|already exists/i.test(String((e as Error).message))) throw new Error(`第 ${遍} 遍 ${f}：${(e as Error).message}`); }
      }
      expect(db.prepare(`SELECT month FROM "EntLeadGiveUp" WHERE userId = ? ORDER BY month`).all(甲.id).map((x) => x.month)).toEqual([当月, `${当月}#2`]);
      expect(db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE name = 'EntLeadGiveUp_userId_month_key'`).get()).toMatchObject({ n: 1 });
    } finally { db.close(); }
    expect(await prisma.entLeadGiveUp.findFirst({ where: { userId: 甲.id, month: 当月 } })).not.toBeNull();
  }, 60_000);
});

describe("付费", () => {
  it("有授权没买：规则存着开也没有入口、动作被拒、首页没有、打不开；买了 / 试验田 / 没有授权文件：由规则开关定", async () => {
    const a = await 分来的(甲, 点(0));
    const 看 = () => 以(甲, () => 豁.放弃资格(甲 as never, a, 点(1)));
    expect(await 看()).toMatchObject({ 可: true }); // 没有授权文件（现状）
    const 还 = 注入授权读取(() => 授权(["lead", "auto-assign"]));
    还原们.push(还);
    expect(await 看()).toBeNull();
    expect(await 豁免(甲, a, 点(1))).toMatchObject({ ok: false });
    expect(await 以(甲, () => 豁.我能放弃的(甲 as never, 点(1)))).toEqual([]);
    expect(await 主(a)).toBe(甲.id);
    const 开 = await 以(总管, () => 设规则(true, "主动放弃"));
    expect(开.ok ? "" : 开.error).toContain("当前版本没有这项");
    expect(await 以(总管, () => 设规则(false, "主动放弃"))).toMatchObject({ ok: true });
    await setSetting(规则.主动放弃.key, true); invalidateSettingsCache();
    for (const 状 of [授权(["lead", "auto-assign", "lead-exempt"]), 授权([], true)]) {
      const 还2 = 注入授权读取(() => 状);
      expect(await 看()).toMatchObject({ 可: true });
      await setSetting(规则.主动放弃.key, false); invalidateSettingsCache();
      expect(await 看()).toBeNull();
      await setSetting(规则.主动放弃.key, true); invalidateSettingsCache();
      还2();
    }
  });
});

describe("没开自动分配", () => {
  it("退回待分配：负责人回建线索的人、扣 1 次、没有待补、能分配的人收到通知、不重置回收起点", async () => {
    await 写能力开关("auto-assign", false);
    const a = await 分来的(甲, 点(0));
    expect(await 以(甲, () => 豁.放弃资格(甲 as never, a, 点(1)))).toMatchObject({ 可: true, 次: { 退待分配: true } });
    expect(await 豁免(甲, a, 点(1))).toMatchObject({ ok: true, 退待分配: true });
    const p = await prisma.project.findUniqueOrThrow({ where: { id: a } });
    expect(p.ownerId).toBe(市场.id);
    expect(p.awaitAssignAt).not.toBeNull();
    expect(await 行们(甲)).toHaveLength(1);
    expect(await prisma.entLeadMakeup.count()).toBe(0);
    const 痕 = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: a, kind: "transfer" } });
    expect(是超时自动转痕(痕)).toBe(true);
    expect(痕.reason).toContain("退回待分配");
    expect(await prisma.entNotice.count({ where: { userId: 市场.id, kind: "待分配" } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: 甲.id, title: { contains: "已豁免" } } })).toBe(1);
  });

  it("建线索的人停用了：放本线市场管理；谁都没有就不成、不扣次数", async () => {
    await 写能力开关("auto-assign", false);
    const 市场二 = await 造人("mkt2", "SALES", "marketing_mgr", "内贸");
    await prisma.user.update({ where: { id: 市场.id }, data: { active: false } });
    忘掉企业版范围();
    const a = await 分来的(甲, 点(0));
    expect(await 豁免(甲, a, 点(1))).toMatchObject({ ok: true });
    expect(await 主(a)).toBe(市场二.id);
    await prisma.user.update({ where: { id: 市场二.id }, data: { active: false } });
    忘掉企业版范围();
    const b = await 分来的(乙, 点(2));
    expect(await 豁免(乙, b, 点(3))).toMatchObject({ ok: false });
    expect(await 主(b)).toBe(乙.id);
    expect(await 行们(乙)).toHaveLength(0);
  });

  it("自动分配没设过：照旧转给本线下一位、记待补", async () => {
    const a = await 分来的(甲, 点(0));
    expect(await 豁免(甲, a, 点(1))).toMatchObject({ ok: true });
    expect([乙.id, 丙.id]).toContain(await 主(a));
    expect(await prisma.entLeadMakeup.count({ where: { userId: 甲.id } })).toBe(1);
  });
});

describe("转让痕新旧两种字都认", () => {
  it("回收起点、停留天数：旧字、新字一样；详情页取留痕和不取留痕（SQL）一样", async () => {
    const 旧字 = "分配方式：自动分配；jia 主动放弃（豁免），原因：外出，转给 yi";
    const 新字 = "分配方式：自动分配；jia 按豁免转出，原因：外出，转给 yi";
    const 结: unknown[] = [];
    for (const reason of [旧字, 新字]) {
      const a = await 分来的(乙, 点(-3 * 1440));
      await prisma.projectNodeLog.create({ data: { projectId: a, kind: "transfer", userId: 系统.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, reason, at: 点(0), toPhase: "线索", toNode: "潜客培育" } });
      expect(是超时自动转痕({ kind: "transfer", userId: 系统.id, reason })).toBe(true);
      expect(await prisma.projectNodeLog.count({ where: { projectId: a, ...算回收起点的留痕 } })).toBe(0);
      for (const 不取留痕 of [true, false]) {
        const r = await 以(乙, () => 读项目详情(乙 as never, a, { 不取留痕 })) as unknown as { p?: { 节点停留天数?: number } };
        const 天 = JSON.stringify(r).match(/"节点停留天数":(\d+)/)?.[1];
        expect(天).toBeDefined();
        结.push(天);
      }
    }
    expect(new Set(结).size).toBe(1);
  });
});

describe("对外文字", () => {
  it("界面、通知、开关文案里没有「放弃（豁免）」「主动放弃」（旧留痕那句、规则内部名、通知种类值除外）", () => {
    const 中: string[] = [];
    const 走 = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "generated") 走(p); continue; }
        if (!/\.tsx?$/.test(e.name)) continue;
        const 正文 = fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, "")).replace(/(^|\s)\/\/.*$/gm, "");
        正文.split("\n").forEach((l, i) => {
          // 内部名：规则键 主动放弃、通知种类值、日志前缀
          const 净 = l.replace(/console\.\w+\(.*$/, "").replace(/规则开着\("主动放弃"\)|放弃通知种类 = "主动放弃"|名 === "主动放弃"|主动放弃: |lead_giveup: "主动放弃"|旧豁免转理由 = "主动放弃（豁免）"|主动放弃开着/g, "");
          if (/放弃（豁免）|主动放弃/.test(净)) 中.push(`${p}:${i + 1}`);
        });
      }
    };
    走("src");
    expect(中).toEqual([]);
  });
});
