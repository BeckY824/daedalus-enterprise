/** T-0435 分错业务线（服务端）：能不能报、提交、确认、改线重分、补名额、没人接、退回、撤回、作废、停表、提醒。名字都是编造的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ me: { id: "", name: "", role: "" } }));
const 视图 = vi.hoisted(() => ({ 中: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.me, getCurrentUser: async () => 登录.me }));
vi.mock("@/lib/enterprise/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图写拦: async () => { if (视图.中) throw new m.视图只读错误(); }, 视图中跳过: async () => 视图.中 };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 新功能默认关 } from "@/lib/capability-data";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 不设配额key, 月份 } from "@/lib/enterprise/lead-assign";
import { 客户有未裁定异议, 项目有未裁定异议, 读全部待裁定行 } from "@/lib/enterprise/objection-guard";
import { 能报分错线, 提交分错线, 同意分错线, 退回分错线, 撤回分错线, 作废失效分错线, 钟上分错线提醒, 客户的分错线, 待确认的分错线 } from "@/lib/enterprise/line-fix";
import { 提交分错线Action } from "@/app/(app)/line-fixes/actions";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 分配线索, 自动分配线索 } from "@/app/(app)/leads/assign-actions";
import { 放回公海 } from "@/lib/project/db";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";

type 人 = { id: string; name: string; role: string };
let 管: 人, 市场: 人, 内甲: 人, 外甲: 人, 外乙: 人, 只读: 人;
const T0 = new Date(992_570_400_000); // 注入给函数的固定时钟
const 过 = (分: number) => new Date(T0.getTime() + 分 * 60_000);
const 理由 = "客户在国外工厂收货，应该归外贸来跟进";
let 序 = 0;

async function 造人(key: string, role: string, bizRole: string, line?: string): Promise<人> {
  const u = await raw.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, role };
}
const 以 = <T,>(u: 人, fn: () => Promise<T>) => { 登录.me = u; return 以谁的身份(u.id, fn); };
/** 内贸客户＋1 个线索，归 主；占名额 = 有一条算数的分配记录 */
async function 造客(主: 人, 占名额 = true) {
  序 += 1;
  const c = await raw.customer.create({ data: { name: `编造公司${序}`, phone: "", salesOwnerId: 主.id, bizLine: "内贸" } });
  const p = await raw.project.create({ data: { name: `编造项目${序}`, customerId: c.id, ownerId: 主.id, creatorId: 市场.id, bizLine: "内贸", phase: "线索", node: "线索验证" } });
  if (占名额) await raw.entLeadAssign.create({ data: { projectId: p.id, toUserId: 主.id, byUserId: 市场.id, month: 月份(), line: "内贸" } });
  return { c: c.id, p: p.id };
}
const 报 = async (c: string) => {
  const r = await 以(内甲, () => 提交分错线(内甲, c, 理由, T0));
  expect(r).toMatchObject({ ok: true });
  return (await raw.entLineFix.findFirstOrThrow({ where: { customerId: c }, orderBy: { createdAt: "desc" } })).id;
};
const 现 = async (x: { c: string; p: string }) => {
  const c = await raw.customer.findUniqueOrThrow({ where: { id: x.c } });
  const p = await raw.project.findUniqueOrThrow({ where: { id: x.p } });
  return { 客线: c.bizLine, 项线: p.bizLine, 客主: c.salesOwnerId, 项主: p.ownerId };
};
const 态 = async (id: string) => (await raw.entLineFix.findUniqueOrThrow({ where: { id } })).status;
const 待补 = (u: 人) => raw.entLeadMakeup.count({ where: { userId: u.id, usedAt: null, voidAt: null } });
const 通知 = (u: 人) => raw.entNotice.findMany({ where: { userId: u.id, kind: "分错业务线" } });
const 外贸没人 = () => setSetting(自动分配不参与key, { [管.id]: "禁止", [市场.id]: "禁止", [外甲.id]: "禁止", [外乙.id]: "禁止" }).then(() => invalidateSettingsCache());

