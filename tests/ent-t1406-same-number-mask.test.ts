/** T-1406：同号再次录入的系统首行带整号，电话「藏」的账号读到的打码；库里仍是整号（防重靠它） */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { renderToStaticMarkup } from "react-dom/server";
import SameNumberBanner from "@/app/(app)/projects/[id]/SameNumberBanner";
import { resetDb } from "./reset";
import { 同号首行打码, 同号首行换回 } from "@/lib/enterprise/same-number-mark";
import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { getBusiness } from "@/lib/business";
import { TOOL_MAP } from "@/lib/agent/tools";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 读客户历史 } from "@/app/(app)/customers/[id]/history-actions";
import { loadFollowHistory, loadCustomerFeed } from "@/app/(app)/customers/[id]/follow-history-actions";

const 号 = "13900008000";
const 码 = "139****8000";

async function 人(id: string, name: string, bizRole: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.createMany({ data: [{ userId: u.id, bizRole }] });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}
type 账号 = Awaited<ReturnType<typeof 人>>;
function 作为<R>(u: 账号, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}

let 负责人: 账号, 录入人: 账号, 藏: 账号, 客户id: string, 项目id: string;
beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.repeat_inquiry.entry_v1", false);
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { director: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();
  负责人 = await 人("owner1", "小甲", "sales");
  录入人 = await 人("sales2", "小丁", "sales");
  藏 = await 人("boss1", "老丙", "director");
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, contacts: { create: { name: "", phone: 号, isPrimary: true } } } });
  客户id = 客户.id;
  项目id = (await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索", node: "潜客培育" } })).id;
});
afterAll(() => { vi.unstubAllEnvs(); });

/** 库里直接放一条（等于以前写进去的旧记录） */
const 旧记录 = (内容: string, ownerId = 录入人.id) =>
  prisma.followUp.create({ data: { type: "OTHER", title: "同号再次录入", content: 内容, status: "已完成", customerId: 客户id, ownerId } });
const 首行 = (值: string, 类型 = "手机号") => `同号再次录入：小丁 录入（${类型} ${值}，来源：展会，入口：新建线索）`;
const 录一次 = async () => {
  const r = 验号码("手机号", 号);
  if (!r.ok) throw new Error("号码样例没过格式");
  const 出 = await 作为(录入人, () => 同号再次录入(录入人, r, { 入口: "新建线索", 内容: "想约周末看样" }));
  await 等通知推完();
  return 出;
};

const 页面们 = (u: 账号) => 作为(u, async () => JSON.stringify([
  await 读客户历史(客户id, "全部"), await loadFollowHistory(客户id), await loadCustomerFeed(客户id),
]));
const 工具 = (u: 账号, 名: string, args: Record<string, unknown>) =>
  作为(u, async () => JSON.stringify(await TOOL_MAP.get(名)!.run(args, { userId: u.id, userName: u.name, b: await getBusiness(), recordOffset: 0, proposals: [] } as never)));

