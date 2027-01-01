/**
 * 导入线索「历史沟通待补」与待认领（导入他建）（import-history.ts，E-577）：静态标记（落库 / 回填）、两类现算、并进待认领条件各处数一致、补一条沟通撤标、通知不重发。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting } from "@/lib/settings";
import { 定导入待办类, 历史待补候选条件, 带销售类角色, 带销售角色 } from "@/lib/project-core/import-history";
import { 建项目 } from "@/lib/enterprise-import/project-target";
import { 带销售角色们, 历史待补列表条件, 各人历史待补数, 发历史待补通知, 全部历史待补的ids, 导入标记回填, 导入标记回填一次, 导入标记回填二, 导入标记回填二一次, 操作人说明 } from "@/lib/project/import-history-db"; import { 历史待补的ids } from "@/lib/biz-core/import-history-read";
import { 待认领的ids } from "@/lib/project/pending-claim-db";
import { 各人待认领数 } from "@/lib/project-core/pending-claim-db";
import { 持有数, 各人持有数 } from "@/lib/biz-core/holding-cap";
import { 成员表项目数条件 } from "@/lib/project-core/pending-claim";
import { 注入待认领起点, 测试卡着起点 } from "./helpers/pending-claim-start";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 北京时刻 } from "./helpers/beijing-date";
import { businessValueOf } from "@/lib/business-clock";

let 手机序 = 0; // 固定递增，不用随机号
let 王: { id: string }, 李: { id: string }, 张: { id: string }, 赵: { id: string };

/** 回填前的样子：项目 + 对照表或导入记录里留了痕，importedAt / importTodo 都还空 */
async function 导入线索(名: string, o: { 创建人?: string; 留痕?: "ref" | "row" | null; 负责人?: string; 补建?: boolean } = {}) {
  const 负责人 = o.负责人 ?? 王.id;
  // 客户挂在销售（王）名下、项目才归 负责人：销管名下没有客户，第三条（客户和项目两样都要有）不成立，才是「没承接」

  const c = await prisma.customer.create({ data: { name: 名, phone: `139${String(++手机序).padStart(8, "0")}`, salesOwnerId: 王.id } });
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
  vi.stubEnv("CRM_IMPORT_BACKFILL", "1"); // 启动回填默认关，这份用例测的是开着的行为
  await resetDb();
  注入待认领起点();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  李 = await prisma.user.create({ data: { email: "l@t", password: "x", name: "李", role: "SALES" } });
  张 = await prisma.user.create({ data: { email: "z@t", password: "x", name: "张", role: "SALES" } });
  赵 = await prisma.user.create({ data: { email: "zh@t", password: "x", name: "赵", role: "SALES" } }); // 不是销售 / 销售管理的创建人（没业务角色）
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
    const b = await 导入线索("乙", { 创建人: 赵.id }); // 走导入记录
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
    const 转 = await 导入线索("丁", { 创建人: 赵.id });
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
    await 导入线索("乙", { 创建人: 赵.id });
    expect(await 导入标记回填一次()).toBe(2);
    const 行 = await 日志们();
    expect(行).toHaveLength(1);
    expect(行[0].userName).toBe("Becky（服务方）");
    expect(行[0].summary).toBe("导入标记回填：历史待补 1、待认领 1（Becky（服务方）执行，客户方系统管理员批准，E-577 第四条）");
    const 明细 = JSON.parse(行[0].detail!);
    expect(明细).toMatchObject({ 批准人: "客户方系统管理员", 改前: "无标记", 改后: { 历史待补: 1, 待认领: 1 }, 备份: "上线部署前 c2 自动备份" });
    expect(明细.判定时刻).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(明细.名单.历史待补).toEqual((await prisma.project.findMany({ where: { importTodo: "历史待补" }, select: { id: true } })).map((r) => r.id));
    expect(明细.名单.待认领).toEqual((await prisma.project.findMany({ where: { importTodo: "待认领" }, select: { id: true } })).map((r) => r.id));
    expect(明细.名单.历史待补).toHaveLength(明细.改后.历史待补);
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
    expect((await prisma.project.findMany({ select: { importedAt: true } })).every((r) => r.importedAt === null)).toBe(true); // 日志没写成：行也没写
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
  it("空跑之后、写行之前新增一条符合条件的导入：不被这次写入（名单外），日志名单 = 库里被标的行", async () => {
    重置进程缓存();
    const 甲 = await 导入线索("甲");
    const 乙 = await 导入线索("乙", { 创建人: 赵.id });
    let 新id = "";
    const 原 = prisma.auditLog.create.bind(prisma.auditLog) as (a: unknown) => Promise<unknown>;
    const 插 = vi.spyOn(prisma.auditLog, "create").mockImplementationOnce(((a: unknown) => 导入线索("新来").then((p) => { 新id = p.id; return 原(a); })) as never);
    expect(await 导入标记回填一次()).toBe(3);
    插.mockRestore();
    const 明细 = JSON.parse((await 日志们())[0].detail!);
    expect(明细.名单.历史待补).toEqual([甲.id]);
    expect(明细.名单.待认领).toEqual([乙.id]);
    expect(await 读(新id)).toMatchObject({ importTodo: null });
    expect((await 读(新id)).importedAt).not.toBeNull();
    const 标 = await prisma.project.findMany({ where: { importTodo: { in: ["历史待补", "待认领"] } }, select: { id: true, importTodo: true } });
    expect(标.filter((r) => r.importTodo === "历史待补").map((r) => r.id)).toEqual(明细.名单.历史待补);
    expect(标.filter((r) => r.importTodo === "待认领").map((r) => r.id)).toEqual(明细.名单.待认领);
  });
  it("写行中途断了：重启按日志里的名单补写剩下的行（不重新计算），期间新增的不被写，日志仍 1 条", async () => {
    重置进程缓存();
    const 甲 = await 导入线索("甲");
    const 乙 = await 导入线索("乙", { 创建人: 赵.id });
    const 断 = vi.spyOn(prisma.project, "updateMany").mockRejectedValueOnce(new Error("断了"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 导入标记回填一次()).toBe(0);
    断.mockRestore(); 错.mockRestore();
    expect(await 日志们()).toHaveLength(1);
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled" } })).toBeNull();
    const 新 = await 导入线索("新来");
    重置进程缓存();
    await 导入标记回填一次();
    expect(await 日志们()).toHaveLength(1);
    expect(await 读(甲.id)).toMatchObject({ importTodo: "历史待补" });
    expect(await 读(乙.id)).toMatchObject({ importTodo: "待认领" });
    expect(await 读(新.id)).toMatchObject({ importTodo: null });
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled" } })).not.toBeNull();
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

describe("列表 histTodo 筛：两边都超上限时分段", () => {
  const 批 = async (客: string, 人: string, 数: number, 名: string, 标: Date) => {
    for (let i = 0; i < 数; i += 500) await prisma.project.createMany({ data: Array.from({ length: Math.min(500, 数 - i) }, (_, j) => ({ customerId: 客, name: `${名}${i + j}`, phase: "线索", node: "潜客培育", ownerId: 人, creatorId: 人, importedAt: 标, importTodo: "历史待补" })) });
  };
  const 跑 = async (算数: number, 掉数: number) => {
    const 客 = await prisma.customer.create({ data: { name: "算", phone: "13900000010", salesOwnerId: 王.id } });
    const 另客 = await prisma.customer.create({ data: { name: "掉", phone: "13900000011", salesOwnerId: 李.id } });
    const now = new Date();
    await 批(客.id, 王.id, 算数, "算", now);
    await 批(另客.id, 李.id, 掉数, "掉", now);
    await 记沟通(另客.id, 李.id); // 李名下这批：本人记过沟通 → 现算掉出，静态标记还在
    const 条 = await 历史待补列表条件();
    return { 条, 找: await prisma.project.findMany({ where: 条, select: { name: true } }) };
  };
  it("现算集合 1,000 < 排除 1,100，都 > 900：in 一侧分段 OR，结果恰是现算的 1,000 条", async () => {
    const { 条, 找 } = await 跑(1000, 1100);
    expect(JSON.stringify(条).startsWith('{"OR"')).toBe(true);
    expect((条 as { OR: unknown[] }).OR).toHaveLength(2);
    expect(找).toHaveLength(1000);
    expect(找.every((p) => p.name.startsWith("算"))).toBe(true);
  });
  it("现算集合 1,200 > 排除 1,000，都 > 900：notIn 一侧分段 AND，结果恰是现算的 1,200 条", async () => {
    const { 条, 找 } = await 跑(1200, 1000);
    expect((条 as { AND: unknown[] }).AND).toHaveLength(3); // 候选条件 + 2 段排除
    expect(找).toHaveLength(1200);
    expect(找.every((p) => p.name.startsWith("算"))).toBe(true);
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
    const 他 = await 导入线索("乙", { 创建人: 赵.id });
    const 自 = await 导入线索("甲");
    await 导入标记回填();
    expect((await 待认领的ids([await 读(他.id), await 读(自.id)])).has(他.id)).toBe(true);
    expect((await 待认领的ids([await 读(自.id)])).size).toBe(0);
    expect((await 各人待认领数([王.id]))[王.id]).toBe(1);
    expect(await 持有数(prisma, 王.id)).toBe(1); // 只有历史待补那条自建的算持有
    expect((await 各人持有数(prisma, [王.id]))[王.id]).toBe(1);
    expect(await prisma.project.count({ where: { ownerId: 王.id, ...成员表项目数条件() } })).toBe(1);
    await 记沟通(他.customerId, 李.id); // 待认领那支谁补都撤
    expect((await 各人待认领数([王.id]))[王.id] ?? 0).toBe(0);
    expect(await 持有数(prisma, 王.id)).toBe(2);
  });
});

describe("待认领（导入他建）推进过节点也撤", () => {
  it("销售自己推进过节点（非建档、非系统留痕）= 不再是待认领", async () => {
    const 他 = await 导入线索("乙", { 创建人: 赵.id });
    await 导入标记回填();
    expect((await 待认领的ids([await 读(他.id)])).size).toBe(1);
    await prisma.projectNodeLog.create({ data: { projectId: 他.id, userId: 王.id, kind: "node", fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "初次沟通" } });
    expect((await 待认领的ids([await 读(他.id)])).size).toBe(0);
  });
  it("同号留痕（节点 = 同号再次录入）不算沟通", async () => {
    const 他 = await 导入线索("乙", { 创建人: 赵.id });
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

/** E-581：销管 / 渠道运营这类「不带销售角色」的负责人 */
async function 建人(名: string, bizRole: string | null, line: string | null = "内贸") {
  const u = await prisma.user.create({ data: { email: `${名}@t`, password: "x", name: 名, role: "SALES" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return u;
}
const 重置回填缓存 = () => {
  (globalThis as unknown as { __entImportMarkFill?: unknown; __entImportMarkFill2?: unknown }).__entImportMarkFill = undefined;
  (globalThis as unknown as { __entImportMarkFill2?: unknown }).__entImportMarkFill2 = undefined;
};

describe("四.3 原创建人当前是销售 / 销售管理的，导入他建不归待认领（留原样）", () => {
  it("角色判断：sales / sales_mgr（含兼任）是；市场、渠运、空不是；负责人只认 sales", () => {
    expect(带销售类角色("sales")).toBe(true);
    expect(带销售类角色("marketing_mgr,sales_mgr")).toBe(true);
    expect(带销售类角色("channel_ops")).toBe(false);
    expect(带销售类角色(null)).toBe(false);
    expect(带销售角色("sales_mgr")).toBe(false);
    expect(带销售角色("channel_ops, sales")).toBe(true);
  });
  it("定类：创建人带销售类角色 → 待认领那支返回 null；历史待补（创建人 = 负责人）不受影响", () => {
    expect(定导入待办类({ creatorId: "a", ownerId: "b" }, ["system"], true)).toBeNull();
    expect(定导入待办类({ creatorId: "a", ownerId: "b" }, ["system"], false)).toBe("待认领");
    expect(定导入待办类({ creatorId: "a", ownerId: "a" }, ["system"], true)).toBe("历史待补");
  });
  it("回填：创建人是销售（含兼任）、或实际承接的销管留原样，其他创建人（没承接的销管、渠运、没角色）照旧进待认领；留原样的只写 importedAt、报数单列", async () => {
    const 销建 = await 建人("销建", "sales", "内贸");
    const 管建 = await 建人("管建", "sales_mgr", "外贸"); // 没承接：待认领
    const 兼建 = await 建人("兼建", "marketing_mgr,sales_mgr", "外贸");
    await prisma.entLeadAssign.create({ data: { month: "2026-11", projectId: "x", toUserId: 兼建.id, byUserId: 王.id } }); // 被分配过 = 承接
    const 渠建 = await 建人("渠建", "channel_ops", "外贸");
    const a = await 导入线索("甲", { 创建人: 销建.id });
    const b = await 导入线索("乙", { 创建人: 管建.id });
    const c = await 导入线索("丙", { 创建人: 兼建.id });
    const d = await 导入线索("丁", { 创建人: 渠建.id });
    const e = await 导入线索("戊", { 创建人: 赵.id });
    const 报 = await 导入标记回填();
    expect(报).toMatchObject({ 导入的: 5, 待认领: 3, 创建人销售留原样: 2 });
    for (const x of [a, c]) {
      expect(await 读(x.id)).toMatchObject({ importTodo: null });
      expect((await 读(x.id)).importedAt).not.toBeNull();
    }
    for (const x of [b, d, e]) expect(await 读(x.id)).toMatchObject({ importTodo: "待认领" });
    expect((await 各人待认领数([王.id]))[王.id]).toBe(3);
    expect((await 待认领的ids([await 读(a.id), await 读(c.id)])).size).toBe(0);
  });
  it("回填日志：说明服务方账号没有正式库管理员权限，且写明留原样的依据", async () => {
    重置回填缓存();
    await 导入线索("乙", { 创建人: 赵.id });
    await 导入标记回填一次();
    const 行 = await prisma.auditLog.findMany({ where: { entity: "Setting", entityId: "enterprise.import_history.backfilled" } });
    expect(行).toHaveLength(1);
    const 详 = JSON.parse(行[0].detail!);
    expect(详.操作人说明).toBe("服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限");
    expect(详.操作人说明).toBe(操作人说明);
    expect(详.依据指令).toContain("E-581 四.3");
  });
});

describe("四.4 负责人不带销售角色的导入线索归待认领（第二次回填，新记号）", () => {
  it("导入的、负责人是销管 / 渠运 → 待认领；没成员行的、已不在线索阶段的、11-17 补建批次、被别人转来的、没导入过的（市场自己建）、负责人带销售的不动", async () => {
    const 管 = await 建人("销管", "sales_mgr", "内贸");
    const 渠 = await 建人("渠运", "channel_ops", "外贸");
    const 无 = await 建人("无角色", null);
    const 市 = await 建人("市场", "marketing_mgr", "外贸");
    const 管导 = await 导入线索("管导", { 负责人: 管.id });
    const 渠导 = await 导入线索("渠导", { 负责人: 渠.id, 创建人: 赵.id });
    const 无导 = await 导入线索("无导", { 负责人: 无.id });
    const 补 = await 导入线索("补建", { 负责人: 管.id, 补建: true });
    const 转 = await 导入线索("转来", { 负责人: 管.id, 创建人: 赵.id });
    await prisma.projectNodeLog.create({ data: { projectId: 转.id, userId: 赵.id, kind: "transfer", toOwnerId: 管.id, toPhase: "线索", toNode: "潜客培育" } });
    const 市自建 = await 导入线索("市自建", { 负责人: 市.id, 留痕: null }); // 潜客培育自己负责、不是导入的
    const 销导 = await 导入线索("销导");
    const 商机 = await 导入线索("商机", { 负责人: 管.id });
    await prisma.project.update({ where: { id: 商机.id }, data: { phase: "商机" } });
    await 导入标记回填();
    // 第一次回填不碰这几条（负责人不是外贸销售）
    expect(await 读(管导.id)).toMatchObject({ importTodo: null });
    expect(await 导入标记回填二({ dryRun: true })).toMatchObject({ 导入的: 2 });
    expect(await 读(管导.id)).toMatchObject({ importTodo: null });
    expect(await 导入标记回填二()).toMatchObject({ 导入的: 2, 卡着的: 0 });
    for (const x of [管导, 渠导]) expect(await 读(x.id)).toMatchObject({ importTodo: "待认领" });
    for (const x of [无导, 补, 转, 市自建, 商机]) expect((await 读(x.id)).importTodo).toBeNull();
    expect((await 读(销导.id)).importTodo).toBe("历史待补");
    expect((await 待认领的ids([await 读(管导.id), await 读(渠导.id), await 读(无导.id), await 读(市自建.id)])).size).toBe(2);
    expect((await 各人待认领数([管.id]))[管.id]).toBe(2); // 三条里属于管的：管导 + 11-17 补建那条（补建自己那支）
    expect(await 持有数(prisma, 管.id)).toBe(2); // 被转来的、已进商机阶段的算持有
    expect(await 导入标记回填二()).toMatchObject({ 导入的: 0 }); // 重跑不动
  });
  it("补一条沟通 / 推进节点就掉出（和 256 同一套动态口径）", async () => {
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 导入线索("管导", { 负责人: 管.id });
    const q = await 导入线索("管导2", { 负责人: 管.id });
    await 导入标记回填();
    await 导入标记回填二();
    expect((await 待认领的ids([await 读(p.id), await 读(q.id)])).size).toBe(2);
    await 记沟通(p.customerId, 管.id);
    await prisma.projectNodeLog.create({ data: { projectId: q.id, userId: 管.id, kind: "node", fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "初次沟通" } });
    expect((await 待认领的ids([await 读(p.id), await 读(q.id)])).size).toBe(0);
  });
  it("启动回填二：第一次没做完不动不写记号；做完后写一条日志（带操作人说明）、新记号、重启不重复", async () => {
    重置回填缓存();
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 导入线索("管导", { 负责人: 管.id });
    expect(await 导入标记回填二一次()).toBe(0);
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled2" } })).toBeNull();
    重置回填缓存();
    await 导入标记回填一次();
    expect(await 导入标记回填二一次()).toBe(1);
    expect(await 读(p.id)).toMatchObject({ importTodo: "待认领" });
    const 行 = await prisma.auditLog.findMany({ where: { entity: "Setting", entityId: "enterprise.import_history.backfilled2" } });
    expect(行).toHaveLength(1);
    expect(行[0].userName).toBe("Becky（服务方）");
    expect(JSON.parse(行[0].detail!)).toMatchObject({ 操作人说明, 批准人: "客户方系统管理员", 改后: { 导入的: 1, 卡着的: 0 }, 卡着待认领沟通起点: 测试卡着起点.toISOString(), 名单: { 导入的: [p.id], 卡着的: [] } });
    expect(JSON.parse(行[0].detail!).判定时刻).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(JSON.parse(行[0].detail!).改后).not.toHaveProperty("待认领合计");
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled" } })).not.toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: "enterprise.import_history.backfilled2" } })).not.toBeNull();
    重置回填缓存();
    expect(await 导入标记回填二一次()).toBe(0);
    expect(await prisma.auditLog.count({ where: { entity: "Setting", entityId: "enterprise.import_history.backfilled2" } })).toBe(1);
  });
});

describe("回填二：先日志、后写行、最后写记号", () => {
  const key2 = "enterprise.import_history.backfilled2";
  const 日志二 = () => prisma.auditLog.findMany({ where: { entity: "Setting", entityId: key2 } });
  it("日志吞错 → 行不写、记号不写；重启后日志只 1 条，名单与计数一致，行与记号都写上", async () => {
    重置回填缓存();
    const 管 = await 建人("销管", "sales_mgr");
    const ps = [await 导入线索("管一", { 负责人: 管.id }), await 导入线索("管二", { 负责人: 管.id })];
    await 导入标记回填一次();
    重置回填缓存();
    const 坏 = vi.spyOn(prisma.auditLog, "create").mockRejectedValueOnce(new Error("磁盘满"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 导入标记回填二一次()).toBe(0);
    错.mockRestore(); 坏.mockRestore();
    expect(await 日志二()).toHaveLength(0);
    for (const p of ps) expect((await 读(p.id)).importTodo).toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: key2 } })).toBeNull();
    重置回填缓存();
    expect(await 导入标记回填二一次()).toBe(2);
    const 行 = await 日志二();
    expect(行).toHaveLength(1);
    const 明细 = JSON.parse(行[0].detail!);
    expect([...明细.名单.导入的].sort()).toEqual(ps.map((p) => p.id).sort());
    expect(明细.名单.导入的).toHaveLength(明细.改后.导入的);
    expect(明细.名单.卡着的).toHaveLength(明细.改后.卡着的);
    for (const p of ps) expect((await 读(p.id)).importTodo).toBe("待认领");
    expect(await prisma.setting.findUnique({ where: { key: key2 } })).not.toBeNull();
  });
  it("日志已写、行与记号没写成（中途挂）→ 重启不再插日志，照常补写行与记号", async () => {
    重置回填缓存();
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 导入线索("管三", { 负责人: 管.id });
    await 导入标记回填一次();
    重置回填缓存();
    const 坏 = vi.spyOn(prisma.project, "updateMany").mockRejectedValueOnce(new Error("库忙"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 导入标记回填二一次()).toBe(0);
    错.mockRestore(); 坏.mockRestore();
    expect(await 日志二()).toHaveLength(1);
    expect((await 读(p.id)).importTodo).toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: key2 } })).toBeNull();
    重置回填缓存();
    expect(await 导入标记回填二一次()).toBe(1);
    expect(await 日志二()).toHaveLength(1);
    expect((await 读(p.id)).importTodo).toBe("待认领");
    expect(await prisma.setting.findUnique({ where: { key: key2 } })).not.toBeNull();
  });
  it("日志写好后写行失败 → 中间新导入一条非销售负责人的线索 → 重启后它仍为空，已标的行与日志名单逐个一致", async () => {
    重置回填缓存();
    const 管 = await 建人("销管", "sales_mgr");
    const ps = [await 导入线索("管四", { 负责人: 管.id }), await 导入线索("管五", { 负责人: 管.id })];
    await 导入标记回填一次();
    重置回填缓存();
    const 坏 = vi.spyOn(prisma.project, "updateMany").mockRejectedValueOnce(new Error("库忙"));
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 导入标记回填二一次()).toBe(0);
    错.mockRestore(); 坏.mockRestore();
    expect(await 日志二()).toHaveLength(1);
    const 后来 = await 导入线索("管六后来", { 负责人: 管.id });
    await prisma.project.update({ where: { id: 后来.id }, data: { importedAt: new Date() } }); // 让重算会标上它、按日志补写不会
    重置回填缓存();
    expect(await 导入标记回填二一次()).toBe(2);
    expect((await 读(后来.id)).importTodo).toBeNull();
    const 明细 = JSON.parse((await 日志二())[0].detail!);
    const 标了 = (await prisma.project.findMany({ where: { importTodo: { not: null } }, select: { id: true } })).map((r) => r.id).sort();
    expect(标了).toEqual([...明细.名单.导入的, ...明细.名单.卡着的].sort());
    expect(标了).toEqual(ps.map((p) => p.id).sort());
  });
});

describe("六 卡着的线索里负责人不带销售角色的归待认领", () => {
  const 建档 = 北京时刻("2026-11-05 11:00");
  /** 负责人自己新建的线索项目 + 建档那一条首条沟通（withProjectCreate），不是导入的 */
  async function 卡着线索(名: string, 负责人: string, 首条内容 = "电话联系了客户，确认了采购时间和预算") {
    const c = await prisma.customer.create({ data: { name: 名, phone: `138${String(++手机序).padStart(8, "0")}`, salesOwnerId: 王.id } });
    const p = await prisma.project.create({ data: { customerId: c.id, name: 名, phase: "线索", node: "潜客培育", ownerId: 负责人, creatorId: 负责人, createdAt: 建档 } });
    const f = await prisma.followUp.create({ data: { type: "CALL", title: "电话", content: 首条内容, customerId: c.id, ownerId: 负责人, occurredAt: 建档, createdAt: 建档 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "潜客培育", withProjectCreate: true } });
    return p;
  }
  it("只有建档首条的不带销售角色负责人 → 卡着待认领；销售负责人、首条是占位词、之后又记过沟通的、导入的（已被第一支带走）不进这一支", async () => {
    const 管 = await 建人("销管", "sales_mgr");
    const 渠 = await 建人("渠运", "channel_ops");
    const 卡1 = await 卡着线索("卡1", 管.id), 卡2 = await 卡着线索("卡2", 渠.id);
    const 销 = await 卡着线索("销售的", 王.id);
    const 占 = await 卡着线索("占位", 管.id, "跟进");
    const 跟 = await 卡着线索("跟过", 管.id);
    await prisma.followUp.create({ data: { type: "CALL", title: "又打了", content: "再次电话沟通，客户要看样品和报价", customerId: 跟.customerId, ownerId: 管.id, occurredAt: new Date(建档.getTime() + 86_400_000), createdAt: new Date(建档.getTime() + 86_400_000) } });
    const 导 = await 导入线索("导入的", { 负责人: 管.id });
    await 记沟通(导.customerId, 管.id); // 导入的但已有沟通 → 第一支里是「有沟通不进动态」，这里卡着判不到它（不是 10-31 后建 + 首条）
    await 导入标记回填();
    // 卡着建于起点设置读不到：回填二先不跑（抛错，不写）；换回后照常
    注入待认领起点({ 卡着建于: null });
    await expect(导入标记回填二({ dryRun: true })).rejects.toThrow("enterprise.import_stuck_since");
    注入待认领起点();
    expect(await 导入标记回填二({ dryRun: true })).toMatchObject({ 卡着的: 2, 导入的: 1 });
    expect(await 导入标记回填二()).toMatchObject({ 卡着的: 2 });
    expect(await 读(卡1.id)).toMatchObject({ importTodo: "卡着待认领", importedAt: null });
    expect(await 读(卡2.id)).toMatchObject({ importTodo: "卡着待认领" });
    for (const x of [销, 占, 跟]) expect((await 读(x.id)).importTodo).toBeNull();
    expect((await 待认领的ids([await 读(卡1.id), await 读(卡2.id), await 读(销.id)])).size).toBe(2);
    expect((await 各人待认领数([管.id]))[管.id]).toBe(1);
    expect(await 持有数(prisma, 管.id)).toBe(3); // 占位、跟过、导入但已有沟通的那三条还算持有
  });
  it("之后任何人记了有效沟通 / 负责人推进节点就撤；建档首条本身不会把它撤掉", async () => {
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 卡着线索("卡1", 管.id), q = await 卡着线索("卡2", 管.id);
    await 导入标记回填();
    await 导入标记回填二();
    expect((await 待认领的ids([await 读(p.id), await 读(q.id)])).size).toBe(2);
    await 记沟通(p.customerId, 管.id);
    expect((await 待认领的ids([await 读(p.id), await 读(q.id)])).size).toBe(1);
    await prisma.projectNodeLog.create({ data: { projectId: q.id, userId: 管.id, kind: "node", fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "初次沟通" } });
    expect((await 待认领的ids([await 读(p.id), await 读(q.id)])).size).toBe(0);
  });
  it("覆盖关系：既是导入的又卡着的，只算第一支（待认领）一次，不重复计", async () => {
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 卡着线索("既导入又卡着", 管.id);
    await prisma.project.update({ where: { id: p.id }, data: { importedAt: 建档 } });
    await 导入标记回填();
    const 报 = await 导入标记回填二();
    expect(报).toMatchObject({ 导入的: 1, 卡着的: 0, 卡着其中已是导入的: 1 });
    expect(await 读(p.id)).toMatchObject({ importTodo: "待认领" });
  });
  it("总开关关着：两个记号都先写好也不动（二一次返 0、行不变、不写第二次记号）；打开后清掉第二次记号，二一次能跑", async () => {
    const 重置 = () => {
      (globalThis as unknown as { __entImportMarkFill?: unknown }).__entImportMarkFill = undefined;
      (globalThis as unknown as { __entImportMarkFill2?: unknown }).__entImportMarkFill2 = undefined;
    };
    const 管 = await 建人("销管", "sales_mgr");
    const p = await 卡着线索("开关关时二一次", 管.id);
    await setSetting("enterprise.import_history.backfilled", new Date().toISOString()); // 第一次回填算做完
    vi.stubEnv("CRM_IMPORT_BACKFILL", "0");
    重置();
    const 前 = await 读(p.id);
    expect(await 导入标记回填一次()).toBe(0);
    expect(await 导入标记回填二一次()).toBe(0);
    expect(await 读(p.id)).toEqual(前);
    expect(await getSetting("enterprise.import_history.backfilled2")).toBeFalsy();
    expect(await prisma.auditLog.count({ where: { entity: "Setting", entityId: "enterprise.import_history.backfilled2" } })).toBe(0);
    vi.stubEnv("CRM_IMPORT_BACKFILL", "1");
    重置();
    expect(await 导入标记回填二一次()).toBe(1);
    expect(await 读(p.id)).toMatchObject({ importTodo: "卡着待认领" });
    重置();
    expect(await 导入标记回填二一次()).toBe(0); // 有记号，开着也不重跑
  });
});

describe("启动回填总开关 CRM_IMPORT_BACKFILL（默认关）", () => {
  const 重置 = () => {
    (globalThis as unknown as { __entImportMarkFill?: unknown }).__entImportMarkFill = undefined;
    (globalThis as unknown as { __entImportMarkFill2?: unknown }).__entImportMarkFill2 = undefined;
  };
  it("开关关（没设 / 不是 1）：两次回填都不跑，项目行不变、没日志、没记号；打开后还能跑一次", async () => {
    for (const 值 of [undefined, "", "0"]) {
      vi.stubEnv("CRM_IMPORT_BACKFILL", 值 as string);
      if (值 === undefined) delete process.env.CRM_IMPORT_BACKFILL;
      重置();
      const p = await 导入线索("甲");
      const 前 = await 读(p.id);
      expect(await 导入标记回填一次()).toBe(0);
      expect(await 导入标记回填二一次()).toBe(0);
      expect(await 读(p.id)).toEqual(前);
      expect(await prisma.auditLog.count({ where: { entity: "Setting" } })).toBe(0);
      expect(await prisma.setting.count({ where: { key: { in: ["enterprise.import_history.backfilled", "enterprise.import_history.backfilled2"] } } })).toBe(0);
      await prisma.project.deleteMany({});
    }
    vi.stubEnv("CRM_IMPORT_BACKFILL", "1");
    重置();
    await 导入线索("乙");
    expect(await 导入标记回填一次()).toBe(1);
    expect(await prisma.setting.count({ where: { key: "enterprise.import_history.backfilled" } })).toBe(1);
    重置();
    expect(await 导入标记回填一次()).toBe(0); // 开着也只跑一次
  });
  it("关着时只读展示不报错", async () => {
    vi.stubEnv("CRM_IMPORT_BACKFILL", "0");
    重置();
    await 导入线索("甲");
    expect(await 全部历史待补的ids()).toEqual([]);
    expect(await 各人历史待补数()).toEqual({});
  });
});

describe("E-604 四：带销售角色 = 销售，或实际承接分发的销管（取代 E-597 五）", () => {
  const 项目客户 = async (负责人: string) => {
    const c = await prisma.customer.create({ data: { name: `客${++手机序}`, phone: `137${String(手机序).padStart(8, "0")}`, salesOwnerId: 负责人 } });
    await prisma.project.create({ data: { customerId: c.id, name: `项${手机序}`, phase: "商机", node: "需求确认", ownerId: 负责人, creatorId: 负责人 } });
  };
  it("销售 → 留；销管三判据各中一条 → 留；三条都没中 → 待认领；纯管理员 / 其他角色 → 待认领", async () => {
    const 销 = await 建人("销", "sales");
    const 管分 = await 建人("管分", "sales_mgr"); // 被分配过
    await prisma.entLeadAssign.create({ data: { month: "2026-11", projectId: "p1", toUserId: 管分.id, byUserId: 王.id, way: "自动分配" } });
    const 管领 = await 建人("管领", "sales_mgr"); // 线索公海领过
    const 领项 = await 导入线索("领项", { 留痕: null });
    await prisma.projectNodeLog.create({ data: { projectId: 领项.id, userId: 管领.id, kind: "pool-claim", toOwnerId: 管领.id, toPhase: "线索", toNode: "潜客培育" } });
    const 管客领 = await 建人("管客领", "sales_mgr"); // 客户公海领过
    const 客 = await prisma.customer.create({ data: { name: "客领", phone: "13600000001", salesOwnerId: 王.id } });
    await prisma.customerClaim.create({ data: { customerId: 客.id, userId: 管客领.id } });
    const 管有 = await 建人("管有", "sales_mgr"); // 名下有客户和项目
    await 项目客户(管有.id);
    const 管无 = await 建人("管无", "sales_mgr"); // 三条都没中
    const 管半 = await 建人("管半", "sales_mgr"); // 只有客户、没有项目：第三条要两样都有，不算
    await prisma.customer.create({ data: { name: "半", phone: "13600000002", salesOwnerId: 管半.id } });
    const 渠 = await 建人("渠", "channel_ops");
    const 管理员 = await prisma.user.create({ data: { email: "adm@t", password: "x", name: "管理员", role: "ADMIN" } });
    await prisma.entMember.create({ data: { userId: 管理员.id, bizRole: "general_mgr" } });
    await 项目客户(渠.id); await 项目客户(管理员.id); // 纯管理员 / 渠运名下再多客户项目也不算
    await prisma.entLeadAssign.create({ data: { month: "2026-11", projectId: "p2", toUserId: 管理员.id, byUserId: 王.id } });
    const 人们 = { 销, 管分, 管领, 管客领, 管有, 管无, 管半, 渠, 管理员 };
    const 留 = await 带销售角色们(prisma, Object.values(人们).map((u) => u.id));
    expect(Object.entries(人们).filter(([, u]) => 留.has(u.id)).map(([k]) => k)).toEqual(["销", "管分", "管领", "管客领", "管有"]);
    // 回填一：按创建人分流
    for (const [k, u] of Object.entries(人们)) await 导入线索(`建-${k}`, { 创建人: u.id });
    const 报 = await 导入标记回填();
    expect(报).toMatchObject({ 创建人销售留原样: 5, 待认领: 4 });
    expect(报.取数时刻).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
  it("销管只有「被分配过」但是别人的：不算；删了的客户项目不算第三条", async () => {
    const 管 = await 建人("管", "sales_mgr");
    await prisma.entLeadAssign.create({ data: { month: "2026-11", projectId: "p", toUserId: 王.id, fromUserId: 管.id, byUserId: 管.id } }); // 他把别人分出去，不是接手人
    await 项目客户(管.id);
    await prisma.customer.updateMany({ where: { salesOwnerId: 管.id }, data: { deletedAt: new Date() } });
    expect((await 带销售角色们(prisma, [管.id])).has(管.id)).toBe(false);
  });
  it("公海领取只认接手人：管理者分给别人（userId=销管、toOwnerId=别人）不算销管承接；自己领（toOwnerId 空）算", async () => {
    const 分 = await 建人("分", "sales_mgr"); // 点按钮把线索从公海分给别人
    const 收 = await 建人("收", "sales_mgr"); // 被分到的人
    const 自 = await 建人("自", "sales_mgr"); // toOwnerId 空、自己领
    const 项 = await 导入线索("公海分", { 留痕: null });
    await prisma.projectNodeLog.create({ data: { projectId: 项.id, userId: 分.id, kind: "pool-claim", toOwnerId: 收.id, toPhase: "线索", toNode: "潜客培育" } });
    await prisma.projectNodeLog.create({ data: { projectId: 项.id, userId: 自.id, kind: "pool-claim", toOwnerId: null, toPhase: "线索", toNode: "潜客培育" } });
    const 留 = await 带销售角色们(prisma, [分.id, 收.id, 自.id]);
    expect([分, 收, 自].filter((u) => 留.has(u.id)).map((u) => u.id)).toEqual([收.id, 自.id]);
  });
  it("回填二：负责人是实际承接的销管 → 不归待认领；没承接的销管照旧归", async () => {
    const 承 = await 建人("承", "sales_mgr");
    await prisma.entLeadAssign.create({ data: { month: "2026-11", projectId: "p", toUserId: 承.id, byUserId: 王.id } });
    const 没 = await 建人("没", "sales_mgr");
    const 承项 = await 导入线索("承项", { 负责人: 承.id, 创建人: 赵.id });
    const 没项 = await 导入线索("没项", { 负责人: 没.id, 创建人: 赵.id });
    await 导入标记回填();
    expect(await 导入标记回填二()).toMatchObject({ 导入的: 1 });
    expect((await 读(承项.id)).importTodo).toBeNull();
    expect((await 读(没项.id)).importTodo).toBe("待认领");
  });
  it("回填二：销管名下只有这批线索、且有客户 → 算承接（第三条按字面，不排除这批本身）、不归待认领", async () => {
    const 管 = await 建人("管", "sales_mgr");
    const 客 = await prisma.customer.create({ data: { name: "客本批", phone: "13600000099", salesOwnerId: 管.id } });
    const 项 = await 导入线索("本批", { 负责人: 管.id, 创建人: 赵.id });
    await prisma.project.update({ where: { id: 项.id }, data: { customerId: 客.id } });
    await 导入标记回填();
    await 导入标记回填二();
    expect((await 读(项.id)).importTodo).toBeNull();
  });
  it("dryRun：只出名单数 + 取数时刻，不写库（两步都是）", async () => {
    const 管 = await 建人("管", "sales_mgr");
    const 渠 = await 建人("渠", "channel_ops");
    const a = await 导入线索("甲", { 创建人: 管.id });
    const b = await 导入线索("乙", { 负责人: 渠.id, 创建人: 赵.id });
    const 前 = Date.now();
    const 空 = await 导入标记回填({ dryRun: true });
    expect(空).toMatchObject({ 待认领: 1, 创建人销售留原样: 0 });
    expect(businessValueOf(空.取数时刻)).toBeGreaterThanOrEqual(前 - 1000);
    expect((await 读(a.id)).importedAt).toBeNull();
    expect((await 读(a.id)).importTodo).toBeNull();
    await 导入标记回填();
    const 空二 = await 导入标记回填二({ dryRun: true });
    expect(空二).toMatchObject({ 导入的: 1 });
    expect(空二.取数时刻).toMatch(/^\d{4}-/);
    expect((await 读(b.id)).importTodo).toBeNull();
  });
});
