/** T-1086 收尾 3：原句一字不删、没人读的来源不归类。例句都是编造的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关, 读能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 注入开关读取 } from "@/lib/capability";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 冷项目三选一开关 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";
import { 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 有效类别们, 留痕号, 留痕原文 } from "@/lib/enterprise/reason-class-read";
import { 拆退回原因 } from "@/lib/enterprise/unified-pool";
import { 回收原因前缀 } from "@/lib/project/timeout";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { beijingDay } from "@/lib/business-clock";
import { 放进公海, 批准放回, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海, 终止项目进程, 改项目节点, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";
import { 标无效客户, 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 归原因, 记原因待归 } from "@/lib/enterprise/reason-class-run";
import { 来源登记, 公海标号, 接上的来源 } from "@/lib/enterprise/reason-class";
import { 规整手填原因, type 原因来源 } from "@/lib/enterprise/reason-text";
import { 单项目客户进公海理由, 客户整体进公海理由 } from "@/lib/enterprise/pool-rules";
import { 定类别 } from "@/lib/enterprise/reason-class-edit";
import { 权限组织 } from "@/lib/enterprise/org";
import { 线索流失细分 } from "@/lib/enterprise/lost-split";

const 句 = "客户今年预算没批下来，明年再联系看看";
const 短 = "不要了";
const 基 = 1_800_000_000_000; // 固定毫秒常量
const 天 = 86_400_000;

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 销售: 人, 市场: 人;
let 序 = 0;
async function 造人(email: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  // 总管理不设业务线 = 系统管理员（恢复无效客户要它）
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name: email, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
const 客户 = async (ownerId = 销售.id) => (await raw.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: ownerId, createdAt: new Date(基 - 60 * 天), contacts: { create: { name: "联系人甲", phone: `139${String(10000000 + 序)}`, isPrimary: true } } } })).id;
const 项目 = async (补: Record<string, unknown> = {}) => {
  const customerId = await 客户();
  return (await raw.project.create({ data: { name: `线索${序}`, customerId, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育", ...补 } })).id;
};
const 开 = async (v = true) => { await 写能力开关(能力表.原因填写, v); await 载入能力开关(); };
const 类别行 = () => raw.entReasonClass.findMany({ orderBy: [{ source: "asc" }, { sourceId: "asc" }] });
const 放回痕 = async (projectId: string) => (await raw.projectNodeLog.findFirstOrThrow({ where: { projectId, kind: "pool-release" } }));
const 结束痕 = async (projectId: string) => (await raw.projectNodeLog.findFirstOrThrow({ where: { projectId, toResult: { not: null } } }));
/** 这条类别行按读法回原文对得上指纹（有 = Map 里有这个键） */
const 对得上 = async (来源: "判无效" | "终止或丢单" | "项目退公海" | "客户退公海", sourceId: string, 原文: string | null) => (await 有效类别们(raw, 来源, [{ sourceId, 原文 }])).has(sourceId);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  总管 = await 造人("dir@x", "ADMIN", "director");
  上级 = await 造人("mgr@x", "MANAGER", "sales_mgr");
  销售 = await 造人("sa@x", "SALES", "sales", 上级.id);
  市场 = await 造人("mkt@x", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  当(销售);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });


/** 原处读回来的那句 */
const 读回 = async (来源: 原因来源, sid: string) => (await raw.$transaction((tx) => 来源登记[来源]!.读(tx, [sid]))).get(sid)?.原文;
/** 带切分字样、换行、全角半角冒号、分号的正文 */
const 难句 = [
  "回收原因：客户今年预算没批下来，明年再联系看看",
  "对方说无效原因：今年没有预算了，明年再说吧",
  "无效说明：客户今年预算没批下来，明年再联系",
  "客户今年预算没批下来\n回收原因: 明年再联系看看；无效原因：再说",
  "客户今年预算没批下来\n\n无效说明：明年三季度；再联系看看",
];
const 碎 = ["回收原因：", "回收原因:", "无效原因：", "无效说明：", "原下一步：", "名下唯一的项目进了线索公海，客户一起放进公海；", "\n", "：", ":", "；", ";", "预算", "客户", " ", "abc"];
function 随机句(种: number) {
  let s = 种;
  const 抽 = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
  const 段 = Array.from({ length: 1 + 抽(8) }, () => 碎[抽(碎.length)]);
  段.splice(抽(段.length + 1), 0, "今年预算没批下来明年再联系");
  return 段.join("").trim();
}

