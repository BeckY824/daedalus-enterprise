/**
 * 历史成交・无合同的单被补填合同金额要留痕（E-699 第四节 3）：谁填的、什么时候填的，周报「历史成交补填金额」单列。数据全是编的。
 *   - 编辑项目：仍是「无合同」的单补填合同金额 → 多一条 补填留痕类；别的来源 / 已有合同的单改合同金额、历史成交单改别的格都不多记
 *   - 读历史成交补填：列现在已填合同金额的历史成交单，填写人 / 时间取留痕；没留痕的（别的入口填的）照列、标未留痕
 *   - scripts/ent-history-deal-fill-report.cjs（服务器上用）和 读历史成交补填 对同一份库列出同样的单
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 历史成交无合同来源 } from "@/lib/project/system-created";
import { 补填留痕类, 读历史成交补填, 北京周范围 } from "@/lib/project/history-deal-fill";
import { 北京日期 } from "./helpers/beijing-date";

describe("历史成交・无合同：补填合同金额留痕", () => {
  let 乙: { id: string; name: string };
  let 客户: string;
  const 建 = (名: string, 补: Record<string, unknown>) => prisma.project.create({
    data: { name: 名, customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", currency: "CNY", amount: 0, ...补 } as never,
  });
  const 补填痕 = (id: string) => prisma.auditLog.findMany({ where: { entity: "Project", entityId: id, detail: { contains: `"类":"${补填留痕类}"` } } });

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting("business", { projectMode: true });
    const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    乙 = { id: u.id, name: u.name };
    await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
    mocks.user = { ...mocks.user, id: 乙.id };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id, customerNo: 1 } })).id;
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("无合同的单补填合同金额：多一条留痕（谁、什么时候、金额）；再改金额不再记", async () => {
    const p = await 建("历史单", { source: 历史成交无合同来源 });
    expect(await 编辑项目(p.id, { name: "历史单", ownerId: 乙.id, contractAmount: 8000, contractCurrency: "USD" } as never)).toMatchObject({ ok: true });
    const 痕 = await 补填痕(p.id);
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 乙.id, userName: "乙", action: "update" });
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 类: 补填留痕类, 金额: 8000, 币种: "USD" });
    expect(Math.abs(痕[0].at.getTime() - Date.now())).toBeLessThan(60_000);
    // 已经有合同金额了，再改不是「补填」
    expect(await 编辑项目(p.id, { name: "历史单", ownerId: 乙.id, contractAmount: 9000, contractCurrency: "USD" } as never)).toMatchObject({ ok: true });
    expect(await 补填痕(p.id)).toHaveLength(1);
  });

  it("不多记：历史成交单改别的格、别的来源 / 正常单填合同金额", async () => {
    const 历 = await 建("历史单", { source: 历史成交无合同来源 });
    const 别 = await 建("别的来源", { source: "repeat-inquiry" });
    const 正 = await 建("正常单", {});
    expect(await 编辑项目(历.id, { name: "历史单", ownerId: 乙.id, remark: "备注" } as never)).toMatchObject({ ok: true });
    expect(await 编辑项目(别.id, { name: "别的来源", ownerId: 乙.id, contractAmount: 1000, contractCurrency: "CNY" } as never)).toMatchObject({ ok: true });
    expect(await 编辑项目(正.id, { name: "正常单", ownerId: 乙.id, contractAmount: 1000, contractCurrency: "CNY" } as never)).toMatchObject({ ok: true });
    for (const p of [历, 别, 正]) expect(await 补填痕(p.id)).toHaveLength(0);
  });

  it("读历史成交补填 与周报脚本：已填的照列，留痕的有人有时间，没留痕的标未留痕；没填的、别的来源不列", async () => {
    const 甲 = await 建("甲", { source: 历史成交无合同来源 });
    await 建("乙无合同", { source: 历史成交无合同来源 });
    const 丙 = await 建("丙", { source: 历史成交无合同来源, contractAmount: 500, contractCurrency: "CNY" });
    await 建("别的来源", { source: "repeat-inquiry", contractAmount: 700, contractCurrency: "CNY" });
    await 编辑项目(甲.id, { name: "甲", ownerId: 乙.id, contractAmount: 8000, contractCurrency: "USD" } as never);
    const 行们 = await 读历史成交补填(prisma);
    expect(行们.map((r) => r.项目id).sort()).toEqual([甲.id, 丙.id].sort());
    expect(行们.find((r) => r.项目id === 甲.id)).toMatchObject({ 合同金额: 8000, 合同币种: "USD", 填写人: "乙", 留痕: true });
    expect(行们.find((r) => r.项目id === 丙.id)).toMatchObject({ 合同金额: 500, 填写人: null, 填写时间: null, 留痕: false });
    // 给了起：留痕的只列起日之后补填的，没留痕的照列
    expect((await 读历史成交补填(prisma, new Date(Date.now() - 3600_000))).map((r) => r.项目id).sort()).toEqual([甲.id, 丙.id].sort());
    expect((await 读历史成交补填(prisma, new Date(Date.now() + 3600_000))).map((r) => r.项目id)).toEqual([丙.id]);

    const 库 = path.resolve(__dirname, "../prisma/test.db");
    const 出 = execFileSync("node", ["--no-warnings", path.resolve(__dirname, "../scripts/ent-history-deal-fill-report.cjs"), 库], { encoding: "utf8" });
    expect(出).toContain("共 2 单（其中未留痕 1）");
    expect(出).toContain("| 甲 | NO.00001 | 乙 |");
    expect(出).toContain("| 8000 | USD | " + 甲.id.slice(-6) + " |");
    expect(出).toContain("| 丙 | NO.00001 | 未留痕 |");
    expect(出).not.toContain("客户甲");
    const 带起 = execFileSync("node", ["--no-warnings", path.resolve(__dirname, "../scripts/ent-history-deal-fill-report.cjs"), 库, "--起", 北京日期(2)], { encoding: "utf8" });
    expect(带起).toContain("共 1 单（其中未留痕 1）");
    expect(带起).toContain("| 丙 | NO.00001 | 未留痕 |");
    expect(带起).not.toContain("| 甲 |");
  });

  it("北京周范围：周一 00:00 北京起、下周一止；周日深夜和周一凌晨分在两周", () => {
    // 2026-12-02 周三 → 11-30（周一）起，12-07 止
    expect(北京周范围(new Date("2026-12-02T09:00:00Z"))).toEqual({ 起: new Date("2026-11-29T16:00:00Z"), 止: new Date("2026-12-06T16:00:00Z") });
    // 北京周日 23:59（UTC 15:59）仍在本周；北京周一 00:00（UTC 周日 16:00）进下一周
    expect(北京周范围(new Date("2026-12-06T15:59:00Z")).起).toEqual(new Date("2026-11-29T16:00:00Z"));
    expect(北京周范围(new Date("2026-12-06T16:00:00Z")).起).toEqual(new Date("2026-12-06T16:00:00Z"));
  });

  it("读历史成交补填：带项目名、客户编号；给 止 时留痕的只列 [起, 止) 内，没留痕的照列", async () => {
    const 甲 = await 建("甲", { source: 历史成交无合同来源 });
    const 丙 = await 建("丙", { source: 历史成交无合同来源, contractAmount: 500, contractCurrency: "CNY" });
    await 编辑项目(甲.id, { name: "甲", ownerId: 乙.id, contractAmount: 8000, contractCurrency: "USD" } as never);
    const 全 = await 读历史成交补填(prisma);
    expect(全.find((r) => r.项目id === 甲.id)).toMatchObject({ 项目名: "甲", 客户编号: "NO.00001" });
    const 此刻 = Date.now();
    const 之前 = await 读历史成交补填(prisma, new Date(此刻 - 7200_000), new Date(此刻 - 3600_000));
    expect(之前.map((r) => r.项目id)).toEqual([丙.id]); // 甲的留痕在 止 之后 → 不列；丙没留痕 → 照列
    const 含 = await 读历史成交补填(prisma, new Date(此刻 - 3600_000), new Date(此刻 + 3600_000));
    expect(含.map((r) => r.项目id).sort()).toEqual([甲.id, 丙.id].sort());
  });

  it("周报脚本：--起 --止 按北京日期半开区间；--不报金额（金额冻结期）金额列写「冻结」、不出数字；--本周 可用", async () => {
    const 甲 = await 建("甲", { source: 历史成交无合同来源 });
    await 编辑项目(甲.id, { name: "甲", ownerId: 乙.id, contractAmount: 8123, contractCurrency: "USD" } as never);
    const 库 = path.resolve(__dirname, "../prisma/test.db");
    const 脚本 = path.resolve(__dirname, "../scripts/ent-history-deal-fill-report.cjs");
    const 跑 = (...a: string[]) => execFileSync("node", ["--no-warnings", 脚本, 库, ...a], { encoding: "utf8" });
    expect(跑("--本周")).toContain("| 甲 | NO.00001 | 乙 |");
    expect(跑("--起", "2000-01-01", "--止", "2000-01-08")).toContain("共 0 单");
    const 冻 = 跑("--本周", "--不报金额");
    expect(冻).toContain("| 甲 | NO.00001 | 乙 |");
    expect(冻).toContain("冻结");
    expect(冻).not.toContain("8123");
    expect(() => execFileSync("node", ["--no-warnings", 脚本, 库, "--止", "bad"], { encoding: "utf8", stdio: "pipe" })).toThrow();
  });
});
