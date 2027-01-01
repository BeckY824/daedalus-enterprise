/**
 * T-1472：记沟通写下一步时，出卡 / 开表单以后同事刚改过的那件要留成客户跟进计划，不能盖没了；删这条沟通退回同事那件。
 * 数据全是编的；时钟固定注入。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 公海按线开关key } from "@/lib/pool-by-line-switch";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 改项目下一步时间, 删项目沟通, 改项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action, 项目沟通须知 } from "@/actions/project-followup-actions";
import { 下一步版of } from "@/lib/biz-core/follow-next-step";
import { 撞上话 } from "@/lib/project/next-step-clash-note";
import { 现看到的版, 存后换版 } from "@/lib/project-core/next-step-ver";
import { buildProjectProposal } from "@/lib/agent/project-proposals";
import { 记到现有项目, 新提交号 } from "@/app/(app)/projects/new/wizard-t1214";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 86_400_000;
/** 随便一个北京上午 10 点，只当固定时钟用 */
const T0 = 20_000 * 天 + 2 * 3_600_000;
const 日 = (n: number) => 北京日(T0 + n * 天);
const 刻 = (n: number) => new Date(T0 + n * 天);
const 墙 = (n: number) => `${日(n)} 10:00`;
let 我: string, 同事: string, 客户: string, 项目: string;
const 当 = (id: string, name: string, role = "SALES") => { mocks.user = { ...mocks.user, id, name, role }; };
const 当我 = () => 当(我, "小王");
const 当同事 = () => 当(同事, "老周", "ADMIN");

