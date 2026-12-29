/** T-1320：重复咨询遇上待确认的移交，告诉接手人（抄原负责人 / 离职发起人）。数据全是编造的。 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 规则 } from "@/lib/enterprise/rules";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

async function 人(id: string, name: string, bizRole: string, managerId?: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name };
}

async function 现场(kind: "转让" | "离职") {
  const 总 = await 人("dir1", "总管", "director");
  const 销管 = await 人("mgr1", "销管", "sales_mgr", 总.id);
  const 原 = await 人("owner1", "原负责", "sales", 销管.id);
  const 接 = await 人("next1", "接手", "sales", 销管.id);
  const 录 = await 人("sales2", "录入", "sales", 销管.id);
  const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13900000001", salesOwnerId: 原.id } });
  await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 原.id, creatorId: 原.id, phase: "线索", node: "线索验证" } });
  if (kind === "离职") await prisma.user.update({ where: { id: 原.id }, data: { active: false } });
  const 交 = await prisma.entHandover.create({ data: { kind, way: kind === "离职" ? "客户" : null, fromUserId: 原.id, toUserId: 接.id, byUserId: 销管.id, customerIds: JSON.stringify([客户.id]), counts: "{}" } });
  return { 总, 销管, 原, 接, 录, 客户, 交 };
}

const 现在 = new Date();
async function 问(who: { id: string; name: string }, customerId: string) {
  忘掉企业版范围();
  const r = await 以谁的身份(who.id, () => 走重复咨询分支(who, customerId, "查重", 现在, { 原文: "编的原文" }));
  await 等通知推完();
  return r;
}
const 新咨询 = () => prisma.entNotice.findMany({ where: { title: { startsWith: "有新咨询，确认接手后跟进" } } });
const 收的人 = async () => (await 新咨询()).map((n) => n.userId).sort();

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("重复咨询遇上待确认的移交（T-1320）", () => {
  it("转让待确认：接手人、原负责人各一条", async () => {
    const x = await 现场("转让");
    await 问(x.录, x.客户.id);
    expect(await 收的人()).toEqual([x.接.id, x.原.id].sort());
  });
  it("离职交接待确认：接手人、发起人各一条，停用的原负责人不抄", async () => {
    const x = await 现场("离职");
    await 问(x.录, x.客户.id);
    expect(await 收的人()).toEqual([x.接.id, x.销管.id].sort());
  });
  it("录入人就是其中一位：不给自己发", async () => {
    const x = await 现场("转让");
    await 问(x.接, x.客户.id);
    expect(await 收的人()).toEqual([x.原.id]);
  });
  it("同一条咨询存两次：不重发", async () => {
    const x = await 现场("转让");
    await 问(x.录, x.客户.id);
    await 问(x.录, x.客户.id);
    expect(await 收的人()).toEqual([x.接.id, x.原.id].sort());
  });
  it.each(["已确认", "已拒收", "已撤回"])("%s 之后再来咨询：不发这条", async (status) => {
    const x = await 现场("转让");
    await prisma.entHandover.update({ where: { id: x.交.id }, data: { status } });
    const r = await 问(x.录, x.客户.id);
    expect(r.已推).toBe(true);
    expect(await 收的人()).toEqual([]);
  });
  it("看不到客户的接手人只给客户编号、不带原文；看得到的原负责人给客户名", async () => {
    const x = await 现场("转让");
    await 问(x.录, x.客户.id);
    const 们 = await 新咨询();
    const 接 = 们.find((n) => n.userId === x.接.id)!;
    expect(接.title).not.toContain("编的客户");
    expect(接.title).toMatch(/客户 /);
    expect(接.link).toBe("/customers?handover=1");
    // 只有要确认的那位带参数
    for (const n of 们) if (n.userId !== x.接.id) expect(n.link).not.toContain("handover");
    expect(们.find((n) => n.userId === x.原.id)!.title).toContain("编的客户");
    for (const n of 们) expect(n.body).not.toContain("编的原文");
  });
  it("接手人是上级、看得到客户：也送到能点「确认接手」的地方；原负责人到客户页", async () => {
    const x = await 现场("转让");
    await prisma.entHandover.update({ where: { id: x.交.id }, data: { toUserId: x.销管.id, byUserId: x.原.id } });
    await 问(x.录, x.客户.id);
    const 们 = await 新咨询();
    const 上级 = 们.find((n) => n.userId === x.销管.id)!;
    expect(上级.title).toContain("编的客户");
    expect(上级.link).toBe("/customers?handover=1");
    expect(们.find((n) => n.userId === x.原.id)!.link).toBe(`/customers/${x.客户.id}`);
  });
});

describe("同号录入、等接手确认", () => {
  it.each([["转让", "没有"], ["离职", "没有"], ["转让", "有"], ["离职", "有"]] as const)("%s、%s在推项目：接手人收到一条", async (kind, 项目) => {
    const x = await 现场(kind);
    if (项目 === "没有") await prisma.project.deleteMany({});
    await prisma.contact.create({ data: { customerId: x.客户.id, name: "", phone: "13900000001", isPrimary: true } });
    const 号 = 验号码("手机号", "13900000001");
    忘掉企业版范围();
    await 以谁的身份(x.录.id, () => 同号再次录入(x.录, 号 as never, { 入口: "查重", 内容: "编的原文" }));
    await 等通知推完();
    expect((await 新咨询()).filter((n) => n.userId === x.接.id)).toHaveLength(1);
  });
});
