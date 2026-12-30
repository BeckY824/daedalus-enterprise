/**
 * T-0664 甲：教练主题的回复上「认可」「改一句」（库、判定、动作）。样本全编造，时钟固定注入。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-nod-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
// 飞书推送不出网
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

const 视图 = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({
  ...(await 原<object>()),
  正在切换视图: async () => 视图.开,
  视图写拦: async () => { if (视图.开) throw new Error("切换视图时只能看"); },
}));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { invalidateSettingsCache } from "@/lib/settings";
import { 读一条主题 } from "@/packs/coach/lib/coach-topic-db";
import { 断句 } from "@/packs/coach/lib/coach-topic";
import { 发主题动作, 回复主题动作, 关闭主题动作, 删主题动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";
import { 认可回复动作, 撤回认可动作, 改一句动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";

const 起点 = 1_900_000_000_000;
const 人 = { 老板: "cn_boss", 线总: "cn_line", 组长: "cn_mgr", 甲: "cn_a", 教练: "cn_coach", 组员: "cn_ops" } as const;
type 谁 = keyof typeof 人;
const 账号角色 = (r: 谁) => (r === "教练" ? "ADMIN" : "SALES");
const 当 = (r: 谁) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: 账号角色(r) }; };
const 原文 = "客户说预算还没批。下周我再约一次采购。";
const 句 = "下周我再约一次采购。";
let 项目: string, 客户: string;

async function 建() {
  for (const t of ["EntCoachNod", "EntCoachEdit", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "ProjectMember", "Project", "Setting", "Contact", "CustomerPool", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 账号角色(名 as 谁), active: true } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.线总, bizRole: "director", line: "外贸" },
    { userId: 人.组长, bizRole: "sales_mgr" },
    { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长 },
    { userId: 人.教练, bizRole: "coach" },
    { userId: 人.组员, bizRole: "project_ops" },
  ] });
  客户 = (await raw.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 人.甲, bizLine: "外贸" } })).id;
  项目 = (await raw.project.create({ data: { name: "编造项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; });
beforeEach(async () => {
  视图.开 = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(起点);
  await 建();
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

/** 某人发主题，负责人回一条 */
async function 造(发起: 谁 = "组长", 回文 = 原文) {
  当(发起);
  expect(await 发主题动作(项目, { title: "编造主题", body: "先问清预算" })).toEqual({ ok: true });
  const t = await raw.entCoachTopic.findFirstOrThrow({ where: { authorId: 人[发起] } });
  当("甲");
  expect((await 回复主题动作(t.id, 回文)).ok).toBe(true);
  const r = await raw.entCoachReply.findFirstOrThrow({ where: { topicId: t.id } });
  return { t: t.id, r: r.id };
}
const 认可数 = () => raw.entCoachNod.count();
const 改数 = () => raw.entCoachEdit.count();
const 看 = async (r: 谁, t: string) => { 当(r); return (await 读一条主题({ id: 人[r], role: 账号角色(r) }, t))!; };
const 拒 = (x: unknown, 话: RegExp) => expect(x).toMatchObject({ ok: false, error: expect.stringMatching(话) });

