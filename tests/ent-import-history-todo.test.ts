/**
 * 导入线索「历史沟通待补」与待认领（导入他建）（import-history.ts，E-577）：静态标记（落库 / 回填）、两类现算、并进待认领条件各处数一致、补一条沟通撤标、通知不重发。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 定导入待办类, 历史待补候选条件 } from "@/lib/project/import-history";
import { 建项目 } from "@/lib/enterprise-import/project-target";
import { 历史待补列表条件, 各人历史待补数, 发历史待补通知, 历史待补的ids, 全部历史待补的ids, 导入标记回填, 导入标记回填一次 } from "@/lib/project/import-history-db";
import { 各人待认领数, 待认领的ids } from "@/lib/project/pending-claim-db";
import { 持有数, 各人持有数 } from "@/lib/project/db";
import { 成员表项目数条件 } from "@/lib/project/pending-claim";
import { 补建批次 } from "@/lib/project/system-created";

let 王: { id: string }, 李: { id: string }, 张: { id: string };

/** 回填前的样子：项目 + 对照表或导入记录里留了痕，importedAt / importTodo 都还空 */
async function 导入线索(名: string, o: { 创建人?: string; 留痕?: "ref" | "row" | null; 负责人?: string; 补建?: boolean } = {}) {
  const 负责人 = o.负责人 ?? 王.id;
  const c = await prisma.customer.create({ data: { name: 名, phone: `139${Math.floor(Math.random() * 1e8)}`, salesOwnerId: 负责人 } });
  const p = await prisma.project.create({ data: { customerId: c.id, name: 名, phase: "线索", node: "潜客培育", ownerId: 负责人, creatorId: o.创建人 ?? 负责人, ...(o.补建 ? { importBatch: 补建批次 } : {}) } });
  const 留 = o.留痕 === undefined ? "row" : o.留痕;
  if (留) {
    const b = await prisma.entImportBatch.create({ data: { source: "t", userId: 负责人 } });
    if (留 === "row") await prisma.entImportRow.create({ data: { batchId: b.id, entity: "opportunity", externalId: 名, targetId: p.id, kind: "create", written: "{}" } });
    else await prisma.entExternalRef.create({ data: { source: "xbb", entity: "opportunity", externalId: 名, targetId: p.id, fingerprint: "f", written: "{}", raw: "{}", batchId: b.id } });
  }
  return p;
}
const 记沟通 = (customerId: string, ownerId: string, content = "电话联系了客户，确认了采购时间和预算") =>
  prisma.followUp.create({ data: { type: "CALL", title: "电话", content, customerId, ownerId, occurredAt: new Date() } });
const 读 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  李 = await prisma.user.create({ data: { email: "l@t", password: "x", name: "李", role: "SALES" } });
  张 = await prisma.user.create({ data: { email: "z@t", password: "x", name: "张", role: "SALES" } });
  await prisma.entMember.createMany({ data: [{ userId: 王.id, bizRole: "sales", line: "外贸" }, { userId: 李.id, bizRole: "sales", line: "外贸" }, { userId: 张.id, bizRole: "sales", line: "内贸" }] });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("定类（纯）", () => {
  it("创建人 = 负责人 → 历史待补；≠ → 待认领；系统补建 / 空 / 没负责人认不出 → 不分类", () => {
    expect(定导入待办类({ creatorId: "a", ownerId: "a" }, ["system"])).toBe("历史待补");
    expect(定导入待办类({ creatorId: "a", ownerId: "b" }, ["system"])).toBe("待认领");
    expect(定导入待办类({ creatorId: "system", ownerId: "b" }, ["system"])).toBeNull();
    expect(定导入待办类({ creatorId: "a", ownerId: "" }, ["system"])).toBeNull();
  });
});

