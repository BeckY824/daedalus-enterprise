/**
 * 沟通和待办不变量（T-1402）：固定种子随机做动作，每步后核账。红了按打出来的种子和步骤复现。测试数据都是编的。
 * 每个动作都走产品入口；产品拒绝的动作算正常，跳过继续。组数：FOLLOW_FUZZ_GROUPS（默认 30，每组 12 步）。
 * 时钟只冻结 Date：起点取开跑那一刻（库里 createdAt 是库自己写的当下，本人 10 / 30 分钟内的动作要对得上），每步往后拨固定的秒数。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { saveFollowUp, savePlan, completePlan, deletePlan } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通Action, 改项目沟通, 删项目沟通 } from "@/app/(app)/projects/actions";

const 组数 = Number(process.env.FOLLOW_FUZZ_GROUPS) || 30;
const 步数 = 12;
const 天 = 86_400_000;
const 起 = Date.now();
let 现在 = 起;

/** mulberry32 */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const 规矩们 = ["只记一次", "字不丢", "约好的日子不悄悄没了", "撤销干净", "计划只有一个状态", "挂对客户"] as const;
type 规矩 = (typeof 规矩们)[number];
const 破了: Record<string, string[]> = {};
const 次: Record<string, number> = {};
const 记数 = (k: string) => { 次[k] = (次[k] ?? 0) + 1; };

type 回 = { ok: boolean; error?: string; id?: string; followUpId?: string; 已认回?: boolean; 提示?: unknown };
type 上回 = { 名: string; 做: () => Promise<回>; id: string };
type 场 = {
  客户: string[]; 项目: string[];
  /** 存成功过的正文：沟通 id → 填的字 */
  字: Map<string, string>;
  交过: 上回[];
  我: typeof mocks.user; 管: typeof mocks.user;
  /** 删掉的沟通 id */
  删了: string[];
};
type 步果 = { 名: string; r: 回; /** 这一步按用户的意思收掉的计划 */ 收掉: string[] };

