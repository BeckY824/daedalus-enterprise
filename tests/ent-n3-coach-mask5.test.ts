/**
 * T-1496 项目页其余手写文字给教练打码：沟通正文、附件名、留痕理由、异常原因、线索验证、卡点标题和说明。
 * 项目进程同一判法，项目页和 X³ 批读两条路一起看。
 * 自己写的沟通、自己名下、下属、进了组的给全；别的客户挂过来的沟通按那位客户判。数据全是编的。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 开关键 } from "@/packs/coach/lib/coach-desk-rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 批读进程 } from "@/app/(app)/projects/[id]/load-process";
import { 改项目沟通 } from "@/app/(app)/projects/actions";
import { 改项目进程Action } from "@/app/(app)/projects/process-actions";
import { X读进程 } from "@/lib/agent/process-notes";
import { 沟通正文改动 } from "@/lib/project/inline-edit";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

const 字样: Record<string, { 原: string; 号: RegExp | null }> = {
  手机: { 原: "回电 13900000104 确认", 号: /13900000104/ },
  座机: { 原: "打张工座机 55550104 确认", 号: /55550104/ },
  微信: { 原: "加微信 sample_wx04 确认", 号: /sample_wx04/ },
  无号: { 原: "寄样品给对方确认", 号: null },
};
const 种类 = Object.keys(字样);
const 教练们 = ["纯教练", "名单教练", "兼教练主管"];
const 人们: Record<string, 人> = {}, 件: Record<string, { c: string; p: string }> = {};
/** 一个项目上七处手写格都写上同一句话 */
const 填满 = async (c: string, p: string, 原: string, 谁: string) => {
  await raw.project.update({ where: { id: p }, data: { exceptionReason: 原 } });
  await raw.projectNodeLog.create({ data: { projectId: p, userId: 谁, toPhase: "订单", toNode: "生产备货", reason: 原 } });
  await raw.entLeadVerify.create({ data: { projectId: p, verdict: "有效线索", invalidReason: 原 } });
  await raw.entLeadVerifyLog.create({ data: { projectId: p, step: "销售初判", verdict: "无效", reason: 原, note: 原, userId: 谁 } });
  await raw.entBlocker.create({ data: { code: `BLK-${p}`, title: 原, projectId: p, customerId: c, phase: "订单", type: "中度卡点", impact: "短期不影响", obstacle: "", description: 原, dueDays: 3, dueAt: 北京时刻(北京日期(3)), creatorId: 谁 } });
  await 记沟通(c, p, 原, 谁);
  await 记进程(p, 原, 谁);
};
const 记沟通 = async (c: string, p: string, 原: string, 谁: string): Promise<string> => {
  const f = await raw.followUp.create({ data: { customerId: c, ownerId: 谁, type: "PHONE", title: "电话", content: 原, projectNode: { create: { projectId: p, node: "生产备货" } } } });
  await raw.attachment.create({ data: { followUpId: f.id, name: `${原}.png`, mime: "image/png", size: 1, sha256: f.id, userId: 谁 } });
  return f.id;
};
const 记进程 = async (p: string, 原: string, 谁: string): Promise<string> =>
  (await raw.entProjectNote.create({ data: { projectId: p, node: "生产备货", kind: "内部会议", content: 原, ownerId: 谁, occurredAt: 北京时刻(北京日期(-1)) } })).id;
const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 功能: [] } }) as never);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  人们.纯教练 = await 造人("coach", "coach");
  人们.名单教练 = await 造人("coach_list", "coach");
  人们.兼教练主管 = await 造人("both_mgr", "sales_mgr,coach");
  人们.销售兼教练 = await 造人("both_sale", "sales,coach");
  人们.组员教练 = await 造人("coach_in", "sales,coach");
  人们.销售 = await 造人("sale", "sales");
  人们.下属 = await 造人("sub", "sales", 人们.兼教练主管.id);
  const 存 = async (key: string, v: unknown) => { await prisma.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); };
  await 存(能力键前缀 + 开关键, true);
  await 存(教练范围开关key, true);
  await 存(教练范围名单key, { [人们.名单教练.id]: [人们.销售.id] });
  invalidateSettingsCache();
  清能力缓存();
  for (const [主, 前] of [["销售", ""], ["下属", "下属"]] as const) {
    for (const 种 of 种类) {
      const 原 = 字样[种].原;
      const c = (await prisma.customer.create({ data: { name: `样本客户${前}${种}`, phone: "", salesOwnerId: 人们[主].id } })).id;
      const p = (await prisma.project.create({ data: { customerId: c, name: `样本项目${前}${种}`, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 人们[主].id, creatorId: 人们[主].id, remark: 原, nextStepText: 原, nextStepAt: 北京时刻(北京日期(5)) } })).id;
      件[前 + 种] = { c, p };
      await 填满(c, p, 原, 人们[主].id);
    }
  }
}, 120_000);
afterAll(() => { 还原授权(); vi.unstubAllEnvs(); });


