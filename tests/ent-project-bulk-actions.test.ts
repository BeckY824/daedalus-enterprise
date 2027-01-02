/** 项目列表勾选批量退回公海、批量转让（T-1760）：只动勾的项目，一个个走单个那一段。造数照 ent-release-cap20 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { readFileSync } from "node:fs";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 退回原因选项, 批准放回, 驳回放回, 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 批量放回项目公海, 批量项目退回预告 } from "@/app/(app)/projects/bulk-release-actions";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 持有数 } from "@/lib/biz-core/holding-cap";
import { 批量转让项目, 取批量接手置灰 } from "@/app/(app)/projects/bulk-transfer-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 自动分配不参与key } from "@/lib/biz-core/lead-assign";
import { 能力键前缀, 写能力开关 } from "@/lib/capability-store";
import { 待我批的放回 } from "@/lib/enterprise/release-cap"; import { 待审批的项目ids } from "@/lib/biz-core/release-cap-pending";
import { 权限组织 } from "@/lib/biz-core/org";
import { beijingDay } from "@/lib/business-clock";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 总管二: 人;
let 上级: 人;
let 上上级: 人;
let 乙: 人;
let 丙: 人;
let 无上级: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
const 多个客户 = async (ownerId: string, n: number) => { const ids: string[] = []; for (let i = 0; i < n; i++) ids.push(await 客户(ownerId, `限额客户${序号}-${i}`)); return ids; };
const 通知of = async (u: 人) => {
  await 等通知推完();
  return raw.entNotice.findMany({ where: { userId: u.id, kind: "放回审批" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, link: true, dedupeKey: true } });
};
const 原因 = async () => (await 退回原因选项())[0];
const 今日 = () => beijingDay(new Date());
/** 把这位今天已放回的条数垫到 n（直接写台账，省得真放 20 次） */
const 垫 = async (u: 人, n: number, day = 今日()) => {
  await raw.entReleaseCap.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: u.id, day, kind: "customer", targetId: `垫-${u.id}-${day}-${i}`, status: "已放回" })) });
};
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 负责人 = async (id: string) => (await raw.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))!.salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  总管二 = await 造人("dir2@x", "总管乙", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  无上级 = await 造人("solo@x", "销售独", "SALES", "sales");
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  await setSetting(每日上限设置键, 20); // E-984：默认不限；本文件测「把上限设回 20」时的旧规则（可回退路径）
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("批量退回公海", () => {
  // 固定时钟只罩这一组（额度按「今天」数）；放到全文件会让批量转让一组转不动
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); const 今 = new Date(); vi.setSystemTime(Date.UTC(今.getUTCFullYear(), 今.getUTCMonth() + 1, 6, 4)); });
  afterEach(() => { vi.useRealTimers(); });
  const 在公海 = async (ids: string[]) => (await raw.project.findMany({ where: { id: { in: ids }, pooledAt: { not: null } }, select: { id: true } })).map((p) => p.id).sort();
  it("只退勾的：同一位客户的别的项目、客户本身不动", async () => {
    const [甲客, 乙客] = await 多个客户(乙.id, 2);
    const 勾 = [await 项目(乙.id, 甲客, "甲一"), await 项目(乙.id, 甲客, "甲二"), await 项目(乙.id, 乙客, "乙一")];
    const 留 = [await 项目(乙.id, 甲客, "甲三"), await 项目(乙.id, 乙客, "乙二")];
    const 原 = await 原因();
    expect(await 以(乙, () => 批量放回项目公海(勾, 原))).toEqual({ ok: true, 退了: 3, 挂审批: 0, 没成: [] });
    expect(await 在公海([...勾, ...留])).toEqual([...勾].sort());
    expect(await raw.customerPool.count({ where: { customerId: { in: [甲客, 乙客] } } })).toBe(0);
  });
  it("已结束的、别人的跳过并数清，别的照退", async () => {
    const [我客] = await 多个客户(乙.id, 1);
    const [他客] = await 多个客户(丙.id, 1);
    const 好 = await 项目(乙.id, 我客, "好的");
    const 完 = await 项目(乙.id, 我客, "结束的");
    await raw.project.update({ where: { id: 完 }, data: { result: "丢单" } });
    const 他 = await 项目(丙.id, 他客, "别人的");
    await 项目(乙.id, 我客, "留着");
    const 原 = await 原因();
    const r = await 以(乙, () => 批量放回项目公海([好, 完, 他], 原));
    expect(r).toMatchObject({ ok: true, 退了: 1, 挂审批: 0 });
    expect(r.ok && r.没成.reduce((n, x) => n + x.个数, 0)).toBe(2);
    expect(await 在公海([好, 完, 他])).toEqual([好]);
  });
  it("批量退回的线索判断选项里没有「无效」", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const id = await 项目(乙.id, c, "线索项目");
    await setSetting(规则.退回前判断.key, true);
    invalidateSettingsCache();
    const r = await 以(乙, () => 批量项目退回预告([id]));
    expect(r.线索判断?.length).toBeGreaterThan(0);
    expect(r.线索判断).not.toContain("无效");
  });
  it("跨过当日额度：前面的退，后面的挂审批", async () => {
    const 客们 = await 多个客户(乙.id, 3);
    const ids: string[] = [];
    for (const [i, c] of 客们.entries()) { ids.push(await 项目(乙.id, c, `额度${i}`)); await 项目(乙.id, c, `留${i}`); }
    await 垫(乙, 19);
    const 原 = await 原因();
    expect(await 以(乙, () => 批量放回项目公海(ids, 原))).toEqual({ ok: true, 退了: 1, 挂审批: 2, 没成: [] });
    expect(await 在公海(ids)).toEqual([ids[0]]);
  });
  it("退不了的不算进挂审批：上限 20、已退 15、勾 10 个其中 5 个已结束", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(await 项目(乙.id, c, `预告${i}`));
    await raw.project.updateMany({ where: { id: { in: ids.slice(5) } }, data: { result: "丢单" } });
    await 垫(乙, 15);
    expect(await 以(乙, () => 批量项目退回预告(ids))).toMatchObject({ 已用: 15, 会挂起: 0 });
  });
  it("上级代退：每个项目各记一行代放回，和单个一样", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const ids = [await 项目(乙.id, c, "代一"), await 项目(乙.id, c, "代二")];
    await 项目(乙.id, c, "留");
    const 原 = await 原因();
    expect(await 以(上级, () => 批量放回项目公海(ids, 原))).toMatchObject({ ok: true, 退了: 2 });
    const 痕 = await raw.auditLog.findMany({ where: { entity: "Project", entityId: { in: ids }, summary: { contains: "代 " } }, select: { entityId: true } });
    expect(痕.map((x) => x.entityId).sort()).toEqual([...ids].sort());
  });
});

