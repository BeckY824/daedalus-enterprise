/** 渠道名可能就是一串手机号：同号协同 / 重复咨询写进沟通正文、通知时打码，渠道名比对仍用原名（T-1258） */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string }, 提示词: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), chatJSON: async (p: string) => ((mocks.提示词 = p), { message: "好" }) }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 同号再次录入, 同号只记备注 } from "@/lib/enterprise/same-number-collab";
import { draftInvite } from "@/app/(app)/channels/ai";

const 客户号 = "13900000001";
const 渠道号 = "13900001234";
const 打过 = "139****1234";
const 好号 = () => {
  const r = 验号码("手机号", 客户号);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
type 账号 = { id: string; name: string; role: string; email: string };

async function 人(id: string, bizRole: string): Promise<账号> {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.createMany({ data: [{ userId: id, bizRole }] });
  return { id, name: id, email: `${id}@x.test`, role: "SALES" };
}
async function 现场(新渠道名: string) {
  const 负责人 = await 人("owner1", "sales");
  const 市场 = await 人("mkt1", "channel_ops");
  const 老 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 新 = await prisma.channel.create({ data: { name: 新渠道名, channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 老.id, contacts: { create: { name: "", phone: 客户号, isPrimary: true } } } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 老.id, phase: "线索", node: "潜客培育" } });
  return { 负责人, 市场, 老, 新, 客户, 项目 };
}
function 作为<R>(u: 账号, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}
async function 录(x: Awaited<ReturnType<typeof 现场>>, 渠道id: string | null) {
  const r = await 作为(x.市场, () => 同号再次录入(x.市场, 好号(), { 入口: "新建客户", 渠道id }));
  expect(r.走).toBe(true);
  await 等通知推完();
  const 正文 = (await prisma.followUp.findMany({ where: { customerId: x.客户.id } })).map((f) => f.content).join("\n");
  const 通知 = (await prisma.entNotice.findMany()).map((n) => `${n.title}\n${n.body}`).join("\n");
  return { 正文, 通知 };
}
/** 这位看不到完整号码 */
async function 藏电话() {
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { sales: "藏" } });
  invalidateSettingsCache();
}

beforeEach(async () => {
  await resetDb();
  await setSetting("enterprise.repeat_inquiry.entry_v1", false);
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  mocks.user = null;
  mocks.提示词 = "";
});

describe("渠道名里的手机号（T-1258）", () => {
  it("渠道名就是手机号：正文、通知里打过码；看不到完整号码的人读到的也没有整号", async () => {
    const x = await 现场(渠道号);
    const { 正文, 通知 } = await 录(x, x.新.id);
    expect(正文).toContain(`来源：${打过}，`);
    expect(正文 + 通知).not.toContain(渠道号);
    await 藏电话();
    const 行 = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    const 读 = await 作为(x.负责人, () => 名字打过码({ customerId: x.客户.id, followUps: [行] }));
    expect(读.followUps[0].content).not.toContain(渠道号);
  });

  it("现有来源是手机号：同样打码", async () => {
    const x = await 现场("转介绍");
    await prisma.channel.update({ where: { id: x.老.id }, data: { name: 渠道号 } });
    const { 正文, 通知 } = await 录(x, x.新.id);
    expect(正文).toContain(`现有来源：${打过}，`);
    expect(正文 + 通知).not.toContain(渠道号);
  });

  it("普通名字一字不变", async () => {
    const x = await 现场("转介绍");
    const { 正文 } = await 录(x, x.新.id);
    expect(正文).toContain("来源：转介绍，");
    expect(正文).toContain("现有来源：展会，来源不同，重点关注");
  });

  it("夹着号码和字：只打号码那段", async () => {
    const x = await 现场(`张老师${渠道号}推荐`);
    const { 正文 } = await 录(x, x.新.id);
    expect(正文).toContain(`来源：张老师${打过}推荐，`);
  });

  it("没有渠道：和原来一样", async () => {
    const x = await 现场("转介绍");
    const { 正文 } = await 录(x, null);
    expect(正文).toContain("来源：未填，入口：新建客户");
  });

  it("重复咨询分支（入口 v1 开着）写的正文同样打码", async () => {
    const x = await 现场(渠道号);
    await setSetting("enterprise.repeat_inquiry.entry_v1", true);
    invalidateSettingsCache();
    const { 正文, 通知 } = await 录(x, x.新.id);
    expect(正文).toContain(`渠道：${打过}`);
    expect(正文 + 通知).not.toContain(渠道号);
  });

  it("导入撞号：同一来源只记一条，改版前存了原名的旧记录也算记过", async () => {
    const x = await 现场(渠道号);
    const 记 = () => prisma.$transaction((tx) => 同号只记备注(tx, { customerId: x.客户.id, 操作人: x.市场.id, 号: 好号(), 入口: "Excel", 渠道id: x.新.id }));
    const id = await 记();
    expect(id).toBeTruthy();
    expect(await 记()).toBeNull();
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: id! } });
    expect(f.content).not.toContain(渠道号);
    await prisma.followUp.update({ where: { id: f.id }, data: { content: f.content.replace(`来源：${打过}，`, `来源：${渠道号}，`) } });
    expect(await 记()).toBeNull();
  });

  it("渠道页起草邀请：给模型的渠道名打过码", async () => {
    const x = await 现场("转介绍");
    await prisma.channel.update({ where: { id: x.老.id }, data: { name: 渠道号 } });
    await 藏电话();
    const r = await 作为(x.负责人, () => draftInvite({ customerId: x.客户.id }));
    expect(r.ok).toBe(true);
    expect(mocks.提示词).toContain(`「${打过}」`);
    expect(mocks.提示词).not.toContain(渠道号);
  });

  it("渠道负责人看自己的渠道照旧是全名", async () => {
    const x = await 现场(渠道号);
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { channel_ops: "藏" } });
    invalidateSettingsCache();
    const c = await 作为(x.市场, () => 名字打过码([{ id: x.新.id, name: 渠道号 }]));
    expect(c[0].name).toBe(渠道号);
  });
});
