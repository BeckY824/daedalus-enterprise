/**
 * 平台结算批次和到账凭证的附件、首页 AI 问「没开票 / 没收款」时平台单按批次口径（T-1056）。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 清孤儿 } from "@/lib/attachments";
import { 附件上限字节, 每条最多 } from "@/lib/attachment-rules";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 主管: 人, 只读: 人, 财务: 人, 管: 人, 生产: 人, 发运: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 今 = 北京日(new Date(T0));
const 造人 = async (key: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  主管 = await 造人("up", "MANAGER", "sales_mgr");
  销售 = await 造人("s1", "SALES", "sales", { managerId: 主管.id });
  别人 = await 造人("s2", "SALES", "sales");
  只读 = await 造人("ro", "SALES", "admin");
  财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("pd", "SALES", "sales"); 发运 = await 造人("sh", "SALES", "sales");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  await prisma.projectExceptionCategory.createMany({ data: [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 项目 = async (名 = "编造订单", 补: Record<string, unknown> = {}) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", ...补 } });
  忘掉企业版范围();
  return p.id;
};
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
/** 单位万：订单金额按「万」原样当元存，算法不看单位 */
const 平台单 = async (额: number, 币 = "CNY", 名?: string, 补: Record<string, unknown> = {}) => {
  const id = await 项目(名 ?? `编造订单${额}`, 补);
  await 成(以(销售, () => 动.标平台单Action(id, true)));
  await 成(以(销售, () => 动.填订单金额Action(id, { amount: 额, currency: 币 })));
  return id;
};
const 建批 = async (ids: string[], 补: Record<string, unknown> = {}) => (await 成(以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: ids, ...补 })))) as { ok: true; id: string };
const 笔数 = (批: string) => prisma.entPlatformReceipt.count({ where: { settleId: 批 } });
const 到账 = async (批: string, 额: number) => {
  const 看到笔数 = await 笔数(批);
  const r = (await 成(以(财务, () => 动.登记到账Action(批, { amount: 额, currency: "CNY", paidAt: 今, 看到笔数 })))) as { ok: true; id: string };
  await 成(以(财务, () => 动.确认到账Action(r.id)));
};
/** 页面结清框里摆着的那几个数 */
const 看到 = async (批: string) => { const b = (await 以(财务, () => 动.读平台总账Action()))!.批次.find((x) => x.id === 批)!; return { 单数: b.订单.length, 应收: b.应收, 已收: b.已收 }; };
const 结清 = async (批: string) => { const 数 = await 看到(批); return 成(以(财务, () => 动.结清批次Action(批, 数))); };

const 附件夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-plat-att-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 附件夹;
afterAll(() => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR;
  else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(附件夹, { recursive: true, force: true });
});

type 挂 = { settleId: string } | { settleReceiptId: string };
const 参 = (x: 挂) => new URLSearchParams(x as Record<string, string>).toString();
const 传一个 = (u: 人, x: 挂, 名 = "到账回单.pdf", 长?: number) => 以(u, () => {
  const 体 = new TextEncoder().encode(`%PDF-1.4 ${名}`) as Uint8Array<ArrayBuffer>;
  return 传(new Request(`http://x/api/attachments?${参(x)}&name=${encodeURIComponent(名)}`, { method: "POST", body: 体, headers: { "Content-Type": "application/pdf", "Content-Length": String(长 ?? 体.byteLength) } }));
});
const 带编号 = (id: string) => ({ params: Promise.resolve({ id }) });
const 列出 = (u: 人, x: 挂) => 以(u, () => 列(new Request(`http://x/api/attachments?${参(x)}`)));
const 取一个 = (u: 人, id: string) => 以(u, () => 取(new Request(`http://x/api/attachments/${id}`), 带编号(id)));
const 删一个 = (u: 人, id: string) => 以(u, () => 删(new Request(`http://x/api/attachments/${id}`, { method: "DELETE" }), 带编号(id)));
const 传成 = async (u: 人, x: 挂, 名?: string) => {
  const r = await 传一个(u, x, 名);
  const j = (await r.json()) as { error?: string; 附件: { id: string } };
  expect(j.error).toBeUndefined();
  return j.附件.id;
};
const 批和到账 = async () => {
  const b = await 建批([await 平台单(20)]);
  const r = (await 成(以(财务, () => 动.登记到账Action(b.id, { amount: 5, currency: "CNY", paidAt: 今, 看到笔数: 0 })))) as { ok: true; id: string };
  return { 批: b.id, 账: r.id };
};

