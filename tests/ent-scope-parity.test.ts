/**
 * 客户 / 项目两级可见对拍（T-0579）：同一批造数、每个账号都比三件事。
 *   1. 库里的范围条件（列表、计数、裸 SQL 数）= 逐个客户 / 项目用内存判断判的结果，另有一张手写的期望表，防两边一起错；
 *   2. 项目看得到、客户看不到时，项目页和只读卡带出的客户字段只有白名单那几格；
 *   3. 首页数 = 项目列表总数 = X³ 查询条数；客户页签数 = 客户列表条数 = X³ 查询条数。
 * 已有的不重复：项目「数据层 = 能看项目」各角色在 ent-list-detail-scope，首页卡 = 点进去的行在 ent-home-scope，
 * 客户裸 SQL = Prisma 在 scope-sql，受限客户详情的泄露哨兵在 ent-project-only-customer；这里补的是客户的内存判断、
 * 客户和项目负责人错开时的项目页字段、X³ 和列表同数，且全部用同一批数据。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 读组织 } from "@/lib/enterprise/org";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 看得到, 读的我, 现在的组员客户, 现在的创建人客户, 现在的条线建的客户, 现在的公海回避 } from "@/lib/team-scope";
import { 看得到的客户数, 看得到的非公海数 } from "@/lib/scope-sql";
import { 读客户只读卡 } from "@/lib/enterprise/customer-readonly-card";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 读项目列表 } from "@/lib/project/list";
import { 数首页卡, 首页卡的人 } from "@/lib/project/home-cards-db";
import { 本月起止 } from "@/lib/project/home-cards";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { beijingDay } from "@/lib/business-clock";

/** 固定时钟（毫秒），造数的时间都从它推；落在月中，前后几天都在同一个月 */
const 现在 = new Date(1_700_013_600_000);
const 前 = (天: number) => new Date(现在.getTime() - 天 * 86_400_000);

const 人们 = {
  总管: { biz: "director" },
  外总: { biz: "director", 线: "外贸" },
  上级: { biz: "sales_mgr", 线: "外贸" },
  副手: { biz: "sales_mgr" }, // 甲的虚线上级
  甲: { biz: "sales", 线: "外贸", 上: "上级", 虚: "副手" },
  乙: { biz: "sales", 线: "内贸" },
  市场: { biz: "marketing" },
  教练: { biz: "coach" },
  名单教练: { biz: "coach" }, // 名单里只有乙
  盯人: { biz: "sales" }, // 只看乙
  组员: { biz: "sales", 线: "内贸" },
  停用: { biz: "sales", 线: "外贸", 上: "上级" },
} as const satisfies Record<string, { biz: string; 线?: string; 上?: string; 虚?: string }>;
type 名 = keyof typeof 人们;
const 名们 = Object.keys(人们) as 名[];
const id = (n: 名) => `sp_${名们.indexOf(n)}`;

type 客 = { 属: 名; 建?: 名; 态?: "公海" | "回收站" };
const 客户们 = {
  甲客: { 属: "甲" },
  乙客: { 属: "乙" },
  停用客: { 属: "停用" },
  市场建客: { 属: "乙", 建: "市场" },
  公海客: { 属: "甲", 态: "公海" },
  回收客: { 属: "甲", 态: "回收站" },
  错开客: { 属: "乙" }, // 项目归甲
  留客: { 属: "乙" }, // 项目进了公海、客户没进
  进组客: { 属: "甲" }, // 组员加入了它的项目
} as const satisfies Record<string, 客>;
const 项目们 = {
  甲项: { 客: "甲客", 属: "甲" },
  乙项: { 客: "乙客", 属: "乙" },
  停用项: { 客: "停用客", 属: "停用" },
  市场建项: { 客: "市场建客", 属: "乙", 建: "市场" },
  错开项: { 客: "错开客", 属: "甲" },
  公海项: { 客: "留客", 属: "乙", 公海: true },
  进组项: { 客: "进组客", 属: "甲", 组员: "组员" },
} as const satisfies Record<string, { 客: keyof typeof 客户们; 属: 名; 建?: 名; 公海?: true; 组员?: 名 }>;

