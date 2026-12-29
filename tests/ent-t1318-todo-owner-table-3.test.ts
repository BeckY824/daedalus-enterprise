/** 「要处理」归谁、什么时候收掉（T-1318）：三：重复咨询、邀请协同、放回审批、删除申请、销售两步。规则：列给谁，谁就办得完；办不了的不留；换人后新负责人若收到同一件要办得了。编造数据、固定时刻 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 重复待办随项目换人 } from "@/lib/enterprise/repeat-todo-owner";
import { 清理离开名下的待审批 } from "@/lib/enterprise/release-cap";
import { 作废失效申请 } from "@/lib/enterprise/delete-request";
import { 北京时刻 } from "./helpers/beijing-date";

const T0 = 北京时刻("2001-02-03 10:00").getTime();
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 市: 人, 财: 人, 运: 人, 号 = 0;
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, role };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 发 = (u: 人, dedupeKey: string, 分 = 2) => prisma.entNotice.create({ data: { userId: u.id, kind: "编造", title: "编造", dedupeKey, createdAt: 刻(分) } });
const 态 = async (u: 人, n: { id: string }) => { 忘掉企业版范围(); return (await 消息现况们(u, [n], 刻(60)))[n.id].态; };

type 单 = { c: string; p: string };
const 单子 = async (改: object = {}): Promise<单> => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造公司${n}`, phone: `1390000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", ...改 } });
  return { c: c.id, p: p.id };
};
const 改项目 = (x: 单, data: object) => prisma.project.update({ where: { id: x.p }, data });
const 附件 = (x: 单, 改: object) => prisma.attachment.create({ data: { projectId: x.p, name: "件.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id, tag: "", createdAt: 刻(3), ...改 } });

type 事名 = "本人办完" | "别人办完" | "对方撤回" | "转给别人" | "原人停用" | "退回公海" | "进回收站" | "回收站恢复";
/** 格：[原收件人, 换人后新负责人若收到同一件]；没写第二项 = 这一格换人不相干 */
type 格 = ["要办" | "已办" | "只看", ("要办" | "已办" | "只看")?];
type 件 = { 键: string; 收: 人; 新: 人; x: 单; 办?: (谁: 人) => Promise<unknown>; 撤?: () => Promise<unknown>; 换?: () => Promise<unknown>; 再?: () => Promise<string> };
type 行 = { 名: string; 造: () => Promise<件>; 格: Partial<Record<事名, 格>> };

