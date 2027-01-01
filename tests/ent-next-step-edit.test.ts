/**
 * 待办上的下一步时间直接改（F-062 s3a）：改项目下一步时间。
 *
 * 钉的是：有资格则项目 nextStepAt 和设出这条的沟通 EntFollowUpMeta.nextAt 一起换；
 * 无资格、公海、已结束拒；没变不留痕；北京墙钟在北京与 UTC 宿主时区落到同一时刻。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-f062", role: "SALES", title: "", avatar: null } as {
    id: string; name: string; email: string; role: string; title: string; avatar: null;
  },
}));
/** 默认当不在请求里（cookies 抛错）。切换视图那条才打开，避免空票被当成「有请求但没认出人」 */
const 罐 = vi.hoisted(() => ({ 开: false, 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => {
    if (!罐.开) throw new Error("不在请求里");
    return {
      get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
      set: (n: string, v: string) => void 罐.票.set(n, v),
      delete: (n: string) => void 罐.票.delete(n),
    };
  },
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); },
}));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  getCurrentUser: async () => mocks.user,
  requireUser: async () => mocks.user,
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { SignJWT } from "jose";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 签视图票, 视图票, 等拦下留痕 } from "@/lib/biz-core/view-as";
import { 视图只读话 } from "@/lib/biz-core/view-as-words";
import { 改项目下一步时间, 改项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 跟进去处们 } from "@/lib/enterprise/customer-follow-feed";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { beijingDay } from "@/lib/business-clock";
import { 下一步不能早于今天 } from "@/lib/project/wizard";

afterAll(async () => { await prisma.$disconnect(); });

const 原TZ = process.env.TZ;
let 销售: string;
let 同事: string;
let 只读: string;
let 教练: string;
let 系统: string;
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: "QA", role: "SALES" }; };
const 以 = <T,>(fn: () => Promise<T>) => 以谁的身份(mocks.user.id, fn);
const 刻 = (墙: string) => 北京墙钟转时刻(墙)!;
const 痕数 = (项目: string) => raw.auditLog.count({ where: { entity: "Project", entityId: 项目, action: "update" } });
/** 北京日历日，相对此刻偏移若干天。北京无夏令时，加整天毫秒后的墙钟日就是今天加 N 天 */
const 北京日 = (偏移天 = 0) => beijingDay(new Date(Date.now() + 偏移天 * 86_400_000));
const 墙钟 = (偏移天: number, 钟 = "09:00") => `${北京日(偏移天)} ${钟}`;
const 签会话 = (sub: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));