/** 客户上不许从项目页漏出去的格子：每位客户各填一个认得出的值 */
const 哨兵 = (c: string) => ({ remark: `哨兵备注${c}`, addrDetail: `哨兵地址${c}`, shortName: `哨兵简称${c}` });
const 哨兵电话 = (i: number) => `1370000${String(i).padStart(4, "0")}`;

const 当 = <T,>(n: 名, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id: id(n), name: n };
  return 以谁的身份(id(n), fn);
};
const 我 = (n: 名) => ({ ...mocks.user, id: id(n), name: n, role: "SALES" });
/** 逐个账号跑一遍，回「账号 → 结果」，断言时一眼看出是谁不对 */
async function 逐个<T>(fn: (n: 名) => Promise<T>): Promise<Record<string, T>> {
  const r: Record<string, T> = {};
  for (const n of 名们) r[n] = await 当(n, () => fn(n));
  return r;
}
const X3条数 = async (n: 名, 表: "客户" | "项目", 条件: unknown[]) => {
  const ctx = { userId: id(n), userName: n, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never;
  const r = (await TOOLS.find((t) => t.name === "query_records")!.run({ 表, 条件, 只计数: true }, ctx)) as { data: { 总数?: number; error?: string } };
  return r.data.总数 ?? r.data.error ?? "没有总数";
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  for (const n of 名们) {
    const x: { biz: string; 线?: string; 上?: 名; 虚?: 名 } = 人们[n];
    await raw.user.create({ data: { id: id(n), email: id(n), name: n, title: "", role: "SALES", password: "x", active: n !== "停用" } });
    await raw.entMember.create({ data: { userId: id(n), bizRole: x.biz, line: x.线 ?? null, managerId: x.上 ? id(x.上) : null, dottedManagerId: x.虚 ? id(x.虚) : null } });
  }
  for (const [i, [c, v]] of (Object.entries(客户们) as [string, 客][]).entries()) {
    await raw.customer.create({
      data: {
        id: c, name: c, phone: 哨兵电话(i), ...哨兵(c), salesOwnerId: id(v.属), createdAt: 前(5), deletedAt: v.态 === "回收站" ? 前(1) : null,
        creator: { create: { userId: id(v.建 ?? v.属), at: 前(5) } },
        ...(v.态 === "公海" ? { pool: { create: { at: 前(1) } } } : {}),
      },
    });
  }
  for (const [p, v] of Object.entries(项目们) as [string, { 客: string; 属: 名; 建?: 名; 公海?: true; 组员?: 名 }][]) {
    await raw.project.create({ data: { id: p, name: p, customerId: v.客, ownerId: id(v.属), creatorId: id(v.建 ?? v.属), createdAt: 前(4), pooledAt: v.公海 ? 前(1) : null } });
    if (v.组员) await raw.projectMember.create({ data: { projectId: p, userId: id(v.组员), inviteStatus: "JOINED" } });
  }
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("business", { ...DEFAULT_BUSINESS, projectMode: true });
  await setSetting(只看某人键, JSON.stringify({ [id("盯人")]: id("乙") }));
  await setSetting(教练范围开关key, true);
  await setSetting(教练范围名单key, { [id("名单教练")]: [id("乙")] });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

/**
 * c2 现值里动可见范围的开关（按组织看客户、教练范围、只看某人上面已经开了）。字段权限表 c2 没改过任何一格，开了不限任何人。
 * 公海按线（P-公海-21）：别线的公海客户 / 项目，列表里照有，项目页只给名字，X³ 不数。
 */
const C2开关 = [公海按线开关key, 规则.字段权限.key, 规则.线索分配.key];
/** 三条线的公海客户，各带一个公海项目（业务线跟客户）；空 = 没线、也没进过公海的留痕，说不清线、对谁都放行 */
const 线公海 = [["外", "外贸"], ["内", "内贸"], ["空", null]] as const;
const 公海客户id = ["公海客", ...线公海.map(([k]) => `公海客${k}`)];
/** 上面带线的公海项目里，各账号只拿得到名字的（手写）：不限线的人没有；组员在内贸 */
const 只给名期望 = (n: 名) => {
  const 线 = (人们[n] as { 线?: string }).线;
  return 线 === "外贸" ? ["公海项内"] : 线 === "内贸" ? ["公海项外"] : [];
};
async function 开C2() {
  for (const [i, [k, 线]] of 线公海.entries()) {
    await raw.customer.create({ data: { id: `公海客${k}`, name: `公海客${k}`, phone: 哨兵电话(100 + i), salesOwnerId: id("总管"), bizLine: 线, createdAt: 前(5), pool: { create: { at: 前(1) } } } });
    await raw.project.create({ data: { id: `公海项${k}`, name: `公海项${k}`, customerId: `公海客${k}`, bizLine: 线, ownerId: id("总管"), creatorId: id("总管"), createdAt: 前(4), pooledAt: 前(1) } });
  }
  for (const k of C2开关) await setSetting(k, true);
  invalidateSettingsCache();
  忘掉企业版范围();
}
async function 关C2() {
  for (const k of C2开关) await setSetting(k, false);
  await raw.project.deleteMany({ where: { id: { in: 线公海.map(([k]) => `公海项${k}`) } } });
  await raw.customer.deleteMany({ where: { id: { in: 线公海.map(([k]) => `公海客${k}`) } } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

/** 逐个客户判：负责人 / 公海认 看得到，另加范围里算好的三份名单（组员、创建人、本线建的），公海回避的除外 */
async function 判得到的客户(): Promise<string[]> {
  const [谁, 组员, 创建, 线建, 回避] = await Promise.all([读的我(raw), 现在的组员客户(raw), 现在的创建人客户(raw), 现在的条线建的客户(raw), 现在的公海回避(raw)]);
  const 另加 = new Set([...(组员 ?? []), ...(创建 ?? []), ...(线建 ?? [])]);
  const 全 = await raw.customer.findMany({ where: { deletedAt: null }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: true } });
  return 全.filter((c) => (看得到(c, 谁) || 另加.has(c.id)) && !(c.pool && 回避?.客户?.includes(c.id))).map((c) => c.id).sort();
}
const 列表客户 = async () => (await prisma.customer.findMany({ select: { id: true } })).map((c) => c.id).sort();
const 列表项目 = async () => (await prisma.project.findMany({ select: { id: true } })).map((p) => p.id).sort();

describe.each([["测试默认开关", false], ["c2 现值", true]] as const)("%s", (_名, c2) => {
  beforeAll(async () => { if (c2) await 开C2(); });
  afterAll(async () => { if (c2) await 关C2(); });

  describe("1. 列表（库里条件）= 逐个判（内存判断）", () => {
    it("客户：列表 = 逐个判 = 逐个按编号取；总数的裸 SQL 同数；回收站的谁都没有", async () => {
      const 列 = await 逐个(列表客户);
      expect(列).toEqual(await 逐个(判得到的客户));
      expect(列).toEqual(await 逐个(async () => {
        const 有: string[] = [];
        for (const c of [...Object.keys(客户们), ...(c2 ? 公海客户id.slice(1) : [])]) if (await prisma.customer.findFirst({ where: { id: c }, select: { id: true } })) 有.push(c);
        return 有.sort();
      }));
      expect(await 逐个(() => 看得到的客户数())).toEqual(Object.fromEntries(名们.map((n) => [n, 列[n].length])));
      expect(Object.values(列).flat()).not.toContain("回收客");
    });

    it("项目：列表 = 逐个 能看项目", async () => {
      const org = await 读组织();
      const 全 = await raw.project.findMany({ where: { deletedAt: null }, select: { ...权限项目选, id: true } });
      const 列 = await 逐个(列表项目);
      expect(列).toEqual(await 逐个(async (n) => 全.filter((p) => 能看项目(我(n), 带已加入(p), org)).map((p) => p.id).sort()));
    });

    it("手写期望（防两边一起错）：各账号看得到的不在公海的客户", async () => {
      const 全部 = Object.keys(客户们).filter((c) => c !== "公海客" && c !== "回收客").sort();
      const 乙的 = ["乙客", "市场建客", "错开客", "留客"].sort();
      const 列 = await 逐个(async () => (await 列表客户()).filter((c) => !公海客户id.includes(c)));
      expect({ 总管: 列.总管, 外总: 列.外总, 教练: 列.教练, 上级: 列.上级, 副手: 列.副手, 甲: 列.甲, 乙: 列.乙, 市场: 列.市场, 名单教练: 列.名单教练, 盯人: 列.盯人, 组员: 列.组员 }).toEqual({
        总管: 全部,
        外总: ["甲客", "进组客", "错开客"].sort(), // 错开客：本线的甲建了它的项目（P-看-18）；停用同事名下的现只给他停用前的上级看，条线总管理看不看没有明写的口径，这里照现状
        教练: [], // 收窄开着、名单没设人 = 空（E-1220）
        上级: ["停用客", "甲客", "进组客"].sort(), 副手: ["甲客", "进组客"].sort(), 甲: ["甲客", "进组客"].sort(),
        乙: 乙的, 市场: ["市场建客"], 名单教练: 乙的, 盯人: 乙的, 组员: ["进组客"],
      });
    });
  });

  describe("2. 项目看得到、客户看不到：项目页只给白名单那几格", () => {
    it("项目页的客户格只有编号、名字、学校；备注、地址、电话都不在；只读卡只有白名单键", async () => {
      const 碰到: string[] = [];
      for (const n of 名们.filter((x) => x !== "停用")) {
        await 当(n, async () => {
          const 看得见 = new Set(await 列表客户());
          for (const p of await 列表项目()) {
            if (!(p in 项目们)) continue; // 按线的公海项目：客户都在公海、人人看得到，2b 单查
            const c = 项目们[p as keyof typeof 项目们].客;
            if (看得见.has(c)) continue;
            碰到.push(`${n}:${p}`);
            const r = await 读项目详情(我(n), p);
            if (r.种 === "转向") continue; // 市场成员转给别人的：不进项目页
            if (r.种 !== "有") throw new Error(`${n} 列表里有 ${p}，项目页却是 ${r.种}`);
            expect(r.客户入口, `${n}:${p}`).not.toBe("详情");
            const { customer, 客户卡名 } = (r.props as unknown as { p: { customer: object | null; 客户卡名: object | null } }).p;
            expect(["id", "name", "school"], `${n}:${p}`).toEqual(expect.arrayContaining(Object.keys(customer ?? {})));
            expect(["name", "school"], `${n}:${p}`).toEqual(expect.arrayContaining(Object.keys(客户卡名 ?? {})));
            const 整页 = JSON.stringify(r.props);
            const 漏 = [哨兵(c).remark, 哨兵(c).addrDetail, 哨兵电话(Object.keys(客户们).indexOf(c))].filter((s) => 整页.includes(s));
            expect(漏, `${n}:${p} 项目页漏了`).toEqual([]);
            const 卡 = await 读客户只读卡(我(n), p);
            expect(!!卡, `${n}:${p} 只读卡`).toBe(r.客户入口 === "只读卡");
            if (!卡) continue;
            expect(Object.keys(卡.客户).sort()).toEqual(["addrDetail", "customerAttr", "customerType", "name", "school", "shortName", "website", "地区"].sort());
            expect(JSON.stringify(卡)).not.toContain(哨兵(c).remark);
          }
        });
      }
      // 不是空跑：项目负责人、实线上级都走到了
      expect(碰到).toEqual(expect.arrayContaining(["甲:错开项", "上级:错开项"]));
    });
  });

  describe.runIf(c2)("2b. 按线的公海项目：别线的项目页只给名字", () => {
    it("外贸、内贸、没线各一条：列表里都有，只给名的按手写表", async () => {
      const 结果 = await 逐个(async (n) => {
        if (n === "停用") return null;
        const 列 = await 列表项目();
        const 只名: string[] = [];
        for (const [k] of 线公海) {
          const p = `公海项${k}`;
          if (!列.includes(p)) continue;
          const r = await 读项目详情(我(n), p);
          if (r.种 === "只给名") {
            expect(Object.keys(r).sort(), `${n}:${p}`).toEqual(["customerId", "种", "沟通", "项目名", "客户名"].sort());
            只名.push(p);
          }
        }
        return { 列里: 线公海.map(([k]) => `公海项${k}`).filter((p) => 列.includes(p)).length, 只名 };
      });
      // 只看某人（盯人 只看乙）、收窄的教练也都看得到公海
      expect(结果).toEqual(Object.fromEntries(名们.map((n) => [n, n === "停用" ? null : { 列里: 3, 只名: 只给名期望(n) }])));
    });

    // 产品不一致（待定，T-0579）：别线公海项目的创建人，项目页走创建人只读、给全内容（projects/[id]/load.ts「公海 && !创建只读」那句跳过只给名），
    // X³ 仍按别线排掉不数（pool-line-view.ts 非别线公海项目条件 不认创建人）。改一致后本条会转红，去掉 .fails
    it.fails("创建人是内贸、项目是外贸公海：项目页和 X³ 口径一致（只给名）", async () => {
      await raw.project.update({ where: { id: "公海项外" }, data: { creatorId: id("乙") } });
      try {
        expect((await 当("乙", () => 读项目详情(我("乙"), "公海项外"))).种).toBe("只给名");
      } finally {
        await raw.project.update({ where: { id: "公海项外" }, data: { creatorId: id("总管") } });
      }
    });
  });

  describe("3. 首页数 = 列表总数 = X³ 查询条数", () => {
    it("本月新增项目：首页卡、点进去的列表、X³ 按同一圈负责人查", async () => {
      const 首日 = beijingDay(本月起止(现在).起);
      const 三处 = await 逐个(async (n) => {
        const 圈 = await 首页卡的人(我(n));
        const 名单 = 圈?.map((x) => 名们.find((y) => id(y) === x)!);
        return {
          首页: (await 数首页卡(我(n), 现在, ["month-new"]))["month-new"],
          列表: (await 读项目列表(我(n), { f: "month-new" })).总数,
          // 圈里一个人都没有（市场、停用）：没有可查的负责人，首页和列表是 0，X³ 不问
          X3: 名单?.length === 0 ? 0 : await X3条数(n, "项目", [{ 字段: "创建时间", 运算: "不早于", 值: 首日 }, ...(名单 ? [{ 字段: "负责人", 运算: "属于", 值: 名单 }] : [])]),
          平时看得到: (await 列表项目()).length,
        };
      });
      // 收窄中的教练（coach-scope-stats.ts、coach-scope.ts 文件头）：首页和它点开的名单按未收窄算，X³ 照名单收窄，两边范围本来就不同；
      // 他的 X³ 对「平时看得到的项目」比（造数都建在本月）
      const 收窄的: readonly 名[] = ["教练", "名单教练"];
      for (const n of 名们) expect({ n, ...三处[n] }).toEqual({ n, ...三处[n], 列表: 三处[n].首页, X3: 收窄的.includes(n) ? 三处[n].平时看得到 : 三处[n].首页 });
      expect(三处.名单教练.首页).toBe(三处.总管.首页);
      expect(三处.甲.首页).toBe(3);
    });

    it("客户（不含公海）：页签数、客户列表条数、X³ 只计数", async () => {
      const 三处 = await 逐个(async (n) => ({
        页签: await 看得到的非公海数(),
        列表: await prisma.customer.count({ where: await 客户筛选条件({}, id(n)) }),
        X3: await X3条数(n, "客户", []),
      }));
      expect(三处).toEqual(Object.fromEntries(名们.map((n) => [n, { 页签: 三处[n].页签, 列表: 三处[n].页签, X3: 三处[n].页签 }])));
      expect(三处.甲.页签).toBe(2);
    });
  });
});
