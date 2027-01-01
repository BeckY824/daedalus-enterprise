/**
 * AI 不超过提问人（底层规则第 28 条）：首页 X³ 的线索复核卡，看不到这个项目、这一步又不归他判的人，确认时只回「不在了，或者你看不到它」，
 * 不带节点名、不带等哪一步，和编号不存在时一字不差；看得到的、归他判的照旧。拷出来的一份库、带可见范围的单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  process.env.CRM_CROSS_REQ_CACHE = "0";
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r28-"));
  for (const 尾 of ["", "-wal"]) {
    const 源 = path.resolve(__dirname, `../prisma/test.db${尾}`);
    if (fs.existsSync(源)) fs.copyFileSync(源, path.join(dir, `A.db${尾}`));
  }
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

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 教练范围开关key, 教练范围名单key } from "@/lib/biz-core/coach-scope";
import { 只看某人键, 无主线索复核人键 } from "@/lib/project-core/org-core";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { saveFollowUp } from "@/actions/customer-detail-actions";
import { 终止项目进程 } from "@/app/(app)/projects/actions";
import { 线索初判Action, 市场复核Action, 销售终验Action, 销售认领Action, 总管理终判Action, 撤回验证Action, 线索代判Action } from "@/actions/project-verify-actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { TOOLS } from "@/lib/agent/tools";
import type { Proposal } from "@/lib/agent/proposals";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

const 看不到话 = "这个项目已经不在了，或者你看不到它";
const 人 = { 销: "r28_s", 别: "r28_o", 教: "r28_c", 只: "r28_w", 建: "r28_m" } as const;
type 谁 = keyof typeof 人;
const 角色: Record<谁, string> = { 销: "sales", 别: "sales", 教: "coach", 只: "sales", 建: "channel_ops" };
const 项 = "r28_p";
let 卡序 = 0;

const 以 = <T,>(k: 谁, 做: () => Promise<T>) => {
  登录.user = { ...登录.user, id: 人[k], name: "探" + k };
  return 以谁的身份(人[k], 做);
};
const 判 = (k: 谁, 步: string, 结论: string, targetId: string = 项) => 以(k, () => applyProposal({
  id: `r28-${++卡序}`, kind: "lead_verify", customerId: "r28_k", customerName: "乙客户", reason: "探", targetId, targetName: "乙项目",
  步, 判: 结论, 说明: "探", 无效原因: "", 下一步时间: "", 计划内容: "",
} as never));
const 摆 = async (p: { phase?: string; node?: string }, 待: string | null) => {
  await raw.project.update({ where: { id: 项 }, data: { phase: "线索", node: "潜客培育", result: null, ...p } });
  await raw.entLeadVerify.deleteMany({ where: { projectId: 项 } });
  if (待) await raw.entLeadVerify.create({ data: { projectId: 项, pending: 待, verdict: "初验无效" } });
};
const 库 = async () => JSON.stringify([await raw.project.findUnique({ where: { id: 项 } }), await raw.entLeadVerify.findUnique({ where: { projectId: 项 } }), await raw.entLeadVerifyLog.count({ where: { projectId: 项 } })]);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("DESKTOP_LOCAL", undefined);
  for (const [n, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: "探" + n, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: (Object.keys(人) as 谁[]).map((k) => ({ userId: 人[k], bizRole: 角色[k] })) });
  // 有市场管理在职，判无效才走市场复核（没有就直接交总管理终判）
  await raw.user.create({ data: { id: "r28_mm", email: "r28_mm@x.com", name: "探市管", password: "x", role: "SALES" } });
  await raw.entMember.create({ data: { userId: "r28_mm", bizRole: "marketing_mgr" } });
  await raw.customer.create({ data: { id: "r28_k", name: "乙客户", phone: "", salesOwnerId: 人.别, channelOwnerId: 人.别 } });
  await raw.project.create({ data: { id: 项, name: "乙项目", customerId: "r28_k", ownerId: 人.别, creatorId: 人.建, phase: "线索", node: "潜客培育" } });
  const 存 = (key: string, v: unknown) => raw.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(v) }, update: { value: JSON.stringify(v) } });
  await 存(教练范围开关key, true);
  await 存(教练范围名单key, { [人.教]: [人.销] });
  await 存(只看某人键, { [人.只]: 人.销 });
  await 存("business", { ...DEFAULT_BUSINESS, projectMode: true });
}, 60_000);
beforeEach(() => { 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("线索复核卡：看不到的人确认，不透露线索走到哪", () => {
  for (const k of ["教", "只"] as const) {
    it.each([
      ["潜客培育、没有待判", {}, null],
      ["潜客培育、等市场复核", {}, "市场复核"],
      ["订单阶段", { phase: "订单", node: "合同签订" }, null],
    ] as const)(`${k}：%s，和编号不存在同一句，库没变`, async (_名, p, 待) => {
      await 摆(p, 待);
      expect(await 以(k, () => prisma.project.count({ where: { id: 项 } }))).toBe(0);
      const 前 = await 库();
      const 没有 = await 判(k, "初判", "有效", "r28_没有");
      expect(await 判(k, "初判", "有效")).toEqual(没有);
      expect(没有).toEqual({ ok: false, error: 看不到话 });
      expect(await 库()).toBe(前);
    });
  }

  it("负责人看得到：照旧说清停在哪、去哪判", async () => {
    await 摆({}, null);
    expect(await 判("别", "初判", "有效")).toMatchObject({ ok: false, error: expect.stringContaining("潜客培育") });
  });

  it("不是负责人、但这一步归他复核的（建线索的市场成员）：照旧能判", async () => {
    await 摆({}, "市场复核");
    const 回 = await 判("建", "市场复核", "有效");
    expect(回, JSON.stringify(回)).toMatchObject({ ok: true });
    expect((await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: 项 } })).reviewResult).toBe("有效");
  });
});

/** 写入：别人的客户记沟通、别人的项目记沟通和推节点，X³ 确认的结果和同一身份在页面动作上直接做一样；被拒时库没变 */
describe("规则28：X³ 写别人的客户 / 项目，和页面一样", () => {
  const 四 = ["销", "教", "管", "只"] as const;
  type 身 = (typeof 四)[number] | "别";
  const 号of: Record<身, string> = { 销: 人.销, 教: 人.教, 管: "r28_g", 只: 人.只, 别: 人.别 };
  const 以身 = <T,>(k: 身, 做: () => Promise<T>) => {
    忘掉企业版范围();
    登录.user = { ...登录.user, id: 号of[k], name: "探" + k };
    return 以谁的身份(号of[k], 做);
  };
  const b = { ...DEFAULT_BUSINESS, projectMode: true };
  let 序 = 0;
  const 话 = () => `探写入第${++序}回：和客户电话沟通了交付排期与预算，对方同意下周再看方案`;
  const 后天 = () => 北京日期(3);
  let 原项: Awaited<ReturnType<typeof raw.project.findUniqueOrThrow>>;
  let 原客: Awaited<ReturnType<typeof raw.customer.findUniqueOrThrow>>;

  const 还原 = async () => {
    await raw.followUp.deleteMany({ where: { customerId: "r28_k" } });
    await raw.entLeadVerify.deleteMany({ where: { projectId: 项 } });
    await raw.project.update({ where: { id: 项 }, data: 原项 as never });
    await raw.customer.update({ where: { id: "r28_k" }, data: 原客 as never });
  };
  const 写库样 = async () => JSON.stringify([
    await raw.project.findUnique({ where: { id: 项 } }), await raw.customer.findUnique({ where: { id: "r28_k" } }),
    await raw.followUp.count({ where: { customerId: "r28_k" } }), await raw.entLeadVerify.count({ where: { projectId: 项 } }),
  ]);

  const 出卡 = async (k: 身, 名: string, args: Record<string, unknown>) => {
    const ctx = { userId: 号of[k], userName: "探" + k, b, recordOffset: 0, proposals: [] as Proposal[] };
    await 以身(k, () => TOOLS.find((t) => t.name === 名)!.run(args, ctx as never));
    return ctx.proposals[0];
  };

  const 沟通参 = () => ({ id: "r28_k", type: "PHONE", content: 话(), reason: "探" });
  const 项沟通参 = () => ({ projectId: 项, type: "PHONE", content: 话(), 下一步: "发方案", 下一步时间: 后天(), reason: "探" });
  const 节点参 = () => ({ projectId: 项, 目标: "终止", 原因: "预算砍了", reason: "探" });
  type 卡样 = Proposal & Record<string, unknown>;

  const 三写 = {
    客户记沟通: {
      工具: "propose_followup", 参: 沟通参,
      页面: () => saveFollowUp({ customerId: "r28_k", projectId: 项, type: "PHONE", title: null, content: 话(), status: "已完成", occurredAt: 北京时刻(北京日期()).toISOString(), contactId: "r28_ct" } as never),
    },
    项目记沟通: {
      工具: "propose_project_followup", 参: 项沟通参,
      页面: () => 记项目沟通Action(项, { type: "PHONE", content: 话(), occurredAt: 北京时刻(北京日期()).toISOString(), 下一步时间: 后天(), 阶段: "线索", 下一步: "发方案", 额外: { contactId: "r28_ct" } } as never),
    },
    推节点: {
      工具: "propose_project_node", 参: 节点参,
      页面: () => 终止项目进程(项, { categoryId: null, 备注: "预算砍了" }),
    },
  };

  beforeAll(async () => {
    await raw.user.create({ data: { id: 号of.管, email: "r28_g@x.com", name: "探管", password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 号of.管, bizRole: "marketing_mgr" } });
    await raw.contact.create({ data: { id: "r28_ct", name: "丙联系人", customerId: "r28_k", isPrimary: true } });
    await 摆({}, null);
    原项 = await raw.project.findUniqueOrThrow({ where: { id: 项 } });
    原客 = await raw.customer.findUniqueOrThrow({ where: { id: "r28_k" } });
  }, 60_000);

  for (const [名, w] of Object.entries(三写)) {
    it(`${名}：负责人本人页面和 X³ 都写得进（对照：这套造数是能写的）`, async () => {
      await 还原();
      const 页 = await 以身<unknown>("别", async () => w.页面());
      expect(页, JSON.stringify(页)).toMatchObject({ ok: true });
      await 还原();
      const 卡 = await 出卡("别", w.工具, w.参()) as 卡样;
      expect(卡).toBeTruthy();
      const 前 = await 写库样();
      const 结 = await 以身("别", () => applyProposal({ ...卡, projectId: 项, contactId: "r28_ct" } as never));
      expect(结, JSON.stringify(结)).toMatchObject({ ok: true });
      expect(await 写库样()).not.toBe(前);
    }, 60_000);

    for (const k of 四) {
      it(`${名}：${k} 在别人身上，X³ 和页面一样`, async () => {
        await 还原();
        const 前页 = await 写库样();
        const 页 = await 以身<unknown>(k, async () => w.页面()) as { ok: boolean };
        if (!页.ok) expect(await 写库样()).toBe(前页);
        await 还原();
        // 这个身份出不了卡的，拿负责人出的那张直接交（等于伪造 / 转来的卡）
        const 自出 = await 出卡(k, w.工具, w.参()) as 卡样 | undefined;
        const 卡 = 自出 ?? await 出卡("别", w.工具, w.参()) as 卡样;
        const 前 = await 写库样();
        const 结 = await 以身(k, () => applyProposal({ ...卡, projectId: 项, contactId: "r28_ct" } as never));
        console.log(`R28写 ${名} ${k} 页面=${JSON.stringify(页).slice(0, 120)} 出卡=${!!自出} 确认=${JSON.stringify(结).slice(0, 160)}`);
        expect(结.ok, `页面 ${JSON.stringify(页)} / X³ ${JSON.stringify(结)}`).toBe(页.ok);
        if (页.ok) expect(!!自出, "页面做得了，X³ 也出得了卡").toBe(true);
        else expect(await 写库样()).toBe(前);
      }, 60_000);
    }
  }
});

