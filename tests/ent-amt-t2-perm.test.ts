/**
 * 金额第二刀补验证二（1214A amtT2）一：谁能看、谁能改。
 * 每个角色 x 每个动作真调服务端函数（读项目详情 / 列合同 / 列发票 / 列回款确认 / 列凭证附件 / 建合同 / 建发票 / 传凭证附件 /
 * 确认回款 / 撤销回款确认 / 手填回款汇率 / 重取回款汇率 / 认凭证挂件），结果写「T 能 / F 不能」，和口径对：
 *   看：看得到这个项目 + 看得到金额（遮角色、金额遮、创建人只读都看不到）
 *   写合同 = 负责人 + 系统管理员 + 财务；写发票 / 确认 / 手填 / 重取汇率 = 财务 + 系统管理员；传凭证 = 负责人 + 财务 + 系统管理员；撤销确认 = 只有系统管理员
 * 看不到这个项目的人，不能靠知道项目号直调读到钱（原先 列合同 / 列发票 / 列回款确认 / 列凭证附件 / 下载只判金额遮、不判项目看不看得到）。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/field-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/field-perm")>();
  return { ...m, 字段权限of: async () => (_: string) => "改" };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 建合同, 列合同 } from "@/lib/project/contracts-db";
import { 建发票, 列发票, 传凭证附件, 确认回款, 撤销回款确认, 列回款确认, 列凭证附件, 认凭证挂件 } from "@/packs/finance/lib/proof-db";
import { 手填回款汇率, 重取回款汇率 } from "@/packs/finance/lib/payment-fx-db";

const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));
const 造人 = async (key: string, name: string, role: string, bizRole: string, extra: { line?: string; managerId?: string } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...extra } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

let 角色们: { 名: string; 人: 人 }[] = [];
let 财务: 人, 系管: 人, 负责人: 人;
let pid = "";
let 附件id = "";
const 新回款 = (extra: Record<string, unknown> = {}) => 以(系管, () => prisma.entProjectPayment.create({ data: { projectId: pid, paidAt: new Date(T0), currency: "CNY", amount: 500, userId: 负责人.id, ...extra } }));
const 新外币回款 = () => 新回款({ currency: "USD", amount: 100 });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  系管 = await 造人("sys", "测试系管", "ADMIN", "director");
  const 销管甲 = await 造人("sm1", "测试销管甲", "MANAGER", "sales_mgr", { line: "内贸" });
  负责人 = await 造人("own", "测试负责人", "SALES", "sales", { line: "内贸", managerId: 销管甲.id });
  const 非负责 = await 造人("oth", "测试非负责人", "SALES", "sales", { line: "内贸" });
  const 销管乙 = await 造人("sm2", "测试销管乙", "MANAGER", "sales_mgr", { line: "内贸" });
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  const 线总本 = await 造人("gm1", "测试线总本线", "ADMIN", "director", { line: "内贸" });
  const 线总别 = await 造人("gm2", "测试线总别线", "ADMIN", "director", { line: "外贸" });
  const 市管 = await 造人("mk", "测试市管", "SALES", "marketing_mgr");
  const 渠运 = await 造人("ch", "测试渠运", "SALES", "channel_ops");
  const 教练 = await 造人("co", "测试教练", "SALES", "coach");
  const 建的人 = await 造人("cr", "测试创建人", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract", "payment-fx"]) await 写能力开关(k, true);
  invalidateSettingsCache();
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 负责人.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 负责人.id, creatorId: 建的人.id, bizLine: "内贸", phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "CNY" } });
  pid = p.id;
  await prisma.entProjectContract.create({ data: { projectId: pid, kind: "主合同", amount: 1000, currency: "CNY", status: "生效", createdById: 系管.id } });
  await prisma.entProjectInvoice.create({ data: { projectId: pid, amount: 300, currency: "CNY", invoiceDate: new Date(T0), createdById: 财务.id } });
  const 回款 = await 新回款();
  const 上传 = await 以(系管, () => 传凭证附件({ ...系管 }, { paymentId: 回款.id }, { name: "a.png", mime: "image/png", 字节: PNG }));
  if (!上传.ok) throw new Error(`造附件失败 ${上传.error}`);
  附件id = 上传.附件.id;
  角色们 = [
    { 名: "财务", 人: 财务 }, { 名: "系统管理员", 人: 系管 }, { 名: "负责人销售", 人: 负责人 }, { 名: "非负责人销售", 人: 非负责 },
    { 名: "销售管理（有这个下属）", 人: 销管甲 }, { 名: "销售管理（没这个下属）", 人: 销管乙 },
    { 名: "条线总管理（本线）", 人: 线总本 }, { 名: "条线总管理（别线）", 人: 线总别 },
    { 名: "市场管理", 人: 市管 }, { 名: "渠道运营", 人: 渠运 }, { 名: "教练", 人: 教练 }, { 名: "创建人只读", 人: 建的人 },
  ];
  await 以(系管, () => 读项目详情({ ...系管 } as never, pid)); // 首次打开会补卡点原因字典（写库），只读角色先打开会被只读拦；先让系统管理员打开一次
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 列 = ["看合同卡", "看发票卡", "看凭证确认", "看汇率", "列合同", "列发票", "列凭证", "列确认", "写合同", "写发票", "传凭证", "确认", "撤销", "手填汇率", "重取汇率", "下载附件"] as const;
const 无网 = { fetchImpl: (async () => { throw new Error("offline"); }) as never };

/** 每个角色录的金额不同：同额的第二份会先问「像是重复的」（T-1392） */
let 合同额 = 10;
async function 跑一行(u: 人): Promise<Record<(typeof 列)[number], boolean>> {
  const 详 = await 以(u, () => 读项目详情({ ...u } as never, pid));
  const p = 详.种 === "有" ? (详.props as { p: Record<string, unknown> }).p : null;
  const 回款们 = (p?.回款们 as Record<string, unknown>[] | undefined) ?? [];
  const 凭证卡 = p?.凭证卡 as { 回款?: { 各笔?: object } } | undefined;
  const r = {} as Record<(typeof 列)[number], boolean>;
  r.看合同卡 = !!p?.合同卡;
  r.看发票卡 = !!(凭证卡 as { 发票卡?: object } | undefined)?.发票卡;
  r.看凭证确认 = !!凭证卡?.回款?.各笔;
  r.看汇率 = 回款们.some((x) => "fxRate" in x);
  const 他 = (fn: () => Promise<unknown>) => 以(u, async () => (await fn()) as { ok?: boolean });
  r.列合同 = !!(await 他(() => 列合同(u, pid))).ok;
  r.列发票 = !!(await 他(() => 列发票(u, pid))).ok;
  const 款 = await 新回款(); const 传款 = await 新回款(); const 确认款 = await 新回款(); const 撤销款 = await 新回款({ confirmedById: 系管.id, confirmedAt: new Date(T0) }); const 填款 = await 新外币回款(); const 取款 = await 新外币回款();
  r.列凭证 = !!(await 他(() => 列凭证附件(u, { paymentId: 款.id }))).ok;
  r.列确认 = !!(await 他(() => 列回款确认(u, pid))).ok;
  r.写合同 = !!(await 他(() => 建合同(u, pid, { kind: "补充协议", amount: (合同额 += 1), currency: "CNY" }))).ok;
  r.写发票 = !!(await 他(() => 建发票(u, pid, { amount: 10, currency: "CNY", invoiceDate: 某日, invoiceNo: `P${u.id}` }))).ok;
  r.传凭证 = !!(await 他(() => 传凭证附件(u, { paymentId: 传款.id }, { name: "b.png", mime: "image/png", 字节: PNG }))).ok;
  r.确认 = !!(await 他(() => 确认回款(u, 确认款.id, undefined, "cash"))).ok;
  r.撤销 = !!(await 他(() => 撤销回款确认(u, 撤销款.id, "测试撤销"))).ok;
  r.手填汇率 = !!(await 他(() => 手填回款汇率(u, 填款.id, { rate: 7.1, reason: "测试手填" }))).ok;
  r.重取汇率 = !!(await 他(() => 重取回款汇率(u, 取款.id, 无网))).ok;
  const 附 = await prisma.attachment.findUnique({ where: { id: 附件id }, select: { id: true, userId: true, paymentId: true, invoiceId: true } });
  const 认 = await 他(() => 认凭证挂件(附!, false) as never);
  r.下载附件 = !!认 && !("错" in (认 as object));
  return r;
}
const 串 = (r: Record<string, boolean>) => 列.map((k) => (r[k] ? "T" : "F")).join("");
const 全F = "F".repeat(列.length);

