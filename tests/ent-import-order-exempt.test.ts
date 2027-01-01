/**
 * 导入订单豁免节点必填（Even E-735 / E-737）：
 *   1. 订单阶段（phase = "订单"）且是导入来的项目（EntExternalRef(opportunity) ∪ EntImportRow ∪ source，且没在系统里被推进订单；不认 importBatch / importedAt）：
 *      - 手动推节点不拦（项目页改节点、看板拖动和预检、首页 AI 推节点）
 *      - 保存后自动推进照常（齐了自动推、不齐不推、不算被拦）
 *      - 项目页不列「还差」、有 result 也不列，展示灰字「导入的历史订单，不用补节点必填」
 *      - 必填试算不算进「会被拦」
 *   2. 销售愿意补的照样能补，留痕不变
 *   3. 交付结清硬门不放（尾款结算 + 勾尾款结清 + 勾验收通过或传验收报告）
 *   4. 不豁免：销售自建订单项目（即使手动写了 importedAt）；线索、商机阶段的导入项目
 *   5. 风险 a：生产备货 → 尾款结算 途中不会再固定一次或重算提成
 *   6. 新导入订单项目（试跑 + 写一批）自动适用
 */
import { afterAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
// 包一层只数调用，行为照旧（公海项目不该走到查库这一步）
vi.mock("@/lib/project-core/imported-db", async (原) => {
  const m = await 原<typeof import("@/lib/project-core/imported-db")>();
  return { ...m, 是导入项目: vi.fn(m.是导入项目) };
});
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 改节点 } from "@/lib/project/db"; import { 改项目 } from "@/lib/flows/edit-project";
import { 看板推进预检, 记完成节点被拦, 改项目节点 } from "@/app/(app)/projects/actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 试算必填 } from "@/lib/project/required-trial";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { 项目卡 } from "@/lib/agent/project-proposals";
import { 历史分析来源, 历史成交无合同来源, 重复咨询来源, 仅记录用来源 } from "@/lib/project-core/system-created";
import { 公海无负责人 } from "@/lib/project-core/pool-owner";
import { 是导入来源标记 } from "@/lib/project-core/imported";
import { 是导入项目, 导入项目ids } from "@/lib/project-core/imported-db";
import { 豁免节点必填, 项目按必填走 } from "@/lib/biz-core/required";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

/** 固定时钟（毫秒时间戳，不依赖真实今天） */
const 固定毫秒 = 1_800_000_000_000;
const 固定今 = () => new Date(固定毫秒);

const 推进规则 = (必填: Record<string, string[]>): 组织规则 => ({
  ...默认组织规则,
  节点推进: { 开: true, 必填, 生效于: null, 范围: "全部" },
});

let 乙: { id: string; name: string; role: string };
let 客户: string;
let 批次Id: string;

async function 建项目(补: Record<string, unknown> = {}) {
  return prisma.project.create({
    data: {
      name: "订单项目",
      customerId: 客户,
      ownerId: 乙.id,
      creatorId: 乙.id,
      phase: "订单",
      node: "生产备货",
      ...补,
    },
  });
}

async function 标对照(projectId: string, extId = projectId) {
  await prisma.entExternalRef.create({
    data: { source: "excel", entity: "opportunity", externalId: extId, targetId: projectId, fingerprint: "fp", written: "{}", raw: "{}" },
  });
}

async function 标导入行(projectId: string, kind = "create") {
  await prisma.entImportRow.create({
    data: { batchId: 批次Id, entity: "opportunity", externalId: projectId, targetId: projectId, kind, written: "{}" },
  });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 推进规则({
    潜客培育: ["金额"],
    痛点挖掘: ["金额"],
    合同审批: ["合同金额"],
    生产备货: ["备货状态"],
    物流运输: ["物流单号"],
  }));
  const u = await prisma.user.create({ data: { email: "yi@x", name: "乙", title: "销售", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: 乙.id };
  客户 = (await prisma.customer.create({ data: { name: "测试客户甲", phone: "13800000001", salesOwnerId: 乙.id } })).id;
  批次Id = (await prisma.entImportBatch.create({ data: { source: "excel", status: "done", userId: 乙.id } })).id;
});

afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("导入订单豁免节点必填（各入口一致）", () => {
  it("风险 a：从生产备货一路推到尾款结算途中，提成不会再固定一次或重算", async () => {
    const p = await 建项目({ phase: "订单", node: "生产备货", amount: 10000, contractAmount: 12000, source: 历史成交无合同来源 });
    const 固定时刻 = new Date(固定毫秒 - 30 * 86_400_000);
    await prisma.entCommission.create({
      data: {
        projectId: p.id,
        basePrice: 8000,
        fixedAt: 固定时刻,
        fixedDeal: 12000,
        fixedBase: 8000,
        fixedRateBase: 2,
        fixedRatePremium: 30,
        fixedTotal: 1360,
      },
    });
    // 即使之后金额变过、也从生产备货推到物流运输、安装实施、交付验收、尾款结算，已固定提成原封不动
    await prisma.project.update({ where: { id: p.id }, data: { contractAmount: 20000 } });
    for (const node of ["物流运输", "安装实施", "交付验收", "尾款结算"]) {
      expect(await 改节点(乙, p.id, { phase: "订单", node, result: null })).toMatchObject({ ok: true });
    }
    const c = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: p.id } });
    expect(c.fixedAt?.toISOString()).toBe(固定时刻.toISOString());
    expect(c.fixedDeal).toBe(12000);
    expect(c.fixedTotal).toBe(1360);

    // 另一单有底价但 fixedAt 为空（比如进订单后才补过、或未固定），订单阶段内推节点也不会触发固定
    const p2 = await 建项目({ phase: "订单", node: "生产备货", amount: 10000, source: 历史成交无合同来源 });
    await prisma.entCommission.create({ data: { projectId: p2.id, basePrice: 8000 } });
    for (const node of ["物流运输", "安装实施", "交付验收", "尾款结算"]) {
      expect(await 改节点(乙, p2.id, { phase: "订单", node, result: null })).toMatchObject({ ok: true });
    }
    const c2 = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: p2.id } });
    expect(c2.fixedAt).toBeNull();
    expect(c2.fixedTotal).toBeNull();
  });

  it("手动推节点（项目页改节点 / 看板预检 / 记被拦 / 首页AI）：导入订单缺必填不拦、不记拦截记录", async () => {
    const p = await 建项目({ phase: "订单", node: "生产备货" }); // 缺 stockStatus
    await 标对照(p.id);

    // 1. 看板推进预检
    const 预 = await 看板推进预检(p.id, { phase: "订单", node: "物流运输" });
    expect(预).toEqual({ ok: true, 还差: [] });

    // 2. 记完成节点被拦：不写拦截记录
    await 记完成节点被拦(p.id);
    expect(await prisma.entRequiredBlock.count({ where: { projectId: p.id } })).toBe(0);

    // 3. 项目页加载不列「还差」、带灰字标记
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBe(true);

    // 4. 手动推进（项目页 / 看板）不拦
    const r = await 改项目节点(p.id, { phase: "订单", node: "物流运输", result: null }, null, null, "完成节点");
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("物流运输");

    // 5. 首页 AI 推节点同样不拦（物流运输缺物流单号，推到安装实施）
    const 卡: 项目卡 = {
      id: "ai1", kind: "project_node", customerId: 客户, customerName: "测试客户甲",
      targetId: p.id, targetName: p.name, 目标: "安装实施",
      到: { phase: "订单", node: "安装实施" }, 从阶段: "订单", 原因: "", 异常类别: "", 异常类别们: [], reason: "推进",
    };
    const ai = await 做项目卡(卡, { ...乙, role: "SALES" }, DEFAULT_BUSINESS);
    expect(ai).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("安装实施");
    expect(await prisma.entRequiredBlock.count({ where: { projectId: p.id } })).toBe(0);
  });

  it("是导入项目单测：EntExternalRef(opportunity) ∪ EntImportRow ∪ source，不认 importBatch / importedAt、不豁免在系统里推进订单的", async () => {
    const 仅标记 = await 建项目({ name: "仅importedAt", importedAt: 固定今() });
    const 重复 = await 建项目({ name: "重复咨询", source: 重复咨询来源 });
    const 仅记 = await 建项目({ name: "仅记录", source: 仅记录用来源 });
    const 批次 = await 建项目({ name: "带批次", importBatch: "batch-1" });
    const 补建 = await 建项目({ name: "补建批次订单", importBatch: "fill-nurture-batch" });
    const x147 = await 建项目({ name: "x147订单", importBatch: "x147-record-only" });
    const 推进来 = await 建项目({ name: "商机后推进订单", phase: "商机", node: "方案报价", source: 历史分析来源 });
    await 标对照(推进来.id);
    await prisma.project.update({ where: { id: 推进来.id }, data: { phase: "订单", node: "生产备货" } });
    await prisma.projectNodeLog.create({ data: { projectId: 推进来.id, userId: 乙.id, fromPhase: "商机", fromNode: "方案报价", toPhase: "订单", toNode: "生产备货" } });
    const 导入建 = await 建项目({ name: "导入建项目留痕" });
    await 标对照(导入建.id);
    await prisma.projectNodeLog.create({ data: { projectId: 导入建.id, userId: 乙.id, toPhase: "订单", toNode: "生产备货" } });
    const 史源 = await 建项目({ name: "历史分析", source: 历史分析来源 });
    const 无合 = await 建项目({ name: "历史无合同", source: 历史成交无合同来源 });
    const 对照 = await 建项目({ name: "挂对照" });
    await 标对照(对照.id);
    const 导行 = await 建项目({ name: "挂导入行" });
    await 标导入行(导行.id);

    expect(是导入来源标记(仅标记)).toBe(false);
    expect(是导入来源标记(重复)).toBe(false);
    expect(是导入来源标记(仅记)).toBe(false);
    expect(是导入来源标记(批次)).toBe(false);
    expect(是导入来源标记(史源)).toBe(true);
    expect(是导入来源标记(无合)).toBe(true);

    expect(await 是导入项目(prisma, 仅标记)).toBe(false);
    expect(await 是导入项目(prisma, 重复)).toBe(false);
    expect(await 是导入项目(prisma, 仅记)).toBe(false);
    expect(await 是导入项目(prisma, 批次)).toBe(false);
    expect(await 是导入项目(prisma, 补建)).toBe(false);
    expect(await 是导入项目(prisma, x147)).toBe(false);
    expect(await 是导入项目(prisma, 推进来)).toBe(false);
    expect(await 是导入项目(prisma, 导入建)).toBe(true);
    expect(await 是导入项目(prisma, 史源)).toBe(true);
    expect(await 是导入项目(prisma, 无合)).toBe(true);
    expect(await 是导入项目(prisma, 对照)).toBe(true);
    expect(await 是导入项目(prisma, 导行)).toBe(true);

    const 集 = await 导入项目ids(prisma, [仅标记, 重复, 仅记, 批次, 补建, x147, 推进来, 导入建, 史源, 无合, 对照, 导行]);
    expect(集.has(仅标记.id)).toBe(false);
    expect(集.has(重复.id)).toBe(false);
    expect(集.has(仅记.id)).toBe(false);
    expect(集.has(批次.id)).toBe(false);
    expect(集.has(补建.id)).toBe(false);
    expect(集.has(x147.id)).toBe(false);
    expect(集.has(推进来.id)).toBe(false);
    expect(集.has(导入建.id)).toBe(true);
    expect(集.has(史源.id)).toBe(true);
    expect(集.has(无合.id)).toBe(true);
    expect(集.has(对照.id)).toBe(true);
    expect(集.has(导行.id)).toBe(true);

    const r = 推进规则({ 生产备货: ["备货状态"], 潜客培育: ["金额"] });
    expect(豁免节点必填({ phase: "订单", 导入的: true })).toBe(true);
    expect(豁免节点必填({ phase: "线索", 导入的: true })).toBe(false);
    expect(豁免节点必填({ phase: "商机", 导入的: true })).toBe(false);
    expect(豁免节点必填({ phase: "订单", 导入的: false })).toBe(false);
    expect(项目按必填走(r, { node: "生产备货", createdAt: 固定今(), phase: "订单", 导入的: true })).toBe(false);
    expect(项目按必填走(r, { node: "生产备货", createdAt: 固定今(), phase: "订单", 导入的: false })).toBe(true);
    expect(项目按必填走(r, { node: "潜客培育", createdAt: 固定今(), phase: "线索", 导入的: true })).toBe(true);
  });

  it("脚本补录的历史订单（没有导入对照，建项目留痕直接落在订单）也豁免；建在线索 / 后来推进到订单的、转让留痕不算", async () => {
    const 痕 = (projectId: string, 补: Record<string, unknown>) => prisma.projectNodeLog.create({ data: { projectId, userId: 乙.id, toPhase: "订单", toNode: "生产备货", at: 固定今(), ...补 } });
    const [补录, 推来, 转让, 无痕] = [await 建项目(), await 建项目(), await 建项目(), await 建项目()];
    await 痕(补录.id, {});
    await 痕(推来.id, { toPhase: "线索", toNode: "潜客培育" });
    await 痕(推来.id, { fromPhase: "商机", fromNode: "方案报价" });
    await 痕(转让.id, { kind: "transfer" });
    const 全 = [补录, 推来, 转让, 无痕];
    expect([...(await 导入项目ids(prisma, 全))]).toEqual([补录.id]);
    for (const p of 全) expect(await 是导入项目(prisma, p)).toBe(p.id === 补录.id);
  });

  it("保存后自动推进照常（齐了自动推，不齐不推不算被拦）；销售愿意补能补、留痕不变", async () => {
    const p = await 建项目({ phase: "订单", node: "生产备货" });
    await 标导入行(p.id);

    // 不齐（改备注，没填 stockStatus）：正常保存，不自动推，不算被拦
    const 未齐 = await 编辑项目(p.id, { remark: "老单备注" });
    expect(未齐).toMatchObject({ ok: true });
    if (!未齐.ok || "移交" in 未齐) throw new Error("改备注应当直接存上，不该走移交");
    expect(未齐.自动推到).toBeUndefined();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("生产备货");
    expect(await prisma.entRequiredBlock.count({ where: { projectId: p.id } })).toBe(0);

    // 销售愿意补备货状态：保存并自动推进到「物流运输」，节点变更留痕照记
    const 齐 = await 改项目(乙, p.id, { stockStatus: "已备货" });
    expect(齐).toMatchObject({ ok: true, 自动推到: ["物流运输"] });
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(后.stockStatus).toBe("已备货");
    expect(后.node).toBe("物流运输");
    const logs = await prisma.projectNodeLog.findMany({ where: { projectId: p.id, kind: "node" } });
    expect(logs.some((l) => l.fromNode === "生产备货" && l.toNode === "物流运输")).toBe(true);
  });

  it("交付结清硬门不放：必须停在尾款结算 + 勾尾款结清 + 验收通过或验收报告", async () => {
    const p = await 建项目({ phase: "订单", node: "生产备货", source: 历史成交无合同来源 });

    // 不在尾款结算不能点交付结清
    const 跳 = await 改节点(乙, p.id, { phase: "订单", node: "生产备货", result: "交付结清" });
    expect(跳).toMatchObject({ ok: false, error: expect.stringContaining("尾款结算") });

    // 先豁免推到尾款结算
    for (const node of ["物流运输", "安装实施", "交付验收", "尾款结算"]) {
      expect(await 改节点(乙, p.id, { phase: "订单", node, result: null })).toMatchObject({ ok: true });
    }

    // 没勾尾款结清、没验收：照样拦
    const 未勾 = await 改节点(乙, p.id, { phase: "订单", node: "尾款结算", result: "交付结清" });
    expect(未勾).toMatchObject({ ok: false, error: expect.stringContaining("尾款结清") });

    // 勾了尾款结清 + 传验收报告：过硬门结清；已结清项目详情不列「还差」
    await prisma.project.update({ where: { id: p.id }, data: { balanceSettled: true } });
    await prisma.attachment.create({ data: { projectId: p.id, tag: "验收报告", name: "r.pdf", mime: "application/pdf", size: 10, sha256: "a" } });
    expect(await 改节点(乙, p.id, { phase: "订单", node: "尾款结算", result: "交付结清" })).toMatchObject({ ok: true });
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
  });

  it("不豁免范围：销售自建订单项目（即使手动填 importedAt）、导入的线索/商机项目", async () => {
    const 自建订单 = await 建项目({ name: "自建订单", phase: "订单", node: "生产备货", importedAt: 固定今() });
    const 导入线索 = await 建项目({ name: "导入线索", phase: "线索", node: "潜客培育", importBatch: "b1" });
    const 导入商机 = await 建项目({ name: "导入商机", phase: "商机", node: "痛点挖掘", source: 历史分析来源 });

    // 三个都拦
    expect(await 改节点(乙, 自建订单.id, { phase: "订单", node: "物流运输", result: null })).toMatchObject({ ok: false, error: expect.stringContaining("还差必填") });
    expect(await 改节点(乙, 导入线索.id, { phase: "线索", node: "线索验证", result: null })).toMatchObject({ ok: false, error: expect.stringContaining("还差必填") });
    expect(await 改节点(乙, 导入商机.id, { phase: "商机", node: "方案敲定", result: null })).toMatchObject({ ok: false, error: expect.stringContaining("还差必填") });

    // 看板预检也照拦
    expect(await 看板推进预检(自建订单.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: ["备货状态"] });
    expect(await 看板推进预检(导入线索.id, { phase: "线索", node: "线索验证" })).toEqual({ ok: true, 还差: ["预计成交金额"] });

    // 详情照列「还差」、不显示导入历史订单灰字
    for (const id of [自建订单.id, 导入线索.id, 导入商机.id]) {
      const 详 = await 读项目详情(乙 as never, id);
      if (详.种 !== "有") throw new Error("没读到");
      expect(详.props.p.必填?.还差.length).toBeGreaterThan(0);
      expect(详.props.p.导入订单豁免).toBeUndefined();
    }
  });

  it("必填试算不把导入订单算进「会被拦」，自建订单和导入线索/商机照算", async () => {
    const 导入订单 = await 建项目({ name: "导入订单", phase: "订单", node: "生产备货" });
    await 标对照(导入订单.id);
    const 自建订单 = await 建项目({ name: "自建订单", phase: "订单", node: "生产备货" });
    const 导入线索 = await 建项目({ name: "导入线索", phase: "线索", node: "潜客培育", importBatch: "b1" });

    const 旧 = 推进规则({});
    const 新 = 推进规则({ 潜客培育: ["金额"], 生产备货: ["备货状态"] });
    const 算 = await 试算必填(旧, 新);
    const ids = 算.前几条.map((x) => x.id);
    expect(ids).not.toContain(导入订单.id);
    expect(ids).toContain(自建订单.id);
    expect(ids).toContain(导入线索.id);
    expect(算.总数).toBe(2);
  });

  it("新导入订单项目（试跑 + 写一批）自动适用豁免", async () => {
    const 表们: 读出的表[] = [
      { 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "新导公司", "13800000099", "乙"]], 行号: [2], 提醒: [] },
      { 名: "商机.xlsx", 实体: "opportunity", 表头: ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额"], 行: [["O1", "C1", "新导订单", "生产备货", "", "5000"]], 行号: [2], 提醒: [] },
    ];
    const { 批次Id: 新批 } = await 试跑({ 来源: "excel", 用户Id: 乙.id, 表: 表们, 建议器: null });
    await 重新试跑(新批, { 默认负责人Id: 乙.id }, 乙.id);
    await 定这批业务线(新批, "外贸");
    const res = await 写一批(新批, { id: 乙.id, name: 乙.name });
    expect(res.完了).toBe(true);

    const 新单 = await prisma.project.findFirstOrThrow({ where: { name: "新导订单" } });
    expect(新单.phase).toBe("订单");
    expect(新单.node).toBe("生产备货");
    // 缺备货状态照样能手动推，预检不拦，详情不列还差
    expect(await 看板推进预检(新单.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: [] });
    expect(await 改节点(乙, 新单.id, { phase: "订单", node: "物流运输", result: null })).toMatchObject({ ok: true });
    const 详 = await 读项目详情(乙 as never, 新单.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBe(true);
  });

  it("非导入订单项目已结束（交付结清）：详情「还差」和基线一致（节点配了必填又缺着照列）", async () => {
    const p = await 建项目({ name: "自建结清订单", phase: "订单", node: "生产备货", result: "交付结清" }); // 缺 stockStatus
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    // 基线 b22bdbcb 上：必填差 = !公海 && 项目按必填走 ? 还差(...) ，结束的项目也照列
    expect(详.props.p.必填?.还差).toEqual(["备货状态"]);
    expect(详.props.p.导入订单豁免).toBeUndefined();
  });

  it("导入订单停在没配必填的节点：不下发灰字", async () => {
    const p = await 建项目({ name: "导入订单无必填", phase: "订单", node: "尾款结算", source: 历史成交无合同来源 });
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBeUndefined();
  });

  it("导入订单在公海：不走查库判导入（EntExternalRef / EntImportRow），不下发灰字、必填为 null", async () => {
    const p = await 建项目({ name: "公海导入订单", phase: "订单", node: "生产备货" }); // 无标记，只能靠查库认
    await 标对照(p.id);
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: 固定今(), ownerId: 公海无负责人 } });
    vi.mocked(是导入项目).mockClear();
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBeUndefined();
    expect(是导入项目).not.toHaveBeenCalled();
  });
});

