/**
 * 5.1 飞书机器人首通：「待确认」列表与两个动作（真库、真组织架构范围，只换「这个请求是谁」）。
 * 钉住：
 *   - 能力 feishu-inbound 关着（没设 / 显式 false）：列表空、动作拒绝、回调入口 404，页面 notFound；
 *   - 开着：系统管理员看全部；销售只看自己绑的飞书号发的、和自己看得见的客户 / 项目关联的；看不到别人的；
 *   - 「忽略」「标为已看」只改入站表状态，FollowUp / Customer / Project 行数不变；看不到的条目动作一律拒绝；
 *   - 源码守卫：入口、页面、动作都走同一个能力判断，不再写 企业版() && !multiTenant()，两个动作文件不碰跟进表。
 * 用拷出来的一份库、显式单连接（同 contact-attachments-scope.test.ts）；不写死日历日期。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-fsinbox-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 占前 = vi.hoisted(() => ({ 钩: null as null | (() => Promise<void>) }));
vi.mock("@/packs/feishu/lib/feishu-write-mark", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-write-mark")>();
  return { ...m, 占位: async (id: string) => { await 占前.钩?.(); return m.占位(id); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 注入授权读取, 注入开关读取, type 授权 } from "@/lib/capability";
import { 待确认列表, 处理入站, 入站摘要, 列表上限, 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 处理飞书入站 } from "@/packs/feishu/ui/feishu-inbox/actions";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 原因查不到 } from "@/packs/feishu/lib/feishu-receipt-text";
import FeishuInboxPage from "@/app/(app)/feishu-inbox/page";

const 销售A = "fi_a";
const 销售B = "fi_b";
const 总管 = "fi_dir";
const 号A = "ou_fake_a";
const 号陌生 = "ou_fake_stranger";

const 授权试验田: 授权 = { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: "x", 试验田: true };
const 还原: Array<() => void> = [];
const 开关 = (值: boolean | undefined) => {
  还原.push(注入授权读取(() => ({ 状态: "有效", 授权: 授权试验田 })));
  还原.push(注入开关读取(() => 值));
};

const 作为 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` };
  return 以谁的身份(id, f);
};
const 事件 = (text: string) => JSON.stringify({ event: { message: { message_type: "text", content: JSON.stringify({ text }) } } });

let 客户A: string;
let 项目A: string;
let 条A: string; // A 的飞书号发的、无关联
let 条客户: string; // 陌生号发的、关联 A 的客户
let 条无关: string; // 陌生号、无关联
const 数 = async () => ({ 跟进: await raw.followUp.count(), 客户: await raw.customer.count(), 项目: await raw.project.count() });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  delete process.env.MULTI_TENANT;
  for (const t of ["InboundCommunicationIngest", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 销售A, email: "fi_a@x.com", name: 销售A, password: "x", role: "SALES", feishuOpenId: 号A } });
  for (const id of [销售B, 总管]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 总管, bizRole: "director" }, { userId: 销售A }, { userId: 销售B }] });
  const 客户 = await raw.customer.create({ data: { name: "QA-测试客户甲", phone: "13800002001", salesOwnerId: 销售A } });
  客户A = 客户.id;
  项目A = (await raw.project.create({ data: { name: "QA-项目甲", customerId: 客户A, ownerId: 销售A, creatorId: 销售A } })).id;
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
  await raw.inboundCommunicationIngest.deleteMany();
  const 造 = (e: string, s: string, text: string, extra: object = {}) =>
    raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: e, senderExternalId: s, rawContent: 事件(text), ...extra } });
  条A = (await 造("e1", 号A, "我自己发的")).id;
  条客户 = (await 造("e2", 号陌生, "客户那边发的", { customerId: 客户A, projectId: 项目A })).id;
  条无关 = (await 造("e3", 号陌生, "无关的人发的")).id;
});
afterEach(() => {
  for (const f of 还原.splice(0)) f();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).sort();

describe("开关关着：页面、列表、动作、回调入口都不出现", () => {
  for (const [名, 值] of [["没设", undefined], ["显式 false", false]] as const) {
    it(`开关${名}（授权已放行）：列表空、动作拒绝、状态不变`, async () => {
      开关(值 as boolean | undefined);
      await 作为(总管, async () => {
        expect(await 待确认列表({ id: 总管 })).toEqual([]);
        expect(await 处理入站({ id: 总管 }, 条A, "已看")).toEqual({ ok: false, error: "此功能未开放" });
        expect((await 处理飞书入站(条A, "忽略")).ok).toBe(false);
      });
      expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 条A } }))?.status).toBe("pending");
    });
  }

  it("按授权模式、授权没列 feishu-inbound：开关拨 true 也不开（列表空、动作拒绝、/feishu-inbox 页面 404、状态不变）", async () => {
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { ...授权试验田, 试验田: false, 启用功能: [] } })));
    还原.push(注入开关读取(() => true));
    expect(飞书直写开着()).toBe(false);
    await 作为(总管, async () => {
      expect(await 待确认列表({ id: 总管 })).toEqual([]);
      expect(await 处理入站({ id: 总管 }, 条A, "已看")).toEqual({ ok: false, error: "此功能未开放" });
      expect((await 处理飞书入站(条A, "忽略")).ok).toBe(false);
      await expect(FeishuInboxPage()).rejects.toThrow();
    });
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 条A } }))?.status).toBe("pending");
  });

  it("按授权模式、授权列了 feishu-inbound：开关拨 true 才开（对照上一条）", async () => {
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { ...授权试验田, 试验田: false, 启用功能: ["feishu-inbound"] } })));
    还原.push(注入开关读取(() => true));
    expect(飞书直写开着()).toBe(true);
    await 作为(总管, async () => expect((await 待确认列表({ id: 总管 })).length).toBe(3));
  });

  it("授权现状（没有授权文件）：飞书入站在现状放行名单里，开关写 true 就开", async () => {
    还原.push(注入开关读取(() => true));
    await 作为(总管, async () => expect((await 待确认列表({ id: 总管 })).length).toBe(3));
  });
});

describe("开关开着：只显示有权看的条目", () => {
  it("已写入的行不再挂待写时的说明（上一次没写成）；待写的照挂", async () => {
    开关(true);
    const 草 = JSON.stringify({ 文: "x", 卡: null, 候选: [], 原因: "已认出客户，上一次没写成，请确认后再写" });
    const 原 = await raw.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 条A } });
    const 看 = async (status: string) => {
      await raw.inboundCommunicationIngest.update({ where: { id: 条A }, data: { status, draftJson: 草 } });
      return 作为(总管, async () => (await 待确认列表({ id: 总管 })).find((r) => r.id === 条A)?.原因);
    };
    try {
      expect(await 看("draft")).toContain("上一次没写成");
      expect(await 看("confirmed")).toBe("");
    } finally {
      await raw.inboundCommunicationIngest.update({ where: { id: 条A }, data: { status: 原.status, draftJson: 原.draftJson } });
    }
  });
  it("系统管理员看全部三条；摘要来自消息正文", async () => {
    开关(true);
    await 作为(总管, async () => {
      const 行 = await 待确认列表({ id: 总管 });
      expect(ids(行)).toEqual(ids([{ id: 条A }, { id: 条客户 }, { id: 条无关 }]));
      expect(行.find((r) => r.id === 条A)?.摘要).toBe("我自己发的");
      expect(行.find((r) => r.id === 条客户)?.客户?.id).toBe(客户A);
    });
  });

  it("销售 A：只看自己飞书号发的（关联自己客户的别人发的也不看）；看不到无关那条", async () => {
    开关(true);
    await 作为(销售A, async () => {
      expect(ids(await 待确认列表({ id: 销售A }))).toEqual(ids([{ id: 条A }]));
    });
  });

  it("销售 B：没绑飞书号、看不到那位客户 → 一条都没有；动作一律拒绝且状态不变", async () => {
    开关(true);
    await 作为(销售B, async () => {
      expect(await 待确认列表({ id: 销售B })).toEqual([]);
      for (const id of [条A, 条客户, 条无关]) expect((await 处理入站({ id: 销售B }, id, "忽略")).ok).toBe(false);
    });
    expect((await raw.inboundCommunicationIngest.findMany({ select: { status: true } })).every((r) => r.status === "pending")).toBe(true);
  });
});

describe("审后必改：列表按发送人在查询里筛、管理员加看 processing / failed、视图模式拒绝", () => {
  it("非管理员：别人的条数再多也不挤掉自己的（列表上限只数自己的）", async () => {
    开关(true);
    await raw.inboundCommunicationIngest.createMany({
      data: Array.from({ length: 列表上限 * 5 + 20 }, (_, i) => ({ channel: "feishu", externalMessageId: `bulk${i}`, senderExternalId: 号陌生, rawContent: 事件(`b${i}`), receivedAt: new Date(Date.now() + 60_000 + i) })),
    });
    await 作为(销售A, async () => expect(ids(await 待确认列表({ id: 销售A }))).toEqual([条A]));
  });

  it("管理员同时看到 processing、failed（只显示）；非管理员看不到这两种", async () => {
    开关(true);
    const 处 = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "pr1", senderExternalId: 号A, rawContent: 事件("处理中"), status: "processing" } })).id;
    const 败 = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "fl1", senderExternalId: 号A, rawContent: 事件("失败"), status: "failed" } })).id;
    await 作为(总管, async () => {
      const 行 = await 待确认列表({ id: 总管 });
      expect(行.find((r) => r.id === 处)?.状态).toBe("processing");
      expect(行.find((r) => r.id === 败)?.状态).toBe("failed");
    });
    await 作为(销售A, async () => {
      const 行 = ids(await 待确认列表({ id: 销售A }));
      expect(行).not.toContain(处);
      expect(行).not.toContain(败);
    });
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 处 } }))?.status).toBe("processing");
  });

  it("配了乙：管理员列表里已停用员工的行仍显示姓名；没记成员id 的行显示「外部 / 未绑定」，暂时查不到的如实写", async () => {
    开关(true);
    vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "cli_bot");
    vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "s_fake");
    vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", "k_fake_0123456789");
    try {
      const 草 = (extra: object) => JSON.stringify({ 文: "x", 卡: null, 候选: [], 原因: "y", ...extra });
      const 停 = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "bd1", senderExternalId: "ou_bot_1", rawContent: 事件("a"), status: "draft", draftJson: 草({ 成员id: 销售B, 成员甲号: "ou_jia_rebound_away" }) } })).id; // 甲号与 B 当前绑定对不上（改绑过），管理员姓名列仍按成员id 显示
      const 无 = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "bd2", senderExternalId: "ou_bot_2", rawContent: 事件("b"), status: "pending", draftJson: 草({ 原因: "发送人的飞书号没有绑定系统成员" }) } })).id;
      const 暂 = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "bd3", senderExternalId: "ou_bot_3", rawContent: 事件("c"), status: "pending", draftJson: 草({ 原因: 原因查不到 }) } })).id;
      await raw.user.update({ where: { id: 销售B }, data: { active: false } });
      await 作为(总管, async () => {
        const 行 = await 待确认列表({ id: 总管 });
        expect(行.find((r) => r.id === 停)?.发送人).toBe(销售B);
        expect(行.find((r) => r.id === 无)?.发送人).toBe("外部 / 未绑定");
        expect(行.find((r) => r.id === 暂)?.发送人).toBe("暂时未能确认身份");
      });
    } finally {
      await raw.user.update({ where: { id: 销售B }, data: { active: true } });
      vi.unstubAllEnvs();
    }
  });

  it("视图模式（me.视图由 有值）：忽略 / 已看 / 挑客户一律拒绝，状态不变", async () => {
    开关(true);
    const 我 = { id: 销售A, 视图由: { id: 总管, name: 总管 } };
    await 作为(销售A, async () => {
      expect((await 处理入站(我, 条A, "忽略")).ok).toBe(false);
      expect((await 处理入站(我, 条A, "已看")).ok).toBe(false);
      expect((await 挑客户写入(我, 条A, 客户A)).ok).toBe(false);
    });
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 条A } }))?.status).toBe("pending");
  });
});

describe("两个动作：只改入站表状态，不写跟进 / 客户 / 项目", () => {
  it("标为已看 → seen（仍在列表）；忽略 → discarded（从列表消失）；已忽略的不能再动", async () => {
    开关(true);
    const 前 = await 数();
    await 作为(销售A, async () => {
      expect(await 处理飞书入站(条A, "已看")).toEqual({ ok: true });
      expect((await 待确认列表({ id: 销售A })).find((r) => r.id === 条A)?.状态).toBe("seen");
      expect((await 处理入站({ id: 销售A }, 条A, "已看")).ok).toBe(false); // 已看不能再标已看
      expect(await 处理飞书入站(条A, "忽略")).toEqual({ ok: true });
      expect((await 待确认列表({ id: 销售A })).some((r) => r.id === 条A)).toBe(false);
      expect((await 处理入站({ id: 销售A }, 条A, "已看")).ok).toBe(false);
    });
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 条A } }))?.status).toBe("discarded");
    expect(await 数()).toEqual(前);
    expect(await raw.followUp.count()).toBe(0);
  });
});

describe("审后补：可见规则、发送人姓名、已处理的条目、非法入参", () => {
  const 号B = "ou_fake_b";
  const 造 = (e: string, s: string, extra: object = {}) =>
    raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: e, senderExternalId: s, rawContent: 事件(e), ...extra } });

  it("E-1083 收窄：销售 B 是项目负责人但不是发送人 → 看不到、动作被拒（可见只认自己发的）", async () => {
    开关(true);
    const 项目B = (await raw.project.create({ data: { name: "QA-项目乙", customerId: 客户A, ownerId: 销售B, creatorId: 销售A } })).id;
    const 条 = (await 造("p1", 号陌生, { customerId: 客户A, projectId: 项目B })).id;
    忘掉企业版范围();
    await 作为(销售B, async () => {
      expect(ids(await 待确认列表({ id: 销售B }))).toEqual([]);
      expect((await 处理飞书入站(条, "已看")).ok).toBe(false);
    });
    await raw.project.delete({ where: { id: 项目B } });
  });

  it("自己发的、但客户不在自己范围内：条目可见，客户名不外露；发送人显示成员姓名，陌生号显示「外部 / 未绑定」", async () => {
    开关(true);
    await raw.user.update({ where: { id: 销售B }, data: { feishuOpenId: 号B } });
    const 条 = (await 造("o1", 号B, { customerId: 客户A })).id;
    忘掉企业版范围();
    await 作为(销售B, async () => {
      const 行 = await 待确认列表({ id: 销售B });
      expect(ids(行)).toEqual([条]);
      expect(行[0].客户).toBeNull();
      expect(行[0].发送人).toBe(销售B);
      expect(JSON.stringify(行)).not.toContain("QA-测试客户甲");
    });
    await 作为(总管, async () => {
      const 行 = await 待确认列表({ id: 总管 });
      expect(行.find((r) => r.id === 条无关)?.发送人).toBe("外部 / 未绑定");
      expect(行.find((r) => r.id === 条A)?.发送人).toBe(销售A);
      expect(JSON.stringify(行)).not.toContain(号A);
    });
    await raw.user.update({ where: { id: 销售B }, data: { feishuOpenId: null } });
  });

  it("已是 discarded / confirmed / failed 的条目：忽略的不进列表、失败的只管理员看得见，动作都改不了（管理员也一样），状态不变", async () => {
    开关(true);
    const 已 = [(await 造("d1", 号A, { status: "discarded" })).id, (await 造("d2", 号A, { status: "confirmed" })).id, (await 造("d3", 号A, { status: "failed" })).id];
    await 作为(总管, async () => {
      const 行 = await 待确认列表({ id: 总管 });
      // 已写入（confirmed）的留在列表里给发送人看结果；已忽略的不进；失败的只给管理员看（只显示）
      expect(行.some((r) => r.id === 已[0])).toBe(false);
      expect(行.some((r) => r.id === 已[1])).toBe(true);
      expect(行.some((r) => r.id === 已[2])).toBe(true);
      for (const id of 已) for (const 动作 of ["忽略", "已看"] as const) expect((await 处理飞书入站(id, 动作)).ok).toBe(false);
    });
    expect((await raw.inboundCommunicationIngest.findMany({ where: { id: { in: 已 } }, orderBy: { externalMessageId: "asc" } })).map((r) => r.status)).toEqual(["discarded", "confirmed", "failed"]);
  });

  it("窗口外的老条目：有权限照样能处理（复核按 id 单取，不借列表窗口）", async () => {
    开关(true);
    const 老 = (await 造("old1", 号A, { receivedAt: new Date(0) })).id;
    await raw.inboundCommunicationIngest.createMany({ data: Array.from({ length: 1005 }, (_, i) => ({ channel: "feishu", externalMessageId: `n${i}`, senderExternalId: 号陌生, rawContent: 事件("x"), receivedAt: new Date(1_000_000 + i) })) });
    await 作为(销售A, async () => {
      expect(await 处理飞书入站(老, "忽略")).toEqual({ ok: true });
    });
  });

  it("非法动作名（toString / constructor / __proto__）和非字符串 id：被拒，不抛错", async () => {
    开关(true);
    await 作为(总管, async () => {
      for (const 动作 of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
        expect(await 处理飞书入站(条A, 动作 as never)).toEqual({ ok: false, error: "不支持的操作" });
      }
      expect((await 处理飞书入站({ contains: "e" } as never, "忽略")).ok).toBe(false);
      expect((await 处理飞书入站(undefined as never, "忽略")).ok).toBe(false);
    });
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id: 条A } }))?.status).toBe("pending");
  });
});

describe("摘要", () => {
  it("文本取正文、超长截断、非文本写类型名、坏 JSON 取原文头部", () => {
    expect(入站摘要(事件("你好"))).toBe("你好");
    expect(入站摘要(事件("长".repeat(200))).length).toBeLessThanOrEqual(81);
    expect(入站摘要(JSON.stringify({ event: { message: { message_type: "image", content: "{}" } } }))).toBe("[图片]");
    expect(入站摘要("不是 JSON")).toBe("不是 JSON");
  });
});

describe("源码守卫", () => {
  const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", p), "utf8");
  it("回调落表保持 main 条件；直写 / 页面 / 列表 / 动作走 飞书直写开着（feishu-inbound 开关）", () => {
    const 事件码 = 读("src/packs/feishu/lib/feishu-events.ts");
    expect(事件码).toMatch(/新功能开着\(能力表\.飞书入站\)/);
    expect(事件码).toMatch(/有规矩\("[^"]+"\)\s*&&\s*!multiTenant\(\)/);
    expect(读("src/app/(app)/feishu-inbox/page.tsx")).toMatch(/飞书直写开着\(\)/);
    expect(读("src/packs/feishu/lib/feishu-inbox.ts")).toMatch(/飞书直写开着\(\)/);
  });
  it("动作与列表代码不碰跟进表", () => {
    for (const f of ["src/packs/feishu/lib/feishu-inbox.ts", "src/packs/feishu/ui/feishu-inbox/actions.ts"]) {
      const 码 = 读(f).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      // 只读 / 记 followUpId 这一列可以；不碰跟进表本身（写跟进走 applyProposal）
      expect(码).not.toMatch(/prisma\.followUp|跟进表/);
      expect(码).not.toMatch(/\.(create|createMany|upsert|delete|deleteMany)\(/);
    }
  });
});

describe("272-6 挑客户写入：占位后重读草稿再组正文", () => {
  it("读草稿到占位之间草稿的总结变了：写进跟进的是新总结", async () => {
    开关(true);
    const id = (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "e_272_6", senderExternalId: 号A, rawContent: 事件("x"), status: "draft", draftJson: JSON.stringify({ 文: "客户：报个价\n我：好的", 卡: null, 候选: [], 原因: "", 总结: "旧的总结" }) } })).id;
    占前.钩 = async () => { 占前.钩 = null; await raw.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ 文: "客户：报个价\n我：好的", 卡: null, 候选: [], 原因: "", 总结: "谈了什么：新的总结" }) } }); };
    let 卡内容 = "";
    await 作为(销售A, () => 挑客户写入({ id: 销售A }, id, 客户A, async (c) => { 卡内容 = String((c as { content?: string }).content ?? ""); return { ok: false, error: "stop" } as never; }));
    expect(卡内容).toContain("新的总结");
    expect(卡内容).not.toContain("旧的总结");
  });
});

describe("读不出也能挑客户（没读出文字的草稿）", () => {
  const 造草稿 = async (e: string, 带附件: boolean) => {
    const 态 = 带附件 ? { 卡片态: 初始态({ 模式: "选人", 客户名: "", 要点: "", 附: [{ 序号: 0, 类: "图片", 名: "现场.jpg", 识出: null, 大小: 10 }] }) } : {};
    return (await raw.inboundCommunicationIngest.create({
      data: { channel: "feishu", externalMessageId: e, senderExternalId: 号A, rawContent: 事件("x"), status: "draft", draftJson: JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: "压缩包里的聊天记录没有读出消息", ...态 }) },
    })).id;
  };
  it("有附件：本人能挑；写入内容写明没读出来、原文件见附件", async () => {
    开关(true);
    const id = await 造草稿("e_nr1", true);
    const 行 = (await 作为(销售A, () => 待确认列表({ id: 销售A }))).find((x) => x.id === id)!;
    expect(行.能挑).toBe(true);
    let 卡内容 = "";
    const r = await 作为(销售A, () => 挑客户写入({ id: 销售A }, id, 客户A, async (c) => { 卡内容 = String((c as { content?: string }).content ?? ""); return { ok: false, error: "stop" } as never; }));
    expect(r.ok).toBe(false);
    expect(卡内容).toContain("没读出文字，原件见附件");
  });
  it("一样附件都没有：不给挑、不给写，提示重新转发", async () => {
    开关(true);
    const id = await 造草稿("e_nr2", false);
    const 行 = (await 作为(销售A, () => 待确认列表({ id: 销售A }))).find((x) => x.id === id)!;
    expect(行.能挑).toBe(false);
    const r = await 作为(销售A, () => 挑客户写入({ id: 销售A }, id, 客户A, async () => { throw new Error("不该写"); }));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("重新转发");
  });
});