describe("角色 x 动作（口径表）", () => {
  // 列顺序：看合同卡 看发票卡 看凭证确认 看汇率 | 列合同 列发票 列凭证 列确认 | 写合同 写发票 传凭证 确认 撤销 手填 重取 | 下载
  const 应: Record<string, string> = {
    "财务": "TTTT" + "TTTT" + "TTTTFTT" + "T",
    "系统管理员": "TTTT" + "TTTT" + "TTTTTTT" + "T",
    "负责人销售": "TTTT" + "TTTT" + "TFTFFFF" + "T",
    "非负责人销售": 全F,
    "销售管理（有这个下属）": "TTTT" + "TTTT" + "FFFFFFF" + "T",
    "销售管理（没这个下属）": 全F,
    "条线总管理（本线）": "TTTT" + "TTTT" + "FFFFFFF" + "T",
    "条线总管理（别线）": 全F,
    // 教练按现有口径看全部项目（含合同金额），只读；不属本单改动
    "市场管理": 全F, "渠道运营": 全F, "教练": "TTTT" + "TTTT" + "FFFFFFF" + "T", "创建人只读": 全F,
  };
  it("十二种角色逐格真调，和口径一致", async () => {
    const 实: Record<string, string> = {};
    for (const { 名, 人 } of 角色们) 实[名] = 串(await 跑一行(人));
    console.log(`权限表列：${列.join(" ")}\n` + Object.entries(实).map(([k, v]) => `${k}\t${v}`).join("\n"));
    expect(实).toEqual(应);
  }, 120_000);
});
