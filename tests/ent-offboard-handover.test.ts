/**
 * 企业版离职原地不动 + 离职交接看板（11-03 C4-4 / B7-2 / C4-5）：
 *   - 办离职只停用：名下客户、项目、线索、渠道原地不动（负责人仍是他），「放进公海」被拒；上级不用开「按组织看客户」也能办
 *   - 看板只给他手填的直属上级和系统管理员；别的销售、只读管理员 FORBIDDEN、一行不改
 *   - 单条交客户（记 deactivate 历史负责人，项目模式下项目跟着走）、单条交项目（记转让痕）、一键全部交给（线索、渠道一起走）
 *   - 接手人只看能不能当负责人：停用的、只读的、没业务角色的不能接；不限业务线（P-转-08，覆盖 B2-7）
 *   - 没开项目模式：看板只列客户、交客户不动项目、交项目回 false
 *   - 查重撞到离职负责人的客户：提示「负责人已离职，请联系 直属上级」，没上级 = 系统管理员
 *   - 重新启用：没交走的还在他名下，不动
 * 11-13 起交了只是发起、接手人确认才转：这里测转法的用例经 helpers/offboard-auto-confirm 发起后马上确认；
 * 确认这一步本身（发起不换负责人、拒收、撤回、重复发起、通知…）见 tests/ent-offboard-confirm.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
  项目模式: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.项目模式 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { reactivateUser, 停用清点 } from "@/app/(app)/settings/member-status-actions";
import { 交接客户, 交接项目, 交接全部 } from "./helpers/offboard-auto-confirm";
import { 读离职交接, 离职交接入口 } from "@/lib/enterprise/offboard-handover";
import { checkDuplicate } from "@/app/(app)/customers/actions";
import { 撞号结论 } from "@/lib/enterprise/contact-dedupe";

let 系统: string, 上级: string, 离职: string, 接手: string, 别的销售: string, 只读: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } });
const 建项目 = (customerId: string, ownerId: string) =>
  prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId } });
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 项目归谁 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.项目模式 = true;
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  接手 = await 建人("taker", "sales", 上级);
  别的销售 = await 建人("other", "sales");
  只读 = await 建人("ro", "admin", null, "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); });

/** 离职的人名下：一位客户（带一个项目、一条待办）、一个挂在别人客户上的项目、一条线索、一个渠道 */
async function 摆数据() {
  const c = await 建客户(离职);
  const p跟客户 = await 建项目(c.id, 离职);
  const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 离职 } });
  const 别人客户 = await 建客户(接手);
  const p单独 = await 建项目(别人客户.id, 离职);
  const lead = await prisma.lead.create({ data: { name: "线索甲", ownerId: 离职 } });
  const ch = await prisma.channel.create({ data: { name: "渠道甲|其他", channelOwnerId: 离职 } });
  return { c, p跟客户, t, 别人客户, p单独, lead, ch };
}

