/**
 * 首页粘贴直写第二步（E-1084，lib/agent/paste-autofill.ts）：直写写成跟进之后，沟通里说到的项目画像字段补空填入，按必填该推进的推一格。
 * 钉的是：两开关三态（没设算开、显式 false 才关、true 开）；只补空（已有值不动、覆盖整条丢）；留痕（来源：粘贴直写、旧 → 新）；
 * 撤销（沿用画像卡逐项退回）；推进权限不足不推（非负责人什么都不写）；开关关时与第一步一致（不写）；apply.ts 只在直写写成后才接上。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { BusinessConfig } from "@/lib/business-config";
import { 改项目画像 } from "@/lib/project/profile";
import { 注入授权读取 } from "@/lib/capability";

const mocks = vi.hoisted(() => ({ 回: null as unknown, 当前人: { id: "", role: "SALES" } as { id: string; role: string }, 推到: [] as string[], 推进调用: 0, 读后写前: null as null | (() => Promise<void>), 留痕坏: false }));
const 开关 = new Map<string, boolean>();
const 视图 = vi.hoisted(() => ({ 中: false }));
vi.mock("@/lib/biz-core/view-as", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/biz-core/view-as")>("@/lib/biz-core/view-as");
  return { ...真, 视图中跳过: async () => 视图.中 };
});
vi.mock("@/lib/capability-store", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability-store")>("@/lib/capability-store");
  return { ...真, 读能力开关: (k: string) => 开关.get(k) };
});
vi.mock("@/lib/audit", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/audit")>("@/lib/audit");
  return { ...真, recordAudit: async (a: { action?: string }) => { if (mocks.留痕坏 && a.action === "ai_apply") throw new Error("audit down"); return (真.recordAudit as (x: unknown) => Promise<unknown>)(a); } };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async () => mocks.回 }));
vi.mock("@/lib/biz-core/required", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 节点推进生效: () => true }));
vi.mock("@/lib/project/db", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  按必填推进详: async () => { mocks.推进调用++; return { 到: mocks.推到 }; },
}));
vi.mock("@/actions/project-profile-actions", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  改项目画像Action: async (id: string, patch: never) => {
    await mocks.读后写前?.();
    const r = await 改项目画像(mocks.当前人, id, patch);
    return r.ok && r.自动推到?.length ? { ...r, 自动推到: r.自动推到 } : r;
  },
}));
vi.mock("@/lib/enterprise/blocker-finish", () => ({ 完成卡点并收尾: async () => ({ ok: false }) }));
vi.mock("@/packs/finance/ui/projects/payment-actions", () => ({ 记回款: async () => ({ ok: false }), 删回款: async () => ({ ok: false }), 手填回款汇率: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/[id]/actions", () => ({ saveContact: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/actions", () => ({ deleteCustomers: async () => ({ ok: false }) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人.id, name: "测试人", role: mocks.当前人.role }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 粘贴直写后续, 自动填入键, 自动推进键 } = await import("@/lib/agent/paste-autofill");
const { 自动填入开着, 自动推进开着 } = await import("@/lib/biz-core/autofill-switch");
const { 撤回画像卡 } = await import("@/lib/agent/apply-project");

const B = DEFAULT_BUSINESS as BusinessConfig;
let 乙: { id: string; role: string; name: string }; let 丙: { id: string; role: string; name: string };
let 项目id: string; let 沟通id: string;
const 人 = async (email: string) => ({ id: (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id, role: "SALES", name: email });
const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { budgetLevel: true, priceSense: true } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  视图.中 = false;
  开关.set("home-paste-direct-write", true); // 第二步服务端自己再判：第一步直写开关开着才补
  mocks.推到 = []; mocks.推进调用 = 0; mocks.读后写前 = null; mocks.留痕坏 = false;
  乙 = await 人("pa-yi"); 丙 = await 人("pa-bing");
  await prisma.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  const 客户 = await prisma.customer.create({ data: { name: "QA-客户", phone: "13800002029", salesOwnerId: 乙.id } });
  项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户.id, ownerId: 乙.id, creatorId: 乙.id } })).id;
  const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 乙.id, type: "PHONE", title: "", content: "客户说预算批下来了，价格也能接受" } });
  沟通id = f.id;
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
  mocks.当前人 = 乙;
  mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" }, { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" }] };
});
afterEach(() => vi.unstubAllEnvs());

// P-沟通-20
describe("两个开关三态（没设算开，与第一步默认关相反）", () => {
  it("没设 = 开；显式 true = 开；显式 false = 关", () => {
    expect([自动填入开着(), 自动推进开着()]).toEqual([true, true]);
    开关.set(自动填入键, true); 开关.set(自动推进键, true);
    expect([自动填入开着(), 自动推进开着()]).toEqual([true, true]);
    开关.set(自动填入键, false); 开关.set(自动推进键, false);
    expect([自动填入开着(), 自动推进开着()]).toEqual([false, false]);
  });
  it("没设开关：照样补空写入", async () => {
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.画像项?.map((x) => x.键).sort()).toEqual(["budgetLevel", "priceSense"]);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
  });
  it("home-paste-autofill 显式 false：不写，与第一步一致", async () => {
    开关.set(自动填入键, false);
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
    expect(await prisma.auditLog.count({ where: { action: "ai_apply", entityId: "project_profile" } })).toBe(0);
    expect(mocks.推进调用).toBe(0);
  });
  // T-0662 口径变了：企业版常规自动只补字段、不代推（齐了只问一句），开着自动推进也一样
  it("home-paste-autoadvance：开着或显式 false 都只补字段、不代推、可撤", async () => {
    mocks.推到 = ["需求确认"];
    const 开 = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(mocks.推进调用).toBe(0);
    expect(开.推进).toBeUndefined();
    expect(开.可撤).toBe(true);
    // 再来一遍：显式关推进
    await prisma.project.update({ where: { id: 项目id }, data: { budgetLevel: null, priceSense: null } });
    mocks.推进调用 = 0;
    开关.set(自动推进键, false);
    const 关 = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(mocks.推进调用).toBe(0);
    expect(关.推进).toBeUndefined();
    expect(关.可撤).toBe(true);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
  });
});

// P-沟通-19（两入口各看各的开关）
describe("第一道开关跟着入口走", () => {
  let 还原授权: () => void = () => {};
  beforeEach(() => {
    // 飞书入站是登记过的能力，要授权放行（按授权模式、启用功能里有它）；首页直写键未登记，不经授权。自动填入 / 推进是付费项（T-0814），授权里也得含
    还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound", 自动填入键, 自动推进键], 签发时间: "" } }));
  });
  afterEach(() => 还原授权());
  it("首页直写没设 + 飞书直写开着：入口飞书 → 第二步跑；入口首页 → 不跑", async () => {
    开关.delete("home-paste-direct-write");
    开关.set("feishu-inbound", true);
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B, 入口: "飞书" });
    expect(r.画像项?.map((x) => x.键).sort()).toEqual(["budgetLevel", "priceSense"]);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
  });
  it("飞书直写没开、只开首页直写：入口飞书 → 不跑", async () => {
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B, 入口: "飞书" })).toEqual({});
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
  });
});

// P-沟通-20（只补空；撤销不连带退回已补的画像、沿用逐项退回）
describe("只补空、留痕、撤销", () => {
  it("已有值不动：现值有值的项，模型再明说覆盖也丢；只补原来为空的", async () => {
    await 改项目画像(乙, 项目id, { priceSense: "闻价止步" });
    mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" }, { 键: "priceSense", 值: "价格认可", 覆盖: true, 来源: "价格也能接受" }] };
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.画像项?.map((x) => x.键)).toEqual(["budgetLevel"]);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "闻价止步" });
  });
  it("没有可补的（全是覆盖 / 空）：什么都不写", async () => {
    await 改项目画像(乙, 项目id, { priceSense: "闻价止步" });
    mocks.回 = { 建议: [{ 键: "priceSense", 值: "价格认可", 覆盖: true, 来源: "y" }] };
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toMatchObject({ priceSense: "闻价止步" });
  });
  it("留痕：ai_apply 带 来源=粘贴直写，每项旧值 → 新值", async () => {
    await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    const 留 = await prisma.auditLog.findFirst({ where: { action: "ai_apply", entityId: "project_profile" } });
    const d = JSON.parse(留!.detail!);
    expect(d.来源).toBe("粘贴直写");
    expect(d.画像.写入).toEqual(expect.arrayContaining([{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }, { 键: "priceSense", 旧: [], 新: ["价格认可"] }]));
  });
  it("撤销：沿用画像卡逐项退回；退一项另一项还在，写入后又改过的不退", async () => {
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.撤销).toMatchObject({ kind: "project_profile", projectId: 项目id });
    const u = await 撤回画像卡(乙, r.撤销 as never, ["budgetLevel"]);
    expect(u.ok).toBe(true);
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: "价格认可" });
    await 改项目画像(乙, 项目id, { priceSense: "闻价止步" });
    const u2 = await 撤回画像卡(乙, r.撤销 as never, ["priceSense"]);
    expect(u2.ok).toBe(false);
    expect((await 读()).priceSense).toBe("闻价止步");
  });
});

describe("审后必改 B：并发只补空 / 回执照实 / 留痕失败", () => {
  it("读后写前被人填了：不覆盖、整次不写、不留痕、不推进（第二步吞错 = 没补）", async () => {
    mocks.推到 = ["需求确认"];
    mocks.读后写前 = async () => { await prisma.project.update({ where: { id: 项目id }, data: { priceSense: "闻价止步" } }); };
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: "闻价止步" });
    expect(await prisma.auditLog.count({ where: { action: "ai_apply", entityId: "project_profile" } })).toBe(0);
    expect(mocks.推进调用).toBe(0);
  });
  // T-0662 口径变了：企业版不再代推，回执不说已推进，照常可撤
  it("能推也不代推：回执画像项照实给、带撤销，话里不说已推进", async () => {
    mocks.推到 = ["需求确认"];
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.可撤).toBe(true);
    expect(r.撤销).toBeDefined();
    expect(r.画像项?.map((x) => x.键).sort()).toEqual(["budgetLevel", "priceSense"]);
    expect(r.画像项?.find((x) => x.键 === "budgetLevel")).toMatchObject({ 旧文: "—", 新文: "预算充足" });
    expect(mocks.推进调用).toBe(0);
    expect(r.推进).toBeUndefined();
    expect(r.话).not.toContain("已按规则推进");
  });
  it("留痕写失败：画像已写成，回执照样返回、标为不可撤、不给撤销凭据", async () => {
    mocks.留痕坏 = true;
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
    expect(r.可撤).toBe(false);
    expect(r.撤销).toBeUndefined();
    expect(r.画像项?.length).toBe(2);
    expect(r.话).toContain("不能撤销");
  });
});

describe("apply.ts 两次推进都露出来", () => {
  it("带自动填入把第一步和第二步的推进并在一起，不丢第二步", () => {
    const 源 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/dashboard/apply.ts"), "utf8");
    expect(源).toContain('[r.推进, 后.推进].filter(Boolean).join("；")');
  });
});

describe("权限与失败不影响跟进", () => {
  it("非项目负责人：不写、不推进（权限同补画像）", async () => {
    mocks.当前人 = 丙; mocks.推到 = ["需求确认"];
    expect(await 粘贴直写后续(丙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
    expect(mocks.推进调用).toBe(0);
  });
  it("跟进没挂项目：不写", async () => {
    await prisma.followUpProject.deleteMany({ where: { followUpId: 沟通id } });
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
  });
  it("原话只差标点照写；对不上的不写、回执点名", async () => {
    mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算，批下来了。" }, { 键: "priceSense", 值: "价格认可", 来源: "客户觉得很便宜" }] };
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.画像项?.map((x) => x.键)).toEqual(["budgetLevel"]);
    expect(r.话).toContain("在沟通原话里对不上");
    expect(r.没填).toContain("在沟通原话里对不上，没自动填");
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: null });
  });
  it("全对不上：什么都不写、不推，只回一句话", async () => {
    mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "x" }] };
    const r = await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
    expect(r.话).toContain("没自动填");
    expect(r.话).toContain("沟通已记下");
    expect([r.没填, r.项目]).toEqual([r.话, 项目id]);
    expect(r.画像项).toBeUndefined();
    expect([(await 读()).budgetLevel, mocks.推进调用]).toEqual([null, 0]);
  });
  it("模型给了字典外的值：不写；跟进仍在", async () => {
    mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算爆表", 来源: "x" }] };
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await prisma.followUp.count({ where: { id: 沟通id } })).toBe(1);
  });
});

describe("apply.ts 只在直写写成后才接上", () => {
  const 源 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/dashboard/apply.ts"), "utf8");
  it("来源=粘贴直写 + add_followup + 撤销凭据是跟进（真写成）才调第二步", () => {
    expect(源).toContain('r.ok && 选项?.来源 === "粘贴直写" && input?.kind === "add_followup" && r.撤销?.kind === "add_followup"');
  });
  it("开关读法走 能力()（付费项接授权，T-0814；没设算开），不是 新功能开着", () => {
    const s = fs.readFileSync(path.join(process.cwd(), "src/lib/biz-core/autofill-switch.ts"), "utf8");
    expect(s).toContain("能力(能力表.自动填入)");
    expect(s).toContain("能力(能力表.自动推进)");
    // 新功能开着 是「没设 = 关」那套；没设算开的行为见上面「两个开关三态」
    expect(s).not.toContain("新功能开着(自动");
  });
  it("带自动填入出错不让已写成的跟进显示失败（apply.ts 兜住）", () => {
    expect(源).toContain("带自动填入(r, me, r.撤销.id).catch(() => r as ApplyResult)");
  });
});

describe("服务端自己再判，不信客户端的「来源」标记", () => {
  it("第一步直写开关没开 / 显式关：不补画像、不写、不推进（手塞 来源 也一样）", async () => {
    for (const v of [undefined, false]) {
      开关.delete("home-paste-direct-write");
      if (v === false) 开关.set("home-paste-direct-write", false);
      expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
      expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
      expect(mocks.推进调用).toBe(0);
    }
  });
  it("写入前确认开着：不补（这次本该是人点确认）；显式 false / 没设照补", async () => {
    开关.set("home-paste-confirm-first", true);
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
    开关.set("home-paste-confirm-first", false);
    expect((await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).画像项?.length).toBe(2);
  });
  it("切换视图中：不补", async () => {
    视图.中 = true;
    expect(await 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).toEqual({});
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
  });
  it("取不到项目画像 / 业务配置出错也不抛（吞掉当没补）", async () => {
    mocks.回 = new Error("boom") as unknown;
    await expect(粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B })).resolves.toBeTypeOf("object");
  });
});