describe("回填（导入的 = 对照表 ∪ 导入记录 create；只标外贸线）", () => {
  it("两条留痕路都认；创建人 ≠ 负责人 = 待认领；内贸线只写 importedAt；补建批次、没留痕的不标；重跑不动", async () => {
    const a = await 导入线索("甲", { 留痕: "ref" }); // 销帮帮全量导入走对照表
    const b = await 导入线索("乙", { 创建人: 李.id }); // 走导入记录
    const n = await 导入线索("内贸", { 负责人: 张.id });
    const 补 = await 导入线索("补建", { 补建: true });
    const 非 = await 导入线索("非导入", { 留痕: null });
    const 报 = await 导入标记回填();
    expect(报).toMatchObject({ 导入的: 4, 待标: 4, 历史待补: 1, 待认领: 1, 非外贸: 1 });
    expect(await 读(a.id)).toMatchObject({ importTodo: "历史待补" });
    expect((await 读(a.id)).importedAt).not.toBeNull();
    expect(await 读(b.id)).toMatchObject({ importTodo: "待认领" });
    expect(await 读(n.id)).toMatchObject({ importTodo: null });
    expect((await 读(n.id)).importedAt).not.toBeNull();
    expect(await 读(补.id)).toMatchObject({ importTodo: null });
    expect(await 读(非.id)).toMatchObject({ importTodo: null, importedAt: null });
    expect(await 导入标记回填()).toMatchObject({ 待标: 0 });
  });
  it("客户在对照表里（销帮帮全量导入的客户、上面补建 / 自建的线索）也算导入；别人转给他的不定类、只写 importedAt", async () => {
    const 客 = await 导入线索("丙", { 留痕: null });
    await prisma.entExternalRef.create({ data: { source: "xbb", entity: "customer", externalId: "c", targetId: 客.customerId, fingerprint: "f", written: "{}", raw: "{}" } });
    const 转 = await 导入线索("丁", { 创建人: 李.id });
    await prisma.entExternalRef.create({ data: { source: "xbb", entity: "customer", externalId: "c2", targetId: 转.customerId, fingerprint: "f", written: "{}", raw: "{}" } });
    await prisma.projectNodeLog.create({ data: { projectId: 转.id, userId: 李.id, kind: "transfer", toOwnerId: 王.id, toPhase: "线索", toNode: "潜客培育" } });
    expect(await 导入标记回填()).toMatchObject({ 导入的: 2, 历史待补: 1, 待认领: 0 });
    expect(await 读(客.id)).toMatchObject({ importTodo: "历史待补" });
    expect(await 读(转.id)).toMatchObject({ importTodo: null });
    expect((await 读(转.id)).importedAt).not.toBeNull();
  });
  it("dryRun 只数不写", async () => {
    const a = await 导入线索("甲");
    expect(await 导入标记回填({ dryRun: true })).toMatchObject({ 历史待补: 1 });
    expect((await 读(a.id)).importedAt).toBeNull();
  });
  it("新导入 / 同步建项目只写 importedAt，importTodo 一律留空（分类只在一次性回填里做）", async () => {
    const c = await prisma.customer.create({ data: { name: "新客", phone: "13900001111", salesOwnerId: 王.id } });
    const id = await prisma.$transaction((tx) => 建项目(tx, { name: "新线索", stage: "潜客培育", customerId: c.id, ownerId: 王.id } as never, new Date().toISOString(), "外贸", 王.id));
    expect(await 读(id)).toMatchObject({ importTodo: null });
    expect((await 读(id)).importedAt).toBeInstanceOf(Date);
  });
});