describe("办离职：原地不动", () => {
  it("系统管理员办离职：只停用，客户、项目、线索、渠道负责人仍是他；不记历史负责人", async () => {
    const d = await 摆数据();
    当(系统, "ADMIN");
    expect(await 停用清点(离职)).toEqual({ ok: true, 原地: { 客户: 1, 项目: 2 }, 录音: 0, 作废转让: [] });
    expect(await deactivateUser(离职, "")).toEqual({ ok: true });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 离职 } })).active).toBe(false);
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 项目归谁(d.p跟客户.id)).toBe(离职);
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(离职);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(离职);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: d.ch.id } })).channelOwnerId).toBe(离职);
    expect(await prisma.customerOwnerLog.count()).toBe(0);
    expect(await prisma.entHandover.count()).toBe(0);
  });

  it("离职不进公海：方式「公海」被拒，人还在职、客户没进公海", async () => {
    const c = await 建客户(离职);
    当(系统, "ADMIN");
    const r = await deactivateUser(离职, 接手, "公海");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不再放进公海") });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 离职 } })).active).toBe(true);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: c.id }, select: { pool: true } })).toEqual({ pool: null });
    expect(await 归谁(c.id)).toBe(离职);
  });

  it("传了接手人也不转：企业版办离职不当场交", async () => {
    const c = await 建客户(离职);
    当(系统, "ADMIN");
    expect(await deactivateUser(离职, 接手, "转交")).toEqual({ ok: true });
    expect(await 归谁(c.id)).toBe(离职);
  });

  it("手填直属上级能办，不用开「按组织看客户」；别的销售、只读管理员不能", async () => {
    for (const [id, role] of [[别的销售, "SALES"], [只读, "ADMIN"], [接手, "SALES"]] as const) {
      当(id, role);
      await expect(deactivateUser(离职, "")).rejects.toThrow("FORBIDDEN");
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 离职 } })).active).toBe(true);
    当(上级);
    expect(await deactivateUser(离职, "")).toEqual({ ok: true });
  });

  it("没开项目模式：清点不数项目", async () => {
    mocks.项目模式 = false;
    await 摆数据();
    当(系统, "ADMIN");
    expect(await 停用清点(离职)).toEqual({ ok: true, 原地: { 客户: 1, 项目: 0 }, 录音: 0, 作废转让: [] });
  });

  it("重新启用：没交走的还在他名下，不动", async () => {
    const d = await 摆数据();
    当(系统, "ADMIN");
    await deactivateUser(离职, "");
    当(上级);
    expect((await 交接客户(离职, d.c.id, 接手)).ok).toBe(true);
    当(系统, "ADMIN");
    expect(await reactivateUser(离职)).toEqual({ ok: true });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(离职);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: d.ch.id } })).channelOwnerId).toBe(离职);
    // 人回来了：看板上不再有他
    当(上级);
    expect(await 读离职交接({ id: 上级, role: "SALES" })).toEqual([]);
  });
});

