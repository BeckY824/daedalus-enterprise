/** T-1173：人手退回公海时，没发出录音的人不是点退回的人，也告诉他 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 批准放回 } from "@/app/(app)/customers/pool-actions";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { setSetting } from "@/lib/settings";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 上级: 人;
let 乙: 人;
let 丙: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
// 企业版客户没有电话（E-260）：号记在主要联系人上（放回公海查联系方式按联系人的号判）
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(++序号).padStart(8, "0")}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
const 通知of = async (u: 人) => {
  await 等通知推完();
  return raw.entNotice.findMany({ where: { userId: u.id }, orderBy: { createdAt: "asc" }, select: { kind: true, title: true, body: true, link: true } });
};
const 原因 = async () => (await 退回原因选项())[0];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr");
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 定 = 20_800 * 86_400_000 + 4 * 3_600_000;
const 录音 = (projectId: string, authorId: string) => raw.entCoachRecording.create({ data: { projectId, authorId, purpose: "沟通", status: "上传中", sourceKind: "网页录", format: "m4a", segCount: 1, startedAt: new Date(定), endedAt: new Date(定) } });
const 录音通知 = async (u: 人) => { await 等通知推完(); return raw.entNotice.findMany({ where: { userId: u.id, kind: "录音" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true } }); };

describe("T-1173 人手退回公海：录音的人不是点的人", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 定 }); });
  afterEach(() => { vi.useRealTimers(); });

  async function 两位客户() {
    const a = await 客户(乙.id, "编造甲客户");
    const b = await 客户(乙.id, "编造乙客户");
    const pa = await 项目(乙.id, a, "编造甲项目");
    const pb = await 项目(乙.id, b, "编造乙项目");
    return { a, b, pa, pb };
  }

  it("批量退回：录音人收一条，写明条数；自己退的不发；停用的不发", async () => {
    const x = await 两位客户();
    await 录音(x.pa, 乙.id); await 录音(x.pa, 乙.id); await 录音(x.pb, 乙.id);
    await 录音(x.pa, 总管.id); await 录音(x.pb, 丙.id);
    await raw.user.update({ where: { id: 丙.id }, data: { active: false } });
    expect(await 以(总管, async () => 放进公海([x.a, x.b], await 原因()))).toMatchObject({ ok: true, updated: 2 });
    const 收 = await 录音通知(乙);
    expect(收).toHaveLength(1);
    expect(收[0].title).toBe("总管某 把 2 个项目退回了公海，你的 3 条录音没发出");
    expect(收[0].body).toContain("过 1 天录音文件删掉");
    expect(收[0].body).toContain("当场撤销能放回");
    expect(await 录音通知(总管)).toEqual([]);
    expect(await 录音通知(丙)).toEqual([]);
  });

  it("撤销后再退照样发；停用清理开着不写删", async () => {
    await raw.setting.create({ data: { key: "enterprise.coachRec.keepOld", value: "1" } });
    const x = await 两位客户();
    await 录音(x.pa, 乙.id);
    const r = await 以(总管, async () => 放进公海([x.a], await 原因()));
    expect(r).toMatchObject({ ok: true });
    expect(await 以(总管, () => 撤销公海("放进", [{ id: x.a, 值: 乙.id }], undefined, undefined, r.ok ? r.公海项目 : undefined))).toMatchObject({ ok: true });
    vi.setSystemTime(定 + 120_000);
    expect(await 以(总管, async () => 放进公海([x.a], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    const 收 = await 录音通知(乙);
    expect(收).toHaveLength(2);
    expect(`${收[1].title}${收[1].body}`).not.toContain("删");
  });

  it("项目页退回：发给录音人；本人退的不发", async () => {
    const x = await 两位客户();
    await 录音(x.pa, 乙.id); await 录音(x.pb, 乙.id);
    expect(await 以(总管, async () => 放回项目公海(x.pa, await 原因()))).toMatchObject({ ok: true });
    const 收 = await 录音通知(乙);
    expect(收).toHaveLength(1);
    expect(收[0].title).toContain("你的 1 条录音没发出");
    expect(await 以(乙, async () => 放回项目公海(x.pb, await 原因()))).toMatchObject({ ok: true });
    expect(await 录音通知(乙)).toHaveLength(1);
  });

  it("确认交接（发起人选放进公海）：按发起人判是不是本人，确认的接手人录的也告诉他", async () => {
    const x = await 两位客户();
    await 录音(x.pa, 丙.id); await 录音(x.pb, 总管.id);
    await raw.user.update({ where: { id: 乙.id }, data: { active: false } });
    const h = await raw.entHandover.create({ data: { kind: "离职", way: "公海", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 总管.id } });
    expect(await 以(丙, () => 确认交接(h.id))).toMatchObject({ ok: true });
    const 收 = await 录音通知(丙);
    expect(收).toHaveLength(1);
    expect(收[0].title).toBe("总管某 把项目「编造甲项目」退回了公海，你的 1 条录音没发出");
    expect(await 录音通知(总管)).toEqual([]);
  });

  /** 上限 1：先退一位垫掉额度，再退的挂成待审批；返回待审批的申请号 */
  async function 挂审批(谁: 人, ids: string[]) {
    const 垫 = await 客户(谁.id, `编造垫额度客户${谁.name}`);
    expect(await 以(谁, async () => 放进公海([垫], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(谁, async () => 放进公海(ids, await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: ids.length });
    return (await raw.entReleaseCap.findMany({ where: { userId: 谁.id, status: "待审批" }, select: { id: true } })).map((r) => r.id);
  }
  const 设上限一 = async () => { await setSetting(每日上限设置键, 1); invalidateSettingsCache(); };

  it("批准放回一次批同一申请人 2 件：录音人只收一条，条数合计", async () => {
    await 设上限一();
    const x = await 两位客户();
    await 录音(x.pa, 总管.id); await 录音(x.pa, 总管.id); await 录音(x.pb, 总管.id);
    const 号 = await 挂审批(乙, [x.a, x.b]);
    expect(号).toHaveLength(2);
    expect(await 录音通知(总管)).toEqual([]);
    expect(await 以(上级, () => 批准放回(号))).toMatchObject({ ok: true, 批了: 2, 没成: [] });
    const 收 = await 录音通知(总管);
    expect(收).toHaveLength(1);
    expect(收[0].title).toBe("销售乙 把 2 个项目退回了公海，你的 3 条录音没发出");
  });

  it("批准放回两位申请人的：各发一条", async () => {
    await 设上限一();
    const a = await 客户(乙.id, "编造甲客户");
    const c = await 客户(丙.id, "编造丙客户");
    await 录音(await 项目(乙.id, a, "编造甲项目"), 总管.id);
    await 录音(await 项目(丙.id, c, "编造丙项目"), 总管.id);
    const 号 = [...(await 挂审批(乙, [a])), ...(await 挂审批(丙, [c]))];
    expect(await 以(上级, () => 批准放回(号))).toMatchObject({ ok: true, 批了: 2, 没成: [] });
    expect((await 录音通知(总管)).map((n) => n.title).sort()).toEqual([
      "销售丙 把项目「编造丙项目」退回了公海，你的 1 条录音没发出",
      "销售乙 把项目「编造甲项目」退回了公海，你的 1 条录音没发出",
    ].sort());
  });
});
