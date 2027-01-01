/**
 * T-1777 第二笔甲：销售转自己负责的项目先过直属上级审核（E-1747）。审核通过后接手人确认才换负责人。
 * 数据全是编的；作废那条注入时钟，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 批量转让项目 } from "@/app/(app)/projects/bulk-transfer-actions";
import { 发起项目移交 } from "@/app/(app)/projects/project-handover-actions";
import { 审核通过交接, 审核驳回交接 } from "@/app/(app)/customers/handover-review-actions";
import { 审核相关 } from "@/app/(app)/customers/handover-review-read";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import { 放回公海 } from "@/lib/flows/release-to-pool"; import { 删项目 } from "@/lib/flows/delete-project-flow";
import { 交接中的客户, 移交中的项目 } from "@/lib/biz-core/handover-db";
import { 移交落点 } from "@/lib/biz-core/handover-object";
import { 停用作废转让, 旧转让作废通知 } from "@/lib/enterprise/offboard-void";
import { 项目换客户预览 } from "@/lib/enterprise/project-move-customer";
import { 待确认的交接, 撤回交接, 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 挂起移交作废, 移交作废天数 } from "@/lib/enterprise/handover-expire";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["dir", "director", "内贸", "sys"],
  ["mgr", "sales_mgr", null, "sys"],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"],
];
const 项目们: [string, string][] = [["p1", "n1"], ["p2", "n1"], ["pd", "dir"], ["ps", "sys"]];

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: id === "sys" ? "ADMIN" as const : "SALES" as const })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, 谁] of 项目们) {
    await prisma.customer.create({ data: { id: `c-${id}`, name: `客-${id}`, phone: "", salesOwnerId: 谁, bizLine: "内贸" } });
    await prisma.project.create({ data: { id, name: `项-${id}`, customerId: `c-${id}`, ownerId: 谁, creatorId: 谁, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
  }
}, 60_000);

const 当 = <T>(我: string, f: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: 我 === "sys" ? "ADMIN" : "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, f);
};
const 归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 单们 = () => prisma.entHandover.findMany({ orderBy: { id: "asc" } });
const 只一张 = async () => { const 们 = await 单们(); expect(们).toHaveLength(1); return 们[0]; };
const 线确认 = (id: string, 到: 线) => [{ 种: "项目" as const, id, 原负责人: "n1", 原线: "内贸" as const, 新线: 到 }];
const 发起 = (谁 = "n1", ids = ["p1"], to = "n2", 确认?: ReturnType<typeof 线确认>, 理由?: string) =>
  当(谁, 发起项目移交.bind(null, ids, to, Object.fromEntries(ids.map((i) => [i, 谁])), 确认, 理由));

it("销售转自己的一个项目：进待审核，负责人不变，直属上级收到通知", async () => {
  expect(await 发起("n1", ["p1"], "n2", undefined, "手上忙不过来")).toMatchObject({ ok: true, 移交: "待审核", 项目: 1 });
  expect(await 归("p1")).toBe("n1");
  const h = await 只一张();
  expect(h).toMatchObject({ kind: "转让", status: "待审核", fromUserId: "n1", byUserId: "n1", toUserId: "n2", reviewerId: "mgr", customerIds: "[]", reason: "手上忙不过来" });
  expect(JSON.parse(h.projectIds)).toEqual(["p1"]);
  const 通知 = await prisma.entNotice.findMany({ where: { dedupeKey: `handover:${h.id}:审核` } });
  expect(通知.map((n) => n.userId)).toEqual(["mgr"]);
  expect(通知[0].title).toContain("1 个项目");
  expect(通知[0].title + 通知[0].body).not.toContain("客户");
});

it("编辑项目里本人换负责人：不当场生效，改走审核", async () => {
  expect(await 当("n1", () => 编辑项目("p1", { ownerId: "n2", 看到的: { ownerId: "n1" } }))).toMatchObject({ ok: true, 移交: "待审核" });
  expect(await 归("p1")).toBe("n1");
  expect((await 只一张()).status).toBe("待审核");
});

it("本人换负责人时同时改别的字段：整笔不做", async () => {
  expect(await 当("n1", () => 编辑项目("p1", { ownerId: "n2", name: "改名" }))).toMatchObject({ ok: false });
  expect(await 归("p1")).toBe("n1");
  expect((await prisma.project.findUniqueOrThrow({ where: { id: "p1" } })).name).toBe("项-p1");
  expect(await 单们()).toHaveLength(0);
});

it("客户端在改动里夹带「已审」也绕不过去", async () => {
  await 当("n1", () => 编辑项目("p1", { ownerId: "n2", 已审: true, 移交: "已审" } as never));
  expect(await 归("p1")).toBe("n1");
});

it("勾选多个：合成一张待审核，负责人都不变", async () => {
  expect(await 当("n1", () => 批量转让项目(["p1", "p2"], "n2", { p1: "n1", p2: "n1" }))).toMatchObject({ ok: true, 转了: 0, 待审: 2, 没成: [] });
  expect([await 归("p1"), await 归("p2")]).toEqual(["n1", "n1"]);
  expect(JSON.parse((await 只一张()).projectIds).sort()).toEqual(["p1", "p2"]);
});

it("勾选多个，混着一个自己在移交的：只留下它并说清，别的照挂（T-1777 审查）", async () => {
  await 发起("n1", ["p1"]);
  expect(await 当("n1", () => 批量转让项目(["p1", "p2"], "n2", { p1: "n1", p2: "n1" }))).toMatchObject({ ok: true, 转了: 0, 待审: 1, 没成: [{ 原因: "这个项目已经在移交中", 个数: 1 }] });
  expect((await 单们()).map((h) => h.projectIds).sort()).toEqual([JSON.stringify(["p1"]), JSON.stringify(["p2"])]);
  expect([await 归("p1"), await 归("p2")]).toEqual(["n1", "n1"]);
});

it("跨线：本人没选业务线的拒；选了进待审核，记下选的线", async () => {
  expect(await 发起("n1", ["p1"], "w1")).toMatchObject({ ok: false });
  expect(await 单们()).toHaveLength(0);
  expect(await 发起("n1", ["p1"], "w1", 线确认("p1", "外贸"))).toMatchObject({ ok: true, 移交: "待审核" });
  const h = await 只一张();
  expect(h.lineConfirm).toContain("外贸");
  expect(await 归("p1")).toBe("n1");
});

it.each(["mgr", "dir", "sys"])("%s 转别人的项目：不另审，当场生效", async (谁) => {
  expect(await 当(谁, () => 编辑项目("p1", { ownerId: "n2", 看到的: { ownerId: "n1" } }))).toMatchObject({ ok: true });
  expect(await 归("p1")).toBe("n2");
  expect(await 单们()).toHaveLength(0);
});

it("条线总管理转自己的：不另审，等接手人确认", async () => {
  expect(await 发起("dir", ["pd"], "n2")).toMatchObject({ ok: true, 移交: "待确认" });
  expect(await 归("pd")).toBe("dir");
  expect((await 只一张()).status).toBe("待确认");
});

it("系统管理员转自己的：照旧当场", async () => {
  expect(await 当("sys", () => 编辑项目("ps", { ownerId: "n2" }))).toMatchObject({ ok: true });
  expect(await 归("ps")).toBe("n2");
  expect(await 单们()).toHaveLength(0);
});

it("不是自己的项目不能发起移交", async () => {
  expect(await 当("n2", () => 发起项目移交(["p1"], "n2", { p1: "n1" }))).toMatchObject({ ok: false });
  expect(await 单们()).toHaveLength(0);
});

it("同一个项目已在移交中：不能再发起一张", async () => {
  await 发起();
  expect(await 发起()).toMatchObject({ ok: false });
  expect(await 单们()).toHaveLength(1);
});

const 设上限 = async (n: number) => { await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: n } }); invalidateSettingsCache(); };
const 过 = async (to = "n2") => { const { id } = await 只一张(); expect(await 当("mgr", () => 审核通过交接(id, to))).toMatchObject({ ok: true }); return id; };

it("审核通过后负责人仍不变；接手人确认才换，待办跟着走，留痕记发起人", async () => {
  await prisma.task.create({ data: { id: "t1", title: "「项-p1」回电", ownerId: "n1", customerId: "c-p1" } });
  await 发起();
  const { id } = await 只一张();
  expect(await 当("n2", () => 审核通过交接(id, "n2"))).toMatchObject({ ok: false });
  await 过();
  expect((await 只一张()).status).toBe("待确认");
  expect(await 归("p1")).toBe("n1");
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: true, 说: "已接手 1 个项目" });
  expect((await 只一张()).status).toBe("已确认");
  expect(await 归("p1")).toBe("n2");
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: "c-p1" } })).salesOwnerId).toBe("n1"); // 客户不动
  expect((await prisma.task.findUniqueOrThrow({ where: { id: "t1" } })).ownerId).toBe("n2");
  expect(await prisma.projectNodeLog.findMany({ where: { projectId: "p1", kind: "transfer" } })).toMatchObject([{ userId: "n1", fromOwnerId: "n1", toOwnerId: "n2" }]);
  const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: `handover:${id}:已确认` } });
  expect(n.title).toContain("1 个项目");
  expect(n.link).toBe("/projects"); // 已经不归他了，不直达
});

it("审核人自己就是接手人：通过即接手", async () => {
  expect(await 发起("n1", ["p1"], "mgr")).toMatchObject({ ok: true });
  const { id } = await 只一张();
  const r = await 当("mgr", () => 审核通过交接(id, "mgr"));
  // 能不能当负责人照现在的规矩；接得了就一步到位，接不了单子仍待审核
  if (r.ok) { expect((await 只一张()).status).toBe("已确认"); expect(await 归("p1")).toBe("mgr"); }
  else { expect((await 只一张()).status).toBe("待审核"); expect(r.error).toContain("单子仍待审核"); expect(await 归("p1")).toBe("n1"); }
});

it("跨线确认：业务线按审核人最后定的写", async () => {
  await 发起("n1", ["p1"], "w1", 线确认("p1", "外贸"));
  const id = await 过("w1");
  expect(await 当("w1", () => 确认交接(id))).toMatchObject({ ok: true });
  expect(await prisma.project.findUniqueOrThrow({ where: { id: "p1" } })).toMatchObject({ ownerId: "w1", bizLine: "外贸" });
});

const 中途: [string, string, () => Promise<unknown>][] = [
  ["换了负责人", "刚被别人动过", () => prisma.project.update({ where: { id: "p2" }, data: { ownerId: "w1" } })],
  ["进了公海", "刚被别人动过", () => prisma.project.update({ where: { id: "p2" }, data: { ownerId: "", pooledAt: new Date(1_700_000_000_000) } })], // 注入的固定时钟
  ["删了", "已经删了", () => prisma.project.update({ where: { id: "p2" }, data: { deletedAt: new Date(1_700_000_000_000) } })], // 注入的固定时钟
  ["发起后才结束", "已经结束", async () => { const h = await 只一张(); await prisma.project.update({ where: { id: "p2" }, data: { result: "丢单", closedAt: new Date(h.createdAt.getTime() + 1000) } }); }],
  ["发起人停用", "发起人已停用", () => prisma.user.update({ where: { id: "n1" }, data: { active: false } })],
];
it.each(中途)("两个项目一张单，等确认期间%s：一个都不换，单子仍等确认", async (_名, 话, 做) => {
  await 当("n1", () => 批量转让项目(["p1", "p2"], "n2", { p1: "n1", p2: "n1" }));
  const id = await 过();
  await 做();
  const r = await 当("n2", () => 确认交接(id));
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining(话) });
  expect((await 只一张()).status).toBe("待确认");
  expect(await 归("p1")).toBe("n1");
});

it("两个项目第二个超持有上限：整笔不写", async () => {
  await 当("n1", () => 批量转让项目(["p1", "p2"], "n2", { p1: "n1", p2: "n1" }));
  const id = await 过();
  await 设上限(1);
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: false });
  expect((await 只一张()).status).toBe("待确认");
  expect([await 归("p1"), await 归("p2")]).toEqual(["n1", "n1"]);
  await 设上限(2);
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: true });
  expect([await 归("p1"), await 归("p2")]).toEqual(["n2", "n2"]);
});

it("同时点两次确认：只生效一次", async () => {
  await 发起();
  const id = await 过();
  const 们 = await 当("n2", () => Promise.all([确认交接(id), 确认交接(id)]));
  expect(们.filter((r) => r.ok)).toHaveLength(1);
  expect(await prisma.projectNodeLog.count({ where: { projectId: "p1", kind: "transfer" } })).toBe(1);
});

it("跨线的单审核时改业务线：按改后的记", async () => {
  await 发起("n1", ["p1"], "w1", 线确认("p1", "外贸"));
  const { id } = await 只一张();
  expect(await 当("mgr", () => 审核通过交接(id, "w1", [{ 种: "项目", id: "p1", 新线: "内贸" }]))).toMatchObject({ ok: true });
  const h = await 只一张();
  expect(h.status).toBe("待确认");
  expect(JSON.parse(h.lineConfirm!)).toMatchObject([{ 种: "项目", id: "p1", 新线: "内贸" }]);
  expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: { contains: "改线" } } })).link).toBe("/projects/p1");
});

it("等确认时项目的业务线变了：接手人确认不了，发起人那条点开到项目", async () => {
  await 发起();
  const { id } = await 只一张();
  await 过();
  await prisma.project.update({ where: { id: "p1" }, data: { bizLine: "外贸" } });
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: false, error: expect.stringContaining("现在接不了") });
  expect(await 归("p1")).toBe("n1");
  // 单独转项目的单改不了接手人，话里只说撤回重发
  expect(await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: { contains: ":跨线:" } } })).toMatchObject({ link: "/projects/p1", title: expect.stringMatching(/请撤回后重新发起$/) });
});

it("上级自己当接手人又改了业务线：已经换了负责人，发起人那条去项目列表", async () => {
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { line: "外贸" } });
  忘掉企业版范围();
  expect(await 发起("n1", ["p1"], "mgr", 线确认("p1", "外贸"))).toMatchObject({ ok: true });
  const { id } = await 只一张();
  expect(await 当("mgr", () => 审核通过交接(id, "mgr", [{ 种: "项目", id: "p1", 新线: "内贸" }]))).toMatchObject({ ok: true });
  expect(await 归("p1")).toBe("mgr");
  expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: { contains: "改线" } } })).link).toBe("/projects");
});

it("直属上级的审核条、发起人的审核中：看得到转谁、项目名、业务线、理由", async () => {
  await 发起("n1", ["p1"], "w1", 线确认("p1", "外贸"), "转岗");
  const 上级 = await 当("mgr", () => 审核相关());
  expect(上级.等我审核).toMatchObject([{ 从谁: "n1", 给谁: "w1", 理由: "转岗", 客户名: "", 项目们: [{ id: "p1", 名: "项-p1", 业务线: "内贸" }], 线们: [{ 种: "项目", id: "p1", 名: "项-p1", 原线: "内贸", 新线: "外贸" }] }]);
  const 本人 = await 当("n1", () => 审核相关());
  expect(本人.我发起的审核中).toMatchObject([{ 项目们: [{ id: "p1", 名: "项-p1" }], 线们: [{ id: "p1" }] }]);
});

it("跨线预看：负责人本人单个、勾选都能去选业务线", async () => {
  for (const 批量 of [false, true]) {
    const r = await 当("n1", () => 跨线预看("w1", { 项目: ["p1"], 批量 }));
    expect(r).toMatchObject({ 能发起: true, 拒: null });
    expect(r.位们.some((x) => x.需确认)).toBe(true);
  }
});

it("不相干的同事审不了", async () => {
  await 发起();
  const { id } = await 只一张();
  expect(await 当("w1", () => 审核通过交接(id, "n2"))).toMatchObject({ ok: false });
  expect((await 只一张()).status).toBe("待审核");
});

it("驳回：负责人不变，发起人收到的话说项目不说客户", async () => {
  await 发起();
  const { id } = await 只一张();
  expect(await 当("mgr", () => 审核驳回交接(id, "先别转", "n2"))).toMatchObject({ ok: true });
  expect((await 只一张()).status).toBe("已驳回");
  expect(await 归("p1")).toBe("n1");
  const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: `handover:${id}:已驳回` } });
  expect(n.title + n.body).toContain("项目");
  expect(n.title + n.body).not.toContain("客户");
  expect(n.link).toBe("/projects/p1"); // 项目还在自己名下：点开就是它
});

it("撤回：负责人不变，之后能重新发起", async () => {
  await 发起();
  const { id } = await 只一张();
  expect(await 当("n1", () => 撤回交接(id))).toMatchObject({ ok: true });
  expect((await 只一张()).status).toBe("已撤回");
  expect(await 归("p1")).toBe("n1");
  expect(await 发起()).toMatchObject({ ok: true });
});

it("到天数没审完：作废，负责人不变，通知说项目", async () => {
  await 发起();
  const 天 = 86_400_000;
  // 发起时刻归到同一天北京 09:00：跟着真实时钟走的话，夜里跑会落进免打扰（到点的推到早上，E-1786）
  const { id, createdAt } = await 只一张();
  const h = { createdAt: new Date(Math.floor((createdAt.getTime() + 8 * 3_600_000) / 天) * 天 + 3_600_000) };
  await prisma.entHandover.update({ where: { id }, data: h });
  await 挂起移交作废(new Date(h.createdAt.getTime() + (移交作废天数 - 0.5) * 天)); // 先发预告
  expect((await 只一张()).status).toBe("待审核");
  await 挂起移交作废(new Date(h.createdAt.getTime() + (移交作废天数 + 1) * 天));
  expect(["待审核", "待确认"]).not.toContain((await 只一张()).status);
  expect(await 归("p1")).toBe("n1");
  const 们 = await prisma.entNotice.findMany({ where: { userId: "n1" } });
  expect(们.length).toBeGreaterThan(0);
  for (const n of 们) expect(n.title + n.body).not.toContain("位客户");
  for (const n of 们) expect(n.link).toBe("/projects/p1");
});

const 系统管理员 = { id: "sys", name: "sys", role: "ADMIN" as const };
it.each(["待审核", "待确认"])("移交%s：项目不能退回公海、不能删；客户算在移交中；撤回后照常", async (到) => {
  await 发起();
  if (到 === "待确认") await 过();
  const { id } = await 只一张();
  expect(await 当("n1", () => 放回公海({ id: "n1", role: "SALES" }, "p1"))).toMatchObject({ ok: false, error: expect.stringContaining("先撤回") });
  expect(await 当("sys", () => 删项目(系统管理员, "p1", "重复"))).toMatchObject({ ok: false, error: expect.stringContaining("先撤回") });
  expect([...(await 交接中的客户(["c-p1", "c-p2"]))]).toEqual(["c-p1"]);
  expect(await 归("p1")).toBe("n1");
  expect(await 当("n1", () => 撤回交接(id))).toMatchObject({ ok: true });
  expect((await 交接中的客户(["c-p1"])).size).toBe(0);
  expect(await 当("sys", () => 删项目(系统管理员, "p1"))).toMatchObject({ error: expect.stringContaining("最后一个项目") }); // 不再说先撤回，只剩原来的规矩
});

it("上级直接转走正在移交的项目：单里只有它就作废，告诉两边", async () => {
  await 发起();
  const id = await 过();
  expect(await 当("mgr", () => 编辑项目("p1", { ownerId: "w1", 看到的: { ownerId: "n1" }, 确认: 线确认("p1", "内贸") }))).toMatchObject({ ok: true });
  expect(await 归("p1")).toBe("w1");
  expect((await 只一张()).status).toBe("已作废");
  // 发起人的交接条不再说「没有转成、项目仍在你名下」
  expect((await 当("n1", () => 待确认的交接())).我发起的).toEqual([]);
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: false });
  expect((await prisma.entNotice.findMany({ where: { dedupeKey: `handover:${id}:直转:p1` } })).map((n) => n.userId).sort()).toEqual(["n1", "n2"]);
});

it("单里两个项目，上级只转走一个：去掉它，剩下的照旧能确认", async () => {
  await 当("n1", () => 批量转让项目(["p1", "p2"], "n2", { p1: "n1", p2: "n1" }));
  const id = await 过();
  expect(await 当("sys", () => 编辑项目("p1", { ownerId: "mgr", 看到的: { ownerId: "n1" } }))).toMatchObject({ ok: true });
  const h = await 只一张();
  expect(h.status).toBe("待确认");
  expect(JSON.parse(h.projectIds)).toEqual(["p2"]);
  expect(await 当("n2", () => 确认交接(id))).toMatchObject({ ok: true });
  expect([await 归("p1"), await 归("p2")]).toEqual(["mgr", "n2"]);
});

it("同一位客户下，同事没在移交的项目能删、不连带；在移交的说「这个项目正在移交」", async () => {
  await prisma.project.create({ data: { id: "q1", name: "项-q1", customerId: "c-p1", ownerId: "n2", creatorId: "n2", bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
  await 发起();
  expect(await 当("n1", () => 放回公海({ id: "n1", role: "SALES" }, "p1"))).toMatchObject({ error: "这个项目正在移交，先撤回交接再退回公海" });
  expect(await 当("sys", () => 删项目(系统管理员, "p1"))).toMatchObject({ error: expect.stringContaining("这个项目正在移交") });
  expect([...(await 移交中的项目([{ id: "p1", customerId: "c-p1" }, { id: "q1", customerId: "c-p1" }]))]).toEqual([["p1", "项目"]]);
  expect(await 当("sys", () => 删项目(系统管理员, "q1"))).toMatchObject({ ok: true });
});

it("项目换客户：在移交的那个拦并说清，同一位客户下别的项目不提移交", async () => {
  await prisma.project.create({ data: { id: "q1", name: "项-q1", customerId: "c-p1", ownerId: "n2", creatorId: "n2", bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
  await 发起();
  const 看 = (id: string) => 当("sys", () => 项目换客户预览(prisma, id, "c-p2", 系统管理员, new Date(1_700_000_000_000))); // 注入的固定时钟
  expect(JSON.stringify(await 看("p1"))).toContain("这个项目正在移交");
  expect(JSON.stringify(await 看("q1"))).not.toMatch(/移交|交接/);
});

it("在路上时停用接手人：整张作废，发起人那条说的是项目不是客户", async () => {
  await 发起();
  await prisma.user.update({ where: { id: "n2" }, data: { active: false } });
  await 旧转让作废通知(await prisma.$transaction((tx) => 停用作废转让(tx, "n2", "sys")), "n2", "sys");
  expect((await 只一张()).status).toBe("已作废");
  const 条 = await prisma.entNotice.findFirstOrThrow({ where: { userId: "n1", dedupeKey: { contains: "停用作废" } } });
  expect(条.body).toBe("项目仍在原负责人名下。");
  expect(条.link).toBe("/projects/p1");
});

it("移交通知点开去哪：客户的单不变；几个项目没走完的去交接条，走完的去项目列表；接手人不直达看不到的项目", () => {
  const 单 = (p: string[], c: string[] = []) => ({ kind: "转让", fromUserId: "n1", customerIds: JSON.stringify(c), projectIds: JSON.stringify(p) });
  expect(移交落点(单(["p1"], ["c1"]), "n1")).toBe("/customers");
  expect(移交落点(单(["p1", "p2"]), "n1", true)).toBe("/customers");
  expect(移交落点(单(["p1", "p2"]), "n1")).toBe("/projects");
  expect(移交落点(单(["p1"]), "n2")).toBe("/projects");
  expect(移交落点({ ...单([]), kind: "离职" }, "n1")).toBe("/customers");
});