const 负责人们 = async (ids: string[]) => { const m = new Map((await raw.project.findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } })).map((p) => [p.id, p.ownerId])); return ids.map((i) => m.get(i)); };
/** 页面上看到的负责人：调动作前现读一遍 */
const 看 = async (ids: string[]) => Object.fromEntries((await raw.project.findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } })).map((p) => [p.id, p.ownerId]));
const 批转 = async (ids: string[], 到: string) => 批量转让项目(ids, 到, await 看(ids));
const 关付费 = () => raw.setting.create({ data: { key: `${能力键前缀}bulk-transfer`, value: "false" } });

describe("批量转让", () => {
  const 设线 = async (u: 人, line: string | null) => { await raw.entMember.update({ where: { userId: u.id }, data: { line } }); 忘掉企业版范围(); };
  beforeEach(() => 设线(丙, "内贸"));
  it("只转勾的 3 个：客户、别的项目不动", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const 勾 = [await 项目(乙.id, c, "转一"), await 项目(乙.id, c, "转二"), await 项目(乙.id, c, "转三")];
    const 留 = await 项目(乙.id, c, "留");
    expect(await 以(上级, () => 批转(勾, 丙.id))).toEqual({ ok: true, 转了: 3, 没成: [] });
    expect(await 负责人们([...勾, 留])).toEqual([丙.id, 丙.id, 丙.id, 乙.id]);
    expect(await 负责人(c)).toBe(乙.id);
  });
  it("本来就是接手人的、已结束的、在公海的跳过并数清", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const 好 = await 项目(乙.id, c, "好");
    const 本 = await 项目(丙.id, c, "本来就是");
    const 完 = await 项目(乙.id, c, "结束");
    const 海 = await 项目(乙.id, c, "公海");
    await raw.project.update({ where: { id: 完 }, data: { result: "丢单" } });
    await raw.project.update({ where: { id: 海 }, data: { pooledAt: new Date(0) } });
    const r = await 以(上级, () => 批转([好, 本, 完, 海], 丙.id));
    expect(r).toEqual({ ok: true, 转了: 1, 没成: [{ 原因: "本来就是接手人负责", 个数: 1 }, { 原因: "项目已结束", 个数: 1 }, { 原因: "项目在公海里，要走分配", 个数: 1 }] });
    expect(await 负责人们([好, 完, 海])).toEqual([丙.id, 乙.id, 乙.id]);
  });
  it("付费开关关着：2 个拒、1 个照常", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const ids = [await 项目(乙.id, c, "付一"), await 项目(乙.id, c, "付二")];
    await 关付费();
    expect(await 以(上级, () => 批转(ids, 丙.id))).toMatchObject({ ok: false, error: expect.stringContaining("付费") });
    const 话 = await 以(上级, () => 批转(ids, 丙.id));
    expect(话).not.toMatchObject({ error: expect.stringContaining("打开客户") });
    expect(await 负责人们(ids)).toEqual([乙.id, 乙.id]);
    expect(await 以(上级, () => 批转([ids[0]], 丙.id))).toEqual({ ok: true, 转了: 1, 没成: [] });
  });
  it("置灰名单：没开通批量转让的直接调也拿不到", async () => {
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [丙.id]: "暂停" });
    invalidateSettingsCache();
    expect((await 以(上级, () => 取批量接手置灰([]))).暂停话们[丙.id]).toBeTruthy();
    await 写能力开关("bulk-transfer", false);
    invalidateSettingsCache();
    expect(await 以(上级, () => 取批量接手置灰([]))).toEqual({ 暂停话们: {}, 待退回异议人: {} });
  });
  it("接手人是别的业务线、没选业务线：单个和批量都不转，各说各的", async () => {
    const 丁 = await 造人("ding@x", "销售丁", "SALES", "sales", 上级.id);
    await 设线(乙, "内贸");
    await 设线(丁, "外贸");
    const [c] = await 多个客户(乙.id, 1);
    const id = await 项目(乙.id, c, "跨线");
    const 单 = await 以(上级, () => 编辑项目(id, { ownerId: 丁.id }));
    expect(单).toMatchObject({ ok: false, error: expect.stringContaining("业务线") });
    expect(await 以(上级, () => 批转([id], 丁.id))).toEqual({ ok: true, 转了: 0, 没成: [{ 原因: "跨业务线的要先确认业务线，这个没有转", 个数: 1 }] });
  });
  it("接手人没设业务角色：拒，和单个转让同一句话（有角色没设线 = 两边都做，能接，T-1755）", async () => {
    await raw.entMember.delete({ where: { userId: 丙.id } });
    const [c] = await 多个客户(乙.id, 1);
    const id = await 项目(乙.id, c, "没设线");
    const 单 = await 以(上级, () => 编辑项目(id, { ownerId: 丙.id }));
    expect(单).toMatchObject({ ok: false, error: expect.stringContaining("还没设业务角色") });
    expect(await 以(上级, () => 批转([id], 丙.id))).toEqual({ ok: true, 转了: 0, 没成: [{ 原因: (单 as { error: string }).error, 个数: 1 }] });
    expect(await 负责人们([id])).toEqual([乙.id]);
  });
  it("勾选后被别人转给另一位：那一条拒并说明，其余照转", async () => {
    const 戊 = await 造人("wu@x", "销售戊", "SALES", "sales", 上级.id);
    const [c] = await 多个客户(乙.id, 1);
    const ids = [await 项目(乙.id, c, "撞一"), await 项目(乙.id, c, "撞二"), await 项目(乙.id, c, "撞三")];
    const 看到 = await 看(ids);
    await raw.project.update({ where: { id: ids[1] }, data: { ownerId: 戊.id } });
    expect(await 以(上级, () => 批量转让项目(ids, 丙.id, 看到))).toEqual({ ok: true, 转了: 2, 没成: [{ 原因: "这次没保存：负责人（别人改过，现在是「销售戊」）", 个数: 1 }] });
    expect(await 负责人们(ids)).toEqual([丙.id, 戊.id, 丙.id]);
  });
  it("直接构造请求、没带看到的负责人：拒", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const ids = [await 项目(乙.id, c, "没带一"), await 项目(乙.id, c, "没带二")];
    const 话 = "没带上打开时看到的负责人，请刷新页面再转";
    expect(await 以(上级, () => 批量转让项目(ids, 丙.id))).toEqual({ ok: true, 转了: 0, 没成: [{ 原因: 话, 个数: 2 }] });
    expect(await 以(上级, () => 批量转让项目(ids, 丙.id, { [ids[0]]: 乙.id }))).toEqual({ ok: true, 转了: 1, 没成: [{ 原因: 话, 个数: 1 }] });
    expect(await 负责人们(ids)).toEqual([丙.id, 乙.id]);
  });
  it("只读、市场直接调：一个都转不动", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const ids = [await 项目(乙.id, c, "权一"), await 项目(乙.id, c, "权二")];
    for (const [邮, 角色] of [["ro@x", "coach"], ["mk@x", "market"]]) {
      const u = await 造人(邮, 角色, "SALES", 角色);
      忘掉企业版范围();
      const r = await 以(u, () => 批转(ids, 丙.id));
      expect(r.ok ? r.转了 : 0).toBe(0);
    }
    expect(await 负责人们(ids)).toEqual([乙.id, 乙.id]);
  });
});

describe("批量退回：联系方式空", () => {
  it("客户没有任何联系方式的跳过，别的照退", async () => {
    const [c] = await 多个客户(乙.id, 1);
    const 空客 = (await raw.customer.create({ data: { name: "无联系方式客户", phone: "", salesOwnerId: 乙.id } })).id;
    const 好 = await 项目(乙.id, c, "有联系");
    const 空 = await 项目(乙.id, 空客, "没联系");
    await 项目(乙.id, c, "留一"); await 项目(乙.id, 空客, "留二");
    const 原 = await 原因();
    const r = await 以(乙, () => 批量放回项目公海([好, 空], 原));
    expect(r).toMatchObject({ ok: true, 退了: 1 });
    expect(r.ok && r.没成.reduce((n, x) => n + x.个数, 0)).toBe(1);
    expect((await raw.project.findUnique({ where: { id: 空 }, select: { pooledAt: true } }))!.pooledAt).toBeNull();
  });
});