beforeEach(async () => {
  await resetDb();
  视图.中 = false;
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("管", "ADMIN", "director");
  市场 = await 造人("市场", "SALES", "marketing_mgr");
  内甲 = await 造人("内甲", "SALES", "sales", "内贸");
  外甲 = await 造人("外甲", "SALES", "sales", "外贸");
  外乙 = await 造人("外乙", "SALES", "sales", "外贸");
  只读 = await 造人("只读", "ADMIN", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, { [管.id]: "禁止", [市场.id]: "禁止", [只读.id]: "禁止" });
  await 写能力开关(能力表.分错业务线, true);
  await 载入能力开关();
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("能不能报", () => {
  it("默认关；关着页面不摆、提交被拒", async () => {
    expect(新功能默认关).toContain(能力表.分错业务线);
    await 写能力开关(能力表.分错业务线, false); await 载入能力开关();
    const x = await 造客(内甲);
    expect(await 以(内甲, () => 能报分错线(内甲, x.c))).toEqual({ 能: false });
    expect(await 以(内甲, () => 提交分错线(内甲, x.c, 理由, T0))).toMatchObject({ ok: false });
  });
  it("负责人能报，写明去哪条线、会不会补；别人不摆", async () => {
    const x = await 造客(内甲), 自建 = await 造客(内甲, false);
    expect(await 以(内甲, () => 能报分错线(内甲, x.c))).toEqual({ 能: true, 现线: "内贸", 去线: "外贸", 会补: true });
    expect(await 以(内甲, () => 能报分错线(内甲, 自建.c))).toMatchObject({ 能: true, 会补: false });
    for (const u of [市场, 外甲, 只读]) expect(await 以(u, () => 能报分错线(u, x.c))).toEqual({ 能: false });
  });
  it("没填线、两个项目、已签约、走到后面的：给原因，不能报", async () => {
    const 甲 = await 造客(内甲), 乙 = await 造客(内甲), 丙 = await 造客(内甲), 丁 = await 造客(内甲);
    await raw.customer.update({ where: { id: 甲.c }, data: { bizLine: null } });
    await raw.project.create({ data: { name: "编造第二个", customerId: 乙.c, ownerId: 内甲.id, creatorId: 内甲.id } });
    await raw.project.update({ where: { id: 丙.p }, data: { phase: "合同" } });
    await raw.project.update({ where: { id: 丁.p }, data: { result: "丢单" } });
    for (const x of [甲, 乙, 丙, 丁]) {
      const r = await 以(内甲, () => 能报分错线(内甲, x.c));
      expect(r.能).toBe(false);
      expect(r.原因).toContain("请找系统管理员改");
    }
  });
  it("理由太短不收；切换视角时不能提交；重复报被拦", async () => {
    const x = await 造客(内甲);
    expect(await 以(内甲, () => 提交分错线(内甲, x.c, "错了", T0))).toMatchObject({ ok: false });
    视图.中 = true;
    expect(await 以(内甲, () => 提交分错线Action(x.c, 理由))).toMatchObject({ ok: false });
    视图.中 = false;
    await 报(x.c);
    expect(await 以(内甲, () => 提交分错线(内甲, x.c, 理由, T0))).toMatchObject({ ok: false, error: expect.stringContaining("已经报过") });
    expect(await raw.entLineFix.count()).toBe(1);
  });
});

describe("等确认的时候", () => {
  it("只提醒市场管理；换人、合并、超时三道闸都认；处理完放开", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    expect(await 通知(市场)).toHaveLength(1);
    expect(await 通知(管)).toHaveLength(0);
    expect(await 客户有未裁定异议(raw, [x.c])).toContain("分错业务线");
    expect(await 项目有未裁定异议(raw, [{ id: x.p, customerId: x.c, ownerId: 内甲.id }])).toContain("分错业务线");
    expect(await 读全部待裁定行(raw)).toMatchObject([{ kind: "客户", customerId: x.c, toOwnerId: 内甲.id }]);
    expect(await 以(内甲, () => 撤回分错线(内甲, id, 过(1)))).toMatchObject({ ok: true });
    expect(await 客户有未裁定异议(raw, [x.c])).toBeNull();
    expect(await 读全部待裁定行(raw)).toEqual([]);
    expect((await 通知(市场))[0].readAt).not.toBeNull();
  });
  it("谁看得到：市场管理和系统管理员能处理，只读管理员只能看，销售看不到清单", async () => {
    const x = await 造客(内甲);
    await 报(x.c);
    for (const u of [市场, 管]) expect(await 以(u, () => 待确认的分错线(u))).toMatchObject([{ customerId: x.c, 能处理: true }]);
    expect(await 以(只读, () => 待确认的分错线(只读))).toMatchObject([{ 能处理: false }]);
    expect(await 以(外甲, () => 待确认的分错线(外甲))).toBeNull();
    expect(await 以(内甲, () => 客户的分错线(内甲, x.c))).toMatchObject({ 状态: "待确认", 能撤回: true, 能处理: false });
  });
  it("满一天没人理：市场管理和系统管理员各提醒一次，再跑不重复", async () => {
    await 报((await 造客(内甲)).c);
    expect(await 钟上分错线提醒(过(60))).toBe(0);
    await 钟上分错线提醒(过(1441)); await 钟上分错线提醒(过(1500));
    expect(await 通知(市场)).toHaveLength(2);
    expect(await 通知(管)).toHaveLength(1);
    expect(await 通知(只读)).toHaveLength(0);
  });
});

describe("同意", () => {
  it("改线、按外贸重分、客户跟着走、原销售补 1 条；再点一次说处理过了", async () => {
    const x = await 造客(内甲);
    const 待办 = await raw.followUp.create({ data: { customerId: x.c, projectId: x.p, ownerId: 内甲.id, content: "编造的计划", dueAt: 过(600) } as never }).catch(() => null);
    const id = await 报(x.c);
    const r = await 以(市场, () => 同意分错线(市场, id, 过(5)));
    expect(r).toMatchObject({ ok: true });
    const 后 = await 现(x);
    expect([后.客线, 后.项线]).toEqual(["外贸", "外贸"]);
    expect([外甲.id, 外乙.id]).toContain(后.项主);
    expect(后.客主).toBe(后.项主);
    expect(await 待补(内甲)).toBe(1);
    expect(await 态(id)).toBe("已同意");
    const 分 = await raw.entLeadAssign.findFirstOrThrow({ where: { projectId: x.p }, orderBy: { createdAt: "desc" } });
    expect(分).toMatchObject({ fromUserId: 内甲.id, byUserId: 系统操作人.id, line: "外贸" });
    if (待办) expect((await raw.followUp.findUniqueOrThrow({ where: { id: 待办.id } })).ownerId).toBe(后.项主);
    expect(await 以(管, () => 同意分错线(管, id, 过(6)))).toMatchObject({ ok: false, error: expect.stringContaining("已经处理过") });
    expect(await raw.entLeadAssign.count({ where: { projectId: x.p } })).toBe(2);
    expect(await 待补(内甲)).toBe(1);
    expect((await 通知(内甲)).map((n) => n.link)).toEqual([null]);
  });
  it("自己新建、没占过名额的不补", async () => {
    const x = await 造客(内甲, false);
    const id = await 报(x.c);
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: true });
    expect(await 待补(内甲)).toBe(0);
  });
  it("按配额分、对方都没填配额或都分满：提示不叫人去手动分", async () => {
    await setSetting(不设配额key, false); invalidateSettingsCache();
    const x = await 造客(内甲);
    const id = await 报(x.c);
    const 没填 = await 以(市场, () => 同意分错线(市场, id, 过(5)));
    expect(没填).toMatchObject({ ok: false, error: expect.stringContaining("没填配额") });
    for (const u of [外甲, 外乙]) await raw.entLeadQuota.create({ data: { userId: u.id, quota: 0, setById: 管.id } });
    const 满 = await 以(市场, () => 同意分错线(市场, id, 过(9)));
    expect(满).toMatchObject({ ok: false, error: expect.stringContaining("都已满额，没有能接的人，找他们的上级调配额。申请还在") });
    expect(JSON.stringify([没填, 满])).not.toMatch(/手动|线索留在/);
    expect(await 态(id)).toBe("待确认");
  });
  it("外贸没有能接的人：线改回、申请还在、不补；有人了再点就成", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    const 前 = await raw.project.findUniqueOrThrow({ where: { id: x.p }, select: { bizLine: true, assignDir: true } });
    await 外贸没人();
    const 没分 = await 以(市场, () => 同意分错线(市场, id, 过(5)));
    expect(没分).toMatchObject({ ok: false, error: expect.stringContaining("申请还在") });
    expect(JSON.stringify(没分)).not.toMatch(/手动指派|新线索/);
    expect(await 现(x)).toEqual({ 客线: "内贸", 项线: "内贸", 客主: 内甲.id, 项主: 内甲.id });
    expect(await raw.project.findUniqueOrThrow({ where: { id: x.p }, select: { bizLine: true, assignDir: true } })).toEqual(前);
    expect([await 态(id), await 待补(内甲)]).toEqual(["待确认", 0]);
    await setSetting(自动分配不参与key, { [管.id]: "禁止", [市场.id]: "禁止" }); invalidateSettingsCache();
    expect(await 以(市场, () => 同意分错线(市场, id, 过(9)))).toMatchObject({ ok: true });
  });
  it("断在分完、没收尾：两分钟内不让接，之后接着做，不会分第二次", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.entLineFix.update({ where: { id }, data: { status: "处理中", note: JSON.stringify({ 原线: "内贸", 原向: null }), updatedAt: 过(5) } });
    await raw.customer.update({ where: { id: x.c }, data: { bizLine: "外贸" } });
    await raw.project.update({ where: { id: x.p }, data: { bizLine: "外贸", ownerId: 外甲.id } });
    await raw.entLeadAssign.create({ data: { projectId: x.p, toUserId: 外甲.id, fromUserId: 内甲.id, byUserId: 系统操作人.id, month: 月份(), line: "外贸" } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(6)))).toMatchObject({ ok: false, error: expect.stringContaining("正在处理") });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(8)))).toMatchObject({ ok: true });
    expect(await 现(x)).toEqual({ 客线: "外贸", 项线: "外贸", 客主: 外甲.id, 项主: 外甲.id });
    expect(await raw.entLeadAssign.count({ where: { projectId: x.p } })).toBe(2);
    expect(await 待补(内甲)).toBe(1);
  });
  it("两位同时点同意：只成一次", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    登录.me = 市场;
    const 们 = await Promise.all([市场, 管].map((u) => 以谁的身份(u.id, () => 同意分错线(u, id, 过(5)))));
    expect(们.filter((r) => r.ok)).toHaveLength(1);
    expect(await raw.entLeadAssign.count({ where: { projectId: x.p } })).toBe(2);
    expect(await 待补(内甲)).toBe(1);
  });
  it("没有权限的人、提交人自己点不了", async () => {
    const id = await 报((await 造客(内甲)).c);
    for (const u of [内甲, 外甲, 只读]) {
      expect(await 以(u, () => 同意分错线(u, id, 过(5)))).toMatchObject({ ok: false });
      expect(await 以(u, () => 退回分错线(u, id, 理由, 过(5)))).toMatchObject({ ok: false });
    }
    expect(await 态(id)).toBe("待确认");
  });
});