const 词 = ["报价", "交期", "样品", "付款方式", "验收安排", "现场尺寸", "合同条款", "运输路线"];
const 挑 = <T,>(rnd: () => number, a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const 正文 = (rnd: () => number, 标: string) => `和对方采购电话确认了${挑(rnd, 词)}，约定下周反馈${挑(rnd, 词)}\n记录编号${标}`;
const 时 = (偏 = 0) => new Date(现在 + 偏).toISOString();

async function 记下(场: 场, 名: string, 做: () => Promise<回>, 字: string): Promise<步果> {
  const r = await 做();
  if (r.ok) {
    const id = (r.id ?? r.followUpId)!;
    场.字.set(id, 字);
    场.交过.push({ 名, 做, id });
  }
  return { 名, r, 收掉: [] };
}

const 动作: Record<string, (场: 场, rnd: () => number, 标: string) => Promise<步果 | null>> = {
  async 客户页记沟通(场, rnd, 标) {
    const i = Math.floor(rnd() * 2), 字 = 正文(rnd, 标);
    const 带计划 = rnd() < 0.3;
    const 要完成 = rnd() < 0.3 ? await prisma.followPlan.findFirst({ where: { customerId: 场.客户[i], done: false }, orderBy: { id: "asc" } }) : null;
    const input = {
      提交号: `follow-${标}`, customerId: 场.客户[i], projectId: 场.项目[rnd() < 0.15 ? 1 - i : i], type: "PHONE", content: 字, status: "已完成", occurredAt: 时(),
      附带: { tasks: [], ...(带计划 ? { plan: { subject: `回访${标}`, plannedAt: 时(3 * 天), method: "电话沟通" } } : {}), ...(要完成 ? { 完成计划: 要完成.id } : {}) },
    };
    const 果 = await 记下(场, "客户页记沟通", () => saveFollowUp(input) as Promise<回>, 字);
    if (果.r.ok && 要完成) 果.收掉 = [要完成.id];
    return 果;
  },
  async 项目页记沟通(场, rnd, 标) {
    const 项目 = 挑(rnd, 场.项目), 字 = 正文(rnd, 标);
    const input = { 提交号: `project-${标}`, type: "PHONE", content: 字, occurredAt: 时(), 下一步: `发${挑(rnd, 词)}资料`, 下一步时间: 时(5 * 天), 阶段: "商机" };
    return 记下(场, "项目页记沟通", () => 记项目沟通Action(项目, input) as Promise<回>, 字);
  },
  async 同号再交(场, rnd) {
    if (!场.交过.length) return null;
    const 旧 = 挑(rnd, 场.交过);
    const 前 = await prisma.followUp.count();
    const 两 = rnd() < 0.3 ? await Promise.all([旧.做(), 旧.做()]) : [await 旧.做()];
    const 后 = await prisma.followUp.count();
    if (后 !== 前) 破了.只记一次!.push(`${旧.名} 同号再交 ${两.length} 次，沟通从 ${前} 条变成 ${后} 条`);
    for (const r of 两) if (r.ok && (r.id ?? r.followUpId) !== 旧.id) 破了.只记一次!.push(`${旧.名} 同号再交认回了另一条`);
    记数("核.只记一次");
    return { 名: "同号再交", r: 两[0], 收掉: [] };
  },
  async 改沟通(场, rnd, 标) {
    const ids = [...场.字.keys()];
    if (!ids.length) return null;
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: 挑(rnd, ids) } });
    const 挂 = await prisma.followUpProject.findUniqueOrThrow({ where: { followUpId: f.id } });
    const 字 = 正文(rnd, 标);
    const r = await 改项目沟通(挂.projectId, f.id, { type: f.type, method: f.method, content: 字, occurredAt: f.occurredAt.toISOString(), 版本: f.updatedAt.toISOString() }) as 回;
    if (r.ok) 场.字.set(f.id, 字);
    return { 名: "改沟通", r, 收掉: [] };
  },
  async 建计划(场, rnd, 标) {
    const i = Math.floor(rnd() * 2);
    const r = await savePlan({ 提交号: `plan-${标}`, customerId: 场.客户[i], subject: `回访${标}`, plannedAt: 时((1 + Math.floor(rnd() * 20)) * 天), method: "电话沟通" }) as 回;
    return { 名: "建计划", r, 收掉: [] };
  },
  async 改期(场, rnd) {
    const p = 挑(rnd, await prisma.followPlan.findMany({ where: { done: false }, orderBy: { id: "asc" } }));
    if (!p) return null;
    const 新 = 时((1 + Math.floor(rnd() * 20)) * 天);
    const r = await savePlan({ id: p.id, customerId: p.customerId, subject: p.subject, plannedAt: 新, plannedHasTime: true, method: p.method, 版本: p.updatedAt.toISOString() }) as 回;
    if (r.ok) {
      const 后 = await prisma.followPlan.findUniqueOrThrow({ where: { id: p.id } });
      if (Math.abs(后.plannedAt.getTime() - new Date(新).getTime()) >= 60_000 || 后.done) 破了.计划只有一个状态!.push(`改期存成功，日子没改过来：要 ${新}，读 ${后.plannedAt.toISOString()}`);
    }
    return { 名: "改期", r, 收掉: [] };
  },
  async 完成计划(场, rnd) {
    const p = 挑(rnd, await prisma.followPlan.findMany({ where: { done: false }, orderBy: { id: "asc" } }));
    if (!p) return null;
    const r = await completePlan(p.id) as 回;
    if (r.ok && !(await prisma.followPlan.findUnique({ where: { id: p.id } }))?.done) 破了.计划只有一个状态!.push("点完成说成功，计划还是没完成");
    return { 名: "完成计划", r, 收掉: [p.id] };
  },
  async 删计划(场, rnd) {
    const p = 挑(rnd, await prisma.followPlan.findMany({ where: { done: false }, orderBy: { id: "asc" } }));
    if (!p) return null;
    const r = await deletePlan(p.id) as 回;
    if (r.ok && await prisma.followPlan.findUnique({ where: { id: p.id } })) 破了.计划只有一个状态!.push("删计划说成功，计划还在");
    return { 名: "删计划", r, 收掉: [p.id] };
  },
  async 删沟通(场, rnd) {
    const ids = [...场.字.keys()];
    if (!ids.length) return null;
    const id = 挑(rnd, ids);
    const 挂 = await prisma.followUpProject.findUniqueOrThrow({ where: { followUpId: id } });
    mocks.user = 场.管;
    try {
      const r = await 以谁的身份(场.管.id, async () => await 删项目沟通(挂.projectId, id) as 回);
      if (r.ok) { 场.字.delete(id); 场.交过 = 场.交过.filter((x) => x.id !== id); 场.删了.push(id); }
      return { 名: "删沟通", r, 收掉: [] };
    } finally { mocks.user = 场.我; }
  },
};

const 没到期的 = () => prisma.followPlan.findMany({ where: { done: false, plannedAt: { gt: new Date(现在) } }, select: { id: true, subject: true } });

async function 核账(场: 场, 果: 步果, 前计划: { id: string; subject: string }[], 处: string) {
  const 条 = await prisma.followUp.findMany({ where: { deletedAt: null }, select: { id: true, content: true } });
  const 库 = new Map(条.map((f) => [f.id, f.content]));
  for (const [id, 字] of 场.字) {
    if (库.get(id) !== 字) 破了.字不丢!.push(`${处} 存成功的正文对不上：填 ${JSON.stringify(字)}，读 ${JSON.stringify(库.get(id) ?? null)}`);
    记数("核.字不丢");
  }
  for (const id of 场.删了) {
    记数("核.撤销干净");
    if (库.has(id)) 破了.撤销干净!.push(`${处} 删掉的沟通还在`);
    if (await prisma.followUpProject.count({ where: { followUpId: id, followUp: { deletedAt: null } } })) 破了.撤销干净!.push(`${处} 沟通删了，项目上还挂着`);
  }
  for (const h of await prisma.followUpProject.findMany({ select: { followUp: { select: { customerId: true } }, project: { select: { customerId: true } } } })) {
    记数("核.挂对客户");
    if (h.followUp.customerId !== h.project.customerId) 破了.挂对客户!.push(`${处} 沟通的客户和它挂的项目的客户不是同一位`);
  }
  for (const p of await prisma.followPlan.findMany({ select: { subject: true, done: true, doneAt: true } })) {
    记数("核.计划只有一个状态");
    if (p.done !== !!p.doneAt) 破了.计划只有一个状态!.push(`${处} 计划「${p.subject}」完成=${p.done}，完成时间=${p.doneAt?.toISOString() ?? "空"}`);
  }
  if (前计划.length) {
    const 现 = new Map((await prisma.followPlan.findMany({ select: { id: true, done: true } })).map((p) => [p.id, p.done]));
    for (const p of 前计划) {
      记数("核.约好的日子不悄悄没了");
      if (现.get(p.id) === false || 果.收掉.includes(p.id) || (果.r.ok && typeof 果.r.提示 === "string" && 果.r.提示)) continue;
      破了.约好的日子不悄悄没了!.push(`${处} 计划「${p.subject}」${现.has(p.id) ? "被勾成完成" : "没了"}，返回里没有提示：${JSON.stringify(果.r)}`);
    }
  }
}