const 表: 行[] = [
  {
    名: "重复咨询待选",
    造: async () => {
      const x = await 单子();
      const 建待办 = () => prisma.entRepeatTodo.create({ data: { customerId: x.c, projectId: x.p, ownerId: 甲.id, triggerUserId: 乙.id, dueAt: 刻(90) } });
      const t = await 建待办();
      const 写 = (status: string) => prisma.entRepeatTodo.update({ where: { id: t.id }, data: { status } });
      return { 键: `repeat-todo:${t.id}`, 收: 甲, 新: 乙, x, 办: () => 写("自己继续跟"), 换: async () => { await 改项目(x, { ownerId: 乙.id }); await prisma.$transaction((tx) => 重复待办随项目换人(tx, x.p, 乙.id)); }, 再: async () => { await 写("超时默认协同"); return `repeat-todo:${(await 建待办()).id}`; } };
    },
    // 「别人办完」无此动作（只有负责人能选）；对方撤回无此动作
    格: { 本人办完: ["已办"], 转给别人: ["已办", "要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "超时后安排回客户",
    造: async () => {
      const x = await 单子();
      const t = await prisma.entRepeatTodo.create({ data: { customerId: x.c, projectId: x.p, ownerId: 甲.id, triggerUserId: 乙.id, status: "超时默认协同", dueAt: 刻(1), decidedAt: 刻(1) } });
      return { 键: `repeat-todo-timeout:${t.id}:安排`, 收: 管, 新: 乙, x, 换: () => 改项目(x, { ownerId: 乙.id }) };
    },
    格: { 转给别人: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "邀请协同",
    造: async () => {
      const x = await 单子();
      const m = await prisma.projectMember.create({ data: { projectId: x.p, userId: 运.id, inviteStatus: "INVITED", createdAt: 刻(1) } });
      const 写 = (inviteStatus: string) => prisma.projectMember.update({ where: { id: m.id }, data: { inviteStatus } });
      return { 键: `invite:${x.p}:${运.id}:1`, 收: 运, 新: 乙, x, 办: () => 写("JOINED"), 撤: () => prisma.projectMember.delete({ where: { id: m.id } }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => { await 写("INVITED"); return `invite:${x.p}:${运.id}:5`; } };
    },
    // 换负责人不动邀请：被邀请人照样能回
    格: { 本人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "放回审批",
    造: async () => {
      const x = await 单子();
      const 挂 = () => prisma.entReleaseCap.create({ data: { userId: 甲.id, day: "编造日", kind: "project", targetId: x.p, status: "待审批", approverId: 管.id, createdAt: 刻(++号) } });
      const r = await 挂();
      const 批 = (decidedById: string) => prisma.entReleaseCap.update({ where: { id: r.id }, data: { status: "已批准", decidedById } });
      // 撤回：申请人没有撤回按钮，无此动作
      return { 键: `release-cap:${r.id}`, 收: 管, 新: 乙, x, 办: (谁) => 批(谁.id), 换: async () => { await 改项目(x, { ownerId: 乙.id }); await 清理离开名下的待审批(刻(20)); }, 再: async () => { await 批(管.id); return `release-cap:${(await 挂()).id}`; } };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 转给别人: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "删除申请",
    造: async () => {
      const x = await 单子();
      const 提 = (batchId: string) => prisma.entDeleteRequest.create({ data: { batchId, kind: "project", targetId: x.p, targetName: "编造项目", customerId: x.c, byUserId: 甲.id, reason: "编造", status: "待处理" } });
      const r = await 提("批一");
      const 写 = (status: string) => prisma.entDeleteRequest.update({ where: { id: r.id }, data: { status } });
      // 换负责人、别处删掉：每分钟的清理把申请作废
      return { 键: "delete-request:批一", 收: 管, 新: 乙, x, 办: () => 写("已同意"), 撤: () => 写("已撤回"), 换: async () => { await 改项目(x, { ownerId: 乙.id }); await 作废失效申请(刻(20)); }, 再: async () => { await 写("已拒绝"); await 提("批二"); return "delete-request:批二"; } };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["已办"] },
  },
];

const 做: Record<事名, (j: 件) => Promise<unknown>> = {
  本人办完: (j) => j.办!(j.收),
  别人办完: (j) => j.办!(管),
  对方撤回: (j) => j.撤!(),
  转给别人: (j) => j.换!(),
  原人停用: (j) => prisma.user.update({ where: { id: 甲.id }, data: { active: false } }),
  退回公海: (j) => 改项目(j.x, { pooledAt: 刻(10) }),
  进回收站: (j) => 改项目(j.x, { deletedAt: 刻(10) }),
  回收站恢复: async (j) => { await 改项目(j.x, { deletedAt: 刻(10) }); await prisma.$executeRawUnsafe(`UPDATE "Project" SET "deletedAt" = NULL WHERE "id" = ?`, j.x.p); },
};

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  市 = await 建("市", "SALES", "marketing_mgr", 管.id);
  财 = await 建("财", "SALES", "admin", 管.id);
  运 = await 建("运", "SALES", "sales", 管.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.market_review", true);
  for (const k of ["finance-mgmt", "finance-board", "invoice-by-amount", "finance-proof"] as const) await 写能力开关(k, true);
  await setSetting(指定人键, { 财务: [财.id], 生产: [], 发运: [运.id] });
  刷(); await 载入能力开关();
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe.each(表.map((r) => [r.名, r] as const))("%s", (_名, 行) => {
  it("没人动：收件人要办", async () => {
    const j = await 行.造();
    expect(await 态(j.收, await 发(j.收, j.键))).toBe("要办");
  });
  it.each(Object.entries(行.格) as [事名, 格][])("%s", async (事, [原, 新]) => {
    const j = await 行.造(), n = await 发(j.收, j.键);
    await 做[事](j);
    expect(await 态(j.收, n)).toBe(原);
    if (新) expect(await 态(j.新, await 发(j.新, j.键))).toBe(新);
  });
  it("同一件再来一次：旧的已办，新的要办", async () => {
    const j = await 行.造();
    if (!j.再) return;
    const 旧 = await 发(j.收, j.键), 键 = await j.再(), 新 = await 发(j.收, 键, 6);
    忘掉企业版范围();
    const 况 = await 消息现况们(j.收, [旧, 新], 刻(60));
    expect([况[旧.id].态, 况[新.id].态]).toEqual(["已办", "要办"]);
  });
});

it("删除申请：对象别处进了回收站，清理后收掉；作废了不回来", async () => {
  const x = await 单子();
  await prisma.entDeleteRequest.create({ data: { batchId: "批", kind: "project", targetId: x.p, targetName: "编造项目", customerId: x.c, byUserId: 甲.id, reason: "编造", status: "待处理" } });
  const n = await 发(管, "delete-request:批");
  await 改项目(x, { deletedAt: 刻(10) });
  await 作废失效申请(刻(20));
  expect(await 态(管, n)).toBe("已办");
});

it("销售终验、销售认领两条落到同一人：只有后一条要办", async () => {
  const x = await 单子({ phase: "线索", node: "线索验证" });
  await prisma.entLeadVerify.create({ data: { projectId: x.p, pending: "销售认领" } });
  const 旧 = await 发(甲, `verify:${x.p}:销售终验:1`, 2), 新 = await 发(甲, `verify:${x.p}:销售认领:2`, 6);
  忘掉企业版范围();
  const 况 = await 消息现况们(甲, [旧, 新], 刻(60));
  expect([况[旧.id].态, 况[新.id].态]).toEqual(["已办", "要办"]);
});