/** 造一个进行中的项目。默认挂两条沟通：旧的下一步时间不同，新的和项目上的对得上 */
async function 造(opt: { 时间?: string | null; 公海?: boolean; 结局?: string; 沟通?: boolean } = {}) {
  序 += 1;
  const 客户 = (await prisma.customer.create({
    data: { name: `QA-F062客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 销售 },
  })).id;
  await prisma.contact.create({ data: { customerId: 客户, name: "QA联系人" } });
  const 时间 = opt.时间 === undefined ? 墙钟(2, "09:00") : opt.时间;
  const at = 时间 ? 刻(时间) : null;
  const 项目 = (await prisma.project.create({
    data: {
      customerId: 客户, ownerId: 销售, creatorId: 销售, name: `QA-F062项目${序}`, phase: "线索", node: "潜客培育",
      nextStepAt: at, nextStepText: "发报价",
      ...(opt.公海 ? { pooledAt: new Date("2026-12-01T00:00:00.000Z") } : {}),
      ...(opt.结局 ? { result: opt.结局 } : {}),
    },
  })).id;
  const 挂 = async (分钟: number, 墙: string) => {
    const f = await prisma.followUp.create({
      data: {
        type: "PHONE", title: "沟通", content: "聊过", status: "已完成", customerId: 客户, ownerId: 销售,
        occurredAt: new Date("2026-12-01T01:00:00.000Z"),
        createdAt: new Date(Date.UTC(2026, 11, 1, 0, 分钟)),
      },
    });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
    await prisma.entFollowUpMeta.create({
      data: {
        followUpId: f.id, projectId: 项目,
        code: `FUL00000000${String(序).padStart(4, "0")}${String(分钟).padStart(2, "0")}`,
        nextAt: 刻(墙),
      },
    });
    return f.id;
  };
  let 旧沟通: string | null = null;
  let 新沟通: string | null = null;
  if (opt.沟通 !== false && 时间) {
    旧沟通 = await 挂(1, 墙钟(-8, "09:00"));
    新沟通 = await 挂(2, 时间);
  }
  return { 项目, 新沟通, 旧沟通, at };
}

beforeEach(async () => {
  罐.开 = false;
  罐.票.clear();
  vi.useRealTimers();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  process.env.TZ = 原TZ;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  序 = 0;
  const 人 = async (email: string, bizRole = "sales") => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  销售 = await 人("f062-owner");
  同事 = await 人("f062-other");
  只读 = await 人("f062-admin", "admin");
  教练 = await 人("f062-coach", "coach");
  系统 = await 人("f062-sys", "director");
  忘掉企业版范围();
  当(销售);
});
afterEach(() => {
  罐.开 = false;
  罐.票.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  process.env.TZ = 原TZ;
});

describe("改项目下一步时间", () => {
  it("有资格：项目和设出这条的沟通一起改，更早那条不动，留痕写原时间到新时间", async () => {
    const 原来 = 墙钟(2, "09:00");
    const 改成 = 墙钟(4, "16:45");
    const { 项目, 新沟通, 旧沟通 } = await 造();
    expect(await 以(() => 改项目下一步时间(项目, 改成))).toEqual({ ok: true });
    const 期望 = 刻(改成).toISOString();
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(期望);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepText).toBe("发报价");
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(期望);
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 旧沟通! } })).nextAt!.toISOString()).toBe(刻(墙钟(-8, "09:00")).toISOString());
    const 痕 = await raw.auditLog.findMany({ where: { entity: "Project", entityId: 项目, action: "update" } });
    expect(痕).toHaveLength(1);
    expect(痕[0].summary).toContain(`下一步时间 ${原来} → ${改成}`);
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 下一步时间: { 新: 期望 }, 沟通: 新沟通 });
  });

  it("没有对得上的沟通：只改项目", async () => {
    const 改成 = 墙钟(4, "16:45");
    const { 项目 } = await 造({ 沟通: false });
    expect(await 以(() => 改项目下一步时间(项目, 改成))).toEqual({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(刻(改成).toISOString());
    expect(await raw.entFollowUpMeta.count({ where: { projectId: 项目 } })).toBe(0);
    expect(await 痕数(项目)).toBe(1);
  });

  it("无资格被拒，时间不动、不留痕", async () => {
    const { 项目, 新沟通, at } = await 造();
    当(同事);
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({ ok: false, error: "只有项目负责人能改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("只读管理员被拒，时间不动、不留痕", async () => {
    const { 项目, at } = await 造();
    当(只读);
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({ ok: false, error: "只有项目负责人能改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("销售教练被拒，时间不动、不留痕", async () => {
    const { 项目, at } = await 造();
    当(教练);
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({ ok: false, error: "只有项目负责人能改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("系统管理员能改", async () => {
    const 改成 = 墙钟(4, "16:45");
    const { 项目, 新沟通 } = await 造();
    当(系统);
    expect(await 以(() => 改项目下一步时间(项目, 改成))).toEqual({ ok: true });
    const 期望 = 刻(改成).toISOString();
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(期望);
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(期望);
    expect(await 痕数(项目)).toBe(1);
  });

  it("切换视图下写入被拦，时间不动、项目上不留痕", async () => {
    const { 项目, at } = await 造();
    罐.票.set("crm_session", await 签会话(系统));
    罐.票.set(视图票, await 签视图票(系统, 销售));
    罐.开 = true;
    忘掉企业版范围();
    try {
      expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({ ok: false, error: 视图只读话 });
      expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
      expect(await 痕数(项目)).toBe(0);
    } finally {
      罐.开 = false;
      罐.票.clear();
      await 等拦下留痕();
    }
  });

  it("没变不写、不留痕", async () => {
    const 原来 = 墙钟(2, "09:00");
    const { 项目, 新沟通, at } = await 造();
    expect(await 以(() => 改项目下一步时间(项目, `${原来.slice(0, 10)}T09:00:00`))).toEqual({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("公海被拒", async () => {
    const { 项目, at } = await 造({ 公海: true });
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({ ok: false, error: "这个项目在公海里，先领取再改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("已结束被拒", async () => {
    const { 项目, at } = await 造({ 结局: "线索流失" });
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4, "16:45")))).toEqual({
      ok: false, error: "这个项目已经结束（线索流失），不能改下一步时间",
    });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("早于今天的新时间被拒，和记沟通同一句", async () => {
    const { 项目, at } = await 造();
    expect(下一步不能早于今天).toBe("下一步时间不能早于今天");
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(-1, "08:00")))).toEqual({ ok: false, error: "下一步时间不能早于今天" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("日期是今天、钟点比现在早，能改成功", async () => {
    const 日 = beijingDay(new Date());
    const [年, 月, 号] = 日.split("-").map(Number);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 钉在北京 15:30，今天 08:00 钟点更早，日期不是更早
      vi.setSystemTime(new Date(Date.UTC(年, 月 - 1, 号, 7, 30, 0)));
      const 早 = `${日} 08:00`;
      const { 项目, 新沟通 } = await 造({ 时间: 墙钟(2, "09:00") });
      expect(时刻转北京墙钟(new Date())!.slice(11, 16)).toBe("15:30");
      expect(await 以(() => 改项目下一步时间(项目, 早))).toEqual({ ok: true });
      const 期望 = 刻(早).toISOString();
      expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(期望);
      expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(期望);
    } finally {
      vi.useRealTimers();
    }
  });

  it("格式不对被拒，时间不动、不留痕", async () => {
    const { 项目, at } = await 造();
    expect(await 以(() => 改项目下一步时间(项目, "2026-02-30 08:00"))).toEqual({ ok: false, error: "下一步时间格式不对，请选日期和时刻" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("已逾期的时间原样存回：不拦、不写、不留痕", async () => {
    const 逾期 = 墙钟(-3, "08:30");
    const { 项目, 新沟通, at } = await 造({ 时间: 逾期 });
    expect(await 以(() => 改项目下一步时间(项目, 逾期))).toEqual({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("北京与 UTC 宿主时区结果一致", async () => {
    const 墙 = 墙钟(3, "15:30");
    const 跑 = async (tz: string) => {
      process.env.TZ = tz;
      const 期望 = 刻(墙).toISOString();
      const { 项目, 新沟通 } = await 造({ 时间: 墙钟(2, "09:00") });
      expect(await 以(() => 改项目下一步时间(项目, 墙))).toEqual({ ok: true });
      const 项目刻 = (await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString();
      const 沟通刻 = (await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString();
      return { 期望, 项目刻, 沟通刻 };
    };
    const 北京 = await 跑("Asia/Shanghai");
    const 世界 = await 跑("UTC");
    expect(北京.项目刻).toBe(北京.期望);
    expect(北京.沟通刻).toBe(北京.期望);
    expect(世界).toEqual(北京);
  });
});

describe("能改项目下一步时间（加载布尔）", () => {
  /** 同一位客户上四种项目：进行中、公海、已结束、订单阶段且没结局 */
  async function 一页() {
    const 客户 = (await prisma.customer.create({
      data: { name: "布尔客户", phone: "13900008801", salesOwnerId: 销售 },
    })).id;
    const 建 = async (名: string, extra: Record<string, unknown> = {}) => (await prisma.project.create({
      data: {
        customerId: 客户, ownerId: 销售, creatorId: 销售, name: 名,
        phase: "线索", node: "潜客培育", nextStepAt: 刻(墙钟(2, "09:00")), nextStepText: "回访",
        ...extra,
      },
    })).id;
    return {
      客户,
      进行: await 建("进行中"),
      公海: await 建("在公海", { pooledAt: new Date("2026-12-01T00:00:00.000Z") }),
      结束: await 建("已结束", { result: "线索流失" }),
      订单: await 建("订单中", { phase: "订单", node: "生产备货" }),
    };
  }
  const 去处 = async (客户: string) => 以(() => 跟进去处们(mocks.user, 客户));
  const 列表 = async (pool?: "1") => 以(() => 读项目列表(mocks.user, { pageSize: "100", ...(pool ? { pool } : {}) }, 公海超时收回));
  const 格 = (们: { id: string; 能改下一步?: boolean }[], id: string) => 们.find((x) => x.id === id)?.能改下一步;

  it("客户页和项目列表：负责人、订单阶段为真；只读管理员、销售教练、切换视图、公海、已结束为假", async () => {
    const 页 = await 一页();
    当(销售);
    const 客户 = await 去处(页.客户);
    expect(格(客户, 页.进行)).toBe(true);
    expect(格(客户, 页.订单)).toBe(true);
    expect(格(客户, 页.公海)).toBe(false);
    expect(格(客户, 页.结束)).toBe(false);
    const 普通 = await 列表();
    expect(格(普通.行, 页.进行)).toBe(true);
    expect(格(普通.行, 页.订单)).toBe(true);
    expect(格(普通.行, 页.结束)).toBe(false);
    expect(普通.行.some((r) => r.id === 页.公海)).toBe(false);
    const 公海列表 = await 列表("1");
    expect(格(公海列表.行, 页.公海)).toBe(false);

    const 详 = await 以(() => 读项目详情(mocks.user as never, 页.进行));
    expect(详.种).toBe("有");
    if (详.种 === "有") expect(详.props.p.能改下一步时间).toBe(true);
    const org = await 以(() => 权限组织());
    const 行 = await raw.project.findUniqueOrThrow({ where: { id: 页.进行 } });
    expect(能改项目下一步时间({ id: 销售, role: "SALES" }, 行, org)).toBe(true);
    expect(await 以(() => 视图中跳过())).toBe(false);
    // 计划页行内是同一句：查询已把公海、结局排除，再与切换视图相与
    expect(!false && 能改项目下一步时间({ id: 销售, role: "SALES" }, { ownerId: 行.ownerId, pooledAt: null, result: null }, org)).toBe(true);

    for (const [谁, 角] of [[只读, "只读"], [教练, "教练"]] as const) {
      当(谁);
      const 看 = await 去处(页.客户);
      expect(格(看, 页.进行), 角).toBe(false);
      expect(格((await 列表()).行, 页.进行), 角).toBe(false);
    }
    当(只读);
    const 详读 = await 以(() => 读项目详情(mocks.user as never, 页.进行));
    if (详读.种 === "有") expect(详读.props.p.能改下一步时间).toBe(false);

    当(销售);
    罐.票.set("crm_session", await 签会话(系统));
    罐.票.set(视图票, await 签视图票(系统, 销售));
    罐.开 = true;
    忘掉企业版范围();
    try {
      expect(await 以(() => 视图中跳过())).toBe(true);
      expect(格(await 去处(页.客户), 页.进行)).toBe(false);
      expect(格((await 列表()).行, 页.进行)).toBe(false);
      const 详跳 = await 以(() => 读项目详情(mocks.user as never, 页.进行));
      if (详跳.种 === "有") expect(详跳.props.p.能改下一步时间).toBe(false);
      // 同步函数不含票：切换视图下函数本身仍为真，加载布尔为假
      expect(能改项目下一步时间({ id: 销售, role: "SALES" }, 行, await 以(() => 权限组织()))).toBe(true);
    } finally {
      罐.开 = false;
      罐.票.clear();
      await 等拦下留痕();
    }
  });
});

// 下一步改期 / 写完成 / 清空后，旧提醒标已读：三个接线点各一条（notice-settle.ts 下一步办结）
describe("下一步动了，旧提醒标已读", () => {
  const 天 = (墙: string) => 墙.slice(0, 10);
  const 提醒 = (项目: string, 墙: string, 种 = "due") =>
    raw.entNotice.create({ data: { userId: 销售, kind: "提醒", title: "下一步到期", dedupeKey: `${种}:next:${项目}:${天(墙)}` } });
  const 已读 = async (id: string) => (await raw.entNotice.findUniqueOrThrow({ where: { id } })).readAt !== null;
  const 记 = async (项目: string, x: Record<string, unknown>) => {
    const r = await 以(() => 记项目沟通Action(项目, { type: "PHONE", content: "电话聊了报价", occurredAt: 墙钟(-1, "10:00"), 阶段: "线索", 明确回复: true, 下一步: "发报价单", ...x } as never));
    expect(r).toMatchObject({ ok: true });
  };

  it("改期：原日子的提醒标已读", async () => {
    const { 项目 } = await 造();
    const 旧 = await 提醒(项目, 墙钟(2));
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(4)))).toEqual({ ok: true });
    expect(await 已读(旧.id)).toBe(true);
  });

  it("写完成（记一条沟通换了下一步）：原日子的提醒标已读", async () => {
    const { 项目 } = await 造();
    const 旧 = await 提醒(项目, 墙钟(2), "overdue");
    await 记(项目, { 下一步时间: 墙钟(5) });
    expect(await 已读(旧.id)).toBe(true);
  });

  it("清空（改刚记的那条，去掉下一步时间）：那天的提醒标已读", async () => {
    const { 项目 } = await 造();
    await 记(项目, { 下一步时间: 墙钟(5) });
    const 这条 = await raw.followUp.findFirstOrThrow({ where: { projectNode: { projectId: 项目 } }, orderBy: { createdAt: "desc" } });
    const 旧 = await 提醒(项目, 墙钟(5));
    expect(await 以(() => 改项目沟通(项目, 这条.id, { type: "PHONE", content: "电话聊了报价", occurredAt: 墙钟(-1, "10:00"), 下一步: "发报价单", 下一步时间: null }))).toMatchObject({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt).toBeNull();
    expect(await 已读(旧.id)).toBe(true);
  });

  it("改回原日子：读过的不翻回未读，原日子还没读的新提醒不误清", async () => {
    const { 项目 } = await 造();
    const 旧 = await 提醒(项目, 墙钟(2));
    await 以(() => 改项目下一步时间(项目, 墙钟(4)));
    const 改期后 = await 提醒(项目, 墙钟(4));
    const 新 = await 提醒(项目, 墙钟(2), "overdue");
    expect(await 以(() => 改项目下一步时间(项目, 墙钟(2)))).toEqual({ ok: true });
    expect(await 已读(旧.id)).toBe(true);
    expect(await 已读(新.id)).toBe(false);
    expect(await 已读(改期后.id)).toBe(true);
  });
});