describe("离职交接看板", () => {
  beforeEach(async () => {
    当(系统, "ADMIN");
  });

  it("看板：上级、系统管理员看得到他名下的客户、单独的项目、其余数；别的销售、只读看不到", async () => {
    const d = await 摆数据();
    await deactivateUser(离职, "");
    for (const me of [{ id: 上级, role: "SALES" }, { id: 系统, role: "ADMIN" }]) {
      const 们 = await 读离职交接(me);
      expect(们).toHaveLength(1);
      expect(们[0]).toMatchObject({
        id: 离职, 上级: "mgr", 交接中: false,
        客户: [{ id: d.c.id, 项目数: 1 }],
        项目: [{ id: d.p单独.id }],
        其余: { 线索: 1, 渠道: 1, 待办: 0 },
      });
    }
    expect(await 读离职交接({ id: 别的销售, role: "SALES" })).toEqual([]);
    expect(await 读离职交接({ id: 只读, role: "ADMIN" })).toEqual([]);
  });

  it("入口：上级、系统管理员有待交接时带人数；有下属没待交接的上级摆 0；销售、只读不摆", async () => {
    expect(await 离职交接入口({ id: 上级, role: "SALES" })).toBe(0);
    expect(await 离职交接入口({ id: 系统, role: "ADMIN" })).toBeNull();
    await 建客户(离职);
    await deactivateUser(离职, "");
    expect(await 离职交接入口({ id: 上级, role: "SALES" })).toBe(1);
    expect(await 离职交接入口({ id: 系统, role: "ADMIN" })).toBe(1);
    expect(await 离职交接入口({ id: 别的销售, role: "SALES" })).toBeNull();
    expect(await 离职交接入口({ id: 只读, role: "ADMIN" })).toBeNull();
  });

  it("交接动作：别的销售、只读、在职的人 FORBIDDEN，一行不改", async () => {
    const d = await 摆数据();
    await deactivateUser(离职, "");
    for (const [id, role] of [[别的销售, "SALES"], [只读, "ADMIN"]] as const) {
      当(id, role);
      await expect(交接客户(离职, d.c.id, 接手)).rejects.toThrow("FORBIDDEN");
      await expect(交接项目(离职, d.p单独.id, 接手)).rejects.toThrow("FORBIDDEN");
      await expect(交接全部(离职, 接手)).rejects.toThrow("FORBIDDEN");
    }
    // 在职的人不在看板上，上级也不能拿这一页转他的客户
    const 在职的 = await 建客户(接手);
    当(上级);
    await expect(交接客户(接手, 在职的.id, 别的销售)).rejects.toThrow("FORBIDDEN");
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 归谁(在职的.id)).toBe(接手);
  });

  it("接手人只看能不能当负责人：停用的、只读的接不了；不能交给自己", async () => {
    const c = await 建客户(离职);
    const 也走了 = await 建人("gone", "sales", 上级);
    await prisma.user.update({ where: { id: 也走了 }, data: { active: false } });
    await deactivateUser(离职, "");
    当(上级);
    for (const to of [也走了, 只读, 离职, ""]) {
      expect((await 交接客户(离职, c.id, to)).ok).toBe(false);
    }
    expect(await 归谁(c.id)).toBe(离职);
  });

  it("P-转-08 接手人不限业务线：内贸的上级能交给外贸的销售（单条客户、单条项目、全部交给）；没业务角色的照拦", async () => {
    await prisma.entMember.updateMany({ where: { userId: { in: [上级, 离职] } }, data: { line: "内贸" } });
    const 外贸 = await 建人("wm", "sales");
    await prisma.entMember.update({ where: { userId: 外贸 }, data: { line: "外贸" } });
    const 没角色 = await 建人("norole", "");
    const d = await 摆数据();
    await deactivateUser(离职, "");
    当(上级);
    expect((await 交接客户(离职, d.c.id, 没角色)).ok).toBe(false);
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 交接客户(离职, d.c.id, 外贸)).toMatchObject({ ok: true });
    expect(await 归谁(d.c.id)).toBe(外贸);
    expect(await 交接项目(离职, d.p单独.id, 外贸)).toMatchObject({ ok: true });
    expect(await 项目归谁(d.p单独.id)).toBe(外贸);
    expect(await 交接全部(离职, 外贸)).toMatchObject({ ok: true });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(外贸);
  });

  it("单条交客户：项目、待办跟着走，记 deactivate 历史负责人；单独的项目不动", async () => {
    const d = await 摆数据();
    await deactivateUser(离职, "");
    当(上级);
    expect(await 交接客户(离职, d.c.id, 接手)).toMatchObject({ ok: true });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p跟客户.id)).toBe(接手);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect(await prisma.customerOwnerLog.findFirst({ where: { customerId: d.c.id } })).toMatchObject({ fromOwnerId: 离职, toOwnerId: 接手, kind: "deactivate", userId: 上级 });
    // 再交一次：已不在他名下
    expect((await 交接客户(离职, d.c.id, 别的销售)).ok).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "handover" } })).toBe(1);
  });

  it("单条交项目：记转让痕", async () => {
    const d = await 摆数据();
    await deactivateUser(离职, "");
    expect(await 交接项目(离职, d.p单独.id, 接手)).toMatchObject({ ok: true });
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect(await prisma.projectNodeLog.findFirst({ where: { projectId: d.p单独.id, kind: "transfer" } })).toMatchObject({ fromOwnerId: 离职, toOwnerId: 接手 });
    expect(await 归谁(d.c.id)).toBe(离职);
  });

  // P-转-61
  it("一键全部交给：客户、项目、待办、线索、渠道一起走，交完看板上没有他", async () => {
    const d = await 摆数据();
    await deactivateUser(离职, "");
    当(上级);
    const r = await 交接全部(离职, 接手);
    expect(r).toMatchObject({ ok: true });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p跟客户.id)).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(接手);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(接手);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: d.ch.id } })).channelOwnerId).toBe(接手);
    expect(await 读离职交接({ id: 上级, role: "SALES" })).toEqual([]);
    expect(await 离职交接入口({ id: 上级, role: "SALES" })).toBe(0);
  });

  /** 主渠道负责人（迁移 118，P-渠道-10）：和子渠道负责人同一处交——看板「其余」里数出来、「全部交给」时一起走 */
  it("主渠道负责人：名下只剩主渠道也上看板、入口算他；全部交给后主渠道负责人换成接手人，别人的主渠道、已有客户身上的渠道负责人不动", async () => {
    const 他的 = await prisma.entChannelMain.create({ data: { name: "只有主渠道的", ownerId: 离职 } });
    const 他的二 = await prisma.entChannelMain.create({ data: { name: "有子渠道的主", ownerId: 离职 } });
    const 别人的 = await prisma.entChannelMain.create({ data: { name: "别人的主", ownerId: 别的销售 } });
    const 老客户 = await prisma.customer.create({ data: { name: "老客户", phone: "13911110000", salesOwnerId: 别的销售, channelOwnerId: 离职 } });
    await deactivateUser(离职, "");
    for (const me of [{ id: 上级, role: "SALES" }, { id: 系统, role: "ADMIN" }]) {
      const 们 = await 读离职交接(me);
      expect(们).toHaveLength(1);
      expect(们[0]).toMatchObject({ id: 离职, 客户: [], 项目: [], 其余: { 线索: 0, 渠道: 0, 主渠道: 2, 待办: 0 } });
    }
    // 入口照摆（名下有主渠道），角标放待交接客户数（T-0259）：他名下没有客户 = 0，不再是人数
    expect(await 离职交接入口({ id: 上级, role: "SALES" })).toBe(0);
    // 别的销售、只读管理员照旧办不了，主渠道负责人一格不动
    for (const [id, role] of [[别的销售, "SALES"], [只读, "ADMIN"]] as const) {
      当(id, role);
      await expect(交接全部(离职, 接手)).rejects.toThrow("FORBIDDEN");
    }
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 他的.id } })).ownerId).toBe(离职);
    当(上级);
    const r = await 交接全部(离职, 接手);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("2 个主渠道") });
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 他的.id } })).ownerId).toBe(接手);
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 他的二.id } })).ownerId).toBe(接手);
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 别人的.id } })).ownerId).toBe(别的销售);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 老客户.id } })).channelOwnerId).toBe(离职);
    expect(await 读离职交接({ id: 上级, role: "SALES" })).toEqual([]);
    const 痕 = await prisma.auditLog.findFirstOrThrow({ where: { action: "handover", entityId: 离职 }, orderBy: { at: "desc" } });
    expect(痕.summary).toContain("2 个主渠道");
  });

  it("主渠道负责人：和子渠道、客户一起全部交给；单条交客户不带主渠道", async () => {
    const d = await 摆数据();
    const 主 = await prisma.entChannelMain.create({ data: { name: "渠道甲", ownerId: 离职 } });
    await deactivateUser(离职, "");
    当(上级);
    expect(await 交接客户(离职, d.c.id, 接手)).toMatchObject({ ok: true });
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 主.id } })).ownerId).toBe(离职);
    expect(await 交接全部(离职, 接手)).toMatchObject({ ok: true });
    expect((await prisma.entChannelMain.findUniqueOrThrow({ where: { id: 主.id } })).ownerId).toBe(接手);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: d.ch.id } })).channelOwnerId).toBe(接手);
  });

  /** P-转-18：他客户上已停用同事的进行中项目，交接时随客户给接手人；在职同事的、已结束的不动 */
  async function 摆停用同事项目() {
    const d = await 摆数据();
    const 早走 = await 建人("gone", "sales", 上级);
    const 在职 = await 建人("still", "sales", 上级);
    const p停用 = await 建项目(d.c.id, 早走);
    const p结束 = await prisma.project.update({ where: { id: (await 建项目(d.c.id, 早走)).id }, data: { result: "成功交付" } });
    const p在职 = await 建项目(d.c.id, 在职);
    await prisma.user.update({ where: { id: 早走 }, data: { active: false } });
    await deactivateUser(离职, "");
    return { ...d, 早走, 在职, p停用, p结束, p在职 };
  }

  it("P-转-18 看板：他客户的项目数算上已停用同事的进行中项目", async () => {
    const d = await 摆停用同事项目();
    const 们 = await 读离职交接({ id: 上级, role: "SALES" });
    expect(们.find((x) => x.id === 离职)?.客户).toEqual([expect.objectContaining({ id: d.c.id, 项目数: 2 })]);
  });

  it("P-转-18 单条交客户：已停用同事的进行中项目跟客户给接手人，记转让痕；在职同事的、已结束的不动", async () => {
    const d = await 摆停用同事项目();
    当(上级);
    expect(await 交接客户(离职, d.c.id, 接手)).toMatchObject({ ok: true });
    expect(await 项目归谁(d.p停用.id)).toBe(接手);
    expect(await prisma.projectNodeLog.findFirst({ where: { projectId: d.p停用.id, kind: "transfer" } })).toMatchObject({ fromOwnerId: d.早走, toOwnerId: 接手 });
    expect(await 项目归谁(d.p结束.id)).toBe(d.早走);
    expect(await 项目归谁(d.p在职.id)).toBe(d.在职);
  });

  it("P-转-18 一键全部交给：已停用同事的进行中项目一起给接手人；在职同事的、已结束的不动", async () => {
    const d = await 摆停用同事项目();
    当(上级);
    expect(await 交接全部(离职, 接手)).toMatchObject({ ok: true });
    expect(await 项目归谁(d.p停用.id)).toBe(接手);
    expect(await 项目归谁(d.p结束.id)).toBe(d.早走);
    expect(await 项目归谁(d.p在职.id)).toBe(d.在职);
  });

  it("没开项目模式：只列客户；交客户、全部交给都不动项目；交项目回不成", async () => {
    mocks.项目模式 = false;
    const d = await 摆数据();
    await deactivateUser(离职, "");
    const [p] = await 读离职交接({ id: 上级, role: "SALES" });
    expect(p.项目).toEqual([]);
    expect(p.客户).toEqual([{ id: d.c.id, name: d.c.name, 项目数: 0 }]);
    当(上级);
    expect((await 交接项目(离职, d.p单独.id, 接手)).ok).toBe(false);
    expect((await 交接客户(离职, d.c.id, 接手)).ok).toBe(true);
    expect(await 项目归谁(d.p跟客户.id)).toBe(离职);
    expect((await 交接全部(离职, 接手)).ok).toBe(true);
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(接手);
  });
});