// 1213A：E-735 / E-737 / E-738 原话逐条回扫补的用例（后来手改、财务收口、撤回留下、已结清）
describe("导入订单豁免：后续各种变化下仍按导入订单算", () => {
  it("销售后来手改过字段（金额、备注）的导入订单：仍豁免、仍能推、改动照常留痕", async () => {
    const p = await 建项目({ name: "导入后手改", phase: "订单", node: "生产备货" });
    await 标对照(p.id);
    await 标导入行(p.id);
    const 改 = await 编辑项目(p.id, { remark: "销售补的备注" });
    expect(改).toMatchObject({ ok: true });
    await prisma.project.update({ where: { id: p.id }, data: { amount: 123 } });
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBe(true);
    expect(await 改节点(乙, p.id, { phase: "订单", node: "物流运输", result: null })).toMatchObject({ ok: true });
  });

  it("财务收口后写了合同金额、或改标成「历史成交·无合同」：仍是导入订单，不变成新单、不重新拦必填", async () => {
    const p = await 建项目({ name: "财务收口", phase: "订单", node: "生产备货" });
    await 标对照(p.id);
    await prisma.project.update({ where: { id: p.id }, data: { contractAmount: 5000 } });
    expect(await 看板推进预检(p.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: [] });
    const q = await 建项目({ name: "无合同", phase: "订单", node: "生产备货", source: 历史成交无合同来源 });
    expect(await 看板推进预检(q.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: [] });
    await prisma.project.update({ where: { id: q.id }, data: { contractAmount: 8000 } });
    expect(await 看板推进预检(q.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: [] });
  });

  it("导入批次撤回时被「留下」的订单（EntImportRow.undo = 留下）：仍是导入订单，仍豁免", async () => {
    const p = await 建项目({ name: "撤回留下", phase: "订单", node: "生产备货" });
    await prisma.entExternalRef.create({ data: { source: "excel", entity: "opportunity", externalId: p.id, targetId: p.id, fingerprint: "fp", written: "{}", raw: "{}" } });
    await prisma.entImportRow.create({ data: { batchId: 批次Id, entity: "opportunity", externalId: p.id, targetId: p.id, kind: "create", written: "{}", undo: "留下" } });
    expect(await 是导入项目(prisma, p)).toBe(true);
    expect(await 看板推进预检(p.id, { phase: "订单", node: "物流运输" })).toEqual({ ok: true, 还差: [] });
  });

  it("已交付结清的导入订单：项目页不列「还差」、没有灰字；已结清的自建订单照旧列", async () => {
    const p = await 建项目({ name: "导入已结清", phase: "订单", node: "生产备货", result: "交付结清" });
    await 标对照(p.id);
    const 详 = await 读项目详情(乙 as never, p.id);
    if (详.种 !== "有") throw new Error("没读到");
    expect(详.props.p.必填).toBeNull();
    expect(详.props.p.导入订单豁免).toBeUndefined();
  });
});