describe("批次和到账凭证附件", () => {
  it("财务和系统管理员能传、能看、能下、能删；到账凭证同时记到批次上", async () => {
    const { 批, 账 } = await 批和到账();
    const a = await 传成(财务, { settleId: 批 }, "对账单.pdf"), b = await 传成(财务, { settleReceiptId: 账 });
    await 传成(管, { settleId: 批 }, "补充.pdf");
    expect(await prisma.attachment.findUnique({ where: { id: b }, select: { settleId: true, settleReceiptId: true, projectId: true } })).toEqual({ settleId: 批, settleReceiptId: 账, projectId: null });
    for (const u of [财务, 管]) {
      expect((await (await 列出(u, { settleReceiptId: 账 })).json()).附件.map((x: { id: string }) => x.id)).toEqual([b]);
      // 批次一格只列批次自己的，到账凭证只在那笔到账下面
      expect((await (await 列出(u, { settleId: 批 })).json()).附件).toHaveLength(2);
      expect((await 取一个(u, a)).status).toBe(200);
      expect((await 取一个(u, b)).status).toBe(200);
    }
    expect((await 删一个(财务, b)).status).toBe(200);
    expect((await 删一个(管, a)).status).toBe(200);
    expect(await prisma.attachment.count({ where: { settleId: 批 } })).toBe(1);
  });
  it("已确认到账的凭证不能删、可以补传；先作废到账才删得掉；留痕写明到账凭证", async () => {
    const { 批, 账 } = await 批和到账();
    const a = await 传成(财务, { settleReceiptId: 账 });
    const 能删 = async () => (await 以(财务, () => 动.读平台总账Action()))!.批次.find((x) => x.id === 批)!.到账[0].能删凭证;
    expect(await 能删()).toBe(true);
    await 成(以(财务, () => 动.确认到账Action(账)));
    expect(await 能删()).toBe(false);
    const b = await 传成(财务, { settleReceiptId: 账 }, "补传.pdf");
    for (const u of [财务, 管]) for (const id of [a, b]) {
      const r = await 删一个(u, id);
      expect(r.status).toBe(403);
      expect((await r.json()).error).toBe("先作废这笔到账再删");
    }
    expect(await prisma.attachment.count({ where: { settleReceiptId: 账 } })).toBe(2);
    expect(fs.existsSync(path.join(附件夹, "attachments", a))).toBe(true);
    await 成(以(财务, () => 动.作废到账Action(账, "编造原因")));
    expect(await 能删()).toBe(true);
    expect((await 删一个(财务, a)).status).toBe(200);
    const 痕 = await prisma.auditLog.findFirst({ where: { entity: "Attachment", entityId: a, action: "delete" } });
    expect(痕?.summary).toContain("的到账凭证");
  });
  it("别人拿直链也打不开、传不了、删不掉", async () => {
    const { 批, 账 } = await 批和到账();
    const a = await 传成(财务, { settleId: 批 }), b = await 传成(财务, { settleReceiptId: 账 });
    for (const u of [销售, 别人, 主管, 只读, 生产, 发运]) {
      for (const x of [{ settleId: 批 }, { settleReceiptId: 账 }]) {
        expect((await 列出(u, x)).status, u.name).toBe(404);
        expect((await 传一个(u, x)).status, u.name).toBe(404);
      }
      for (const id of [a, b]) {
        expect((await 取一个(u, id)).status, u.name).toBe(404);
        expect((await 删一个(u, id)).status, u.name).toBe(404);
      }
    }
    expect(await prisma.attachment.count({ where: { settleId: 批 } })).toBe(2);
  });
  it("20MB、一批 100 个（连到账凭证一起数）；批次 / 到账不在、作废的传不上", async () => {
    const { 批, 账 } = await 批和到账();
    expect((await 传一个(财务, { settleId: 批 }, "大.pdf", 附件上限字节 + 1)).status).toBe(413);
    await prisma.attachment.createMany({ data: Array.from({ length: 每条最多 }, (_, i) => ({ settleId: 批, name: `${i}.pdf`, mime: "application/pdf", size: 1, sha256: "x" })) });
    for (const x of [{ settleId: 批 }, { settleReceiptId: 账 }]) expect((await 传一个(财务, x)).status).toBe(400);
    await prisma.attachment.deleteMany({ where: { settleId: 批 } });
    expect((await 传一个(财务, { settleId: "bucunzai" })).status).toBe(404);
    expect((await 传一个(财务, { settleReceiptId: "bucunzai" })).status).toBe(404);
    await 成(以(财务, () => 动.作废到账Action(账, "编造原因")));
    expect((await 传一个(财务, { settleReceiptId: 账 })).status).toBe(403);
    await 成(以(财务, () => 动.作废批次Action(批, "编造原因")));
    expect((await 传一个(财务, { settleId: 批 })).status).toBe(403);
  });
  it("清孤儿不误删：批次在（作废的也算）就留，批次没了满一天才清", async () => {
    const { 批, 账 } = await 批和到账();
    const a = await 传成(财务, { settleId: 批 }), b = await 传成(财务, { settleReceiptId: 账 });
    await 成(以(财务, () => 动.作废批次Action(批, "编造原因")));
    await 清孤儿(prisma, 附件夹, T0, true); await 清孤儿(prisma, 附件夹, T0 + 2 * 天, true);
    expect(await prisma.attachment.count({ where: { id: { in: [a, b] } } })).toBe(2);
    await prisma.entPlatformSettle.delete({ where: { id: 批 } });
    await 清孤儿(prisma, 附件夹, T0 + 3 * 天, true); await 清孤儿(prisma, 附件夹, T0 + 5 * 天, true);
    expect(await prisma.attachment.count({ where: { id: { in: [a, b] } } })).toBe(0);
  });
  it("开关关着：新挂法不认，传过的也打不开；项目附件照旧", async () => {
    const { 批 } = await 批和到账();
    const a = await 传成(财务, { settleId: 批 });
    await 开(false);
    for (const u of [财务, 管]) {
      expect((await 列出(u, { settleId: 批 })).status).toBe(404);
      expect((await 传一个(u, { settleId: 批 })).status).toBe(404);
      expect((await 取一个(u, a)).status).toBe(404);
      expect((await 删一个(u, a)).status).toBe(404);
    }
    expect(await prisma.attachment.count({ where: { id: a } })).toBe(1);
  });
});