describe("T-1086 收尾 3：原句一字不删", () => {
  it("规整只去首尾空白：切分字样、换行都留着", () => {
    for (const 写 of 难句) expect(规整手填原因(`  ${写}\n`)).toBe(写);
    expect(规整手填原因("第一行\r\n第二行")).toBe("第一行\n第二行");
  });
  it("拆退回原因只认行首那一行系统字样，正文里的不当分隔", () => {
    const 说明 = [单项目客户进公海理由, 客户整体进公海理由, "名下唯一的项目进了项目公海，客户一起放进公海", "名下项目进了项目公海，客户可转让：客户连同名下别的项目一起放进公海"];
    for (const 写 of 难句) for (const 头 of ["", ...说明.map((x) => `${x}；`)]) expect(拆退回原因(`${头}${回收原因前缀}${写}`), 头 + 写).toBe(写);
    expect(拆退回原因("客户说回收原因：没有")).toBeNull();
    expect(拆退回原因("手动")).toBeNull();
  });
  it("项目退公海、客户退公海（含单项目客户跟着进）：读回来和写的一样", async () => {
    await 开();
    await setSetting(每日上限设置键, 0);
    for (const 写 of 难句) {
      const p = await 项目();
      expect(await 以(销售, () => 放回项目公海(p, 写)), 写).toMatchObject({ ok: true });
      const l = await 放回痕(p);
      expect(await 读回("项目退公海", 留痕号(p, l.id))).toBe(写);
      expect(await 对得上("项目退公海", 留痕号(p, l.id), 拆退回原因(l.reason)), 写).toBe(true);
      const customerId = (await raw.project.findUniqueOrThrow({ where: { id: p } })).customerId;
      if (await raw.customerPool.findUnique({ where: { customerId } })) expect(await 读回("客户退公海", customerId)).toBe(写);
      const c = await 客户();
      expect(await 以(销售, () => 放进公海([c], 写)), 写).toMatchObject({ ok: true });
      expect(await 读回("客户退公海", c)).toBe(写);
    }
  });
  it("终止（线索流失）、丢单、公海标无效：读回来和写的一样，类别行对得上", async () => {
    await 开();
    for (const 写 of 难句) {
      const p = await 项目({ node: "线索推进", nextStepText: "再打电话", nextStepAt: new Date(基 + 天) });
      expect(await 以(销售, () => 终止项目进程(p, { 备注: 写 })), 写).toMatchObject({ ok: true });
      const sid = 留痕号(p, (await 结束痕(p)).id);
      expect(await 读回("判无效", sid)).toBe(写);
      expect((await 类别行()).some((r) => r.sourceId === sid)).toBe(true);
      const q = await 项目({ phase: "商机", node: "明确需求" });
      expect(await 以(销售, () => 终止项目进程(q, { 备注: 写 })), 写).toMatchObject({ ok: true });
      expect((await 结束痕(q)).toResult).toBe("丢单");
      expect(await 读回("终止或丢单", 留痕号(q, (await 结束痕(q)).id))).toBe(写);
      const c = await 客户();
      await raw.customerPool.create({ data: { customerId: c, userId: 销售.id, reason: "手动" } });
      expect(await 以(总管, () => 标无效客户([c], 写))).toMatchObject({ ok: true });
      expect(await 读回("判无效", 公海标号(c))).toBe(写);
    }
  });
  it("随机正文：三种拼法写进去再拆出来一字不差", async () => {
    await 开();
    for (let 种 = 1; 种 <= 24; 种++) {
      const 写 = 随机句(种 * 7919);
      const 话 = `种子 ${种}：${JSON.stringify(写)}`;
      expect(规整手填原因(写), 话).toBe(写);
      expect(拆退回原因(`${客户整体进公海理由}；${回收原因前缀}${写}`), 话).toBe(写);
      const 丢 = 种 % 2 === 0;
      const p = await 项目(丢 ? { phase: "商机", node: "明确需求" } : { node: "线索推进", nextStepText: "再打电话" });
      expect(await 以(销售, () => 终止项目进程(p, { 备注: 写 })), 话).toMatchObject({ ok: true });
      expect(await 读回(丢 ? "终止或丢单" : "判无效", 留痕号(p, (await 结束痕(p)).id)), 话).toBe(写);
    }
  });
});

describe("T-1086 收尾 3：没人读类别的 8 种不归类", () => {
  it("不问 AI、不发确认通知；有人读的照归", async () => {
    await 开();
    const 不归: 原因来源[] = ["转让", "豁免", "凭证退回", "发票作废", "改发票金额", "撤销回款", "作废合同", "客户退公海"];
    const c = await 客户();
    await raw.$transaction(async (tx) => { for (const 来源 of 不归) await 记原因待归(tx, { 来源, sourceId: 来源 === "客户退公海" ? c : `${来源}-1`, 原文: 句, authorId: 销售.id }); });
    expect([...接上的来源()].sort()).toEqual(["删除", "判无效", "终止或丢单", "项目退公海"].sort());
    await raw.customerPool.create({ data: { customerId: c, userId: 销售.id, reason: `${回收原因前缀}${句}` } });
    let 问了 = 0;
    expect(await 归原因(null, { 判官: async () => { 问了++; return "重复线索"; } })).toMatchObject({ 问了: 0, 归了: 0 });
    expect(问了).toBe(0);
    expect((await 类别行()).every((r) => r.status === "待归纳")).toBe(true);
    expect(await raw.entNotice.count({ where: { kind: "重复线索确认" } })).toBe(0);
  });
});
