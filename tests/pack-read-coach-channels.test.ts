/** 人员、项目、附件三个读取口（T-1808）：拒的两种、带不带范围；教练、渠道两包守门。数据全是编造的 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultClient, prisma } from "@/lib/prisma";
import { 读人员, 读项目, 读附件 } from "@/lib/pack-read";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 包要看 } from "@/packs/needs";
import { resetDb } from "./reset";
import { 注入授权读取 } from "@/lib/capability";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import CoachDeskPage from "@/app/(app)/coach-desk/page";
import ChannelsPage from "@/app/(app)/channels/page";
import { 数全仓 } from "../scripts/pack-read-audit.mjs";

const 当前 = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<Record<string, unknown>>()), requireUser: async () => ({ id: 当前.id, name: `名${当前.id}`, email: `${当前.id}@t`, role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  for (const id of ["r_a", "r_b"]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    await prisma.customer.create({ data: { id: `c_${id}`, name: `客户${id}`, phone: id === "r_a" ? "13800000001" : "13800000002", salesOwnerId: id } });
    await prisma.project.create({ data: { id: `p_${id}`, name: `项目${id}`, customerId: `c_${id}`, ownerId: id, creatorId: id } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 项目ids = async (查: Promise<{ id: string }[]>) => (await 查).map((r) => r.id).sort();

it("默认带范围，和直接查 prisma 一样；不限范围和直接查 defaultClient 一样", async () => {
  await 以谁的身份("r_a", async () => {
    const 带 = await 项目ids(读项目("渠道").project.findMany({ select: { id: true } }));
    expect(带).toEqual(await 项目ids(prisma.project.findMany({ select: { id: true } })));
    expect(带).toEqual(["p_r_a"]);
    const 不限 = await 项目ids(读项目("渠道", "不限范围").project.findMany({ select: { id: true } }));
    expect(不限).toEqual(await 项目ids(defaultClient.project.findMany({ select: { id: true } })));
    expect(不限).toEqual(["p_r_a", "p_r_b"]);
  });
});

describe.each([["人员", 读人员], ["项目", 读项目], ["附件", 读附件]] as const)("%s", (类, 口) => {
  it("声明了、装了：给读", () => expect(() => 口("教练")).not.toThrow());
  it("没声明：拒，带不带范围都拒", () => {
    const 原 = 包要看.教练;
    包要看.教练 = [];
    try {
      expect(() => 口("教练")).toThrow(`教练包没声明要看${类}`);
      expect(() => 口("教练", "不限范围")).toThrow(`教练包没声明要看${类}`);
    } finally {
      包要看.教练 = 原;
    }
  });
  it("包没装：拒", () => {
    vi.stubEnv("CRM_PACKS_OFF", "教练");
    expect(() => 口("教练")).toThrow(`教练包没装，不能读${类}`);
  });
});

it.each(["渠道", "教练"] as const)("守门：%s的人员、项目、附件都走读取口", (包) => {
  expect(数全仓()[包].filter((x) => ["人员", "项目", "附件"].includes(x.类)).map((x) => `${x.文件}:${x.行} ${x.表}`)).toEqual([]);
});

/** 快照在换读取口之前的代码上存的（src/packs/channels、src/packs/coach、渠道页取 5372396502 的版本），时钟固定注入、快照不留日期 */
describe("四种角色看渠道页、教练桌面：改前改后逐条相同（T-1809）", () => {
  const T0 = Date.parse(new Date(1_600_000_000_000).toISOString());
  const 天 = 86_400_000;
  const 抹 = (x: unknown) => JSON.parse(JSON.stringify(x ?? null)
    .replace(/c[a-z0-9]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "<id>")
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (t) => `T0+${Date.parse(t) - T0}`)
    .replace(/\d{4}-\d\d-\d\d/g, (d) => `<第${Date.parse(d) / 天 - Math.floor((T0 + 8 * 3_600_000) / 天)}天>`)
    .replace(/\d{4}-\d\d(?!\d)/g, "<月>"));
  const 前 = (n: number) => new Date(T0 - n * 天);
  let 还原: () => void;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    还原 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(T0).toISOString() } }) as never);
    await prisma.setting.create({ data: { key: "enterprise.cap.coach-desk", value: "true" } });
    for (const [id, bizRole, managerId] of [["dir", "director", null], ["mgr", "sales_mgr", "dir"], ["s1", "sales", "mgr"], ["s2", "sales", null], ["tr", "coach", null]] as const) {
      await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", createdAt: 前(90) } });
      await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
    }
    await prisma.channel.create({ data: { id: "ch1", name: "渠道甲", phone: "", channelOwnerId: "s1", createdById: "mgr", createdAt: 前(60), updatedAt: 前(60) } });
    for (const [i, id] of (["s1", "s2"] as const).entries()) {
      await prisma.customer.create({ data: { id: `k_${id}`, name: `客户k${id}`, phone: `1391300020${i}`, salesOwnerId: id, channelId: "ch1", createdAt: 前(20) } });
      await prisma.project.create({ data: { id: `j_${id}`, name: `项目j${id}`, customerId: `k_${id}`, ownerId: id, creatorId: id, channelId: "ch1", createdAt: 前(20), nextStepText: "回访", nextStepAt: 前(1) } });
      await prisma.followUp.create({ data: { id: `g_${id}`, type: "PHONE", title: "沟通", content: "聊过", customerId: `k_${id}`, ownerId: id, occurredAt: 前(15), createdAt: 前(15) } });
      await prisma.followUpProject.create({ data: { followUpId: `g_${id}`, projectId: `j_${id}`, node: "" } });
      await prisma.contract.create({ data: { id: `h_${id}`, customerId: `k_${id}`, amount: 100 * (i + 1), signedAt: 前(3) } });
      await prisma.entBlocker.create({ data: { phase: "进行中", obstacle: "编造", description: "编造", dueDays: 3, creatorId: id, code: `B-${id}`, customerId: `k_${id}`, projectId: `j_${id}`, title: `卡点${id}`, type: "其他", impact: "高", dueAt: 前(2), status: "待处理", createdAt: 前(5) } as never });
    }
    忘掉企业版范围();
  });
  afterEach(() => { 还原(); vi.useRealTimers(); });

  it.each([["销售", "s1"], ["销售管理", "mgr"], ["总管理", "dir"], ["销售教练", "tr"]] as const)("%s", async (_, 我) => {
    当前.id = 我;
    const 出 = await 以谁的身份(我, async () => ({
      渠道页: ((await ChannelsPage()) as { props: unknown }).props,
      教练台数据: await 读教练台({ id: 我, role: "SALES" } as never, new Date(T0)),
      教练台页: ((await CoachDeskPage()) as { props: unknown }).props,
    }));
    expect(抹(出)).toMatchSnapshot();
  });
});
