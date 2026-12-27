/** T-1200：主渠道名里的号在服务端下发前按看的人打码 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1200-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
const 业务 = vi.hoisted(() => ({ projectMode: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => true, listModelOptions: async () => [] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...业务 }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, 岗位登录人: async () => null, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 可选渠道 } from "@/lib/options";
import { 可选渠道们 } from "@/lib/enterprise/channel-options";
import { 规则 } from "@/lib/enterprise/rules";
import { 认渠道值 } from "@/lib/enterprise/channel-main";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import ChannelsPage from "@/app/(app)/channels/page";
import DashboardPage from "@/app/(app)/dashboard/page";
import { 项目页 } from "@/app/(app)/projects/board-page";
import { 读客户历史 } from "@/app/(app)/customers/[id]/history-actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { saveChannel, saveMainChannel } from "@/app/(app)/channels/actions";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 两级渠道树 } from "@/components/ChannelPicker";
import { 忘掉兼教练号码缓存 } from "@/lib/enterprise/coach-union-phone";
import { 预览合并 } from "@/app/(app)/customers/merge-actions";

const 人 = { 总管: "cm_boss", 市管: "cm_mkt", 销售: "cm_s", 兼教练: "cm_cs", 教练: "cm_coach" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; 忘掉兼教练号码缓存(); return 以谁的身份(人[r], f); }; // 放行名单缓存 3 秒：刚造的客户要认得出
const 全文 = (x: unknown) => JSON.stringify(x, (k, v) => (k === "_owner" || k === "_store" ? undefined : v instanceof Map ? [...v] : v));

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Project", "Setting", "Customer", "Channel", "EntChannelMain", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 人.总管, bizRole: "director" }, { userId: 人.市管, bizRole: "marketing_mgr" }, { userId: 人.销售, bizRole: "sales" },
    { userId: 人.兼教练, bizRole: "coach,sales" }, { userId: 人.教练, bizRole: "coach" },
  ] });
  const 建 = async (名: string, 子: string, 主人: string) => {
    const m = await raw.entChannelMain.create({ data: { name: 名 } });
    await raw.channel.create({ data: { name: 子 ? `${名}|${子}` : 名, platform: 名, mainId: m.id, channelOwnerId: 主人 } });
  };
  await 建("13700001111", "官网", 人.销售);
  await 建("13700002222", "", 人.兼教练);
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("渠道页与渠道下拉下发的主渠道（T-1200）", () => {
  const 出口 = { 渠道页: () => ChannelsPage(), 表单下拉: () => 可选渠道(), 向导下拉: () => 可选渠道们() };
  for (const [口, 取] of Object.entries(出口)) {
    it(`${口}：纯教练、兼教练看别人的打码，自己的和别的角色给全`, async () => {
      const 看 = (r: 谁) => 以(r, async () => 全文(await 取()));
      const 纯 = await 看("教练");
      expect(纯).toContain("137****1111");
      expect(纯).not.toContain("13700001111");
      expect(纯).not.toContain("13700002222");
      const 兼 = await 看("兼教练");
      expect(兼).not.toContain("13700001111");
      expect(兼).toContain("13700002222");
      for (const r of ["销售", "市管", "总管"] as const) {
        const 出 = await 看(r);
        expect(出).toContain("13700001111");
        expect(出).not.toContain("137****");
      }
    });
  }
});

const 渠 = (name: string) => raw.channel.findFirstOrThrow({ where: { name } });
const 库里名 = async () => ({ 子: (await raw.channel.findMany({ select: { name: true, platform: true }, orderBy: { name: "asc" } })), 主: await raw.entChannelMain.findMany({ select: { name: true }, orderBy: { name: "asc" } }) });
const 客户和项目 = async (id: string, 主: string, 源: string) => {
  const ch = await 渠(源);
  await raw.customer.create({ data: { id: `c_${id}`, name: `编造客户${id}`, phone: "", salesOwnerId: 主, channelId: ch.id } });
  await raw.project.create({ data: { id: `p_${id}`, customerId: `c_${id}`, name: `编造项目${id}`, ownerId: 主, creatorId: 主, channelId: ch.id } });
};

describe("首页下拉、项目列表、客户历史（T-1200 二）", () => {
  beforeAll(async () => { await 客户和项目("a", 人.销售, "13700001111|官网"); });
  it("首页建线索下拉：看不到完整号的给打码名", async () => {
    const 出 = await 以("兼教练", async () => 全文(await DashboardPage({ searchParams: Promise.resolve({}) })));
    expect(出).toContain("137****1111|官网");
    expect(出).not.toContain("13700001111");
  });
  it("卡上来源是打码名：认回原渠道", async () => {
    const r = await 以("兼教练", () => applyProposal({ kind: "add_lead", name: "编造新客", contact: "张编造", phone: "13900000009", source: "137****1111|官网", remark: "", reason: "编造的理由", status: "待跟进", customerId: "", customerName: "", id: "p1", 分配方式: 4, 业务线: "内贸", 节点: "潜客培育" } as never));
    expect((r as { error?: string }).error).toBeUndefined();
    const c = await raw.customer.findFirstOrThrow({ where: { name: "编造新客" } });
    expect(c.channelId).toBe((await 渠("13700001111|官网")).id);
  });
  it("项目列表渠道列", async () => {
    const 出 = await 以("教练", async () => 全文(await 项目页(登录.user as never, {})));
    expect(出).toContain("编造项目a");
    expect(出).toContain('"项目来源":"137****1111|官网"');
    expect(出).not.toContain("13700001111");
  });
  it("客户历史建档来源", async () => {
    const 出 = await 以("教练", async () => 全文(await 读客户历史("c_a", "全部")));
    expect(出).toContain("137****1111");
    expect(出).not.toContain("13700001111");
  });
});

describe("打开表单原样保存，库里渠道名不变（T-1200 二）", () => {
  const 兼市 = "cm_cm";
  beforeAll(async () => {
    await raw.user.create({ data: { id: 兼市, email: "cm_cm@x.com", name: "兼市", password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 兼市, bizRole: "coach,marketing_mgr" } });
    await raw.channel.updateMany({ data: { attr: "线下" } });
    忘掉企业版范围();
    await 客户和项目("b", 人.兼教练, "13700001111|官网");
  });
  const 当 = <T,>(id: string, f: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, role: "SALES" }; return 以谁的身份(id, f); };
  const 码 = (s: string) => s.replace("13700001111", "137****1111");
  it("渠道表单", async () => {
    const 前 = await 库里名(), c = await 渠("13700001111|官网");
    const r = await 当(兼市, () => saveChannel({ id: c.id, name: 码(c.name), platform: "137****1111", source: "官网", attr: "线下", phone: null, remark: null }));
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 库里名()).toEqual(前);
  });
  it("主渠道表单", async () => {
    const 前 = await 库里名(), m = await raw.entChannelMain.findUniqueOrThrow({ where: { name: "13700001111" } });
    const r = await 当(兼市, () => saveMainChannel({ id: m.id, name: "137****1111", allowSub: m.allowSub, selfDev: m.selfDev }));
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 库里名()).toEqual(前);
  });
  it("客户表单（只交渠道编号）", async () => {
    const 前 = await 库里名(), c = await raw.customer.findUniqueOrThrow({ where: { id: "c_b" } });
    const r = await 当(人.兼教练, () => saveCustomer({ id: c.id, updatedAt: c.updatedAt.toISOString(), name: c.name, phone: "", followStatus: c.followStatus, decisionStatus: c.decisionStatus, salesOwnerId: c.salesOwnerId, channelId: c.channelId } as never));
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 库里名()).toEqual(前);
  });
  it("项目表单（只交渠道编号）", async () => {
    const 前 = await 库里名(), p = await raw.project.findUniqueOrThrow({ where: { id: "p_b" } });
    const r = await 当(人.兼教练, () => 编辑项目(p.id, { name: p.name, channelId: p.channelId } as never));
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 库里名()).toEqual(前);
  });
});

it("打码后同名的两个主渠道，下拉分成两组", () => {
  const 行 = (id: string, mainId: string, 子: string) => ({ id, mainId, name: `137****1111|${子}`, platform: "137****1111", attr: null, active: true });
  const 树 = 两级渠道树([行("1", "m1", "甲"), 行("2", "m1", "乙"), 行("3", "m2", "丙"), 行("4", "m2", "丁")]);
  expect(树.map((x) => x.children?.map((c) => c.value))).toEqual([["1", "2"], ["3", "4"]]);
  expect(new Set(树.map((x) => x.value)).size).toBe(2);
});

describe("审查返工（T-1200 三）", () => {
  const 建渠 = async (名: string, 子: string, 主负责人?: string) => {
    const m = await raw.entChannelMain.create({ data: { name: 名, ownerId: 主负责人 ?? null } });
    return raw.channel.create({ data: { name: 子 ? `${名}|${子}` : 名, platform: 名, mainId: m.id, attr: "线下", channelOwnerId: 人.销售 } });
  };
  const 卡 = (name: string, phone: string, source: string) => ({ kind: "add_lead", name, contact: "张编造", phone, source, remark: "", reason: "编造的理由", status: "待跟进", customerId: "", customerName: "", id: name, 分配方式: 4, 业务线: "内贸", 节点: "潜客培育" }) as never;

  it("打码后同名的两条渠道：不写来源，提示重选", async () => {
    await 建渠("13722221111", "官网");
    const r = await 以("兼教练", () => applyProposal(卡("编造甲", "13900000011", "137****1111|官网")));
    expect((r as { error?: string }).error).toContain("对上了好几个");
    expect(await raw.customer.findFirst({ where: { name: "编造甲" } })).toBeNull();
  });
  it("一条渠道名是另一条的前半段：记到选的那条", async () => {
    await 建渠("编造台", "");
    const 对 = await 建渠("编造台13812345678", "直播");
    const r = await 以("兼教练", () => applyProposal(卡("编造乙", "13900000012", "编造台138****5678|直播")));
    expect((r as { error?: string }).error).toBeUndefined();
    expect((await raw.customer.findFirstOrThrow({ where: { name: "编造乙" } })).channelId).toBe(对.id);
  });
  it("打码名整名对不上：不按前半段认到短的那条", async () => {
    const r = await 以("兼教练", () => applyProposal(卡("编造丙", "13900000013", "编造台138****5678|没有这条")));
    expect((r as { error?: string }).error).toContain("对不上");
    expect(await raw.customer.findFirst({ where: { name: "编造丙" } })).toBeNull();
  });
  it("合并预览的来源渠道（含取早那格）打码，自己那家和总管照看全号", async () => {
    const [别, 自] = [await 渠("13700001111|官网"), await 渠("13700002222")];
    await raw.customer.create({ data: { id: "c_y", name: "编造客户y", phone: "", salesOwnerId: 人.销售, channelId: 别.id, createdAt: new Date(0) } });
    await raw.customer.create({ data: { id: "c_x", name: "编造客户x", phone: "", salesOwnerId: 人.兼教练, channelId: 自.id } });
    const 兼 = 全文(await 以("兼教练", () => 预览合并("c_x", "c_y")));
    expect(兼).toContain("137****1111|官网");
    expect(兼).not.toContain("13700001111");
    expect(兼).toContain("13700002222");
    expect(兼).toContain('"格":"来源渠道","值":"137****1111|官网"');
    const 总 = 全文(await 以("总管", () => 预览合并("c_x", "c_y")));
    expect(总).toContain('"格":"来源渠道","值":"13700001111|官网"');
    expect(总).not.toContain("137****");
  });
  it("撞名的主渠道组名后带负责人；不撞名的不加", async () => {
    await 建渠("13733332222", "甲", 人.总管);
    await 建渠("13744442222", "乙");
    for (const 取 of [() => 可选渠道(), () => 可选渠道们()]) {
      const 组 = 两级渠道树(await 以("教练", 取)).map((x) => x.label);
      expect(组).toContain("137****2222 · 总管");
      expect(组.filter((x) => x === "137****2222 · 无负责人").length).toBe(2);
      expect(组).toContain("编造台");
      expect(两级渠道树(await 以("总管", 取)).some((x) => x.label.includes(" · "))).toBe(false);
    }
  });
});

describe("打码渠道名不进库、不丢渠道，报错不带完整号（T-1200 四）", () => {
  const 卡 = (name: string, phone: string, source: string) => ({ kind: "add_lead", name, contact: "张编造", phone, source, remark: "编造原文", reason: "编造的理由", status: "待跟进", customerId: "", customerName: "", id: name, 分配方式: 4, 业务线: "内贸", 节点: "潜客培育" }) as never;
  const 全名 = "13955551111|官网", 码名 = "139****1111|官网";
  const 建渠 = async (名: string, 子: string) => {
    const m = await raw.entChannelMain.create({ data: { name: 名 } });
    return raw.channel.create({ data: { name: `${名}|${子}`, platform: 名, mainId: m.id, attr: "线下", channelOwnerId: 人.销售 } });
  };
  beforeAll(async () => { await 建渠("13955551111", "官网"); });
  const 撞同事 = async (号: string) => {
    const ch = await 渠(全名), id = `c_${号}`;
    await raw.customer.create({ data: { id, name: `编造客户${号}`, phone: 号, salesOwnerId: 人.销售, channelId: ch.id } });
    await raw.project.create({ data: { id: `p_${号}`, customerId: id, name: `编造项目${号}`, ownerId: 人.销售, creatorId: 人.销售, channelId: ch.id } });
    await raw.contact.create({ data: { customerId: id, name: "编造联系人", phone: 号 } });
    return id;
  };
  const 记下的 = async (id: string) => JSON.stringify([
    await raw.followUp.findMany({ where: { customerId: id }, select: { content: true } }),
    await raw.entDupeHit.findMany({ where: { customerId: id }, select: { unbuilt: true } }),
  ]);
  it("负责人能接：沟通里存渠道全名", async () => {
    const id = await 撞同事("13900000041");
    await 以("兼教练", () => applyProposal(卡("编造新甲", "13900000041", 码名)));
    const 出 = await 记下的(id);
    expect(出).toContain(全名);
    expect(出).not.toContain(码名);
  });
  it("负责人停用：待补建记的渠道有 id", async () => {
    const id = await 撞同事("13900000043"), ch = await 渠(全名);
    await raw.user.update({ where: { id: 人.销售 }, data: { active: false } }); 忘掉企业版范围(); invalidateSettingsCache();
    try {
      await 以("兼教练", () => applyProposal(卡("编造新乙", "13900000043", 码名)));
      const 出 = await 记下的(id);
      expect(出).toContain(ch.id);
      expect(出).not.toContain(码名);
    } finally {
      await raw.user.update({ where: { id: 人.销售 }, data: { active: true } }); 忘掉企业版范围(); invalidateSettingsCache();
    }
  });
  it("撞号确认卡交的打码名：认回全名和 id", async () => {
    const ch = await 渠(全名);
    expect(await 以("兼教练", () => 认渠道值(码名, { id: 人.兼教练 }))).toEqual({ id: ch.id, 名: 全名 });
  });
  it("打码后同名的撞号：什么都不写", async () => {
    await 建渠("13966661111", "官网");
    const id = await 撞同事("13900000045"), 前 = await 记下的(id);
    const r = await 以("兼教练", () => applyProposal(卡("编造新丁", "13900000045", 码名)));
    expect((r as { error?: string }).error).toContain("对上了好几个");
    const 分支 = await 以("兼教练", () => 走重复咨询分支({ id: 人.兼教练, name: "兼教练" }, id, "查重（手机号）", new Date(10957 * 86_400_000), { 渠道: 码名 }));
    expect(分支.已推).toBe(false);
    expect(await 记下的(id)).toBe(前);
  });
  it("对上多个：兼教练的报错只出打码名，总管理看到的不变", async () => {
    for (const 号 of ["13811112222", "13933334444"]) {
      const m = await raw.entChannelMain.create({ data: { name: `编造平台${号}` } });
      await raw.channel.create({ data: { name: `编造平台|${号}`, platform: `编造平台${号}`, mainId: m.id, attr: "线下", channelOwnerId: 人.销售 } });
    }
    const 报 = async (r: 谁) => ((await 以(r, () => applyProposal(卡(`编造戊${r}`, "13900000051", "编造平台")))) as { error?: string }).error ?? "";
    const 兼 = await 报("兼教练");
    expect(兼).toContain("编造平台|138****2222");
    expect(兼).not.toContain("13811112222");
    expect(兼).not.toContain("13933334444");
    expect(await 报("总管")).toContain("编造平台|13811112222");
  });
});