let 场: 场;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const k of 规矩们) 破了[k] = [];
  for (let g = 0; g < 组数; g++) {
    const 种子 = 1000 + g, rnd = 随机(种子);
    现在 = 起; vi.setSystemTime(现在);
    await resetDb(); invalidateSettingsCache();
    const 我 = await prisma.user.create({ data: { email: "s1", name: "测试销售", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 我.id, bizRole: "sales" } });
    mocks.user = { id: 我.id, name: 我.name, email: 我.email, role: "SALES", title: "", avatar: null };
    const 管 = await prisma.user.create({ data: { email: "a1", name: "测试管理", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
    场 = { 客户: [], 项目: [], 字: new Map(), 交过: [], 删了: [], 我: mocks.user, 管: { id: 管.id, name: 管.name, email: 管.email, role: "ADMIN", title: "", avatar: null } };
    for (const [i, 名] of ["编造客户一", "编造客户二"].entries()) {
      const c = await prisma.customer.create({ data: { name: 名, phone: `1390000000${i + 1}`, salesOwnerId: 我.id, contacts: { create: { name: `联系人${i + 1}` } } } });
      场.客户.push(c.id);
      场.项目.push((await prisma.project.create({ data: { name: `项目${i + 1}`, customerId: c.id, ownerId: 我.id, creatorId: 我.id, phase: "商机", node: "痛点挖掘" } })).id);
    }
    const 步骤: string[] = [];
    for (let s = 0; s < 步数; s++) {
      现在 += 5_000; vi.setSystemTime(现在);
      // 头几步先记和建，后面的动作才有东西可动
      const 名 = 挑(rnd, s < 2 ? ["客户页记沟通", "项目页记沟通", "建计划"] : Object.keys(动作));
      const 前计划 = await 没到期的();
      const 果 = await 以谁的身份(我.id, () => 动作[名](场, rnd, `${种子}-${s}`));
      if (!果) continue;
      步骤.push(`${果.名}${果.r.ok ? "" : `（拒：${果.r.error}）`}`);
      记数(果.r.ok ? `成.${果.名}` : `拒.${果.名}`); if (!果.r.ok && 果.名 === "删沟通") 记数(`拒话.${果.r.error}`);
      await 核账(场, 果, 前计划, `种子 ${种子} 步 ${步骤.join(" → ")}：`);
    }
  }
  console.log("动作和核对次数", JSON.stringify(次));
}, 150_000);
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

describe("沟通和待办：随机动作后规矩都成立", () => {
  it("随机组里每种动作都真的做成过，没有空跑", () => {
    for (const k of Object.keys(动作)) expect(次[`成.${k}`] ?? 0, `${k} ${JSON.stringify(次)}`).toBeGreaterThan(0);
  });
  it.each(规矩们)("%s", (k: 规矩) => {
    expect(次[`核.${k}`] ?? 0).toBeGreaterThan(0);
    expect(破了[k].slice(0, 3)).toEqual([]);
  });
  it("自检：故意写坏库，核对报得出来", async () => {
    const 存着 = { ...破了 };
    for (const k of 规矩们) 破了[k] = [];
    const f = await prisma.followUp.create({ data: { customerId: 场.客户[0], ownerId: 场.我.id, type: "PHONE", title: "自检", content: "自检", occurredAt: new Date(现在), projectNode: { create: { projectId: 场.项目[1], node: "痛点挖掘" } } } });
    await prisma.followPlan.create({ data: { subject: "自检", plannedAt: new Date(现在 + 天), done: true, customerId: 场.客户[0], ownerId: 场.我.id } });
    场.字.set(f.id, "别的字"); 场.删了.push(f.id);
    await 核账(场, { 名: "自检", r: { ok: true }, 收掉: [] }, [{ id: "没有这条", subject: "自检" }], "自检");
    expect(规矩们.filter((k) => 破了[k].length)).toEqual(["字不丢", "约好的日子不悄悄没了", "撤销干净", "计划只有一个状态", "挂对客户"]);
    Object.assign(破了, 存着);
  });
});