/** 页面动作直接交别人的项目编号：同一句，阶段和等哪一步都不说 */
describe("规则28：线索验证几步的页面动作不透露线索走到哪", () => {
  const 动作: [string, (id: string) => Promise<unknown>][] = [
    ["初判", (id) => 线索初判Action(id, "无效", { invalidReason: "探" })],
    ["市场复核", (id) => 市场复核Action(id, true)],
    ["销售终验", (id) => 销售终验Action(id, true)],
    ["销售认领", (id) => 销售认领Action(id, true)],
    ["总管理终判", (id) => 总管理终判Action(id, true)],
  ];
  for (const [名, 做] of 动作) {
    for (const k of ["教", "只"] as const) {
      it(`${名}：${k} 看不到这个项目，各种状态都和编号不存在同一句，库没变`, async () => {
        for (const [p, 待] of [[{}, null], [{}, "市场复核"], [{ phase: "订单", node: "签约" }, null]] as const) {
          await 摆(p, 待);
          const 前 = await 库();
          const 结 = await 以(k, () => 做(项));
          expect(结).toEqual({ ok: false, error: 看不到话 });
          expect(结).toEqual(await 以(k, () => 做("r28_none")));
          expect(await 库()).toBe(前);
        }
      }, 60_000);
    }
  }
});

