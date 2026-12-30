/**
 * 开票页导入核对表（T-0611）：上传接口、预览、确认、分段写、撤回、没写完的批次，和谁能用。
 * 比对、写入、撤回本身在 ent-recon-import / ent-recon-write 里核，这里只核页面多出来的这一层。数据都是编的，不连网。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as unknown, 视图: false }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不能导" } : null) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 不能导入话, 首批不确认话, 白底改过话 } from "@/packs/finance/lib/recon-import";
import { 写核对批次, 断了毫秒 } from "@/packs/finance/lib/recon-batch";
import { 预览核对表, 确认核对表, 列核对批次, 还有更早写完的, 换了表话, 固定变多话, 表太大话, 表大小上限, type 核对预览 } from "@/packs/finance/lib/recon-page";
import { 写核对表一段, 撤核对表一段 } from "@/packs/finance/ui/invoicing/recon-actions";
import { POST } from "@/app/api/invoicing/recon/route";
import { 造核对数据, 造人, 拨, 填表, 开关们, 北京, type 人, type 填 } from "./helpers/recon-seed";

const 原开票财务 = [...开票列表财务];
let 管: 人, 财务: 人, 销售: 人;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(北京(30, 9));
  await resetDb();
  invalidateSettingsCache();
  mocks.视图 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  ({ 管, 财务, 销售 } = await 造核对数据());
  开票列表财务.add(财务.id);
  忘掉企业版范围();
});
afterEach(async () => { await 拨(); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); vi.useRealTimers(); });

const 是 = <T,>(u: 人, f: () => Promise<T>) => { mocks.user = u; return 以谁的身份(u.id, f); };
const 好 = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error((r as unknown as { error: string }).error); return r as Extract<T, { ok: true }>; };
const 表of = async (改: 填 = {}, 再改?: (们: 工作表[]) => 工作表[]) => 填表(写xlsx(好(await 是(管, () => 导出核对表(管, new Date()))).表们), 改, 再改);
const 预 = async (字节: Uint8Array, u = 财务, 选 = {}) => 好(await 是(u, () => 预览核对表(u, 字节, 选)));
const 看过of = (p: 核对预览) => ({ 看过: p.格们.filter((g) => g.结果 === "要写").map((g) => g.键), 摘要: p.摘要, 看过固定: p.会固定.map((x) => x.编号) });
const 确 = (字节: Uint8Array, p: 核对预览, u = 财务, 选 = {}) => 是(u, () => 确认核对表(u, 字节, 看过of(p), 选));
const 写完 = async (id: string, u = 财务) => 好(await 是(u, () => 写核对表一段(id)));
const 业务 = async () => JSON.stringify(await Promise.all([prisma.project.findMany({ orderBy: { id: "asc" } }), prisma.entCommission.findMany(), prisma.entProjectPayment.findMany({ orderBy: { id: "asc" } }), prisma.entProjectInvoice.findMany({ orderBy: { id: "asc" } }), prisma.entProjectContract.findMany({ orderBy: { id: "asc" } }), prisma.entImportBatch.count(), prisma.auditLog.count({ where: { action: { not: "export" } } })]));
const 四格: 填 = { 主表: { "o-jia": { 结算金额: 905 } }, 回款: { "p-1": { 回款金额: 110.1 } }, 发票: { "i-1": { 发票金额: 410 } }, 合同: { "k-1": { 合同金额: 1100 } } };
const 传 = async (u: 人 | null, 项: Record<string, string | Blob>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(项)) if (typeof v === "string") fd.append(k, v); else fd.append(k, v, "编造表.xlsx");
  const f = () => POST(new Request("http://x/api/invoicing/recon", { method: "POST", body: fd }));
  mocks.user = u;
  const r = u ? await 以谁的身份(u.id, f) : await f();
  return { 码: r.status, 体: (await r.json()) as Record<string, unknown> };
};
const 包 = (b: Uint8Array) => new Blob([b as BlobPart]);

describe("预览", () => {
  it("只出差异、不写库：每格从多少到多少、哪家哪单；空着的不算；底下的数对得上", async () => {
    const 字节 = await 表of(四格), 前 = await 业务();
    const p = await 预(字节);
    expect(await 业务()).toBe(前);
    expect(p.格们.map((g) => [g.页, g.字段, g.现, g.新, g.结果])).toEqual([["主表", "结算金额", "900.5", "905", "要写"], ["回款明细", "回款金额", "100.1", "110.1", "要写"], ["发票明细", "发票金额", "400", "410", "要写"], ["合同明细", "合同金额", "1000", "1100", "要写"]]);
    expect(p.格们.every((g) => g.客户.includes("编造客户") && g.订单 === "编造o-jia")).toBe(true);
    expect(p.计数).toMatchObject({ 要写: 4, 单: 1 });
  });
  it("系统里改过的单列、写明现在是多少；白底被改的整行列出；已经一样的只算数", async () => {
    const 字节 = await 表of({ ...四格, 主表: { "o-jia": { 结算金额: 905 }, "o-bing": { "!居间费": 21, 居间费: 30 } } });
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 120 } });
    await prisma.entProjectInvoice.update({ where: { id: "i-1" }, data: { amount: 410 } });
    const p = await 预(字节);
    expect(p.格们.find((g) => g.字段 === "回款金额")).toMatchObject({ 结果: "以系统为准", 原: "100.1", 现: "120", 新: "110.1" });
    expect(p.格们.some((g) => g.字段 === "发票金额")).toBe(false);
    expect(p.计数).toMatchObject({ 要写: 2, 已是: 1, 以系统为准: 1 });
    expect(p.整行不写).toEqual([expect.objectContaining({ 页: "主表", 订单: "编造o-bing", 因: 白底改过话 })]);
  });
  it("不是核对表、改过表头：整张不收，说原因", async () => {
    expect(await 是(财务, () => 预览核对表(财务, new Uint8Array([1, 2, 3])))).toMatchObject({ ok: false });
    const 坏 = await 表of({}, (们) => 们.map((t, i) => (i ? t : { ...t, 表头: t.表头.map((h) => (h === "合同金额" ? "合同额" : h)) })));
    expect(await 是(财务, () => 预览核对表(财务, 坏))).toMatchObject({ ok: false, error: expect.stringContaining("导出") });
  });
});

describe("确认写入", () => {
  it("写的就是预览的那些，再传同一张 0 处要改；重复点确认只开一批、不重复写", async () => {
    const 字节 = await 表of(四格), p = await 预(字节);
    const 两 = await Promise.all([确(字节, p), 确(字节, p)]);
    expect(两.filter((r) => r.ok && r.批次Id)).toHaveLength(1);
    expect(两.filter((r) => !r.ok)).toHaveLength(1);
    const id = 两.map((r) => (r.ok ? r.批次Id : null)).find(Boolean)!;
    expect(await 写完(id)).toMatchObject({ 完了: true, 没写: [] });
    expect(await prisma.project.findUnique({ where: { id: "o-jia" } })).toMatchObject({ settleAmount: 905 });
    expect((await 预(字节)).计数.要写).toBe(0);
    expect(好(await 确(字节, p)).批次Id).toBeNull();
    expect(await prisma.entImportBatch.count()).toBe(1);
    expect(await 写完(id)).toMatchObject({ 完了: true }); // 写完了再调：只回结果
    expect(await prisma.auditLog.count({ where: { action: "recon-import" } })).toBe(1);
  });
  it("预览之后又被人改的那格跳过、列出，别的照写", async () => {
    const 字节 = await 表of(四格), p = await 预(字节);
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 120 } });
    const r = 好(await 确(字节, p));
    expect((await 写完(r.批次Id!)).另没写).toMatchObject({ 格: 1, 行: 0, 格们: [{ 页: "回款", 字段: "回款金额", 因: expect.stringContaining("改过") }] });
    expect(await prisma.entProjectPayment.findUnique({ where: { id: "p-1" } })).toMatchObject({ amount: 120 });
    expect(await prisma.entProjectInvoice.findUnique({ where: { id: "i-1" } })).toMatchObject({ amount: 410 });
  });
  it("换了一张表再确认：不写", async () => {
    const p = await 预(await 表of(四格));
    expect(await 确(await 表of({ 回款: { "p-1": { 回款金额: 999 } } }), p)).toEqual({ ok: false, error: 换了表话 });
    expect(await prisma.entImportBatch.count()).toBe(0);
  });
  it("确认结算现在不写、列出；放开后写明会固定几单，预览后多出来的整批不写", async () => {
    const 字节 = await 表of({ 主表: { "o-jia": { 结算确认状态: "已确认" } } });
    expect((await 预(字节)).格们).toEqual([expect.objectContaining({ 结果: "暂缓", 因: 首批不确认话 })]);
    const 线下 = (at: Date | null) => prisma.project.update({ where: { id: "o-jia" }, data: { commissionOfflineSettledAt: at } });
    await 线下(北京(5));
    const p = await 预(字节, 财务, { 带确认: true });
    expect(p).toMatchObject({ 带确认: true, 会固定: [], 计数: { 要写: 1 } });
    await 线下(null);
    expect(await 确(字节, p, 财务, { 带确认: true })).toEqual({ ok: false, error: 固定变多话 });
    expect(await prisma.entImportBatch.count()).toBe(0);
    const 新 = await 预(字节, 财务, { 带确认: true });
    expect(新.会固定).toEqual([expect.objectContaining({ 编号: "o-jia", 订单: "编造o-jia" })]);
    const id = 好(await 确(字节, 新, 财务, { 带确认: true })).批次Id!;
    expect(await 写完(id)).toMatchObject({ 完了: true, 固定了: 1 });
    expect((await 是(财务, () => 列核对批次(财务)))[0].不能撤).toContain("系统管理员");
    expect((await 是(管, () => 列核对批次(管)))[0].不能撤).toBeNull();
  });
});

describe("没写的要说清", () => {
  const 混: 填 = { 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" }, "o-bing": { "!居间费": 21, 居间费: 30 } }, 回款: { "p-1": { 回款金额: 110.1 }, "p-2": { 回款金额: 9 } } };
  it("预览给出没写几格几行；写完的结果带同样的数，逐格逐行有页、行号、原因；半路接着写、写完再看也在；日志不带清单", async () => {
    const 字节 = await 表of(混);
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 120 } });
    const p = await 预(字节);
    expect(p.另没写).toEqual({ 格: 3, 行: 1 }); // 系统里改过 1、已确认的回款 1、暂缓的结算确认 1；白底改过 1 行
    const id = 好(await 确(字节, p)).批次Id!;
    const 果 = await 写完(id);
    expect(果.另没写).toMatchObject({ 格: 3, 行: 1 });
    expect(果.另没写.格们.map((g) => [g.页, g.字段]).sort()).toEqual([["主表", "结算确认状态"], ["回款", "回款金额"], ["回款", "回款金额"]].sort());
    expect(果.另没写.格们.every((g) => g.行号 > 1 && g.因)).toBe(true);
    expect(果.另没写.行们).toEqual([{ 页: "主表", 行号: expect.any(Number), 因: 白底改过话 }]);
    expect((await 写完(id)).另没写).toEqual(果.另没写);
    const 志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "recon-import" } });
    expect(志.detail).not.toContain("另没写");
  });
  it("全都能写：两处都是 0", async () => {
    const 字节 = await 表of(四格), p = await 预(字节);
    expect(p.另没写).toEqual({ 格: 0, 行: 0 });
    expect((await 写完(好(await 确(字节, p)).批次Id!)).另没写).toEqual({ 格: 0, 行: 0, 格们: [], 行们: [] });
  });
  it("要写的里有回款「财务确认」：预览先说；写完后导入的财务撤不了、系统管理员能撤。没有这类格不说", async () => {
    expect((await 预(await 表of(四格))).含确认).toBe(false);
    expect((await 预(await 表of({ 主表: { "o-jia": { 结算确认状态: "已确认" } } }))).含确认).toBe(false); // 暂缓的不写，不算
    const 字节 = await 表of({ 回款: { "p-1": { 财务确认: "已确认（现金，没有凭证）" } } }), p = await 预(字节);
    expect(p).toMatchObject({ 含确认: true, 计数: { 要写: 1 } });
    const id = 好(await 确(字节, p)).批次Id!;
    expect(await 写完(id)).toMatchObject({ 完了: true, 写成步: 1 });
    expect(await 是(财务, () => 撤核对表一段(id, "导错了"))).toMatchObject({ ok: false, error: expect.stringContaining("系统管理员") });
    expect(await 是(管, () => 撤核对表一段(id, "导错了"))).toMatchObject({ ok: true, 完了: true });
  });
});

describe("导入过的列几批", () => {
  const 造批 = (状: string, 数: number, 起: number) => prisma.entImportBatch.createMany({ data: Array.from({ length: 数 }, (_, i) => ({ id: `${状}-${i}`, source: "recon", kind: "recon", status: 状, userId: 财务.id, createdAt: new Date(北京(10).getTime() + (起 + i) * 60_000) })) });
  const 列 = () => 是(财务, () => 列核对批次(财务));
  it("写完的不和撤回的抢名额：6 批写完的都在，后来撤回再多也只列最近 5 批；新的在前", async () => {
    await 造批("done", 6, 0); await 造批("reverted", 7, 100);
    const 们 = await 列();
    expect(们.filter((b) => b.状态 === "写完了").map((b) => b.id)).toEqual([5, 4, 3, 2, 1, 0].map((i) => `done-${i}`));
    expect(们.filter((b) => b.状态 === "撤回了").map((b) => b.id)).toEqual([6, 5, 4, 3, 2].map((i) => `reverted-${i}`));
    expect(们[0].id).toBe("reverted-6");
    expect(await 是(财务, () => 还有更早写完的(财务))).toBe(false);
  });
  it("写完的最多列 50 批，正好 50 批不说还有，多一批才说", async () => {
    await 造批("done", 50, 0);
    expect(await 是(财务, () => 还有更早写完的(财务))).toBe(false);
    await prisma.entImportBatch.create({ data: { id: "最早", source: "recon", kind: "recon", status: "done", userId: 财务.id, createdAt: 北京(9) } });
    const 们 = await 列();
    expect(们).toHaveLength(50);
    expect(们.some((b) => b.id === "最早")).toBe(false);
    expect(await 是(财务, () => 还有更早写完的(财务))).toBe(true);
    expect(await 是(销售, () => 还有更早写完的(销售))).toBe(false);
  });
});

describe("没写完、撤回", () => {
  it("开了批就关页面：再进来看得到，本人接着写完；写完能撤，每格回原值；后来被改的留着列出", async () => {
    const 字节 = await 表of(四格), 前 = await prisma.entProjectContract.findUnique({ where: { id: "k-1" } });
    const id = 好(await 确(字节, await 预(字节))).批次Id!;
    await 是(财务, () => 写核对批次(财务, id, { 段长毫秒: 0 }));
    expect(await 是(财务, () => 列核对批次(财务))).toEqual([expect.objectContaining({ id, 状态: "没写完", 走到: 1, 总步: 4 })]);
    expect(await 写完(id)).toMatchObject({ 完了: true, 写成步: 4 });
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 130 } });
    const r = 好(await 是(财务, () => 撤核对表一段(id, "导错了")));
    expect(r).toMatchObject({ 完了: true, 留下: [expect.objectContaining({ 行编号: "p-1" })] });
    expect(await prisma.entProjectContract.findUnique({ where: { id: "k-1" } })).toMatchObject({ amount: 前!.amount });
    expect(await prisma.entProjectPayment.findUnique({ where: { id: "p-1" } })).toMatchObject({ amount: 130 });
    expect(await 是(财务, () => 列核对批次(财务))).toEqual([expect.objectContaining({ id, 状态: "撤回了" })]);
  });
  it("别的财务看不到这一批、也不能接；系统管理员看得到；有人正在写时别人开不了，断了才开得了", async () => {
    const 财二 = await 造人("fin2", "SALES", "admin");
    await setSetting(可标已开票键, [财务.id, 财二.id]); 开票列表财务.add(财二.id); invalidateSettingsCache(); 忘掉企业版范围();
    const 甲 = await 表of(四格), 乙 = await 表of({ 主表: { "o-bing": { 居间费: 25 } } });
    const id = 好(await 确(甲, await 预(甲))).批次Id!;
    expect(await 是(财二, () => 列核对批次(财二))).toEqual([]);
    expect(await 是(财二, () => 写核对表一段(id))).toMatchObject({ ok: false });
    expect((await 是(管, () => 列核对批次(管))).map((b) => b.id)).toEqual([id]);
    const p = await 预(乙, 财二);
    expect(await 确(乙, p, 财二)).toMatchObject({ ok: false, error: expect.stringContaining("正在写入") });
    vi.setSystemTime(Date.now() + 断了毫秒 + 1000);
    expect(好(await 确(乙, p, 财二)).批次Id).toBeTruthy();
  });
});

describe("谁能用、上传接口", () => {
  it("没登录 401；销售、不在名单里的只读管理员、切换视图、财务管理关着：预览、确认、写、撤都拒，库不变", async () => {
    const 只读 = await 造人("ro", "SALES", "admin"), 销管 = await 造人("mgr", "SALES", "manager", "line");
    const 字节 = await 表of(四格), 前 = await 业务();
    expect((await 传(null, { 做: "预览", 表: 包(字节) })).码).toBe(401);
    const 都拒 = async (u: 人, 话: string) => {
      for (const 做 of ["预览", "确认"]) expect(await 传(u, { 做, 表: 包(字节), 看过: "[]", 摘要: "x", 看过固定: "[]" }), `${u.id} ${做}`).toEqual({ 码: 403, 体: { error: 话 } });
      expect(await 是(u, () => 写核对表一段("没有"))).toEqual({ ok: false, error: 话 });
      expect(await 是(u, () => 撤核对表一段("没有", "因"))).toEqual({ ok: false, error: 话 });
      expect(await 是(u, () => 列核对批次(u))).toEqual([]);
    };
    for (const u of [销售, 只读, 销管]) await 都拒(u, 不能导入话);
    mocks.视图 = true; await 都拒(财务, "切换视图里不能导"); mocks.视图 = false;
    await 拨(...开关们.filter((k) => k !== "finance-mgmt")); await 都拒(财务, 不能导入话);
    await 拨(...开关们);
    expect(await 业务()).toBe(前);
  });
  it("接口走一遍：预览 → 确认 → 写；日志、批次里没有客户名、文件名；报错不带表里的字", async () => {
    const 印 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 字节 = await 表of(四格);
    const 一 = await 传(财务, { 做: "预览", 表: 包(字节) });
    expect(一.码).toBe(200);
    const p = 一.体 as unknown as 核对预览, 看 = 看过of(p);
    const 二 = await 传(财务, { 做: "确认", 表: 包(字节), 看过: JSON.stringify(看.看过), 摘要: 看.摘要, 看过固定: "[]" });
    expect(二).toMatchObject({ 码: 200, 体: { 批次Id: expect.any(String) } });
    await 写完(二.体.批次Id as string);
    const 落 = JSON.stringify([await prisma.entImportBatch.findMany(), await prisma.entImportRow.findMany(), await prisma.auditLog.findMany({ where: { entity: "ReconSheet" } })]);
    for (const w of ["编造客户", "编造o-", "编造表"]) expect(落, w).not.toContain(w);
    expect(印.mock.calls.flat().join(" ")).not.toContain("编造");
  });
  it("没带文件、看过乱填、文件太大：400 / 413，不写", async () => {
    expect((await 传(财务, { 做: "预览" })).码).toBe(400);
    expect((await 传(财务, { 做: "确认", 表: 包(await 表of(四格)), 看过: "{", 摘要: "", 看过固定: "[]" })).码).toBe(400);
    expect((await 传(财务, { 做: "乱写", 表: 包(await 表of()) })).码).toBe(400);
    expect(await 传(财务, { 做: "预览", 表: new Blob([new Uint8Array(表大小上限 + 1)]) })).toEqual({ 码: 413, 体: { error: 表太大话 } });
    expect(await prisma.entImportBatch.count()).toBe(0);
  });
});

describe("带确认的批次，「每人选结算口径」开着不写（T-0836）", () => {
  const 确认表 = () => 表of({ 主表: { "o-jia": { 结算确认状态: "已确认" } } });
  const 开关 = async (开?: true) => { const { 写能力开关 } = await import("@/lib/capability-store"); await 写能力开关("settle-pick", 开); invalidateSettingsCache(); };
  afterEach(() => 开关());
  const 开一批 = async (字节: Uint8Array, 选 = {}) => 好(await 确(字节, await 预(字节, 财务, 选), 财务, 选)).批次Id!;
  it("开关关着时开的（脚本开的同一种），开了开关在页面点「接着写」：拒，一格不写、批次不动，列表里灰掉并说怎么办；没记「带确认」的早先批次一样；关了照写", async () => {
    const id = await 开一批(await 确认表(), { 带确认: true });
    await 开关(true);
    const 前 = await 业务(), 批 = () => prisma.entImportBatch.findUniqueOrThrow({ where: { id } }), 原 = await 批();
    const r = await 是(财务, () => 写核对表一段(id));
    expect(r).toMatchObject({ ok: false, 不能写: true, error: expect.stringMatching(/每人选结算口径.*不能接着写.*数会错.*撤回.*重新导入.*确认结算/) });
    expect((r as { error: string }).error).not.toContain("--");
    expect([await 业务(), await 批()]).toEqual([前, 原]);
    expect((await 是(财务, () => 列核对批次(财务)))[0]).toMatchObject({ id, 不能写: (r as { error: string }).error, 不能撤: null });
    const { 带确认: _记着, ...老 } = JSON.parse(原.report!);
    await prisma.entImportBatch.update({ where: { id }, data: { report: JSON.stringify(老) } });
    expect(await 是(财务, () => 写核对表一段(id))).toMatchObject({ ok: false, 不能写: true });
    expect(await 是(销售, () => 写核对表一段(id)), "没权限的人只听到没权限").toEqual({ ok: false, error: 不能导入话 });
    await 开关();
    expect((await 是(财务, () => 列核对批次(财务)))[0].不能写).toBeNull();
    expect(await 写完(id)).toMatchObject({ 完了: true, 固定了: 1 });
    await 开关(true);
    expect(await 写完(id), "写完的照样能看结果").toMatchObject({ 完了: true, 固定了: 1 });
  });
  it("开关开着新开带确认的：开批就拒，没有批次；不带确认的新开、接着写照常", async () => {
    await 开关(true);
    const 字节 = await 确认表(), p = await 预(字节, 财务, { 带确认: true });
    expect(await 确(字节, p, 财务, { 带确认: true })).toMatchObject({ ok: false, error: expect.stringMatching(/每人选结算口径.*数会错.*确认结算/) });
    expect(await prisma.entImportBatch.count()).toBe(0);
    const id = await 开一批(await 表of(四格));
    expect((await 是(财务, () => 列核对批次(财务)))[0].不能写).toBeNull();
    expect(await 写完(id)).toMatchObject({ 完了: true, 写成步: 4 });
  });
  it("写过几步再被拒：撤得掉，写过的都还原", async () => {
    const 数们 = async () => [(await prisma.project.findUniqueOrThrow({ where: { id: "o-jia" } })).settleAmount, (await prisma.entProjectPayment.findUniqueOrThrow({ where: { id: "p-1" } })).amount, (await prisma.entProjectInvoice.findUniqueOrThrow({ where: { id: "i-1" } })).amount, (await prisma.entProjectContract.findUniqueOrThrow({ where: { id: "k-1" } })).amount];
    const 前 = await 数们();
    const id = await 开一批(await 表of({ ...四格, 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" } } }), { 带确认: true });
    expect(await 以谁的身份(财务.id, () => 写核对批次(财务, id, { 段长毫秒: 0 }))).toMatchObject({ ok: true, 完了: false, 写成步: 1 });
    expect(await 数们()).not.toEqual(前);
    await 开关(true);
    expect(await 是(财务, () => 写核对表一段(id))).toMatchObject({ ok: false, 不能写: true });
    expect(await 是(财务, () => 撤核对表一段(id, "重新导"))).toMatchObject({ ok: true, 完了: true, 留下: [] });
    expect(await 数们()).toEqual(前);
  });
});