describe("认可", () => {
  it("上级、总管理认可别人发的主题里的回复：能，状态还是已回复，带给界面谁、何时", async () => {
    const { t, r } = await 造("教练");
    for (const who of ["组长", "线总", "老板"] as 谁[]) { 当(who); expect(await 认可回复动作(r)).toEqual({ ok: true }); }
    const v = await 看("甲", t);
    expect(v.status).toBe("已回复");
    expect(v.回复们[0].认可.map((x) => x.name).sort()).toEqual(["组长", "线总", "老板"].sort());
    expect(v.回复们[0].认可[0].at).toBe(new Date(起点).toISOString());
    expect(v.回复们[0].能点评).toBe(false);
    expect((await 看("组长", t)).回复们[0]).toMatchObject({ 能点评: true, 我认可了: true });
  });
  it("销售教练：自己发的能认可", async () => {
    const { r } = await 造("教练");
    当("教练");
    expect(await 认可回复动作(r)).toEqual({ ok: true });
  });
  it("销售教练：别人发的拒、写原因，认可和改句都不落库", async () => {
    const { t, r } = await 造("组长");
    当("教练");
    拒(await 认可回复动作(r), /销售教练只能.*自己发的/);
    拒(await 改一句动作(r, 1, 句, "周三前约采购。"), /销售教练只能.*自己发的/);
    expect([await 认可数(), await 改数()]).toEqual([0, 0]);
    expect((await 看("教练", t)).回复们[0].能点评).toBe(false);
  });
  it("销售本人、组员认可自己的回复：拒", async () => {
    const { t, r } = await 造();
    for (const who of ["甲", "组员"] as 谁[]) { 当(who); 拒(await 认可回复动作(r), /能对这个项目发教练主题/); }
    // 组员自己那条回复（造一行）也不行
    const own = await raw.entCoachReply.create({ data: { topicId: t, userId: 人.组员, body: "组员的话" } });
    当("组员");
    拒(await 认可回复动作(own.id), /能对这个项目发教练主题/);
    expect(await 认可数()).toBe(0);
  });
  it("只认可对方的回复：发起人自己的追问，本人和别的上级都点不了", async () => {
    const { t } = await 造("组长");
    当("组长");
    await 回复主题动作(t, "再补一句");
    const 追问 = await raw.entCoachReply.findFirstOrThrow({ where: { userId: 人.组长 } });
    for (const who of ["组长", "老板"] as 谁[]) { 当(who); 拒(await 认可回复动作(追问.id), /对方的回复/); }
    expect(await 认可数()).toBe(0);
  });
  it("自己写的回复点不了（主题是别人发的也一样）", async () => {
    const { t } = await 造("组长");
    当("老板");
    await 回复主题动作(t, "我插一句");
    const 话 = await raw.entCoachReply.findFirstOrThrow({ where: { userId: 人.老板 } });
    拒(await 认可回复动作(话.id), /对方的回复/);
    拒(await 改一句动作(话.id, 0, "我插一句", "改"), /对方的回复/);
    expect([await 认可数(), await 改数()]).toEqual([0, 0]);
  });
  it("项目转让后，原负责人以前的回复照样能认可", async () => {
    const { t, r } = await 造("组长");
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 人.组员 } });
    当("老板");
    expect(await 认可回复动作(r)).toEqual({ ok: true });
    expect((await 看("老板", t)).回复们[0]).toMatchObject({ 能点评: true, 我认可了: true });
  });
  it("再点一次不重复记；撤了就没有，只撤自己的", async () => {
    const { t, r } = await 造();
    当("组长"); await 认可回复动作(r);
    vi.setSystemTime(起点 + 60_000);
    expect(await 认可回复动作(r)).toEqual({ ok: true });
    expect(await 认可数()).toBe(1);
    expect((await raw.entCoachNod.findFirstOrThrow()).at.getTime()).toBe(起点);
    当("老板"); await 认可回复动作(r);
    当("组长");
    expect(await 撤回认可动作(r)).toEqual({ ok: true });
    expect(await 撤回认可动作(r)).toEqual({ ok: true });
    expect((await 看("组长", t)).回复们[0].认可.map((x) => x.name)).toEqual(["老板"]);
  });
});