const 范围 = async (开: boolean) => { await raw.setting.update({ where: { key: 教练范围开关key }, data: { value: JSON.stringify(开) } }); invalidateSettingsCache(); };
const 看 = async (谁: string, p: string) => {
  const r = await 以(人们[谁], () => 读项目详情(人们[谁] as never, p));
  if (r.种 !== "有") throw new Error(`${谁} 打不开：${r.种}`);
  return r.props;
};
type 屏 = Awaited<ReturnType<typeof 看>>;
const 七处 = ({ p, 卡点 }: 屏) => ({
  沟通正文: p.followUps.map((f) => f.content), 附件名: p.followUps.flatMap((f) => (f.附件 ?? []).map((a) => a.name.replace(/\.png$/, ""))),
  留痕理由: p.logs.map((l) => l.reason).filter(Boolean), 异常原因: [p.exceptionReason],
  线索验证: [p.线索验证?.无效原因, ...(p.线索验证?.痕 ?? []).flatMap((l) => [l.reason, l.note])].filter(Boolean),
  卡点标题: (卡点?.们 ?? []).map((k) => k.title), 卡点说明: (卡点?.们 ?? []).map((k) => k.description),
});
const 都是 = (屏: 屏, 字: string, 话: string) => {
  for (const [处, 们] of Object.entries(七处(屏))) {
    expect(们.length, `${话} ${处} 有东西可看`).toBeGreaterThan(0);
    // 附件名先过文件名那把尺（和公海附件名一样，座机多留头两位），只认打没打
    for (const s of 们) expect(处 === "附件名" ? s?.replace(/\w*\*{4}/, "****") : s, `${话} ${处}`).toBe(处 === "附件名" ? 字.replace(/\w*\*{4}/, "****") : 字);
  }
};

describe("项目页七处手写文字", () => {
  for (const 谁 of [...教练们, "销售兼教练"]) {
    it(`${谁}看别人的：都打码，没号的原样`, async () => {
      await 范围(谁 === "名单教练");
      for (const 种 of 种类) {
        const 屏 = await 看(谁, 件[种].p), 字 = 正文号打码(字样[种].原);
        都是(屏, 字, `${谁} ${种}`);
        if (字样[种].号) expect(JSON.stringify(七处(屏))).not.toMatch(字样[种].号);
        expect(屏.p.followUps[0].附件?.[0].name).toMatch(/\.png$/);
      }
    });
  }

  it("本人、直属上级（兼教练）给全", async () => {
    await 范围(false);
    for (const 种 of 种类) {
      都是(await 看("销售", 件[种].p), 字样[种].原, `本人 ${种}`);
      都是(await 看("兼教练主管", 件["下属" + 种].p), 字样[种].原, `上级 ${种}`);
    }
  });

  it("进了组的兼教练给全", async () => {
    await 范围(false);
    const { p } = 件.手机;
    const m = await raw.projectMember.create({ data: { projectId: p, userId: 人们.组员教练.id, inviteStatus: "JOINED" } });
    try {
      const 屏 = await 看("组员教练", p);
      expect(屏.p.followUps[0].content).toBe(字样.手机.原);
      expect(屏.p.exceptionReason).toBe(字样.手机.原);
    } finally { await raw.projectMember.delete({ where: { id: m.id } }); }
  });

  it("自己写的沟通连附件给全，同一页别人写的照打", async () => {
    await 范围(false);
    const { c, p } = 件.微信, { 原 } = 字样.微信;
    for (const 谁 of ["纯教练", "销售兼教练"]) {
      const id = await 记沟通(c, p, 原, 人们[谁].id);
      try {
        const 们 = (await 看(谁, p)).p.followUps, 我的 = 们.find((f) => f.id === id)!;
        expect(我的.content, 谁).toBe(原);
        expect(我的.附件?.[0].name, 谁).toBe(`${原}.png`);
        for (const f of 们.filter((x) => x.id !== id)) expect(f.content, 谁).toBe(正文号打码(原));
      } finally { await raw.followUp.delete({ where: { id } }); }
    }
  });

  it("别的客户挂过来的沟通按那位客户判", async () => {
    await 范围(false);
    const { 原 } = 字样.手机;
    // 别人的客户挂到下属的项目上：打；下属的客户挂到别人的项目上：给全
    const 甲 = await 记沟通(件.手机.c, 件.下属手机.p, 原, 人们.销售.id), 乙 = await 记沟通(件.下属手机.c, 件.手机.p, 原, 人们.销售.id);
    try {
      const 出 = async (p: string, id: string) => (await 看("兼教练主管", p)).p.followUps.find((f) => f.id === id)?.content;
      expect(await 出(件.下属手机.p, 甲)).toBe(正文号打码(原));
      expect(await 出(件.手机.p, 乙)).toBe(原);
    } finally { await raw.followUp.deleteMany({ where: { id: { in: [甲, 乙] } } }); }
  });

  it("公海客户：教练打得开就一个整号都不露", async () => {
    await 范围(false);
    const { c, p } = 件.座机;
    await raw.customerPool.create({ data: { customerId: c } });
    try {
      const r = await 以(人们.纯教练, () => 读项目详情(人们.纯教练 as never, p));
      expect(JSON.stringify(r.种 === "有" ? 七处(r.props) : r)).not.toMatch(字样.座机.号!);
    } finally { await raw.customerPool.delete({ where: { customerId: c } }); }
  });
});