describe("首页 AI 问没开票、没收款：平台单按批次口径", () => {
  const 查 = async (u: 人, 字段: string, 值: boolean | number = false, 补: Record<string, unknown> = { 只计数: true }) => {
    const b = await getBusiness();
    const ctx: ToolContext = { userId: u.id, userName: u.name, b, recordOffset: 0, proposals: [] };
    const r = await 以(u, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 条件: [{ 字段, 运算: "等于", 值 }], ...补 }, ctx));
    return { ...(r.data as { 总数: number; 平台单?: unknown; 项目?: { 名称?: string }[] }), summary: r.summary, 全: JSON.stringify(r.data) };
  };
  /** 一张普通单 + 三张平台单：没进批次的、批次开了票没结清的、批次结清了没开票的 */
  const 造 = async () => {
    const 零 = { invoicedAmount: 0 }; // 单上开票金额记 0：关着时四单都算「没开票」
    await 项目("编造普通单", 零);
    await 平台单(10, "CNY", "编造平台单没进批", 零);
    const 开了 = await 建批([await 平台单(20, "CNY", "编造平台单开了票", 零)]);
    await 成(以(财务, () => 动.填开票Action(开了.id, 20)));
    const 清了 = await 建批([await 平台单(30, "CNY", "编造平台单结清了", 零)]);
    await 到账(清了.id, 30); await 结清(清了.id);
    忘掉企业版范围();
  };

  it("没开票：平台单不进这个数、不列出来，另给个数；批次开没开只告诉财务和系统管理员", async () => {
    await 造();
    for (const u of [财务, 管]) {
      const r = await 查(u, "已开票金额", 0);
      expect(r.总数, u.name).toBe(1);
      expect(r.平台单, u.name).toMatchObject({ 个数: 3, 批次还没开票: 2, 批次已开票: 1 });
      expect(r.summary).toContain("平台单");
    }
    const r = await 查(销售, "已开票金额", 0, {});
    expect(r.总数).toBe(1);
    expect(r.平台单).toMatchObject({ 个数: 3 });
    expect(r.平台单).not.toHaveProperty("批次还没开票");
    expect(r.全).not.toContain("编造平台单");
  });
  it("没收款（尾款结清）：按批次结清分开数", async () => {
    await 造();
    for (const u of [财务, 销售]) {
      const r = await 查(u, "是否尾款结清");
      expect(r.总数, u.name).toBe(1);
      expect(r.平台单, u.name).toMatchObject({ 个数: 3, 批次还没结清: 2, 批次已结清: 1 });
    }
  });
  it("限线的人按名字查、对上的只有平台单：算找到，不再另说没查到；对不上的照说", async () => {
    await 造();
    await prisma.entMember.update({ where: { userId: 别人.id }, data: { line: "内贸" } });
    await setSetting("enterprise.pool_by_line.on", true);
    invalidateSettingsCache(); 忘掉企业版范围();
    const b = await getBusiness();
    const 按名查 = async (词: string) => {
      const ctx: ToolContext = { userId: 别人.id, userName: 别人.name, b, recordOffset: 0, proposals: [] };
      const r = await 以(别人, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: 词 }], 分组: "是否尾款结清" }, ctx));
      return r as { 按名?: { 找到: boolean }; data: Record<string, unknown> };
    };
    const 有 = await 按名查("编造平台单");
    expect(有.data.平台单).toMatchObject({ 个数: 3 });
    expect(有.按名?.找到).toBe(true);
    expect(有.data).not.toHaveProperty("别线没找到");
    const 无 = await 按名查("编造查无此单");
    expect(无.按名?.找到).toBe(false);
    expect(无.data).toHaveProperty("别线没找到");
  });
  it("只数本来看得到的；不问开票收款的不变；开关关着照旧", async () => {
    await 造();
    // 项目全员可见：别的销售数得到这几单（和他平时查项目一样），但不带批次开没开票
    const 别 = await 查(别人, "已开票金额", 0);
    expect(别.总数).toBe(1);
    expect(别.平台单).toMatchObject({ 个数: 3 });
    expect(别.平台单).not.toHaveProperty("批次还没开票");
    // 别的条件照样收窄平台单的个数，不是全库数
    const 窄 = await 查(别人, "已开票金额", 0, { 条件: [{ 字段: "已开票金额", 运算: "等于", 值: 0 }, { 字段: "项目名称", 运算: "包含", 值: "开了票" }], 只计数: true });
    expect(窄.总数).toBe(0);
    expect(窄.平台单).toMatchObject({ 个数: 1 });
    const b = await getBusiness();
    const 全 = await 以(财务, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 只计数: true }, { userId: 财务.id, userName: 财务.name, b, recordOffset: 0, proposals: [] }));
    expect(全.data).toMatchObject({ 总数: 4 });
    expect(全.data).not.toHaveProperty("平台单");
    await 开(false);
    const 关 = await 查(财务, "已开票金额", 0);
    expect(关.总数).toBe(4);
    expect(关.平台单).toBeUndefined();
  });
});