describe("启动回填写操作日志（E-577 落到人）", () => {
  const 重置进程缓存 = () => { (globalThis as unknown as { __entImportMarkFill?: unknown }).__entImportMarkFill = undefined; };
  const 日志们 = () => prisma.auditLog.findMany({ where: { entity: "Setting", entityId: "enterprise.import_history.backfilled" } });
  it("真写了行：插一条，落到执行人 / 批准人 / 依据；记号在后重跑不重复写", async () => {
    重置进程缓存();
    await 导入线索("甲");
    await 导入线索("乙", { 创建人: 李.id });
    expect(await 导入标记回填一次()).toBe(2);
    const 行 = await 日志们();
    expect(行).toHaveLength(1);
    expect(行[0].userName).toBe("Becky（服务方）");
    expect(行[0].summary).toBe("导入标记回填：历史待补 1、待认领 1（Becky（服务方）执行，冯巍耀批准，E-577 第四条）");
    expect(JSON.parse(行[0].detail!)).toMatchObject({ 批准人: "冯巍耀（客户方系统管理员）", 改前: "无标记", 改后: { 历史待补: 1, 待认领: 1 }, 备份: "上线部署前 c2 自动备份" });
    重置进程缓存();
    expect(await 导入标记回填一次()).toBe(0);
    expect(await 日志们()).toHaveLength(1);
  });
  it("日志没写进去（recordAudit 吞错）→ 不写记号；下次启动补上日志再写记号，日志只 1 条", async () => {
    重置进程缓存();
    await 导入线索("甲");
    const 坏 = vi.spyOn(prisma.auditLog, "create").mockRejectedValueOnce(new Error("磁盘满"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 导入标记回填一次()).toBe(0);
    expect(坏).toHaveBeenCalledTimes(1);
    expect(await 日志们()).toHaveLength(0);
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled" } })).toBeNull();
    错.mockRestore(); 坏.mockRestore();
    重置进程缓存();
    await 导入标记回填一次();
    expect(await 日志们()).toHaveLength(1);
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled" } })).not.toBeNull();
    重置进程缓存();
    await 导入标记回填一次();
    expect(await 日志们()).toHaveLength(1);
  });
  it("0 行不写日志", async () => {
    重置进程缓存();
    await 导入线索("非导入", { 留痕: null });
    expect(await 导入标记回填一次()).toBe(0);
    expect(await 日志们()).toHaveLength(0);
  });
});

describe("列表 histTodo 筛的 where 不超参数上限", () => {
  it("1,000 个候选（现算也 1,000 个）不报错；排除 3 个后 = 997 个，分页正确", async () => {
    const 客 = await prisma.customer.create({ data: { name: "批量", phone: "13900000000", salesOwnerId: 王.id } });
    const now = new Date();
    await prisma.project.createMany({ data: Array.from({ length: 1000 }, (_, i) => ({ customerId: 客.id, name: `量${i}`, phase: "线索", node: "潜客培育", ownerId: 王.id, creatorId: 王.id, importedAt: now, importTodo: "历史待补" })) });
    const 全 = await 历史待补列表条件();
    expect(await prisma.project.count({ where: 全 })).toBe(1000);
    // 另一位的 3 条：本人记过沟通 → 现算掉出，但静态标记还在
    const 另客 = await prisma.customer.create({ data: { name: "已补", phone: "13900000001", salesOwnerId: 李.id } });
    await prisma.project.createMany({ data: Array.from({ length: 3 }, (_, i) => ({ customerId: 另客.id, name: `补${i}`, phase: "线索", node: "潜客培育", ownerId: 李.id, creatorId: 李.id, importedAt: now, importTodo: "历史待补" })) });
    await 记沟通(另客.id, 李.id);
    const 条 = await 历史待补列表条件();
    expect(await prisma.project.count({ where: 条 })).toBe(1000);
    expect(await prisma.project.findMany({ where: 条, take: 10, skip: 995, orderBy: { id: "asc" } })).toHaveLength(5);
    expect((await prisma.project.findMany({ where: 条, select: { name: true } })).some((p) => p.name.startsWith("补"))).toBe(false);
  });
});

describe("两类现算", () => {
  it("历史待补：只有负责人本人记的有效沟通才撤标；别人记的、本人记的无效内容 / 任务 / 提醒 / 同号留痕 / 删掉的都不撤", async () => {
    const a = await 导入线索("甲");
    await 导入标记回填();
    expect(await 历史待补的ids([await 读(a.id)])).toEqual(new Set([a.id]));
    expect(await 各人历史待补数()).toEqual({ [王.id]: 1 });
    await prisma.followUp.create({ data: { type: "TASK", title: "任务", content: "明天回访", customerId: a.customerId, ownerId: 王.id, occurredAt: new Date() } });
    await prisma.followUp.create({ data: { type: "REMIND", title: "提醒", content: "明天回访", customerId: a.customerId, ownerId: 王.id, occurredAt: new Date() } });
    await prisma.followUp.create({ data: { type: "CALL", title: "同号再次录入（来源不同）", content: "x", customerId: a.customerId, ownerId: 王.id, occurredAt: new Date() } });
    await prisma.followUp.create({ data: { type: "CALL", title: "电话", content: "删掉的", customerId: a.customerId, ownerId: 王.id, occurredAt: new Date(), deletedAt: new Date() } });
    await 记沟通(a.customerId, 王.id, "嗯"); // 本人记的无效内容（占位式）
    await 记沟通(a.customerId, 李.id); // 别人记的有效沟通
    expect((await 历史待补的ids([await 读(a.id)])).size).toBe(1);
    expect(await 各人历史待补数()).toEqual({ [王.id]: 1 });
    expect(await 全部历史待补的ids()).toEqual([a.id]);
    await 记沟通(a.customerId, 王.id); // 本人记有效的
    expect((await 历史待补的ids([await 读(a.id)])).size).toBe(0);
    expect(await 各人历史待补数()).toEqual({});
    expect(await 全部历史待补的ids()).toEqual([]);
  });
  it("公海 / 有结局 / 删了 / 商机阶段的不算；列表筛选条件同一份", async () => {
    const 公 = await 导入线索("丁"), 结 = await 导入线索("戊"), 删 = await 导入线索("己"), 商 = await 导入线索("庚"), 好 = await 导入线索("辛");
    await 导入标记回填();
    await prisma.project.update({ where: { id: 公.id }, data: { pooledAt: new Date() } });
    await prisma.project.update({ where: { id: 结.id }, data: { result: "线索流失" } });
    await prisma.project.update({ where: { id: 删.id }, data: { deletedAt: new Date() } });
    await prisma.project.update({ where: { id: 商.id }, data: { phase: "商机" } });
    expect((await prisma.project.findMany({ where: 历史待补候选条件, select: { id: true } })).map((x) => x.id)).toEqual([好.id]);
    expect(await 全部历史待补的ids()).toEqual([好.id]);
  });
  it("待认领（导入他建）并进待认领条件：不算持有、单列待认领数、成员表项目数、小标；补沟通后掉出，回到持有", async () => {
    const 他 = await 导入线索("乙", { 创建人: 李.id });
    const 自 = await 导入线索("甲");
    await 导入标记回填();
    expect((await 待认领的ids([await 读(他.id), await 读(自.id)])).has(他.id)).toBe(true);
    expect((await 待认领的ids([await 读(自.id)])).size).toBe(0);
    expect((await 各人待认领数([王.id]))[王.id]).toBe(1);
    expect(await 持有数(prisma, 王.id)).toBe(1); // 只有历史待补那条自建的算持有
    expect((await 各人持有数(prisma, [王.id]))[王.id]).toBe(1);
    expect(await prisma.project.count({ where: { ownerId: 王.id, ...成员表项目数条件 } })).toBe(1);
    await 记沟通(他.customerId, 李.id); // 待认领那支谁补都撤
    expect((await 各人待认领数([王.id]))[王.id] ?? 0).toBe(0);
    expect(await 持有数(prisma, 王.id)).toBe(2);
  });
});

describe("待认领（导入他建）推进过节点也撤", () => {
  it("销售自己推进过节点（非建档、非系统留痕）= 不再是待认领", async () => {
    const 他 = await 导入线索("乙", { 创建人: 李.id });
    await 导入标记回填();
    expect((await 待认领的ids([await 读(他.id)])).size).toBe(1);
    await prisma.projectNodeLog.create({ data: { projectId: 他.id, userId: 王.id, kind: "node", fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "初次沟通" } });
    expect((await 待认领的ids([await 读(他.id)])).size).toBe(0);
  });
  it("同号留痕（节点 = 同号再次录入）不算沟通", async () => {
    const 他 = await 导入线索("乙", { 创建人: 李.id });
    await 导入标记回填();
    const f = await prisma.followUp.create({ data: { type: "CALL", title: "电话", content: "电话联系了客户，确认了采购时间和预算", customerId: 他.customerId, ownerId: 王.id, occurredAt: new Date() } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 他.id, node: "同号再次录入" } });
    expect((await 待认领的ids([await 读(他.id)])).size).toBe(1);
  });
});