describe("沟通就地改交回打码字", () => {
  it("原样交回库里还是原文；改了别的字、码还在的不收；库里没有星号", async () => {
    const { p } = 件.下属微信, { 原 } = 字样.微信, 码 = 正文号打码(原);
    const f = await raw.followUp.findFirstOrThrow({ where: { projectNode: { projectId: p } } });
    const 改 = async (content: string) => {
      const 行 = (await 看("下属", p)).p.followUps.find((x) => x.id === f.id)!, 交 = 沟通正文改动(行, content);
      const 改动 = "改动" in 交 ? 交.改动 : undefined;
      if (!改动) throw new Error("没有改动");
      return 以(人们.下属, () => 改项目沟通(p, f.id, 改动));
    };
    const 库 = async () => (await raw.followUp.findUniqueOrThrow({ where: { id: f.id } })).content;
    const r = await 改(码);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 库()).toBe(原);
    expect(await 改(`${码}一下`)).toMatchObject({ ok: false });
    expect(await 库()).toBe(原);
  });
});

async function 数句<T>(fn: () => Promise<T>): Promise<{ 句数: number; r: T }> {
  记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
  try { const r = await fn(); await 都等齐(记.们, 记.句); return { 句数: 记.句.length, r }; } finally { 记.开 = false; }
}

/** 项目页和批读两条路各看一遍，必须一样；出 进程编号 → 正文 */
const 看进程 = async (谁: string, p: string) => {
  const 页 = (await 看(谁, p)).p.进程们 ?? [];
  const 批 = (await 以(人们[谁], () => 批读进程(人们[谁] as never, [p]))).get(p) ?? [];
  expect(批.map((x) => [x.id, x.content]), `${谁} 批读和项目页一样`).toEqual(页.map((x) => [x.id, x.content]));
  return new Map(页.map((x) => [x.id, x.content]));
};
const 唯一 = async (谁: string, p: string) => {
  const 们 = [...(await 看进程(谁, p)).values()];
  expect(们, 谁).toHaveLength(1);
  return 们[0];
};