const 下一步 = () => raw.project.findUniqueOrThrow({ where: { id: 项目 }, select: { nextStepText: true, nextStepAt: true } });
const 看到 = async () => 下一步版of(项目, await 下一步());
const 设 = (nextStepText: string | null, nextStepAt: Date | null) => raw.project.update({ where: { id: 项目 }, data: { nextStepText, nextStepAt } });
const 计划们 = () => raw.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { createdAt: "asc" } });
let 序 = 0;
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价第 ${++序} 回`, occurredAt: 墙(-1), 阶段: "线索", 明确回复: true, 下一步: "丙：寄样品", 下一步时间: 墙(5), ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r as typeof r & { followUpId: string; 撞上话?: string };
};
const 丙 = { nextStepText: "丙：寄样品", nextStepAt: 刻(5) };
const 删 = async (id: string) => expect(await 删项目沟通(项目, id)).toEqual({ ok: true });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (name: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  同事 = await 人("老周", "ADMIN", "director");
  我 = await 人("小王", "SALES", "sales_mgr");
  当我();
  客户 = (await raw.customer.create({ data: { contacts: { create: { name: "编造联系人", isPrimary: true } }, name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  项目 = (await raw.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目", phase: "线索", node: "潜客培育", nextStepText: "甲：发报价", nextStepAt: 刻(2) } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 同事走真入口记一条沟通，把下一步改成乙 */
const 同事改成乙 = async (x: Record<string, unknown> = {}) => { 当同事(); await 记({ 下一步: "乙：约见面", 下一步时间: 墙(3), ...x }); 当我(); };

describe("记沟通时下一步撞上了", () => {
  it("出卡后没人改过：直接换，不多出计划、回执不多话", async () => {
    const r = await 记({ 下一步版: await 看到() });
    expect(await 下一步()).toEqual(丙);
    expect(await 计划们()).toHaveLength(0);
    expect(r.撞上话).toBeUndefined();
  });

  it("按组织看开着、我是普通销售：读不到同事的操作日志，回执照样写得出是谁改的", async () => {
    await raw.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } });
    await setSetting("enterprise.rule.org_scope", true);
    invalidateSettingsCache(); 忘掉企业版范围();
    const 以我 = <T,>(f: () => Promise<T>) => 以谁的身份(我, f);
    const 下一步版 = await 看到();
    await 同事改成乙();
    const r = await 以我(() => 记({ 下一步版 }));
    expect(r.撞上话).toBe("项目下一步刚被 老周 改成「乙：约见面」，已另记成跟进计划");
  });

  it("项目归我、客户归别人：写最近改的那位，不认成更早改到同一时刻的人；客户在别线公海写「同事」", async () => {
    const 建 = async (name: string, bizRole: string, line?: string) => {
      const id = (await raw.user.create({ data: { email: name, name, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } })).id;
      await raw.entMember.create({ data: { userId: id, bizRole, line } });
      return id;
    };
    const 别人 = await 建("老吴", "sales", "外贸"), 乙 = await 建("老郑", "director");
    await raw.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales", line: "内贸" } });
    await raw.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 别人, bizLine: "外贸" } });
    await setSetting("enterprise.rule.org_scope", true);
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache(); 忘掉企业版范围();
    当同事();
    expect(await 改项目下一步时间(项目, 墙(3))).toMatchObject({ ok: true });
    const 被顶 = { 事: "乙：约见面", 时间: 刻(3), 计划: { id: "x", 版: "x", 日: 日(3) } };
    const 说 = () => 以谁的身份(我, () => 撞上话({ id: 我, name: "小王", role: "SALES" }, 客户, 项目, 被顶));
    expect(await 说()).toContain("刚被 老周 改成");
    vi.setSystemTime(new Date(T0 + 60_000));
    当(乙, "老郑", "ADMIN");
    await 记({ 下一步: "乙：约见面", 下一步时间: 墙(3) });
    当我();
    expect(await 说()).toContain("刚被 老郑 改成");
    await raw.customerPool.create({ data: { customerId: 客户 } });
    expect(await 以谁的身份(我, () => 别线公海只读({ id: 我, role: "SALES" }, 客户))).toBe(true);
    expect(await 说()).toContain("刚被 同事 改成");
  });

  it("没带版、版认不出（换过密钥）：照旧直接换", async () => {
    const 版 = await 看到();
    await 设("乙：约见面", 刻(3));
    await 记({ 下一步版: `00000000.${版.split(".")[1]}` });
    await 设("乙：约见面", 刻(3));
    await 记();
    await 设("乙：约见面", 刻(3));
    await 记({ 下一步版: { 乱: 1 } });
    expect(await 计划们()).toHaveLength(0);
  });

  it("同事改了事项：乙留成负责人的跟进计划，回执说是谁改的，日志不留原文", async () => {
    const 下一步版 = await 看到();
    await 同事改成乙();
    const r = await 记({ 下一步版 });
    expect(await 下一步()).toEqual(丙);
    const 列 = await 计划们();
    expect(列).toHaveLength(1);
    expect(列[0]).toMatchObject({ subject: "乙：约见面", plannedAt: 刻(3), plannedHasTime: true, ownerId: 我, done: false });
    expect(r.撞上话).toBe("项目下一步刚被 老周 改成「乙：约见面」，已另记成跟进计划");
    const 日志 = await raw.auditLog.findMany({ where: { OR: [{ entityId: r.followUpId }, { entityId: 列[0].id }] } });
    expect(日志).toHaveLength(2);
    expect(JSON.stringify(日志)).not.toContain("约见面");
  });

  it("只写了日期的（存成 08:30）：计划也按纯日期", async () => {
    const 下一步版 = await 看到();
    await 设("乙：约见面", new Date(`${日(3)}T08:30:00+08:00`));
    const r = await 记({ 下一步版 });
    expect(await 计划们()).toMatchObject([{ plannedOn: 日(3), plannedHasTime: false }]);
    expect(r.撞上话).toContain("刚被 同事 改成");
  });

  it("同事只改了日子：按现在的日子留", async () => {
    const 下一步版 = await 看到();
    当同事();
    expect(await 改项目下一步时间(项目, 墙(4))).toMatchObject({ ok: true });
    当我();
    const 改后 = (await 下一步()).nextStepAt;
    const r = await 记({ 下一步版 });
    expect(await 下一步()).toEqual(丙);
    expect(await 计划们()).toMatchObject([{ subject: "甲：发报价", plannedAt: 改后 }]);
    expect(r.撞上话).toBe("项目下一步刚被 老周 改成「甲：发报价」，已另记成跟进计划");
  });

  it("同事清空了：写进丙，不复活甲", async () => {
    const 下一步版 = await 看到();
    await 设(null, null);
    const r = await 记({ 下一步版 });
    expect(await 下一步()).toEqual(丙);
    expect(await 计划们()).toHaveLength(0);
    expect(r.撞上话).toBeUndefined();
  });

  it("同事改的和丙是同一件事：不另留；删这条退回同事定的日子", async () => {
    const 下一步版 = await 看到();
    await 设("丙：寄样品", 刻(3));
    const r = await 记({ 下一步版 });
    expect(await 下一步()).toEqual(丙);
    expect(await 计划们()).toHaveLength(0);
    expect(r.撞上话).toBeUndefined();
    await 删(r.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: "丙：寄样品", nextStepAt: 刻(3) });
  });

  it("自己在另一个窗口改的：一样按现在的为准", async () => {
    const 下一步版 = await 看到();
    await 记({ 下一步: "乙：约见面", 下一步时间: 墙(3) });
    const r = await 记({ 下一步版 });
    expect(await 计划们()).toMatchObject([{ subject: "乙：约见面" }]);
    expect(r.撞上话).toContain("刚被 你 改成");
  });

  it("乙没定日子：按丙的日子排；丙也没日子排在当天，回执都说一声", async () => {
    const 下一步版 = await 看到();
    await 设("乙：约见面", null);
    const r = await 记({ 下一步版 });
    expect(await 计划们()).toMatchObject([{ plannedAt: 刻(5) }]);
    expect(r.撞上话).toContain(`（原来没定日子，先按这次的日子排在 ${日(5)}）`);
    await raw.followPlan.deleteMany({});
    await 设("乙：约见面", null);
    const r2 = await 记({ 下一步版, 下一步时间: null });
    expect(await 计划们()).toMatchObject([{ plannedOn: 日(0), plannedHasTime: false }]);
    expect(r2.撞上话).toContain(`（原来没定日子，先排在当天 ${日(0)}）`);
    await 删(r2.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: "乙：约见面", nextStepAt: null });
  });

  it("只有日子没写事：不建计划，回执写原来的日子；删这条退回那个日子", async () => {
    const 下一步版 = await 看到();
    await 设(null, 刻(3));
    const r = await 记({ 下一步版 });
    expect(await 计划们()).toHaveLength(0);
    expect(r.撞上话).toBe(`项目下一步刚被 同事 改过，没写事项，原来的日子是 ${日(3)}`);
    await 删(r.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: null, nextStepAt: 刻(3) });
  });

  it("负责人停用了：计划归点确认的人", async () => {
    const 下一步版 = await 看到();
    await 设("乙：约见面", 刻(3));
    await raw.user.update({ where: { id: 我 }, data: { active: false } });
    当同事();
    await 记({ 下一步版 });
    expect(await 计划们()).toMatchObject([{ ownerId: 同事 }]);
  });
});

describe("撤销这条沟通", () => {
  it("退回乙，不退回甲；另记的计划一起收走", async () => {
    const 下一步版 = await 看到();
    await 同事改成乙();
    const r = await 记({ 下一步版 });
    await 删(r.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: "乙：约见面", nextStepAt: 刻(3) });
    expect(await 计划们()).toHaveLength(0);
  });

  it("另记的计划已经被人动过：计划留着，项目照旧清空", async () => {
    const 下一步版 = await 看到();
    await 同事改成乙();
    const r = await 记({ 下一步版 });
    vi.setSystemTime(new Date(T0 + 60_000));
    await raw.followPlan.updateMany({ data: { done: true } });
    await 删(r.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: null, nextStepAt: null });
    expect(await 计划们()).toHaveLength(1);
  });
});

describe("30 分钟内改过这条再删、金额遮罩", () => {
  it("改过下一步再删：照样退回同事那件，另记的计划收走", async () => {
    const 下一步版 = await 看到();
    await 同事改成乙();
    const r = await 记({ 下一步版 });
    vi.setSystemTime(new Date(T0 + 5 * 60_000));
    expect(await 改项目沟通(项目, r.followUpId, { type: "PHONE", content: "改过的内容", occurredAt: 墙(-1), 下一步: "丁：改过的下一步", 下一步时间: 墙(6) })).toMatchObject({ ok: true });
    expect(await 下一步()).toEqual({ nextStepText: "丁：改过的下一步", nextStepAt: 刻(6) });
    await 删(r.followUpId);
    expect(await 下一步()).toEqual({ nextStepText: "乙：约见面", nextStepAt: 刻(3) });
    expect(await 计划们()).toHaveLength(0);
  });

  describe("记的时候和同事写的是同一件事", () => {
    const 改 = async (id: string, x: Record<string, unknown>) => {
      const r = await 改项目沟通(项目, id, { type: "PHONE", content: "改过的内容", occurredAt: 墙(-1), 下一步: "丙：寄样品", 下一步时间: 墙(5), ...x } as never);
      expect(r).toMatchObject({ ok: true });
      return r as { 提示?: string };
    };
    const 记同一件 = async () => {
      const 下一步版 = await 看到();
      await 同事改成乙({ 下一步: "丙：寄样品" });
      const r = await 记({ 下一步版 });
      expect(await 计划们()).toHaveLength(0);
      vi.setSystemTime(new Date(T0 + 5 * 60_000));
      return r.followUpId;
    };
    const 同事的 = { nextStepText: "丙：寄样品", nextStepAt: 刻(3) };

    it("改成别的事：同事那件留成计划、说一句；再改一次不多留；删了退回同事那件", async () => {
      const id = await 记同一件();
      expect((await 改(id, { 下一步: "丁：改过的下一步", 下一步时间: 墙(6) })).提示).toContain("已另记成跟进计划");
      expect(await 计划们()).toMatchObject([{ subject: "丙：寄样品", plannedAt: 刻(3), ownerId: 我 }]);
      vi.setSystemTime(new Date(T0 + 10 * 60_000));
      expect((await 改(id, { 下一步: "戊：又改一次", 下一步时间: 墙(7) })).提示).toBeUndefined();
      expect(await 计划们()).toHaveLength(1);
      await 删(id);
      expect(await 下一步()).toEqual(同事的);
      expect(await 计划们()).toHaveLength(0);
    });

    it("只改内容或只改日子：不留计划，删了退回同事那件", async () => {
      const id = await 记同一件();
      await 改(id, {});
      await 改(id, { 下一步时间: 墙(6) });
      expect(await 计划们()).toHaveLength(0);
      await 删(id);
      expect(await 下一步()).toEqual(同事的);
    });
  });

  it("看不到金额的人：回执里的金额遮住，看得到的照原文", async () => {
    const id = (await raw.user.create({ data: { email: "市场", name: "小李", title: "", role: "SALES", password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole: "marketing_mgr" } });
    // 市场管理对公海里的项目不看金额
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: 刻(0) } });
    忘掉企业版范围();
    const 顶 = { 事: "乙：报价 88万元", 时间: 刻(3), 计划: { id: "x", 版: "x", 日: 日(3) } };
    const 遮 = await 撞上话({ id, name: "小李", role: "SALES" }, 客户, 项目, 顶);
    expect(遮).toContain("[金额]");
    expect(遮).not.toContain("88");
    expect(await 撞上话({ id: 我, name: "小王", role: "SALES" }, 客户, 项目, 顶)).toContain("88万元");
  });
});

/** 永远成立：撞上时被顶的那件一定在计划里；没撞上不多计划；刚记的马上删，退回被顶的那件 */
it("随机顺序：同事改、我拿旧版或新版记、记完就删", async () => {
  for (const 种子 of [1, 2, 3]) {
    let s = 种子 * 7919;
    const 随 = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    await raw.followPlan.deleteMany({});
    await 设("甲：发报价", 刻(2));
    let 版 = await 看到();
    const 动作: string[] = [];
    for (let i = 0; i < 12; i++) {
      vi.setSystemTime(new Date(T0 + (种子 * 100 + i) * 60_000));
      const 前 = await 下一步(), 前计划 = await 计划们();
      const 话 = () => `种子 ${种子}：${动作.join(" → ")}`;
      const 步 = 随(4);
      if (步 === 0) { 动作.push("同事改"); await 设(`乙${种子}-${i}`, 刻(1 + 随(4))); continue; }
      if (步 === 1) { 动作.push("重新打开"); 版 = await 看到(); continue; }
      动作.push(步 === 2 ? "记" : "记完删");
      const 撞 = 版 !== 下一步版of(项目, 前) && !!前.nextStepText;
      const r = await 记({ 下一步: `丙${种子}-${i}`, 下一步版: 版 });
      const 后 = await 计划们();
      expect(后.length, 话()).toBe(前计划.length + (撞 ? 1 : 0));
      if (撞) expect(后.some((x) => x.subject === 前.nextStepText), 话()).toBe(true);
      if (步 === 3) {
        await 删(r.followUpId);
        expect(await 下一步(), 话()).toEqual(撞 ? 前 : { nextStepText: null, nextStepAt: null });
        expect((await 计划们()).length, 话()).toBe(前计划.length);
      }
    }
  }
}, 60_000);

describe("页面和 X³ 卡带版（第 4 趟）", () => {
  const 须知版 = async () => { const r = await 项目沟通须知(项目); return r.ok && r.能记 ? r.下一步版 : undefined; };

  it("自己刚存完、页面没刷新就再记一条：不当成撞上同事；这中间同事改了照样留", async () => {
    const 页面的 = await 须知版();
    expect(页面的).toBe(await 看到());
    const 甲条 = await 记({ 下一步版: 现看到的版(项目, 页面的) });
    存后换版(项目, 页面的, 甲条);
    const r = await 记({ 下一步版: 现看到的版(项目, 页面的), 下一步: "丁：约复盘" });
    expect(r.撞上话).toBeUndefined();
    expect(await 计划们()).toHaveLength(0);
    存后换版(项目, 页面的, r);
    await 同事改成乙();
    expect((await 记({ 下一步版: 现看到的版(项目, 页面的), 下一步: "戊：催合同" })).撞上话).toContain("乙：约见面");
    expect(await 计划们()).toHaveLength(1);
    // 页面刷新后给的是新的：照页面给的
    expect(现看到的版(项目, await 须知版())).toBe(await 看到());
  });

  it("没有下一步的项目也带版：同事这时写了一件，照样留下", async () => {
    await 设(null, null);
    const 下一步版 = await 须知版();
    expect(下一步版).toBeTruthy();
    await 同事改成乙();
    await 记({ 下一步版 });
    expect(await 计划们()).toHaveLength(1);
  });

  it("重试（同一个提交号、版已经变了）：只有一条沟通，不另记计划", async () => {
    const 条 = { content: "同一条重试", 提交号: "t1472-retry-0001" };
    const 一 = await 记({ ...条, 下一步版: await 看到() });
    const 二 = await 记({ ...条, 下一步版: await 看到() });
    expect(二.followUpId).toBe(一.followUpId);
    expect(await raw.followUp.count({ where: { customerId: 客户 } })).toBe(1);
    expect(await 计划们()).toHaveLength(0);
  });

  it("建档向导「只记到现有项目」：选中以后同事改过，乙留成计划、带回那句；同一提交号版变了再试只有一条", async () => {
    const 须 = await 项目沟通须知(项目);
    const 版 = 须.ok && 须.能记 ? 须.下一步版 ?? undefined : undefined;
    expect(版).toBeTruthy();
    await 同事改成乙();
    const 号 = 新提交号(), 前 = await raw.followUp.count();
    const 交 = async (下一步版?: string) => 记到现有项目(号, 项目, { type: "PHONE", content: "向导里记的", occurredAt: 墙(-1), 下一步: "丙：寄样品", 下一步时间: 墙(5) } as never, undefined, 客户, undefined, undefined, undefined, 下一步版);
    expect(await 交(版)).toMatchObject({ ok: true, 撞上话: "项目下一步刚被 老周 改成「乙：约见面」，已另记成跟进计划" });
    expect(await 下一步()).toEqual(丙);
    expect(await 计划们()).toMatchObject([{ subject: "乙：约见面" }]);
    expect(await 交(await 看到())).toMatchObject({ ok: true });
    expect(await raw.followUp.count()).toBe(前 + 1);
    expect(await 计划们()).toHaveLength(1);
  });

  it("X³ 记项目沟通卡：出卡后同事改过，卡上提示说一句，乙留成计划", async () => {
    const 收 = buildProjectProposal({ id: "t1472", customerId: 客户, customerName: "编造公司", reason: "人说的" }, "project_followup", { targetId: 项目, targetName: "编造项目", projectId: 项目, type: "PHONE", content: "X³ 记的一条", 下一步: "丙：寄样品", 下一步时间: 墙(5), 下一步版: await 看到() });
    if (!收.ok) throw new Error(收.error);
    await 同事改成乙();
    const r = await applyProposal(收.proposal);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(JSON.stringify(r)).toContain("已另记成跟进计划");
    expect(await 下一步()).toEqual(丙);
    expect((await 计划们()).map((x) => x.subject)).toEqual(["乙：约见面"]);
  });
});
