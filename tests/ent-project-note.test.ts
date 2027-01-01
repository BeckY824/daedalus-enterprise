/**
 * 项目进程（T-0727，E-1519）：没对接联系人的内部事记成项目进程——
 * 记项目进程前后，项目、客户两行一个字不动（下一步时间、到期、回收起算、最近跟进全靠它们），不多一条沟通；
 * 谁能记 = 谁能记沟通；谁能看 = 和沟通同一口径；本人 30 分钟内能改。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-project-note-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { dayjs } from "@/lib/utils";
import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 记项目进程, 改项目进程 } from "@/lib/project/process-note";
import { 记完那句 } from "@/lib/project-core/process-note-words";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 待跟客户ids, 记得了沟通的 } from "@/lib/enterprise/customer-due";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { 软删一条, 恢复 } from "@/lib/enterprise/soft-delete";
import { 项目挂件, 项目快照, 建回项目 } from "@/lib/enterprise-import/project-target";

const 负责人 = "pn_owner", 组员 = "pn_member", 外人 = "pn_other", 盯的人 = "pn_watcher", 被盯 = "pn_watched", 管理员 = "pn_admin";
const 我 = (id: string) => ({ id, role: "SALES" });
let 客户: string, 项目: string;
const 基 = Date.now();
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(基);
const 现在 = new Date(基);
const 分钟后 = (n: number) => new Date(现在.getTime() + n * 60_000);
const 作为 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` };
  return 以谁的身份(id, f);
};
const 进程 = (补: Partial<{ kind: string; content: string; occurredAt: string }> = {}) => ({ kind: "内部会议", content: "和技术过了交付周期", ...补 });
const 快照 = async () => JSON.stringify([await raw.project.findMany(), await raw.customer.findMany(), await raw.followUp.count(), await raw.projectNodeLog.findMany(), await raw.task.count(), await raw.followPlan.count()]);
const 详情 = async (id: string) => {
  const r = await 作为(id, () => 读项目详情({ ...登录.user, id } as never, 项目));
  if (r.种 !== "有") throw new Error(`读不到项目：${r.种}`);
  return r.props.p;
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "FollowUpProject", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [负责人, 组员, 外人, 盯的人, 被盯]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  // 回收站只有系统管理员（或回收站副手）能恢复
  await raw.user.create({ data: { id: 管理员, email: `${管理员}@x.com`, name: 管理员, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 负责人, bizRole: "sales" }, { userId: 组员, bizRole: "sales,project_ops" }, { userId: 外人, bizRole: "sales" }, { userId: 盯的人, bizRole: "sales,project_ops" }, { userId: 被盯, bizRole: "sales" }, { userId: 管理员, bizRole: "director" }] });
  for (const [key, value] of [[规则.按组织看客户.key, "true"], [只看某人键, JSON.stringify({ [盯的人]: 被盯 })]]) await raw.setting.create({ data: { key, value } });
});

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  for (const t of ["EntProjectNote", "FollowUpProject", "FollowUp", "Task", "FollowPlan", "ProjectNodeLog", "ProjectMember", "Project", "Contact", "AuditLog", "Customer"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  客户 = (await raw.customer.create({ data: { name: "QA-甲", phone: "13800004001", salesOwnerId: 负责人, creator: { create: { userId: 负责人 } }, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  // 下一步已经过期几天：记进程不能把它当成跟过了
  项目 = (await raw.project.create({ data: { name: "甲项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求", nextStepText: "回个价", nextStepAt: dayjs(现在).subtract(6, "day").toDate() } })).id;
  await raw.projectMember.createMany({ data: [{ projectId: 项目, userId: 组员, inviteStatus: "JOINED" }, { projectId: 项目, userId: 盯的人, inviteStatus: "JOINED" }] });
  忘掉企业版范围();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("记项目进程", () => {
  it("记项目进程前后到期时间一字不变：项目行、客户行、沟通、待办、计划都不动", async () => {
    const 前 = await 快照();
    expect(await 作为(负责人, () => 记项目进程Action(项目, 进程({ kind: "下一步" })))).toMatchObject({ ok: true });
    expect(await 快照()).toBe(前);
    expect(await raw.entProjectNote.findMany()).toMatchObject([{ projectId: 项目, kind: "下一步", ownerId: 负责人, node: "明确需求" }]);
    const 日志 = await raw.auditLog.findMany({ where: { entity: "EntProjectNote" } });
    expect(日志).toHaveLength(1);
    expect(日志[0].summary).not.toContain("交付周期");
  });

  it("对照：同一个项目记沟通会改最近跟进（快照量得出变化）", async () => {
    const 前 = await 快照();
    expect(await 作为(负责人, () => 记项目沟通(我(负责人), 项目, { type: "PHONE", content: "打了电话聊报价", occurredAt: dayjs().subtract(1, "hour").toISOString(), 下一步: "发报价", 下一步时间: dayjs().add(3, "day").format("YYYY-MM-DD"), 阶段: "商机" }))).toMatchObject({ ok: true });
    expect(await 快照()).not.toBe(前);
  });

  it("组员能记；项目外的人、设了只看某人的、公海里、已结束的都拒，一条不写", async () => {
    expect(await 作为(组员, () => 记项目进程(我(组员), 项目, 进程()))).toMatchObject({ ok: true });
    await raw.entProjectNote.deleteMany();
    for (const id of [外人, 盯的人]) expect(await 作为(id, () => 记项目进程(我(id), 项目, 进程()))).toMatchObject({ ok: false });
    await raw.project.update({ where: { id: 项目 }, data: { result: "丢单" } });
    expect(await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()))).toMatchObject({ ok: false });
    await raw.project.update({ where: { id: 项目 }, data: { result: null, pooledAt: 现在 } });
    expect(await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()))).toMatchObject({ ok: false });
    expect(await raw.entProjectNote.count()).toBe(0);
  });

  it("空内容、表外类型、将来的时间不收", async () => {
    await 作为(负责人, async () => {
      for (const x of [进程({ content: "  " }), 进程({ kind: "其他" }), 进程({ occurredAt: dayjs().add(2, "day").format("YYYY-MM-DD HH:mm") })]) expect(await 记项目进程(我(负责人), 项目, x)).toMatchObject({ ok: false });
    });
    expect(await raw.entProjectNote.count()).toBe(0);
  });

  it("本人 30 分钟内能改，过了、别人都不能", async () => {
    const r = await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程(), 现在));
    if (!r.ok) throw new Error(r.error);
    expect(await 作为(组员, () => 改项目进程(我(组员), r.id, "别人改", 分钟后(1)))).toMatchObject({ ok: false });
    expect(await 作为(负责人, () => 改项目进程(我(负责人), r.id, "改过的结论", 分钟后(29)))).toMatchObject({ ok: true });
    expect(await 作为(负责人, () => 改项目进程(我(负责人), r.id, "太晚了", 分钟后(31)))).toMatchObject({ ok: false });
    expect((await raw.entProjectNote.findUniqueOrThrow({ where: { id: r.id } })).content).toBe("改过的结论");
  });

  it("项目详情带出进程；别人记的、换负责人后算接手前（「隐藏接手前」一起收）", async () => {
    await 作为(组员, () => 记项目进程(我(组员), 项目, 进程({ kind: "调查", content: "查了对方采购方式" })));
    await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()));
    const p = await 详情(负责人);
    expect(p.进程们?.map((x) => [x.kind, x.who, x.接手前, !!x.可改到]).sort()).toEqual([["内部会议", 负责人, false, true], ["调查", 组员, true, false]].sort());
    expect(p.followUps).toHaveLength(0);
  });
});

describe("记进程不算跟过", () => {
  it("记进程前后：下一步、回收日（公海计时）、进公海、最近沟通一字不变", async () => {
    // 超时回收默认关着（回收日恒空，量不出变化）：开起来、给这个节点定天数
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: true, 节点天数: { 明确需求: 30 } } });
    try {
      const 计时 = async () => {
        const p = await 详情(负责人);
        return JSON.stringify([p.nextStepAt, p.nextStepShow, p.回收日, p.进公海, p.回收预演, p.followUps]);
      };
      // 起算时刻造在 10 天前：当场建的项目起点本来就是今天，就算时钟被重置回收日也不变，量不出来
      const 十天前 = dayjs(现在).subtract(10, "day").toDate();
      await raw.project.update({ where: { id: 项目 }, data: { createdAt: 十天前 } });
      await raw.customer.update({ where: { id: 客户 }, data: { lastFollowAt: 十天前 } });
      const 前 = await 计时();
      const 原回收日 = (await 详情(负责人)).回收日;
      expect(原回收日).toBeTruthy();
      expect(await 作为(负责人, () => 记项目进程Action(项目, 进程()))).toMatchObject({ ok: true });
      expect(await 计时()).toBe(前);
      // 对照：记一条沟通，回收日必须往后走
      expect(await 作为(负责人, () => 记项目沟通(我(负责人), 项目, { type: "PHONE", content: "打了电话聊报价", occurredAt: dayjs().subtract(1, "hour").toISOString(), 下一步: "发报价", 下一步时间: dayjs().add(3, "day").format("YYYY-MM-DD"), 阶段: "商机" }))).toMatchObject({ ok: true });
      expect((await 详情(负责人)).回收日).not.toBe(原回收日);
    } finally {
      await raw.setting.deleteMany({ where: { key: "orgRules" } });
      invalidateSettingsCache();
    }
  });

  it("和接力合起来：记进程不算跟完，这位客户仍在「我待跟的」里、仍接得到；记了沟通并排了以后的下一步才出名单", async () => {
    const 名单 = () => 作为(负责人, async () => JSON.stringify([await 待跟客户ids(负责人), await 记得了沟通的(我(负责人), [客户])]));
    const 前 = await 名单();
    expect(前).toBe(JSON.stringify([[客户], [客户]]));
    expect(await 作为(负责人, () => 记项目进程Action(项目, 进程({ kind: "下一步" })))).toMatchObject({ ok: true });
    expect(await 名单()).toBe(前);
    expect(await 作为(负责人, () => 记项目沟通(我(负责人), 项目, { type: "PHONE", content: "打了电话聊报价", occurredAt: dayjs().subtract(1, "hour").toISOString(), 下一步: "发报价", 下一步时间: dayjs().add(3, "day").format("YYYY-MM-DD"), 阶段: "商机" }))).toMatchObject({ ok: true });
    expect(await 作为(负责人, () => 待跟客户ids(负责人))).toEqual([]);
  });
});

describe("谁看得到、跟着项目走", () => {
  const 记两条 = async () => {
    await 作为(组员, () => 记项目进程(我(组员), 项目, 进程({ kind: "调查", content: "查了对方采购方式" })));
    await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()));
  };
  const 内容们 = async (who: string, id = 项目) => {
    const r = await 作为(who, () => 读项目详情({ ...登录.user, id: who } as never, id));
    return r.种 === "有" ? (r.props.p.进程们 ?? []).map((x) => x.content).sort() : null;
  };
  const 两条 = ["和技术过了交付周期", "查了对方采购方式"].sort();

  it("看不了沟通的人看不到进程：项目外的人、只是建过这个项目的人", async () => {
    await 记两条();
    expect(await 内容们(负责人)).toEqual(两条);
    expect(await 内容们(外人) ?? []).toEqual([]);
    await raw.project.update({ where: { id: 项目 }, data: { creatorId: 外人 } });
    忘掉企业版范围();
    expect(await 内容们(外人) ?? []).toEqual([]);
  });

  it("换负责人后新负责人都看得到，别人记的算接手前", async () => {
    await 记两条();
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 组员 } });
    忘掉企业版范围();
    const p = await 详情(组员);
    expect(p.进程们?.map((x) => [x.kind, x.接手前]).sort()).toEqual([["内部会议", true], ["调查", false]].sort());
    expect(p.我是负责人).toBe(true);
  });

  it("项目合并：进程挪到留下的项目；撤回合并回到原项目", async () => {
    await 记两条();
    await raw.project.update({ where: { id: 项目 }, data: { phase: "线索", node: "潜客培育" } });
    const 留 = (await raw.project.create({ data: { name: "乙项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育" } })).id;
    忘掉企业版范围();
    const me = { id: 负责人, name: 负责人, role: "SALES" };
    const r = await 作为(负责人, () => 执行项目合并(prisma, 留, 项目, me, { 已核未开票: true }));
    if (!r.ok) throw new Error(r.error);
    expect(await 内容们(负责人, 留)).toEqual(两条);
    expect(await raw.entProjectNote.count({ where: { projectId: 项目 } })).toBe(0);
    expect(await 作为(负责人, () => 撤回项目合并(prisma, r.mergeId, me))).toMatchObject({ ok: true });
    忘掉企业版范围();
    expect(await 内容们(负责人)).toEqual(两条);
  });

  it("项目进回收站再恢复：进程还在", async () => {
    await 记两条();
    await prisma.$transaction((tx) => 软删一条(tx, "Project", 项目));
    忘掉企业版范围();
    expect(await 内容们(负责人)).toBeNull();
    expect(await 作为(管理员, () => 恢复({ id: 管理员, role: "ADMIN", name: 管理员 } as never, "Project", 项目))).toMatchObject({ ok: true });
    忘掉企业版范围();
    expect(await 内容们(负责人)).toEqual(两条);
  });
});

describe("只记了进程的项目不算没动过（撤回导入）", () => {
  it("项目挂件数进程：拦下不删", async () => {
    const 判 = () => prisma.$transaction((tx) => 项目挂件(tx, 项目, "batch-x"));
    await raw.project.update({ where: { id: 项目 }, data: { nextStepAt: null, nextStepText: null } });
    await raw.projectMember.deleteMany();
    expect(await 判()).toBeNull();
    await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()));
    expect(await 判()).toBe("项目下记过项目进程");
  });

  it("导入快照带上进程：删了照快照建回，进程跟着回来", async () => {
    await 作为(负责人, () => 记项目进程(我(负责人), 项目, 进程()));
    const 原 = await raw.entProjectNote.findMany();
    const 存 = await raw.$transaction(async (tx) => JSON.stringify(await 项目快照(tx, 项目)));
    await raw.project.delete({ where: { id: 项目 } });
    expect(await raw.entProjectNote.count()).toBe(0);
    await raw.$transaction((tx) => 建回项目(tx, JSON.parse(存)));
    expect(await raw.entProjectNote.findMany()).toEqual(原);
  });
});

describe("记完那句", () => {
  it("写明下一步仍是哪天、过期几天", () => {
    const 日 = dayjs(现在).subtract(6, "day");
    expect(记完那句(日.format("YYYY-MM-DD HH:mm"), 现在)).toBe(`已记为项目进程 · 下一步仍是 ${日.format("M 月 D 日")}（过期 6 天）`);
    expect(记完那句(dayjs(现在).format("YYYY-MM-DD"), 现在)).toContain("就是今天");
    expect(记完那句(dayjs(现在).add(2, "day").format("YYYY-MM-DD"), 现在)).not.toContain("过期");
    expect(记完那句(null, 现在)).toContain("还没排");
  });
});