describe("审查补的几种", () => {
  it("商机阶段也能改派", async () => {
    const x = await 造客(内甲);
    await raw.project.update({ where: { id: x.p }, data: { phase: "商机", node: "需求确认" } });
    const id = await 报(x.c);
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: true });
    const 后 = await 现(x);
    expect([外甲.id, 外乙.id]).toContain(后.项主);
    expect(后).toMatchObject({ 客线: "外贸", 项线: "外贸", 客主: 后.项主 });
    expect((await raw.project.findUniqueOrThrow({ where: { id: x.p } })).phase).toBe("商机");
  });
  it.each(["待确认", "处理中"])("%s 时：退回公海（客户、项目）、手动分配、自动分配都拦，什么都没动；办完放开", async (状态) => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.entLineFix.update({ where: { id }, data: { status: 状态 } });
    await raw.customer.update({ where: { id: x.c }, data: { phone: "13900000001" } });
    await raw.contact.create({ data: { customerId: x.c, name: "编造联系人", phone: "13900000001" } });
    const 内乙 = await 造人("内乙", "SALES", "sales", "内贸"); 忘掉企业版范围();
    const 前 = await 现(x);
    const 等 = { ok: false, error: expect.stringContaining("等市场管理确认") };
    expect(await 以(管, () => 放进公海([x.c], "线索质量不达标"))).toMatchObject(等);
    expect(await 以(管, () => 放回公海(管, x.p, "线索质量不达标"))).toMatchObject(等);
    expect(await 以(市场, () => 分配线索({ projectId: x.p, toUserId: 内乙.id }))).toMatchObject(等);
    expect(await 以(市场, () => 自动分配线索(x.p, { 项目: true }))).toMatchObject(等);
    expect(await 现(x)).toEqual(前);
    expect(await raw.customerPool.count()).toBe(0);
    await raw.entLineFix.update({ where: { id }, data: { status: "已撤回" } });
    expect(await 客户有未裁定异议(raw, [x.c])).toBeNull();
  });
  it("断在改线之后、中间被人转走：不从新负责人手里分走，申请作废", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.entLineFix.update({ where: { id }, data: { status: "处理中", note: JSON.stringify({ 原线: "内贸", 原向: null }), updatedAt: 过(1) } });
    await raw.customer.update({ where: { id: x.c }, data: { bizLine: "外贸", salesOwnerId: 外乙.id } });
    await raw.project.update({ where: { id: x.p }, data: { bizLine: "外贸", ownerId: 外乙.id } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: false, error: expect.stringContaining("已作废") });
    expect(await 现(x)).toMatchObject({ 客主: 外乙.id, 项主: 外乙.id });
    expect(await raw.entLeadAssign.count({ where: { projectId: x.p } })).toBe(1);
  });
  it("断在改线之后、项目已经往后走：作废，线和分配方向改回报之前的，提交的人收到", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.entLineFix.update({ where: { id }, data: { status: "处理中", note: JSON.stringify({ 原线: "内贸", 原向: "内贸" }), updatedAt: 过(1) } });
    await raw.customer.update({ where: { id: x.c }, data: { bizLine: "外贸" } });
    await raw.project.update({ where: { id: x.p }, data: { bizLine: "外贸", assignDir: "外贸", phase: "报价" } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: false, error: expect.stringContaining("已作废") });
    expect(await raw.customer.findUniqueOrThrow({ where: { id: x.c } })).toMatchObject({ bizLine: "内贸", salesOwnerId: 内甲.id });
    expect(await raw.project.findUniqueOrThrow({ where: { id: x.p } })).toMatchObject({ bizLine: "内贸", assignDir: "内贸", ownerId: 内甲.id });
    expect((await raw.entLineFix.findUniqueOrThrow({ where: { id } })).status).toBe("已作废");
    expect(await raw.entNotice.count({ where: { userId: 内甲.id, title: { contains: "已作废" } } })).toBe(1);
  });
  it("断在改线之后、没人动过：再点接着分", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.entLineFix.update({ where: { id }, data: { status: "处理中", note: JSON.stringify({ 原线: "内贸", 原向: null }), updatedAt: 过(1) } });
    await raw.customer.update({ where: { id: x.c }, data: { bizLine: "外贸" } });
    await raw.project.update({ where: { id: x.p }, data: { bizLine: "外贸", assignDir: "外贸" } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: true });
    expect((await 现(x)).客主).not.toBe(内甲.id);
  });
  it("断在分出去之后、客户又被转手：不再动客户，名额照补一条，申请落定", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: true });
    await raw.entLeadMakeup.deleteMany();
    await raw.entLineFix.update({ where: { id }, data: { status: "处理中", note: JSON.stringify({ 原线: "内贸", 原向: null }), updatedAt: 过(6) } });
    await raw.customer.update({ where: { id: x.c }, data: { salesOwnerId: 管.id } });
    await raw.project.update({ where: { id: x.p }, data: { ownerId: 管.id } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(10)))).toMatchObject({ ok: true });
    expect(await 现(x)).toMatchObject({ 客主: 管.id, 项主: 管.id });
    expect(await raw.entLeadMakeup.count({ where: { userId: 内甲.id, usedAt: null } })).toBe(1);
  });
  it("在等移交确认、等删除审批的，不能报", async () => {
    const 甲 = await 造客(内甲), 乙 = await 造客(内甲);
    await raw.entHandover.create({ data: { kind: "转让", fromUserId: 内甲.id, toUserId: 外甲.id, byUserId: 内甲.id, status: "待确认", customerIds: JSON.stringify([甲.c]) } });
    await raw.entDeleteRequest.create({ data: { batchId: "b1", kind: "customer", targetId: 乙.c, targetName: "编造", customerId: 乙.c, byUserId: 内甲.id, reason: "编造", status: "待处理" } as never });
    expect((await 以(内甲, () => 能报分错线(内甲, 甲.c))).原因).toContain("正在移交");
    expect((await 以(内甲, () => 能报分错线(内甲, 乙.c))).原因).toContain("删除申请");
  });
});

