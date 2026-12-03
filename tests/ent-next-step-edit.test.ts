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

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 改项目下一步时间 } from "@/app/(app)/projects/actions";
import { 北京墙钟转时刻 } from "@/lib/project/time-fields";

afterAll(async () => { await prisma.$disconnect(); });

const 原TZ = process.env.TZ;
let 销售: string;
let 同事: string;
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: "QA", role: "SALES" }; };
const 以 = <T,>(fn: () => Promise<T>) => 以谁的身份(mocks.user.id, fn);
const 刻 = (墙: string) => 北京墙钟转时刻(墙)!;
const 痕数 = (项目: string) => raw.auditLog.count({ where: { entity: "Project", entityId: 项目, action: "update" } });

/** 造一个进行中的项目。默认挂两条沟通：旧的下一步时间不同，新的和项目上的对得上 */
async function 造(opt: { 时间?: string | null; 公海?: boolean; 结局?: string; 沟通?: boolean } = {}) {
  序 += 1;
  const 客户 = (await prisma.customer.create({
    data: { name: `QA-F062客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 销售 },
  })).id;
  const 时间 = opt.时间 === undefined ? "2026-12-18 09:00" : opt.时间;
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
        code: `FUL20990101${String(序).padStart(4, "0")}${String(分钟).padStart(2, "0")}`,
        nextAt: 刻(墙),
      },
    });
    return f.id;
  };
  let 旧沟通: string | null = null;
  let 新沟通: string | null = null;
  if (opt.沟通 !== false && 时间) {
    旧沟通 = await 挂(1, "2026-12-10 09:00");
    新沟通 = await 挂(2, 时间);
  }
  return { 项目, 新沟通, 旧沟通, at };
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  process.env.TZ = 原TZ;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  序 = 0;
  const 人 = async (email: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    return id;
  };
  销售 = await 人("f062-owner");
  同事 = await 人("f062-other");
  忘掉企业版范围();
  当(销售);
});
afterEach(() => { vi.unstubAllEnvs(); process.env.TZ = 原TZ; });

describe("改项目下一步时间", () => {
  it("有资格：项目和设出这条的沟通一起改，更早那条不动，留痕写原时间到新时间", async () => {
    const { 项目, 新沟通, 旧沟通 } = await 造();
    const 新墙 = "2026-12-22 16:45";
    expect(await 以(() => 改项目下一步时间(项目, 新墙))).toEqual({ ok: true });
    const 期望 = 刻(新墙).toISOString();
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(期望);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepText).toBe("发报价");
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(期望);
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 旧沟通! } })).nextAt!.toISOString()).toBe(刻("2026-12-10 09:00").toISOString());
    const 痕 = await raw.auditLog.findMany({ where: { entity: "Project", entityId: 项目, action: "update" } });
    expect(痕).toHaveLength(1);
    expect(痕[0].summary).toContain("下一步时间 2026-12-18 09:00 → 2026-12-22 16:45");
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 下一步时间: { 新: 期望 }, 沟通: 新沟通 });
  });

  it("没有对得上的沟通：只改项目", async () => {
    const { 项目 } = await 造({ 沟通: false });
    expect(await 以(() => 改项目下一步时间(项目, "2026-12-22 16:45"))).toEqual({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(刻("2026-12-22 16:45").toISOString());
    expect(await raw.entFollowUpMeta.count({ where: { projectId: 项目 } })).toBe(0);
    expect(await 痕数(项目)).toBe(1);
  });

  it("无资格被拒，时间不动、不留痕", async () => {
    const { 项目, 新沟通, at } = await 造();
    当(同事);
    expect(await 以(() => 改项目下一步时间(项目, "2026-12-22 16:45"))).toEqual({ ok: false, error: "只有项目负责人能改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("没变不写、不留痕", async () => {
    const { 项目, 新沟通, at } = await 造();
    expect(await 以(() => 改项目下一步时间(项目, "2026-12-18T09:00:00"))).toEqual({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: 新沟通! } })).nextAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("公海被拒", async () => {
    const { 项目, at } = await 造({ 公海: true });
    expect(await 以(() => 改项目下一步时间(项目, "2026-12-22 16:45"))).toEqual({ ok: false, error: "这个项目在公海里，先领取再改" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("已结束被拒", async () => {
    const { 项目, at } = await 造({ 结局: "线索流失" });
    expect(await 以(() => 改项目下一步时间(项目, "2026-12-22 16:45"))).toEqual({
      ok: false, error: "这个项目已经结束（线索流失），不能改下一步时间",
    });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("早于今天的新时间被拒，和记沟通同一句", async () => {
    const { 项目, at } = await 造();
    expect(await 以(() => 改项目下一步时间(项目, "2020-01-02 08:00"))).toEqual({ ok: false, error: "下一步时间不能早于今天" });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).nextStepAt!.toISOString()).toBe(at!.toISOString());
    expect(await 痕数(项目)).toBe(0);
  });

  it("北京与 UTC 宿主时区结果一致", async () => {
    const 墙 = "2026-12-20 15:30";
    const 跑 = async (tz: string) => {
      process.env.TZ = tz;
      const 期望 = 刻(墙).toISOString();
      const { 项目, 新沟通 } = await 造({ 时间: "2026-12-18 09:00" });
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