describe("改一句", () => {
  it("存原句、改后句、谁、何时；回复原文一字不变", async () => {
    const { t, r } = await 造();
    当("组长");
    expect(await 改一句动作(r, 1, 句, "  周三前约采购，带上报价。 ")).toEqual({ ok: true });
    expect(await raw.entCoachEdit.findFirstOrThrow()).toMatchObject({ replyId: r, userId: 人.组长, original: 句, revised: "周三前约采购，带上报价。" });
    expect((await raw.entCoachReply.findUniqueOrThrow({ where: { id: r } })).body).toBe(原文);
    const v = await 看("甲", t);
    expect(v.status).toBe("已回复");
    expect(v.回复们[0].body).toBe(原文);
    expect(v.回复们[0].改句).toEqual([{ 句: 1, 原句: 句, 改后: "周三前约采购，带上报价。", name: "组长", at: new Date(起点).toISOString() }]);
  });
  it("原句不在回复里、为空、改后为空、和原句一样、超长、不是字符串：拒、写原因", async () => {
    const { r } = await 造();
    当("组长");
    拒(await 改一句动作(r, 1, "回复里没有这句。", "改"), /没对上这一句，刷新后重新选/);
    for (const i of [0, 2, -1, 1.5, "1", undefined]) 拒(await 改一句动作(r, i, 句, "改"), /没对上这一句，刷新后重新选/);
    拒(await 改一句动作(r, 1, "  ", "改"), /选中/);
    拒(await 改一句动作(r, 1, 句, "   "), /不能是空的/);
    拒(await 改一句动作(r, 1, 句, undefined), /不能是空的/);
    拒(await 改一句动作(r, 1, 句, ` ${句} `), /一样/);
    拒(await 改一句动作(r, 1, 句, "长".repeat(2001)), /最多 2000 字/);
    expect(await 改数()).toBe(0);
  });
  it("两个人先后改、同一人再改：每版都在，界面给最新一版和改前", async () => {
    const { t, r } = await 造();
    for (const [i, who, 新] of [[0, "组长", "第一版"], [1, "老板", "第二版"], [2, "老板", "第三版"]] as const) {
      vi.setSystemTime(起点 + i * 60_000);
      当(who);
      expect(await 改一句动作(r, 1, 句, 新)).toEqual({ ok: true });
    }
    expect(await 改数()).toBe(3);
    expect((await 看("甲", t)).回复们[0].改句).toEqual([{ 句: 1, 原句: 句, 改后: "第三版", name: "老板", at: new Date(起点 + 120_000).toISOString() }]);
  });
  it.each([
    ["两句一样改后一句", "先等一等。对方没回。先等一等。", [[2, "先等一等。"]]],
    ["「我不同意」换行「同意」改第二句", "我不同意\n同意", [[1, "同意"]]],
    ["「还没约采购。约采购。」两句都改", "还没约采购。约采购。", [[0, "还没约采购。"], [1, "约采购。"]]],
    ["两句一样的各改一次，两处都在", "先等一等。对方没回。先等一等。", [[0, "先等一等。"], [2, "先等一等。"]]],
  ] as [string, string, [number, string][]][])("%s：按第几句存、按第几句带给界面", async (_名, 回文, 改们) => {
    const { t, r } = await 造("组长", 回文);
    当("组长");
    for (const [i, 原] of 改们) expect(await 改一句动作(r, i, 原, `改第${i}句`)).toEqual({ ok: true });
    expect((await 看("甲", t)).回复们[0].改句.map((e) => [e.句, e.原句, e.改后])).toEqual(改们.map(([i, 原]) => [i, 原, `改第${i}句`]));
  });
  it("和最新一版一样：拒；每一版的改前、改后各留一行", async () => {
    const { r } = await 造();
    当("组长"); await 改一句动作(r, 1, 句, "第一版");
    vi.setSystemTime(起点 + 60_000);
    当("老板");
    拒(await 改一句动作(r, 1, 句, " 第一版 "), /和现在改后的那句一样/);
    expect(await 改一句动作(r, 1, 句, "第二版")).toEqual({ ok: true });
    expect((await raw.entCoachEdit.findMany({ orderBy: { at: "asc" } })).map((e) => [e.sentence, e.original, e.revised])).toEqual([[1, 句, "第一版"], [1, 句, "第二版"]]);
  });
  it("客户在公海：在打码的最新改后上接着改，改后里新写的号码不会以星号存进库", async () => {
    const { t, r } = await 造("组长", "采购回头联系。");
    await raw.customerPool.create({ data: { customerId: 客户 } as never });
    当("组长"); await 改一句动作(r, 0, "采购回头联系。", "打13800001111问采购。");
    vi.setSystemTime(起点 + 60_000);
    const 见 = (await 看("组长", t)).回复们[0].改句[0].改后;
    expect(见).not.toContain("13800001111");
    当("组长");
    expect(await 改一句动作(r, 0, "采购回头联系。", `周三${见}`)).toEqual({ ok: true });
    expect((await raw.entCoachEdit.findFirstOrThrow({ orderBy: { at: "desc" } })).revised).toBe("周三打13800001111问采购。");
  });
  it("客户在公海：原句、改后跟着回复打码；照着打码的字选句也存原号码", async () => {
    const 号句 = "采购电话是13800001111。";
    const { t, r } = await 造("组长", 号句);
    await raw.customerPool.create({ data: { customerId: 客户 } as never });
    const 打码句 = (await 看("组长", t)).回复们[0].body;
    expect(打码句).not.toContain("13800001111");
    当("组长");
    expect(await 改一句动作(r, 0, 打码句, `先发邮件。${打码句}`)).toEqual({ ok: true });
    expect((await raw.entCoachEdit.findFirstOrThrow()).original).toBe(号句);
    const 改 = (await 看("组长", t)).回复们[0].改句[0];
    expect(改.原句 + 改.改后).not.toContain("13800001111");
  });
  it.each([
    ["改过第二句后进公海", "进公海前"],
    ["进公海后改第二句", "进公海后"],
  ])("客户在公海：分行写的微信号，原句和改后都打码、原句对得上正文那句（%s）", async (_名, 何时) => {
    const 号 = "laowang_88";
    const { t, r } = await 造("组长", `加微信：\n${号}`);
    const 进公海 = () => raw.customerPool.create({ data: { customerId: 客户 } as never });
    if (何时 === "进公海后") await 进公海();
    当("组长");
    expect(await 改一句动作(r, 1, 号, `${号} 周三联系`)).toEqual({ ok: true });
    if (何时 === "进公海前") await 进公海();
    const 回 = (await 看("组长", t)).回复们[0];
    const 改 = 回.改句[0];
    expect(回.body + 改.原句 + 改.改后).not.toContain(号);
    expect(改.原句).toBe(断句(回.body)[1].字);
    expect(改.改后).toMatch(/\*{2,}.* 周三联系$/);
  });
  it.each([
    ["座机", "座机021-55551234问采购。"],
    ["400 号", "打400-800-1234问采购。"],
    ["微信号", "微信laowang_88问采购。"],
  ])("客户在公海：带%s的打码句改了也换不回原号码，拒、不写库", async (_名, 号句) => {
    const { t, r } = await 造("组长", 号句);
    await raw.customerPool.create({ data: { customerId: 客户 } as never });
    const 打码句 = (await 看("组长", t)).回复们[0].body;
    expect(打码句).toContain("**");
    当("组长");
    拒(await 改一句动作(r, 0, 打码句, `周三${打码句}`), /这句里有打码的号码，改不了/);
    expect(await 改数()).toBe(0);
  });
  it("原文本来就带星号：照样能改", async () => {
    const { r } = await 造("组长", "这条**重点**跟一下。");
    当("组长");
    expect(await 改一句动作(r, 0, "这条**重点**跟一下。", "这条**重点**周三跟。")).toEqual({ ok: true });
  });
  it("改过再改回原文：允许，库里多一版，界面不再带这句；之后再提交原句照拒", async () => {
    const { t, r } = await 造();
    当("组长"); await 改一句动作(r, 1, 句, "第一版");
    vi.setSystemTime(起点 + 60_000);
    expect(await 改一句动作(r, 1, 句, 句)).toEqual({ ok: true });
    expect(await 改数()).toBe(2);
    expect((await 看("甲", t)).回复们[0].改句).toEqual([]);
    当("组长");
    拒(await 改一句动作(r, 1, 句, 句), /改后和原句一样/);
    expect(await 改数()).toBe(2);
    vi.setSystemTime(起点 + 120_000);
    expect(await 改一句动作(r, 1, 句, "第三版")).toEqual({ ok: true });
    expect((await 看("甲", t)).回复们[0].改句.map((e) => e.改后)).toEqual(["第三版"]);
  });
});