describe("项目进程正文（项目页、X³ 批读）", () => {
  for (const 谁 of [...教练们, "销售兼教练"]) {
    it(`进程：${谁}看别人的都打码，没号的原样`, async () => {
      await 范围(谁 === "名单教练");
      for (const 种 of 种类) expect(await 唯一(谁, 件[种].p), `${谁} ${种}`).toBe(正文号打码(字样[种].原));
    });
  }

  it("进程：本人、直属上级（兼教练）、进了组的（兼教练、普通销售）给全", async () => {
    await 范围(false);
    for (const 种 of 种类) {
      expect(await 唯一("销售", 件[种].p), `本人 ${种}`).toBe(字样[种].原);
      expect(await 唯一("兼教练主管", 件["下属" + 种].p), `上级 ${种}`).toBe(字样[种].原);
    }
    const { p } = 件.手机;
    for (const 谁 of ["组员教练", "下属"]) {
      const m = await raw.projectMember.create({ data: { projectId: p, userId: 人们[谁].id, inviteStatus: "JOINED" } });
      try { expect(await 唯一(谁, p), 谁).toBe(字样.手机.原); } finally { await raw.projectMember.delete({ where: { id: m.id } }); }
    }
  });

  it("进程：自己写的给全，同一页别人写的照打", async () => {
    await 范围(false);
    const { p } = 件.微信, { 原 } = 字样.微信;
    for (const 谁 of ["纯教练", "销售兼教练"]) {
      const id = await 记进程(p, 原, 人们[谁].id);
      try {
        const 们 = await 看进程(谁, p);
        expect(们.size).toBe(2);
        for (const [k, 字] of 们) expect(字, 谁).toBe(k === id ? 原 : 正文号打码(原));
      } finally { await raw.entProjectNote.delete({ where: { id } }); }
    }
  });

  it("进程：公海客户，教练两条路都不露整号", async () => {
    await 范围(false);
    const { c, p } = 件.座机;
    await raw.customerPool.create({ data: { customerId: c } });
    try {
      const r = await 以(人们.纯教练, () => 读项目详情(人们.纯教练 as never, p));
      const 批 = await 以(人们.纯教练, () => 批读进程(人们.纯教练 as never, [p]));
      expect(JSON.stringify([r.种 === "有" ? r.props.p.进程们 ?? [] : r, [...批.values()]])).not.toMatch(字样.座机.号!);
    } finally { await raw.customerPool.delete({ where: { customerId: c } }); }
  });

  it("进程：X³ 拿到的没有整号；多几个项目、多几条，查询次数不涨", async () => {
    await 范围(false);
    const 项 = 种类.flatMap((种) => [件[种], 件["下属" + 种]]).map((x, i) => ({ id: x.p, 名称: `项目${i}` }));
    const 多 = await Promise.all(["甲", "乙", "丙"].map((x) => 记进程(件.手机.p, `${字样.手机.原}${x}`, 人们.销售.id)));
    try {
      for (const 谁 of ["纯教练", "兼教练主管"]) {
        const r = await 以(人们[谁], () => X读进程(人们[谁].id, 种类.map((种, i) => ({ id: 件[种].p, 名称: `项目${i}` }))));
        expect(r!.条数).toBe(种类.length + 多.length);
        for (const 种 of 种类) if (字样[种].号) expect(JSON.stringify(r), `${谁} ${种}`).not.toMatch(字样[种].号);
        const 量 = (ids: string[]) => 以(人们[谁], () => 数句(() => 批读进程(人们[谁] as never, ids)));
        await 量(项.map((x) => x.id)); // 先热一遍
        const 一 = await 量([件.座机.p]), 全 = await 量(项.map((x) => x.id));
        expect(全.r.size).toBe(项.length);
        expect(全.句数 - 一.句数, `${谁} ${一.句数} → ${全.句数}`).toBeLessThanOrEqual(3);
      }
    } finally { await raw.entProjectNote.deleteMany({ where: { id: { in: 多 } } }); }
  });
});

describe("进程就地改交回打码字", () => {
  it("客户在公海、项目还在手上：原样交回库里还是原文，改了别的字、码还在的不收，重写的照存", async () => {
    await 范围(false);
    const { c, p } = 件.下属手机, { 原 } = 字样.手机;
    const id = await 记进程(p, 原, 人们.下属.id);
    const 库 = async () => (await raw.entProjectNote.findUniqueOrThrow({ where: { id } })).content;
    const 改 = (content: string) => 以(人们.下属, () => 改项目进程Action(id, content));
    await raw.customerPool.create({ data: { customerId: c } });
    try {
      const 行 = (await 看("下属", p)).p.进程们!.find((x) => x.id === id)!;
      expect(行.可改到, "页面上给「修改」").toBeTruthy();
      expect(行.content).not.toMatch(字样.手机.号!);
      expect(await 改(行.content)).toMatchObject({ ok: true });
      expect(await 库()).toBe(原);
      expect(await 改(`${行.content}一下`)).toMatchObject({ ok: false });
      expect(await 库()).toBe(原);
      expect(await 改("改成当面确认")).toMatchObject({ ok: true });
      expect(await 库()).toBe("改成当面确认");
    } finally {
      await raw.customerPool.delete({ where: { customerId: c } });
      await raw.entProjectNote.delete({ where: { id } });
    }
  });
});