describe("通知", () => {
  it("每位负责人一条汇总，重跑不重发；补完后也不再发", async () => {
    const a = await 导入线索("甲");
    await 导入线索("乙");
    await 导入线索("丙", { 负责人: 李.id });
    await 导入标记回填();
    expect(await 发历史待补通知()).toBe(2);
    expect(await 发历史待补通知()).toBe(0);
    const n = await prisma.entNotice.findMany({ where: { userId: 王.id } });
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain("2 个");
    expect(n[0].link).toBe("/projects?histTodo=1");
    await 记沟通(a.customerId, 王.id);
    expect(await 发历史待补通知()).toBe(0);
  });
  it("启动回填写完后自动发一次（人数按本人没记过有效沟通算），重启不重发", async () => {
    (globalThis as unknown as { __entImportMarkFill?: unknown }).__entImportMarkFill = undefined;
    const a = await 导入线索("甲");
    await 导入线索("乙");
    await 记沟通(a.customerId, 李.id); // 别人记的不撤，仍算两个
    await 导入标记回填一次();
    const n = await prisma.entNotice.findMany({ where: { userId: 王.id } });
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain("2 个");
    (globalThis as unknown as { __entImportMarkFill?: unknown }).__entImportMarkFill = undefined;
    await 导入标记回填一次();
    expect(await prisma.entNotice.count({ where: { userId: 王.id } })).toBe(1);
  });
});