describe("照旁边的规矩拒", () => {
  const 三个 = async (r: string, 话: RegExp) => {
    拒(await 认可回复动作(r), 话);
    拒(await 撤回认可动作(r), 话);
    拒(await 改一句动作(r, 1, 句, "改"), 话);
    expect([await 认可数(), await 改数()]).toEqual([0, 0]);
  };
  it("主题已关闭", async () => {
    const { t, r } = await 造();
    当("组长"); await 关闭主题动作(t);
    await 三个(r, /已经关闭/);
  });
  it("主题已删", async () => {
    const { t, r } = await 造();
    当("老板"); await 删主题动作(t);
    await 三个(r, /已经不在了/);
  });
  it("项目进了公海（主题还没被自动关时也拒）", async () => {
    const { r } = await 造();
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date() } });
    当("组长");
    await 三个(r, /公海或回收站/);
  });
  it("教练名单收窄后，范围外项目上自己发过的主题也点不了", async () => {
    const { r } = await 造("教练");
    for (const [key, v] of [[教练范围开关key, true], [教练范围名单key, { [人.教练]: [人.组长] }]] as const) {
      await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
    }
    invalidateSettingsCache();
    忘掉企业版范围();
    当("教练");
    await 三个(r, /能对这个项目发教练主题/);
  });
  it("回复不存在、编号不是字符串", async () => {
    当("组长");
    await 三个("none", /不在了/);
    拒(await 认可回复动作(undefined as never), /不在了/);
  });
  it("正在用看别人视角：拒，库里一笔不落", async () => {
    const { r } = await 造();
    当("组长"); await 认可回复动作(r);
    视图.开 = true;
    for (const 做 of [() => 认可回复动作(r), () => 撤回认可动作(r), () => 改一句动作(r, 1, 句, "改")]) {
      const x = await 做().catch((e: Error) => ({ ok: false, error: e.message }));
      拒(x, /只能看/);
    }
    expect([await 认可数(), await 改数()]).toEqual([1, 0]);
  });
});