describe("T-1406 同号首行打码", () => {
  it("电话藏的账号：沟通列表、客户历史读不到整号", async () => {
    expect((await 录一次()).走).toBe(true);
    const 出 = await 页面们(藏);
    expect(出).toContain(`手机号 ${码}`);
    expect(出).not.toContain(号);
  });
  it("负责人看到整号；同一条藏的账号是打码", async () => {
    await 录一次();
    expect(await 页面们(负责人)).toContain(`手机号 ${号}`);
    expect(await 页面们(藏)).not.toContain(号);
  });
  it("以前写进库的旧记录一样打码，库里仍是整号", async () => {
    const f = await 旧记录(首行(号));
    const 出 = await 页面们(藏);
    expect(出).toContain(码);
    expect(出).not.toContain(号);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe(首行(号));
  });
  it.each([["微信", "yangli_weixin88"], ["座机", "0755-55550000"]])("号码是%s一样打码", async (类型, 值) => {
    await 旧记录(首行(值, 类型));
    const 出 = await 页面们(藏);
    expect(出).toContain(`${类型} `);
    expect(出).not.toContain(值);
  });
  it("首行后面人写的内容一字不动", async () => {
    const 人写 = "想约周末看样，备用 13900008001，型号 XJ-2000";
    await 旧记录(`${首行(号)}\n${人写}`);
    const 出 = await 作为(藏, async () => JSON.stringify(await loadFollowHistory(客户id)));
    expect(出).not.toContain(号);
    expect(出).toContain(人写);
  });
  it("打码看过以后再录同一号：防重照旧，不多写一条", async () => {
    await 录一次();
    expect(await 页面们(藏)).not.toContain(号);
    await 录一次();
    expect(await prisma.followUp.count({ where: { customerId: 客户id } })).toBe(1);
  });
  it("X³ 读这条沟通和页面一样：藏的打码，负责人整号", async () => {
    await 录一次();
    for (const [名, args] of [["search_followups", { keyword: "同号再次录入" }], ["get_customer", { id: 客户id }]] as const) {
      const 出 = await 工具(藏, 名, args);
      expect(出, 名).toContain(码);
      expect(出, 名).not.toContain(号);
      expect(await 工具(负责人, 名, args), 名).toContain(号);
    }
  });
  it("藏的账号把打码原样编辑再保存：库里不出现星号", async () => {
    // 能改沟通的只有身为负责人的管理：客户、项目都归他
    await setSetting(字段权限key, { 电话: { sales_mgr: "藏" } });
    invalidateSettingsCache();
    藏 = await 人("mgr1", "老丁", "sales_mgr");
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 藏.id } });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 藏.id } });
    const f = await 旧记录(`${首行(号)}\n原来写的`);
    const 读 = await 作为(藏, () => loadFollowHistory(客户id));
    if (!读.ok) throw new Error("读不到");
    const 看到 = 读.rows.find((r) => r.id === f.id)!.content;
    expect(看到).toContain(码);
    const r = await 作为(藏, () => saveFollowUp({ id: f.id, customerId: 客户id, type: "OTHER", title: "同号再次录入", content: `${看到}，补一句`, status: "已完成", occurredAt: f.occurredAt.toISOString() }));
    expect(r.ok ? "" : r.error).toBe("");
    const 库 = (await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content;
    expect(库).toBe(`${首行(号)}\n原来写的，补一句`);
    expect(库).not.toContain("*");
  });

  it("提醒条：藏的账号读不到整号", async () => {
    await 录一次();
    const 出 = await 作为(藏, async () => renderToStaticMarkup((await SameNumberBanner({ projectId: 项目id }))!));
    expect(出).toContain("录入（");
    expect(出.includes(号), "提醒条出整号").toBe(false);
  });


  it("只有首行的记录，在行末补字再保存：库里不出现星号", async () => {
    await setSetting(字段权限key, { 电话: { sales_mgr: "藏" } });
    invalidateSettingsCache();
    藏 = await 人("mgr1", "老丁", "sales_mgr");
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 藏.id } });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 藏.id } });
    const f = await 旧记录(首行(号));
    const 读 = await 作为(藏, () => loadFollowHistory(客户id));
    if (!读.ok) throw new Error("读不到");
    const 看到 = 读.rows.find((r) => r.id === f.id)!.content;
    expect(看到).toContain(码);
    const r = await 作为(藏, () => saveFollowUp({ id: f.id, customerId: 客户id, type: "OTHER", title: "同号再次录入", content: `${看到}，补一句`, status: "已完成", occurredAt: f.occurredAt.toISOString() }));
    expect(r.ok ? "" : r.error).toBe("");
    const 库 = (await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content;
    expect(库.includes("*"), "星号进库").toBe(false);
    expect(库.includes(号), "整号没了").toBe(true);
  });

  describe("藏的账号动了首行：不让存，库里原样", () => {
    const 改法: [string, string, (s: string) => string][] = [
      ["手机号", 号, (s) => s.replace("小丁", "小丁丁")],
      ["微信", "wx_bianzao_77", (s) => s.replace("录入（", "录入了（")],
      ["座机", "02000001234", (s) => `前面加字${s}`],
      ["手机号", 号, (s) => s.replace("*", "")],
      ["微信", "wx_bianzao_77", (s) => s.replace("*", "")],
      ["手机号", 号, (s) => s.split("\n").slice(1).join("\n")],
      ["手机号", 号, (s) => s.replace(码, "13900009999")],
    ];
    it.each(改法)("%s %s 第 %# 种", async (类型, 值, 改) => {
      await setSetting(字段权限key, { 电话: { sales_mgr: "藏" } });
      invalidateSettingsCache();
      藏 = await 人("mgr1", "老丁", "sales_mgr");
      await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 藏.id } });
      await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 藏.id } });
      const 原文 = `${首行(值, 类型)}\n原来写的`;
      const f = await 旧记录(原文);
      const 读 = await 作为(藏, () => loadFollowHistory(客户id));
      if (!读.ok) throw new Error("读不到");
      const 看到 = 读.rows.find((r) => r.id === f.id)!.content;
      expect(改(看到), "这种改法没改到东西").not.toBe(看到);
      const r = await 作为(藏, () => saveFollowUp({ id: f.id, customerId: 客户id, type: "OTHER", title: "同号再次录入", content: 改(看到), status: "已完成", occurredAt: f.occurredAt.toISOString() }));
      expect(r.ok ? "存成了" : r.error).toContain("第一行是系统记的");
      expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe(原文);
    });
  });

  // 公海里的客户眼下没有「藏号又能改沟通」的人（管理只改自己名下的），走不到页面；函数层钉住：公海打码的样子也认得回来
  it.each([["手机号", 号], ["微信", "wx_bianzao_77"], ["座机", "02000001234"]])("套了公海打码的首行没动只补字（%s）：换得回整号", (类型, 值) => {
    const 原文 = `${首行(值, 类型)}\n原来写的`, 公 = (x: string) => 公海文字打码(x, true);
    for (const 看到 of [公(同号首行打码(原文)), 同号首行打码(公(原文))]) {
      expect(看到.includes(值)).toBe(false);
      expect(同号首行换回(`${看到}，补一句`, 原文, 公)).toBe(`${原文}，补一句`);
    }
  });

  it("看得到号的负责人改首行：和原来一样能存", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 负责人.id } });
    await prisma.entMember.update({ where: { userId: 负责人.id }, data: { bizRole: "sales_mgr" } });
    const f = await 旧记录(`${首行(号)}\n原来写的`);
    const r = await 作为(负责人, () => saveFollowUp({ id: f.id, customerId: 客户id, type: "OTHER", title: "同号再次录入", content: "只留这句", status: "已完成", occurredAt: f.occurredAt.toISOString() }));
    expect(r.ok ? "" : r.error).toBe("");
  });

});
