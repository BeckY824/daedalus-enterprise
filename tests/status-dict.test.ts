/**
 * 1213A-4.1：合同状态、备货状态接进选项字典（只做「能改」，不改现有值和顺序）。
 * 钉住：
 *   - 种子 = 原来写死的值、原来的顺序；没动过字典时项目页的下拉 / 显示逐字不变
 *   - 系统用的项（起草中、已生效、已备货）只能改显示名、不能停用；别的项能停用
 *   - 默认项改名：库里项目的值不动、页面显示新名、必填判定照认原值、旧名导入还认得
 *   - 新加的项：能存；改名时库里项目跟着改；撞默认项的值名拒；各处逻辑对新值怎么算（不算已生效 / 已备货）
 *   - 停用的值：不能再选，已经存着的照样显示
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 改项目 } from "@/lib/project/db";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 企业字典, 改字典项, 加字典项 } from "@/lib/enterprise/dict";
import { 合同状态们, 备货状态们, 项目新字段改成, 备货单号改成 } from "@/lib/project/proj-fields";
import { 状态选项们, 状态下拉, 状态可存, 认状态输入, 项值, 撞预设值, 挡系统用停用, 系统用项 } from "@/lib/enterprise/status-dict";
import { 认状态写法 } from "@/lib/enterprise/status-dict-read";
import { 齐了 } from "@/lib/project/required";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 固定刻 = new Date(1_900_000_000_000);

describe("纯规矩", () => {
  const 行们 = (xs: readonly string[], kind: string) => xs.map((name, i) => ({ id: `dict-${kind}-${i}`, name, active: true }));

  it("种子 = 原来的值和顺序；下拉逐字一样", () => {
    const 合同 = 状态选项们("contractStatus", 行们(合同状态们, "contractStatus"));
    expect(合同.map((o) => o.值)).toEqual([...合同状态们]);
    expect(状态下拉(合同).map((o) => [o.value, o.label])).toEqual(合同状态们.map((x) => [x, x]));
    expect(状态选项们("stockStatus", 行们(备货状态们, "stockStatus")).map((o) => o.名)).toEqual([...备货状态们]);
  });

  it("系统用：起草中、已生效、已备货；别的项不是", () => {
    const 合同 = 状态选项们("contractStatus", 行们(合同状态们, "contractStatus"));
    expect(合同.filter((o) => o.系统用).map((o) => o.值)).toEqual(["起草中", "已生效"]);
    expect(状态选项们("stockStatus", 行们(备货状态们, "stockStatus")).filter((o) => o.系统用).map((o) => o.值)).toEqual(["已备货"]);
    expect(Object.keys(系统用项)).toEqual(["contractStatus", "stockStatus"]);
  });

  it("默认项改名值不变；自己加的项值 = 名字", () => {
    expect(项值("contractStatus", { id: "dict-contractStatus-5", name: "已签约" })).toBe("已生效");
    expect(项值("contractStatus", { id: "cuid123", name: "法务审核中" })).toBe("法务审核中");
    expect(项值("stockStatus", { id: "dict-contractStatus-1", name: "x" })).toBe("x");
  });

  it("下拉：停用的不出，但现值是停用项时留在框里；可存同理", () => {
    const 选 = 状态选项们("stockStatus", [{ id: "dict-stockStatus-0", name: "未生产", active: false }, { id: "dict-stockStatus-1", name: "生产中", active: true }]);
    expect(状态下拉(选).map((o) => o.value)).toEqual(["生产中"]);
    expect(状态下拉(选, "未生产").map((o) => o.value)).toEqual(["未生产", "生产中"]);
    expect(状态可存(选, "未生产")).toEqual(["未生产", "生产中"]);
    expect(状态可存(选, "乱写的")).toEqual(["生产中"]);
  });

  it("导入 / AI 写法：值、现名、旧名都认；认不出 = null", () => {
    const 选 = 状态选项们("contractStatus", [{ id: "dict-contractStatus-5", name: "已签约", active: true }]);
    expect(认状态输入(选, "已生效")).toBe("已生效");
    expect(认状态输入(选, "已签约")).toBe("已生效");
    expect(认状态输入(选, "合同生效", { 合同生效: "已生效" })).toBe("已生效");
    expect(认状态输入(选, "乱写的")).toBeNull();
    expect(认状态输入(选, 3)).toBeNull();
  });

  it("撞默认项的值名拒；系统用不能停用", () => {
    expect(撞预设值("contractStatus", "已生效")).toContain("系统预设");
    expect(撞预设值("contractStatus", "已生效", "dict-contractStatus-5")).toBeNull();
    expect(撞预设值("contractStatus", "新的")).toBeNull();
    expect(挡系统用停用("contractStatus", { id: "dict-contractStatus-5", name: "已签约" })).toContain("系统用");
    expect(挡系统用停用("contractStatus", { id: "dict-contractStatus-1", name: "待对方确认" })).toBeNull();
  });

  it("校验：不传可存 = 原来的值；传了就按字典；原值是认不出的垃圾时空着交「—」仍算没改", () => {
    expect(项目新字段改成({ contractStatus: "法务审核中" }, { painPoints: null, contractStatus: null })).toMatchObject({ ok: false });
    expect(项目新字段改成({ contractStatus: "法务审核中" }, { painPoints: null, contractStatus: null }, [...合同状态们, "法务审核中"])).toMatchObject({ ok: true, 值: { contractStatus: "法务审核中" } });
    expect(项目新字段改成({ contractStatus: null }, { painPoints: null, contractStatus: "乱写的" }, [...合同状态们])).toMatchObject({ ok: true, 值: { contractStatus: "乱写的" } });
    expect(备货单号改成({ stockStatus: "试产" }, { stockStatus: null, trackingNo: null })).toMatchObject({ ok: false });
    expect(备货单号改成({ stockStatus: "试产" }, { stockStatus: null, trackingNo: null }, [...备货状态们, "试产"])).toMatchObject({ ok: true, 值: { stockStatus: "试产" } });
  });

  it("必填：已备货按值认；备货状态（选了任一项）认字典里的新值，认不出的不算", () => {
    const 项目 = (stockStatus: string) => ({ node: "生产备货", contactId: null, nextStepAt: null, expectedDealAt: null, amount: 0, remark: null, acceptancePassed: false, stockStatus }) as never;
    expect(齐了("备货状态", { 客户: { phone: null, extra: null }, 项目: 项目("试产"), 备货状态值们: [...备货状态们, "试产"] } as never)).toBe(true);
    expect(齐了("备货状态", { 客户: { phone: null, extra: null }, 项目: 项目("试产") } as never)).toBe(false);
    expect(齐了("已备货", { 客户: { phone: null, extra: null }, 项目: 项目("试产"), 备货状态值们: [...备货状态们, "试产"] } as never)).toBe(false);
    expect(齐了("已备货", { 客户: { phone: null, extra: null }, 项目: 项目("已备货") } as never)).toBe(true);
  });
});

describe("真库：字典里改", () => {
  let 乙: { id: string; name: string; role: string };
  let 老板: { id: string; role: string };
  let 客户: string;
  const 项目 = (补: Record<string, unknown> = {}) => prisma.project.create({ data: { name: "项目甲", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", ...补 } });
  const 现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting("business", { projectMode: true });
    const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    乙 = { id: u.id, name: u.name, role: "SALES" };
    const b = await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
    老板 = { id: b.id, role: "ADMIN" };
    await prisma.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 老板.id, bizRole: "director" }] });
    mocks.user = { ...mocks.user, id: 乙.id };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id } })).id;
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  const 详 = async (id: string) => {
    const r = await 读项目详情(mocks.user as never, id);
    if (r.种 !== "有") throw new Error("没读到");
    return r.props.p;
  };

  it("没动过字典：种子行 = 原值原顺序；项目页下拉和显示逐字不变", async () => {
    expect((await 企业字典("contractStatus")).map((x) => x.name)).toEqual([...合同状态们]);
    expect((await 企业字典("stockStatus")).map((x) => x.name)).toEqual([...备货状态们]);
    const p = await 项目({ contractStatus: "待我方确认", stockStatus: "生产中" });
    const d = await 详(p.id);
    expect(d.项目新字段?.contractStatus).toBe("待我方确认");
    expect(d.项目新字段?.合同选项?.map((o) => o.label)).toEqual([...合同状态们]);
    expect(d.备货物流?.备货状态).toBe("生产中");
    expect(d.备货物流?.备货选项?.map((o) => o.label)).toEqual([...备货状态们]);
  });

  it("系统用不能停用，普通项能停用 / 再启用", async () => {
    const 合同 = await 企业字典("contractStatus");
    const 生效 = 合同.find((x) => x.name === "已生效")!;
    expect(await 改字典项(老板, 生效.id, { active: false })).toMatchObject({ ok: false, error: expect.stringContaining("系统用") });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: 生效.id } })).active).toBe(true);
    const 待 = 合同.find((x) => x.name === "待对方确认")!;
    expect(await 改字典项(老板, 待.id, { active: false })).toMatchObject({ ok: true });
    expect(await 改字典项(老板, 待.id, { active: true })).toMatchObject({ ok: true });
    const 备 = (await 企业字典("stockStatus")).find((x) => x.name === "已备货")!;
    expect(await 改字典项(老板, 备.id, { active: false })).toMatchObject({ ok: false });
  });

  it("默认项改名：项目值不动、页面显示新名、必填照认、旧名导入还认得、改回来也行", async () => {
    const 生效 = (await 企业字典("contractStatus")).find((x) => x.name === "已生效")!;
    const p = await 项目({ contractStatus: "已生效", stockStatus: "已备货" });
    expect(await 改字典项(老板, 生效.id, { name: "已签约" })).toMatchObject({ ok: true, 原名: "已生效" });
    expect((await 现(p.id)).contractStatus).toBe("已生效");
    const d = await 详(p.id);
    expect(d.项目新字段?.合同选项?.find((o) => o.value === "已生效")?.label).toBe("已签约");
    expect(await 认状态写法("contractStatus", "已生效")).toBe("已生效");
    expect(await 认状态写法("contractStatus", "已签约")).toBe("已生效");
    // 再改名：中间那个旧名也认
    expect(await 改字典项(老板, 生效.id, { name: "合同已签" })).toMatchObject({ ok: true });
    expect(await 认状态写法("contractStatus", "已签约")).toBe("已生效");
    expect((await 现(p.id)).contractStatus).toBe("已生效");
  });

  it("新加的项：能存、不算已生效 / 已备货；改名时库里项目跟着改；撞默认值名拒", async () => {
    expect(await 加字典项(老板, "contractStatus", "已生效")).toMatchObject({ ok: false });
    expect(await 加字典项(老板, "contractStatus", "法务审核中")).toMatchObject({ ok: true });
    expect(await 加字典项(老板, "stockStatus", "试产")).toMatchObject({ ok: true });
    const p = await 项目({ contractStatus: "起草中" });
    expect(await 改项目(乙, p.id, { contractStatus: "法务审核中", stockStatus: "试产" })).toMatchObject({ ok: true });
    expect(await 现(p.id)).toMatchObject({ contractStatus: "法务审核中", stockStatus: "试产" });
    expect(await 改项目(乙, p.id, { contractStatus: "没这一项" })).toMatchObject({ ok: false });
    const 站里 = await 项目({ contractStatus: "法务审核中" });
    await prisma.$executeRaw`UPDATE "Project" SET "deletedAt" = ${固定刻} WHERE "id" = ${站里.id}`;
    const 改前 = (await 现(p.id)).updatedAt.getTime();
    const 新 = (await 企业字典("contractStatus")).find((x) => x.name === "法务审核中")!;
    expect(await 改字典项(老板, 新.id, { name: "法务复核" })).toMatchObject({ ok: true });
    expect((await 现(p.id)).contractStatus).toBe("法务复核");
    expect((await 现(p.id)).updatedAt.getTime(), "改选项名不算改项目").toBe(改前);
    expect(await prisma.$queryRaw`SELECT "contractStatus" AS s FROM "Project" WHERE "id" = ${站里.id}`, "回收站里的也跟着改").toEqual([{ s: "法务复核" }]);
    expect(await 认状态写法("contractStatus", "法务审核中")).toBe("法务复核");
    // 默认项改名后，它原来的名字不能被新项占用
    const 起 = (await 企业字典("contractStatus")).find((x) => x.name === "起草中")!;
    await 改字典项(老板, 起.id, { name: "草稿" });
    expect(await 加字典项(老板, "contractStatus", "起草中")).toMatchObject({ ok: false, error: expect.stringContaining("系统预设") });
    expect(await 改字典项(老板, 新.id, { name: "起草中" })).toMatchObject({ ok: false });
  });

  it("停用的值：不能再选，已经存着的照样显示；没改它照样能存别的", async () => {
    const 生产 = (await 企业字典("stockStatus")).find((x) => x.name === "生产中")!;
    const p = await 项目({ stockStatus: "生产中" });
    await 改字典项(老板, 生产.id, { active: false });
    expect(await 改项目(乙, p.id, { stockStatus: "未生产" })).toMatchObject({ ok: true });
    expect(await 改项目(乙, p.id, { stockStatus: "生产中" })).toMatchObject({ ok: false });
    const q = await 项目({ stockStatus: "生产中" });
    const d = await 详(q.id);
    expect(d.备货物流?.备货状态).toBe("生产中");
    expect(d.备货物流?.备货选项?.some((o) => o.value === "生产中")).toBe(true);
    expect(await 改项目(乙, q.id, { stockStatus: "生产中" })).toMatchObject({ ok: true, 变了: [] });
  });

  it("首页 AI：改名后按新名、旧名都查得到，答出来写新名；没改名逐字不变", async () => {
    await 项目({ contractStatus: "已生效", stockStatus: "生产中" });
    const ctx = { userId: 乙.id, userName: 乙.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] as never[] };
    const 查 = async (值: string) => JSON.stringify((await TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目", 条件: [{ 字段: "合同状态", 运算: "等于", 值 }] }, ctx as never)).data);
    expect(await 查("已生效")).toContain('"合同状态":"已生效"');
    const 生 = (await 企业字典("contractStatus")).find((x) => x.name === "已生效")!;
    expect(await 改字典项(老板, 生.id, { name: "已签约" })).toMatchObject({ ok: true });
    for (const 说 of ["已签约", "已生效"]) expect(await 查(说)).toContain('"合同状态":"已签约"');
  });

  it("普通销售改不了字典", async () => {
    const 待 = (await 企业字典("contractStatus"))[1];
    expect(await 改字典项(乙, 待.id, { name: "改了" })).toMatchObject({ ok: false });
  });
});