/* P-转-05 通知接手人：11-13 起交了只是发起，「等你确认」的通知、确认后告诉发起人见 tests/ent-offboard-confirm.test.ts */

describe("查重：负责人已离职指直属上级（C4-5）", () => {
  /** E-260：企业版客户没有电话，号在主联系人身上（新建弹窗失焦查重 checkDuplicate 按联系人号码查） */
  const 号挂联系人 = (c: { id: string; phone: string }) => prisma.contact.create({ data: { name: "联系人", phone: c.phone, isPrimary: true, customerId: c.id } });
  it("撞号结论、checkDuplicate：指他的直属上级", async () => {
    const c = await 建客户(离职);
    await 号挂联系人(c);
    当(系统, "ADMIN");
    await deactivateUser(离职, "");
    当(别的销售);
    const r = await 撞号结论(prisma, [c.id], 别的销售, 别的销售);
    expect(r.状态).toBe("重复");
    expect(r.提示).toContain("负责人已离职，请联系 mgr");
    expect(r.撞).toMatchObject({ 负责人已离职找: "mgr" });
    expect(await checkDuplicate(c.phone)).toMatchObject({ 负责人已离职找: "mgr" });
  });

  it("没填上级、上级也走了：指系统管理员；负责人在职照原来的说法", async () => {
    const c = await 建客户(离职);
    const 在职的 = await 建客户(接手);
    await 号挂联系人(在职的);
    当(系统, "ADMIN");
    await deactivateUser(离职, "");
    await prisma.user.update({ where: { id: 上级 }, data: { active: false } });
    当(别的销售);
    expect((await 撞号结论(prisma, [c.id], 别的销售, 别的销售)).提示).toContain("请联系 系统管理员");
    const 照旧 = await 撞号结论(prisma, [在职的.id], 别的销售, 别的销售);
    expect(照旧.提示).not.toContain("已离职");
    expect(照旧.撞).not.toHaveProperty("负责人已离职找");
    const 在职撞 = await checkDuplicate(在职的.phone);
    expect(在职撞).toMatchObject({ salesOwnerName: expect.any(String) });
    expect(在职撞).not.toHaveProperty("负责人已离职找");
  });
});

describe("页面", () => {
  it("设置成员页企业版办离职不再给「放进公海」；离职交接页只读、不是谁上级的人 404", async () => {
    const members = await readFile("src/app/(app)/settings/MembersTab.tsx", "utf8");
    expect(members).toContain("deactivateUser(r.id, \"\")");
    expect(members).not.toMatch(/value[:=]\s*"公海"/);
    const page = await readFile("src/app/(app)/projects/handover/page.tsx", "utf8");
    expect(page).toContain("只读角色(me, org)");
    expect(page).toContain("NoAccessPage");
    expect(page).toContain("managerId: me.id, userId: { not: me.id }");
  });
});