describe("退回和作废", () => {
  it("退回要写理由；提交人看得到理由，什么都没改，还能再报", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    expect(await 以(市场, () => 退回分错线(市场, id, "", 过(5)))).toMatchObject({ ok: false });
    expect(await 以(市场, () => 退回分错线(市场, id, "客户收货地址就在国内，还是归内贸", 过(5)))).toMatchObject({ ok: true });
    expect(await 现(x)).toEqual({ 客线: "内贸", 项线: "内贸", 客主: 内甲.id, 项主: 内甲.id });
    expect(await 以(内甲, () => 客户的分错线(内甲, x.c))).toMatchObject({ 状态: "已退回", 退回理由: expect.stringContaining("归内贸") });
    expect(await 以(市场, () => 客户的分错线(市场, x.c))).toBeNull();
    expect(await 以(内甲, () => 能报分错线(内甲, x.c))).toMatchObject({ 能: true });
  });
  it("换了负责人、手改了线、删了：作废并告诉提交人；没变的不动", async () => {
    const 换 = await 造客(内甲), 改 = await 造客(内甲), 删 = await 造客(内甲), 留 = await 造客(内甲);
    const 号 = [await 报(换.c), await 报(改.c), await 报(删.c), await 报(留.c)];
    await raw.customer.update({ where: { id: 换.c }, data: { salesOwnerId: 外甲.id } });
    await raw.customer.update({ where: { id: 改.c }, data: { bizLine: "外贸" } });
    await raw.customer.update({ where: { id: 删.c }, data: { deletedAt: T0 } });
    expect(await 作废失效分错线(过(5))).toBe(3);
    expect(await Promise.all(号.map(态))).toEqual(["已作废", "已作废", "已作废", "待确认"]);
    expect(await 通知(内甲)).toHaveLength(3);
  });
  it("等确认时又建了项目、项目挪到了别的客户：作废，线一条不改；多出来的项目删了的不算", async () => {
    const 多 = await 造客(内甲), 挪 = await 造客(内甲), 删了 = await 造客(内甲), 别家 = await 造客(外甲);
    const 号 = [await 报(多.c), await 报(挪.c), await 报(删了.c)];
    const 又建 = (customerId: string, deletedAt: Date | null) => raw.project.create({ data: { name: "编造新项目", customerId, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "内贸", phase: "线索", node: "线索验证", deletedAt } });
    await 又建(多.c, null);
    await 又建(删了.c, T0);
    await raw.project.update({ where: { id: 挪.p }, data: { customerId: 别家.c } });
    expect(await 以(市场, () => 同意分错线(市场, 号[0], 过(5)))).toMatchObject({ ok: false, error: expect.stringContaining("客户名下的项目变了") });
    expect(await 作废失效分错线(过(5))).toBe(1);
    expect(await Promise.all(号.map(态))).toEqual(["已作废", "已作废", "待确认"]);
    expect(await 现(多)).toMatchObject({ 客线: "内贸", 项线: "内贸", 项主: 内甲.id });
    expect(await 现(挪)).toMatchObject({ 客线: "内贸", 项线: "内贸", 项主: 内甲.id });
  });
  it("同意那一刻才发现变了：作废，不分配", async () => {
    const x = await 造客(内甲);
    const id = await 报(x.c);
    await raw.customer.update({ where: { id: x.c }, data: { salesOwnerId: 外甲.id } });
    expect(await 以(市场, () => 同意分错线(市场, id, 过(5)))).toMatchObject({ ok: false, error: expect.stringContaining("已作废") });
    expect(await raw.entLeadAssign.count({ where: { projectId: x.p } })).toBe(1);
    expect(await 态(id)).toBe("已作废");
  });
});