/** 打开「按组织看客户」（前负责人、无主线索复核人这时才看不到项目）：撤回、代判这两个页面动作同样先判资格和可见 */
describe("规则28：按组织看客户时，撤回验证和代判不透露线索走到哪", () => {
  const 外 = { 负责: ["sales", null], 前负责: ["sales", null], 纯教: ["coach", null], 旁市管: ["marketing_mgr", null], 直市管: ["marketing_mgr", null], 市场建: ["channel_ops", "z_直市管"], 兜底: ["sales", null], 总管: ["director", null] } as const;
  const 开关 = "enterprise.rule.org_scope";
  const 动 = <T,>(k: keyof typeof 外, 做: () => Promise<T>) => { 登录.user = { ...登录.user, id: "z_" + k, name: k }; return 以谁的身份("z_" + k, 做); };
  const 置 = async (待: string | null, o: { phase?: string; node?: string; creatorId?: string } = {}) => {
    await 摆({ ownerId: "z_负责", creatorId: "z_市场建", ...o } as never, 待);
    if (待) await raw.entLeadVerify.update({ where: { projectId: 项 }, data: { verifiedById: "z_前负责" } });
  };
  const 看得到数 = (k: keyof typeof 外) => 动(k, () => prisma.project.count({ where: { id: 项 } }));
  const 撤回 = (id: string) => 撤回验证Action(id);
  const 代判 = (id: string) => 线索代判Action(id, "市场复核", { 有效: true });

  beforeAll(async () => {
    for (const [i, [k, [r, m]]] of Object.entries(外).entries()) {
      await raw.user.create({ data: { id: "z_" + k, email: `z${i}@x.com`, name: k, password: "x", role: "SALES" } });
      await raw.entMember.create({ data: { userId: "z_" + k, bizRole: r, managerId: m } });
    }
    await raw.customer.update({ where: { id: "r28_k" }, data: { salesOwnerId: "z_负责", channelOwnerId: "z_负责" } });
    await raw.setting.upsert({ where: { key: 开关 }, create: { key: 开关, value: "true" }, update: { value: "true" } });
    await raw.setting.upsert({ where: { key: 无主线索复核人键 }, create: { key: 无主线索复核人键, value: JSON.stringify("z_兜底") }, update: { value: JSON.stringify("z_兜底") } });
  }, 60_000);

  for (const k of ["前负责", "纯教", "旁市管"] as const) {
    it(`撤回和代判：${k} 看不到项目，没在等 / 等市场复核 / 订单阶段都和编号不存在同一句，库没变`, async () => {
      for (const [待, o] of [[null, {}], ["市场复核", {}], [null, { phase: "订单", node: "签约" }]] as const) {
        await 置(待, o);
        expect(await 看得到数(k)).toBe(0);
        const 前 = await 库();
        for (const 做 of [撤回, 代判]) {
          // 「前负责」在等复核时是提交验证的人，撤回归他（下面单独一条），这里不算
          if (做 === 撤回 && k === "前负责" && 待) continue;
          const 结 = await 动(k, () => 做(项));
          expect(结).toEqual({ ok: false, error: 看不到话 });
          expect(结).toEqual(await 动(k, () => 做("r28_none")));
        }
        expect(await 库()).toBe(前);
      }
    }, 60_000);
  }

  it("前负责人点五步页面动作：同一句，库没变", async () => {
    await 置("市场复核");
    const 前 = await 库();
    for (const 做 of [() => 线索初判Action(项, "无效", { invalidReason: "探" }), () => 市场复核Action(项, true), () => 销售终验Action(项, true), () => 销售认领Action(项, true), () => 总管理终判Action(项, true)]) {
      expect(await 动("前负责", 做)).toEqual({ ok: false, error: 看不到话 });
    }
    expect(await 库()).toBe(前);
  }, 60_000);

  it("提交验证的人转手后看不到项目，照旧能撤回", async () => {
    await 置("市场复核");
    expect(await 看得到数("前负责")).toBe(0);
    const 结 = await 动("前负责", () => 撤回(项));
    expect(结, JSON.stringify(结)).toMatchObject({ ok: true });
  }, 60_000);

  it("无主线索复核人看不到项目，市场复核照旧能判", async () => {
    await 置("市场复核", { creatorId: "z_总管" });
    expect(await 看得到数("兜底")).toBe(0);
    const 结 = await 动("兜底", () => 市场复核Action(项, true));
    expect(结, JSON.stringify(结)).toMatchObject({ ok: true });
  }, 60_000);
});
