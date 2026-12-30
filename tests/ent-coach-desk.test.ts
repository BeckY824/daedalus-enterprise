/**
 * 6.3 主管工作台（取数 coach-desk-db.ts + 设置 coach-desk-config.ts）：
 *   - 开关两态：默认关 = 取数 null（页面 404）、左栏入口没有、发主题动作拒；打开后有数据；不是企业版 null
 *   - 可见范围各角色：系统管理员 / 教练 / 管理员 = 全公司；条线总管理 = 本线；销售管理 = 直属 + 下级 + 虚线（虚线只读）；
 *     销售、市场管理、项目组员、没角色 = 看不到（null）
 *   - 命中带理由：用注入的固定时钟，时刻跨点；开关 / 天数从设置读
 *   - 设置：只有系统管理员能改；整份校验；改后写审计；没变化不留痕
 * 用拷出来的一份库、显式单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-desk-"));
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
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import { 教练台开着, 教练台入口of, 设教练台开关, 设触发配置, 读触发配置 } from "@/packs/coach/lib/coach-desk-config";
import { 配置键, 开关键, 复制默认 } from "@/packs/coach/lib/coach-desk-rules";
import { 工作台发主题 } from "@/packs/coach/ui/coach-desk/coach-desk-actions";

const 人 = {
  老板: "cd_boss", 线总: "cd_line", 大组长: "cd_big", 组长: "cd_mgr", 虚管: "cd_dot", 甲: "cd_a", 乙: "cd_b", 丙: "cd_c",
  市场: "cd_mkt", 管理员: "cd_adm", 教练: "cd_coach", 组员: "cd_ops", 没角色: "cd_none", 不管: "cd_nos",
} as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], name: r, role: r === "教练" || r === "没角色" ? "ADMIN" : "SALES" });
const 当 = (r: 谁) => { 登录.user = { ...登录.user, ...我(r) }; return 登录.user; };

const 天 = 24 * 3600 * 1000;
const 现在 = new Date(4_000_000_000_000);
const 前 = (毫秒: number) => new Date(现在.getTime() - 毫秒);
let 甲项目: string;
let 乙项目: string;
let 丙项目: string;

const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); };
const 开关库键 = 能力键前缀 + 开关键;
const 开 = async () => { await 存(开关库键, true); 清能力缓存(); };
const 人们 = async (r: 谁) => { const d = await 读教练台(当(r), 现在); return d ? d.行们.map((x) => x.名).sort() : null; };

async function 建() {
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 我(名 as 谁).role, active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.不管, bizRole: "director", noSettings: true },
      { userId: 人.大组长, bizRole: "sales_mgr" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.乙, bizRole: "sales", line: "内贸" },
      { userId: 人.丙, bizRole: "sales", line: "外贸" },
      { userId: 人.市场, bizRole: "marketing_mgr", managerId: 人.乙 },
      { userId: 人.管理员, bizRole: "admin" },
      { userId: 人.教练, bizRole: "coach" },
      { userId: 人.组员, bizRole: "project_ops" },
    ],
  });
  const 建项目 = async (属: 谁, 名: string, 线: string, 改: Record<string, unknown> = {}) => {
    const c = await raw.customer.create({ data: { name: `${名}客户`, phone: "", salesOwnerId: 人[属], bizLine: 线, contacts: { create: { name: `${名}联系人`, phone: "", isPrimary: true } } } });
    return (await raw.project.create({ data: { name: 名, customerId: c.id, ownerId: 人[属], creatorId: 人[属], bizLine: 线, phase: "线索", node: "线索验证", createdAt: 前(1 * 天), ...改 } })).id;
  };
  甲项目 = await 建项目("甲", "甲的项目", "外贸", { createdAt: 前(30 * 天), nextStepAt: 前(2 * 天), nextStepText: "再打一次" });
  乙项目 = await 建项目("乙", "乙的项目", "内贸");
  丙项目 = await 建项目("丙", "丙的项目", "外贸");
  await 建项目("甲", "甲的公海项目", "外贸", { pooledAt: 前(1 * 天) });
  await 建项目("甲", "甲的已结束项目", "外贸", { result: "成交" });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { 清能力缓存(); await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("功能开关两态", () => {
  it("默认关：取数 null、左栏入口没有、发主题动作拒；打开后都有", async () => {
    expect(await 教练台开着()).toBe(false);
    expect(await 读教练台(当("老板"), 现在)).toBeNull();
    expect(await 教练台入口of(当("老板"))).toBe(false);
    const 关着发 = await 工作台发主题(甲项目, { title: "t", body: "b" });
    expect(关着发).toEqual({ ok: false, error: "销售管理工作台没有开" });
    expect(await raw.entCoachTopic.count()).toBe(0);
    await 开();
    expect(await 教练台开着()).toBe(true);
    expect(await 读教练台(当("老板"), 现在)).not.toBeNull();
    expect(await 教练台入口of(当("老板"))).toBe(true);
    const 发 = await 工作台发主题(甲项目, { title: "问预算", body: "建议先问清" });
    expect(发).toEqual({ ok: true });
    expect(await raw.entCoachTopic.count()).toBe(1);
  });
  it("不是企业版：关着的也是 null", async () => {
    await 开();
    delete process.env.CRM_ENTERPRISE;
    expect(await 读教练台(当("老板"), 现在)).toBeNull();
    expect(await 教练台入口of(当("老板"))).toBe(false);
    process.env.CRM_ENTERPRISE = "1";
  });
});

describe("可见范围（每个角色）", () => {
  beforeEach(async () => { await 开(); });
  it("系统管理员 / 销售教练 / 管理员：全公司能当负责人的人", async () => {
    const 全 = ["丙", "乙", "组长", "虚管", "大组长", "甲"].sort();
    expect(await 人们("老板")).toEqual(全);
    expect(await 人们("教练")).toEqual(全);
    expect(await 人们("管理员")).toEqual(全);
  });
  it("条线总管理：本线（外贸）的人，不含内贸", async () => {
    const r = await 人们("线总");
    expect(r).toContain("甲");
    expect(r).toContain("丙");
    expect(r).not.toContain("乙");
  });
  it("销售管理：直属 / 下级 / 虚线，别人的不看；虚线标「虚线」", async () => {
    expect(await 人们("组长")).toEqual(["甲"]);
    expect(await 人们("大组长")).toEqual(["甲", "组长"].sort());
    expect(await 人们("虚管")).toEqual(["甲"]);
    const 虚 = await 读教练台(当("虚管"), 现在);
    expect(虚!.行们[0].来源).toBe("虚线");
    expect((await 读教练台(当("组长"), 现在))!.行们[0].来源).toBe("直属");
    expect((await 读教练台(当("大组长"), 现在))!.行们.find((x) => x.名 === "甲")!.来源).toBe("下级");
  });
  it("销售、市场管理、项目组员、没角色：看不到（null），左栏也没有", async () => {
    for (const r of ["甲", "乙", "市场", "组员", "没角色"] as 谁[]) {
      expect(await 读教练台(当(r), 现在), r).toBeNull();
      expect(await 教练台入口of(当(r)), r).toBe(false);
    }
  });
  it("在推数只数没结局、没进公海的项目；虚线上级对下属项目能看（只读，发主题照发起身份判）", async () => {
    const 行 = (await 读教练台(当("虚管"), 现在))!.行们[0];
    expect(行.在推数).toBe(1);
    expect(行.项目们[0].名).toBe("甲的项目");
    expect(行.项目们[0].能发主题).toBe(true);
    const 管 = (await 读教练台(当("管理员"), 现在))!.行们.find((x) => x.名 === "甲")!;
    expect(管.项目们[0].能发主题).toBe(false);
  });
});

describe("命中、理由、卡点和下一步", () => {
  beforeEach(async () => { await 开(); });
  it("甲的项目：30 天没沟通 + 下一步过期 2 天 + 节点停 30 天 → 三条都中带理由；乙的新项目不中", async () => {
    const d = (await 读教练台(当("老板"), 现在))!;
    const 甲 = d.行们.find((x) => x.名 === "甲")!;
    expect(甲.命中项目数).toBe(1);
    const 中 = 甲.项目们[0].命中.map((x) => x.键).sort();
    expect(中).toEqual(["nextOverdue", "noContact", "nodeStuck"]);
    expect(甲.项目们[0].命中.every((x) => x.理由.length > 3)).toBe(true);
    expect(甲.下一步?.文字).toBe("再打一次");
    expect(d.行们.find((x) => x.名 === "乙")!.命中项目数).toBe(0);
    expect(d.行们[0].名).toBe("甲");
  });
  it("最近一条沟通刷新「没沟通」：沟通在 1 天前就不中；节点日志刷新「停滞」", async () => {
    const 客户 = (await raw.project.findUniqueOrThrow({ where: { id: 甲项目 } })).customerId;
    const f = await raw.followUp.create({ data: { type: "PHONE", title: "电话", content: "聊了报价", customerId: 客户, ownerId: 人.甲, occurredAt: 前(1 * 天), createdAt: 前(1 * 天) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 甲项目, node: "线索验证" } });
    await raw.projectNodeLog.create({ data: { projectId: 甲项目, userId: 人.甲, at: 前(2 * 天), toPhase: "线索", toNode: "线索验证" } });
    const 键 = (await 读教练台(当("老板"), 现在))!.行们.find((x) => x.名 === "甲")!.项目们[0].命中.map((x) => x.键);
    expect(键).toEqual(["nextOverdue"]);
  });
  it("晚于现在的沟通只被排除、不连累真正最近的一条：理由按 10 天前那条算，不说「还没沟通过」", async () => {
    const 客户 = (await raw.project.findUniqueOrThrow({ where: { id: 甲项目 } })).customerId;
    const 建 = async (时刻: Date) => {
      const f = await raw.followUp.create({ data: { type: "PHONE", title: "电话", content: "聊了报价", customerId: 客户, ownerId: 人.甲, occurredAt: 时刻, createdAt: 时刻 } });
      await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 甲项目, node: "线索验证" } });
    };
    await 建(前(10 * 天));
    await 建(new Date(现在.getTime() + 3 * 天));
    const 命中 = (await 读教练台(当("老板"), 现在))!.行们.find((x) => x.名 === "甲")!.项目们[0].命中.find((x) => x.键 === "noContact")!;
    expect(命中.理由).toContain("10 天没沟通");
    expect(命中.理由).not.toContain("还没沟通过");
  });
  it("某项目 25 条未来时刻沟通 + 1 条 10 天前：取到过去那条（不因窗口被未来的占满而误判没沟通）", async () => {
    const 客户 = (await raw.project.findUniqueOrThrow({ where: { id: 甲项目 } })).customerId;
    const 建 = async (时刻: Date) => {
      const f = await raw.followUp.create({ data: { type: "PHONE", title: "电话", content: "聊了报价", customerId: 客户, ownerId: 人.甲, occurredAt: 时刻, createdAt: 时刻 } });
      await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 甲项目, node: "线索验证" } });
    };
    await 建(前(10 * 天));
    for (let i = 1; i <= 25; i++) await 建(new Date(现在.getTime() + i * 天));
    const 命中 = (await 读教练台(当("老板"), 现在))!.行们.find((x) => x.名 === "甲")!.项目们[0].命中.find((x) => x.键 === "noContact")!;
    expect(命中.理由).toContain("10 天没沟通");
    expect(命中.理由).not.toContain("还没沟通过");
  });
  it("关掉的规则不判；后两条打开后能判（待回复主题、超时限卡点）", async () => {
    await 存(配置键, { ...复制默认(), noContact: { 开: false, 天数: 7 }, nodeStuck: { 开: false, 天数: 14 }, topicNoReply: { 开: true, 天数: 3 }, blockerOver: { 开: true, 天数: 0 } });
    const 客户 = (await raw.project.findUniqueOrThrow({ where: { id: 甲项目 } })).customerId;
    await raw.entCoachTopic.create({ data: { projectId: 甲项目, node: "线索验证", title: "问预算", body: "b", authorId: 人.组长, createdAt: 前(4 * 天) } });
    await raw.entBlocker.create({ data: { code: "BLK-T-1", title: "客户换人", projectId: 甲项目, customerId: 客户, phase: "线索", type: "中度卡点", impact: "项目暂停", obstacle: "x", description: "客户换了对接人", dueDays: 3, dueAt: 前(2 * 天), creatorId: 人.甲, createdAt: 前(5 * 天) } });
    const 甲 = (await 读教练台(当("老板"), 现在))!.行们.find((x) => x.名 === "甲")!;
    expect(甲.项目们[0].命中.map((x) => x.键).sort()).toEqual(["blockerOver", "nextOverdue", "topicNoReply"]);
    expect(甲.卡点?.标题).toBe("客户换人");
    await raw.entBlocker.updateMany({ data: { status: "已解决" } });
    const 解决后 = (await 读教练台(当("老板"), 现在))!.行们.find((x) => x.名 === "甲")!;
    expect(解决后.卡点).toBeNull();
    expect(解决后.项目们[0].命中.map((x) => x.键)).not.toContain("blockerOver");
  });
  it("时刻跨点：同一份数据，时钟早 1 毫秒没中、到点才中", async () => {
    const 早 = new Date(现在.getTime() - 1);
    await raw.project.update({ where: { id: 乙项目 }, data: { createdAt: new Date(现在.getTime() - 7 * 天) } });
    const 乙 = async (t: Date) => (await 读教练台(当("老板"), t))!.行们.find((x) => x.名 === "乙")!.项目们[0].命中.map((x) => x.键);
    expect(await 乙(早)).toEqual([]);
    expect(await 乙(现在)).toContain("noContact");
  });
});

describe("设置：谁能改、校验、审计", () => {
  const 审计 = (id: string) => raw.auditLog.findMany({ where: { entity: "Setting", entityId: id } });
  it("系统管理员能改开关和规则；改后读到新值、写审计；没变化不留痕", async () => {
    const r = await 设教练台开关(当("老板"), true);
    expect(r.ok && r.概况.开).toBe(true);
    expect(await 审计(开关库键)).toHaveLength(1);
    await 设教练台开关(当("老板"), true);
    expect(await 审计(开关库键)).toHaveLength(1);
    const 新 = { ...复制默认(), noContact: { 开: true, 天数: 5 }, topicNoReply: { 开: true, 天数: 3 } };
    const s = await 设触发配置(当("老板"), 新);
    expect(s.ok).toBe(true);
    expect((await 读触发配置()).noContact.天数).toBe(5);
    expect((await 读触发配置()).topicNoReply.开).toBe(true);
    const 记 = await 审计(配置键);
    expect(记).toHaveLength(1);
    expect(记[0].summary).toContain("没沟通");
    await 设触发配置(当("老板"), 新);
    expect(await 审计(配置键)).toHaveLength(1);
  });
  it("非系统管理员（销售管理、教练、管理员、条线总管理、勾了不管设置的）一律拒，库不动", async () => {
    for (const r of ["组长", "教练", "管理员", "线总", "不管", "甲"] as 谁[]) {
      const a = await 设教练台开关(当(r), true);
      const b = await 设触发配置(当(r), { ...复制默认(), noContact: { 开: true, 天数: 2 } });
      expect(a.ok, r).toBe(false);
      expect(b.ok, r).toBe(false);
    }
    expect(await 教练台开着()).toBe(false);
    expect((await 读触发配置()).noContact.天数).toBe(7);
    expect(await raw.auditLog.count({ where: { entity: "Setting" } })).toBe(0);
  });
  it("不合法的整份拒（天数 0、缺条、开关不是布尔），不写库", async () => {
    expect((await 设触发配置(当("老板"), { ...复制默认(), noContact: { 开: true, 天数: 0 } })).ok).toBe(false);
    expect((await 设触发配置(当("老板"), { noContact: { 开: true, 天数: 7 } })).ok).toBe(false);
    expect((await 设教练台开关(当("老板"), "开" as unknown as boolean)).ok).toBe(false);
    expect(await raw.setting.count({ where: { key: { in: [配置键, 开关库键] } } })).toBe(0);
  });
  it("存的值坏了：只坏的那条回默认，不抛", async () => {
    await 存(配置键, { ...复制默认(), noContact: { 开: true, 天数: -3 }, nodeStuck: { 开: true, 天数: 20 } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = await 读触发配置();
    expect(c.noContact.天数).toBe(7);
    expect(c.nodeStuck.天数).toBe(20);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
