/**
 * 统一权限表第一步（3.2）的等价证明：lib/enterprise/policy-table.ts 的查表结果，和 edit-perm / field-perm 现有判定逐格相同。
 * 身份 = perm-matrix 的 7 个（未登录没有格，其余 6 个）+ 兼角色组合（E-821、P-判定-01、P-教练-25 至 27）。
 * 不连库：组织用 建组织 在内存里搭，字段权限of 的读库部分（规则、组织、配置）用 vi.mock 换成内存值。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mem = vi.hoisted(() => ({ 规则开: false, 组织: null as unknown, 配置: undefined as unknown, 当前: null as string | null }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/rules", () => ({ 规则开着: async () => mem.规则开 }));
vi.mock("@/lib/enterprise/org", () => ({ 读组织: async () => mem.组织 }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => mem.配置 }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => (mem.当前 ? { id: mem.当前 } : null) }));

import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 能分配线索, 能拨参与暂停, 能看公海小标, 能管公海, 能领公海, 能新建和领取, 能删一些, 能真删, 能转出自己的, 是经理, 能进设置, 能改后台设置, 是管理层, 有管理范围 } from "@/lib/enterprise/permissions";
import { 建组织, type 组织 } from "@/lib/enterprise/org-core";
import { 业务角色, type 业务角色 as 角色 } from "@/lib/sync/dept-policy";
import { 设置项们, 设置项, 能改设置, 谁能改, type 改权限配置, type 能改的人 } from "@/lib/enterprise/edit-perm-table";
import { 字段名们, 字段, 推荐字段配置, 客户列字段, 项目列字段, 字段级别of, 教练字段级别, 规整字段配置, type 字段配置 } from "@/lib/enterprise/field-perm-table";
import { 字段权限of } from "@/lib/enterprise/field-perm";
import {
  策略表数据, 动作能力名们, 查谁能改, 查能改设置, 查字段级别, 查字段级别规则关, 查角色格, 查动作能力,
} from "@/lib/enterprise/policy-table";

/** 7 身份（perm-matrix：销售、市场、经理、老板、只读管理员、渠道运营；未登录无格）+ 兼角色组合 */
const 人们: { 名: string; 角色们: string; line?: string; sys?: boolean; 不管设置?: boolean }[] = [
  { 名: "销售", 角色们: "sales" },
  { 名: "市场", 角色们: "marketing_mgr" },
  { 名: "经理", 角色们: "sales_mgr" },
  { 名: "老板", 角色们: "director" },
  { 名: "只读管理员", 角色们: "admin" },
  { 名: "渠道运营", 角色们: "channel_ops" },
  { 名: "项目组员", 角色们: "project_ops" },
  { 名: "纯教练", 角色们: "coach" },
  { 名: "教练+只读管理员", 角色们: "coach,admin" },
  { 名: "教练+销售", 角色们: "coach,sales" },
  { 名: "教练+渠道运营", 角色们: "coach,channel_ops" },
  { 名: "教练+市场", 角色们: "coach,marketing_mgr" },
  { 名: "教练+总管理", 角色们: "coach,director" },
  { 名: "销售+经理", 角色们: "sales,sales_mgr" },
  { 名: "销售+只读管理员", 角色们: "sales,admin" },
  { 名: "销售+渠道运营", 角色们: "sales,channel_ops" },
  { 名: "经理+市场", 角色们: "sales_mgr,marketing_mgr" },
  { 名: "只读管理员+总管理", 角色们: "admin,director" },
  { 名: "只读管理员+市场", 角色们: "admin,marketing_mgr" },
  { 名: "只读管理员+经理", 角色们: "admin,sales_mgr" },
  { 名: "教练+经理", 角色们: "coach,sales_mgr" },
  { 名: "条线总管理", 角色们: "director", line: "内贸" },
  { 名: "条线总管理+系统管理员标记", 角色们: "director", line: "内贸", sys: true },
  { 名: "条线总管理+经理", 角色们: "director,sales_mgr", line: "内贸" },
  { 名: "总管理（不管设置）", 角色们: "director", 不管设置: true },
  { 名: "没设业务角色", 角色们: "" },
];

/**
 * 补的身份（只进公海类 / 删除类 / 转让管理类的对拍）：
 * - 账号角色 ADMIN / MANAGER 但没设业务角色：企业版「没设业务角色就没权限」，不按账号角色推，两个转让类判定都应为 false；
 * - 已停用账号：建组织 不把停用的人放进成员，角色们空，由组织这一层拦住（判定本身不看 active），所以也应为 false。
 */
const 补身份们: { 名: string; 账号角色: string; 角色们: string; active: boolean }[] = [
  { 名: "账号管理员没设业务角色", 账号角色: "ADMIN", 角色们: "", active: true },
  { 名: "账号经理角色没设业务角色", 账号角色: "MANAGER", 角色们: "", active: true },
  { 名: "已停用的销售管理", 账号角色: "SALES", 角色们: "sales_mgr", active: false },
  { 名: "已停用的总管理", 账号角色: "ADMIN", 角色们: "director", active: false },
  { 名: "已停用的销售", 账号角色: "SALES", 角色们: "sales", active: false },
  { 名: "已停用的只读管理员", 账号角色: "ADMIN", 角色们: "admin", active: false },
  { 名: "已停用的市场管理", 账号角色: "SALES", 角色们: "marketing_mgr", active: false },
];

const 下属们 = { 直属: "u_sub_d", 虚线: "u_sub_v", 路人: "u_other" };

function 搭组织(): 组织 {
  const users = [...人们.map((_, i) => ({ id: `u${i}`, role: "SALES", active: true })), ...补身份们.map((p, j) => ({ id: `v${j}`, role: p.账号角色, active: p.active })), ...Object.values(下属们).map((id) => ({ id, role: "SALES", active: true }))];
  const members: Parameters<typeof 建组织>[1][number][] = [
    ...人们.map((p, i) => ({ userId: `u${i}`, deptId: null, bizRole: p.角色们, line: p.line ?? null, managerId: null, dottedManagerId: null, noSettings: p.不管设置 })),
    ...补身份们.map((p, j) => ({ userId: `v${j}`, deptId: null, bizRole: p.角色们, line: null, managerId: null, dottedManagerId: null, noSettings: false })),
  ];
  // 下属：直属上级 / 虚线上级都指向 u0（销售），再让 u1（市场）当另一组的上级，覆盖「我是他的上级」两种来源
  members.push(
    { userId: 下属们.直属, deptId: null, bizRole: "sales", line: null, managerId: "u0", dottedManagerId: "u1", noSettings: false },
    { userId: 下属们.虚线, deptId: null, bizRole: "sales", line: null, managerId: "u1", dottedManagerId: "u0", noSettings: false },
    { userId: 下属们.路人, deptId: null, bizRole: "sales", line: null, managerId: null, dottedManagerId: null, noSettings: false },
  );
  const org = 建组织(users, members, []);
  const 标记 = new Set(人们.flatMap((p, i) => (p.sys ? [`u${i}`] : [])));
  return { ...org, 系统管理员标记: 标记 };
}

const 全勾 = (): 改权限配置 => Object.fromEntries(设置项们.map((k) => [k, [...设置项[k].可选]])) as 改权限配置;
const 全不勾 = (): 改权限配置 => Object.fromEntries(设置项们.map((k) => [k, [] as 能改的人[]])) as 改权限配置;
const 配置们: [string, 改权限配置][] = [
  ["没存（默认）", {}],
  ["全勾", 全勾()],
  ["全不勾", 全不勾()],
  ["只勾直属", { 线索配额: ["直属上级"] }],
  ["只勾虚线", { 线索配额: ["虚线上级"] }],
  ["只勾销管", { 线索配额: ["销售管理"] }],
  ["只勾市管", { 线索配额: ["市场管理"], 节点时限: ["市场管理"] }],
  ["塞了不可选的项", { 节点时限: ["销售管理", "总管理员"], 字典: ["销售管理"] }],
];

const 字段配置们: [string, 字段配置][] = [
  ["空", {}],
  ["推荐表", 推荐字段配置],
  ["电话全藏", { 电话: Object.fromEntries(业务角色.map((r) => [r, "藏"])) as never }],
  ["全看", Object.fromEntries(字段名们.map((f) => [f, Object.fromEntries(业务角色.map((r) => [r, "看"]))])) as 字段配置],
  ["销售看、教练被配成改（教练格不吃配置）", { 电话: { sales: "看", coach: "看" } as never, 商机金额: { sales: "看", channel_ops: "藏" } as never }],
];

let 组: 组织;
beforeEach(() => {
  组 = 搭组织();
  mem.组织 = 组;
});

describe("项数一一对应", () => {
  it("设置项：表里的项 = 旧表的项，名、可选、默认逐项相同", () => {
    expect(策略表数据.设置项.map((r) => r.键)).toEqual(设置项们);
    for (const r of 策略表数据.设置项) {
      expect(r.名).toBe(设置项[r.键].名);
      expect(r.可选).toEqual(设置项[r.键].可选);
      expect(r.默认).toEqual(设置项[r.键].默认);
    }
  });
  it("字段：表里的行 = 旧表的字段，名、用在、能藏、推荐格、教练格、归属的列都相同，列不多不少", () => {
    expect(策略表数据.字段.map((r) => r.键)).toEqual(字段名们);
    for (const r of 策略表数据.字段) {
      expect(r.名).toBe(字段[r.键].名);
      expect(r.用在).toBe(字段[r.键].用在);
      expect(r.能藏).toBe(字段[r.键].能藏);
      expect(r.推荐).toEqual(推荐字段配置[r.键] ?? {});
      expect(r.教练格).toBe(教练字段级别(r.键));
    }
    expect(策略表数据.字段.flatMap((r) => r.客户列.map((c) => [c, r.键])).sort()).toEqual(Object.entries(客户列字段).sort());
    expect(策略表数据.字段.flatMap((r) => r.项目列.map((c) => [c, r.键])).sort()).toEqual(Object.entries(项目列字段).sort());
  });
  it("动作能力：只有公海类六项、删除类两项、转让管理类两项、设置 / 管理层类两项有值，别的动作还没搬", () => {
    expect(动作能力名们).toEqual(["增", "删", "改", "查", "分配", "转让", "导出", "导入", "退回", "公海领取", "拨参与暂停", "看公海小标", "管公海", "新建和领取", "删一些", "真删", "转出自己的", "销售管理或总管理", "进设置", "管理层"]);
    expect(Object.keys(策略表数据.动作能力).sort()).toEqual(["分配", "公海领取", "拨参与暂停", "新建和领取", "看公海小标", "管公海", "删一些", "真删", "转出自己的", "销售管理或总管理", "进设置", "管理层"].sort());
    for (const 动作 of ["增", "删", "改", "查", "转让", "导出", "导入", "退回"] as const) for (const r of 业务角色) expect(查动作能力(动作, r)).toBeUndefined();
  });
});

describe("设置项修改权：新表 = edit-perm 现有判定", () => {
  for (const [配置名, 配置] of 配置们) {
    it(`谁能改 逐项相同（${配置名}）`, () => {
      for (const 项 of 设置项们) expect(查谁能改(配置, 项)).toEqual(谁能改(配置, 项));
    });
    it(`能改设置 逐人 × 逐项 × 逐目标相同（${配置名}）`, () => {
      let 格数 = 0;
      for (const [i, p] of 人们.entries()) {
        for (const 项 of 设置项们) {
          for (const 目标 of [undefined, ...Object.values(下属们)]) {
            const 我 = { id: `u${i}`, role: "SALES" };
            expect(查能改设置(组, 我, 项, 配置, 目标), `${p.名} / ${项} / ${目标}`).toBe(能改设置(组, 我, 项, 配置, 目标));
            格数++;
          }
        }
      }
      expect(格数).toBe(人们.length * 设置项们.length * 4);
    });
  }
});

describe("字段权限：新表 = field-perm 现有判定", () => {
  it("单角色格：查角色格 = 字段级别of（教练除外，教练 = 教练字段级别）", () => {
    for (const [, 配置] of 字段配置们) {
      for (const 名 of 字段名们) for (const r of 业务角色) {
        expect(查角色格(配置, 名, r as 角色)).toBe(r === "coach" ? 教练字段级别(名) : 字段级别of(配置, 名, r as 角色));
      }
    }
  });
  for (const 开 of [true, false]) {
    for (const [配置名, 配置] of 字段配置们) {
      it(`字段权限of 逐人 × 逐字段相同（规则${开 ? "开" : "关"}，配置：${配置名}）`, async () => {
        mem.规则开 = 开;
        mem.配置 = 配置;
        // 旧判定读库后先规整（不能藏的字段写「藏」按「看」），新表吃的是规整后的配置
        const 规整 = 规整字段配置(配置);
        for (const [i, p] of 人们.entries()) {
          mem.当前 = `u${i}`;
          const 旧 = await 字段权限of(`u${i}`);
          const 角色们 = 组.成员.get(`u${i}`)!.角色们;
          for (const 名 of 字段名们) {
            const 新 = 开 ? 查字段级别(规整, 名, 角色们) : 查字段级别规则关(名, 角色们);
            expect(新, `${p.名} / ${名}`).toBe(旧(名));
          }
        }
      });
    }
  }
  it("兼角色并集特例：教练+销售（配了电话「看」）电话取最宽；教练+只读管理员 = 纯教练格；纯教练电话藏、别的看", () => {
    const 配 = { 电话: { sales: "看" } } as 字段配置;
    expect(查字段级别(配, "电话", ["coach", "sales"])).toBe("看");
    expect(查字段级别(配, "客户备注", ["coach", "sales"])).toBe("改");
    expect(查字段级别({}, "电话", ["coach", "admin"])).toBe("藏");
    expect(查字段级别({}, "客户备注", ["coach"])).toBe("看");
    expect(查字段级别({ 电话: { sales: "藏" } } as 字段配置, "电话", ["coach", "sales"])).toBe("藏");
  });
  it("总格数", () => {
    // 人 × 字段 × 规则开关 × 配置：只记一个数，防止以后默默少测
    expect(人们.length * 字段名们.length * 2 * 字段配置们.length).toBeGreaterThan(1000);
  });
});

describe("公海类判定：策略表开关关 / 开两条路径逐个对拍（26 身份 + 7 个补的身份 × 14 个函数（公海类 6 + 删除类 2 + 转让管理类 2 + 设置 / 管理层类 4：能进设置、能改后台设置、是管理层、有管理范围））", () => {
  const 函数们 = { 能分配线索, 能拨参与暂停, 能看公海小标, 能管公海, 能领公海, 能新建和领取, 能删一些, 能真删, 能转出自己的, 是经理, 能进设置, 能改后台设置, 是管理层, 有管理范围 };
  const 还原: (() => void)[] = [];
  const 设开关 = (开: boolean | undefined) => {
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 试验田: true, 启用功能: [] } }) as never));
    还原.push(注入开关读取((k) => ((k as string) === "policy-table" ? 开 : undefined)));
  };
  afterEach(() => { while (还原.length) 还原.pop()!(); });

  /** 每个身份再加「设了只看某人」的变体，覆盖 可写 条件里的只看那一支 */
  function 全部结果(): Record<string, boolean> {
    const 出: Record<string, boolean> = {};
    const 全员 = [...人们.map((p, i) => ({ 名: p.名, id: `u${i}`, role: "SALES" })), ...补身份们.map((p, j) => ({ 名: p.名, id: `v${j}`, role: p.账号角色 }))];
    const 只看们 = new Map<string, string>(全员.map((p) => [p.id, "u_other"]));
    for (const [变体, org] of [["常规", 组], ["只看某人", { ...组, 只看某人: 只看们 } as 组织]] as const) {
      for (const p of 全员) {
        for (const [名, f] of Object.entries(函数们)) {
          出[`${变体} / ${p.名} / ${名}`] = f({ id: p.id, role: p.role }, org);
          出[`${变体} / ${p.名} / ${名}（org 空）`] = f({ id: p.id, role: p.role }, null);
        }
      }
    }
    return 出;
  }

  it("26 个身份", () => expect(人们.length).toBe(26));
  it("开 = 关：每一格结果完全相同", () => {
    设开关(false);
    const 关 = 全部结果();
    while (还原.length) 还原.pop()!();
    设开关(true);
    const 开 = 全部结果();
    expect(Object.keys(关).length).toBe((26 + 补身份们.length) * 14 * 2 * 2);
    for (const k of Object.keys(关)) expect(开[k], k).toBe(关[k]);
  });
  it("没设业务角色的账号管理员 / 账号经理角色、已停用账号：转出自己的 和 是经理 开、关两边都不放行", () => {
    for (const 开 of [false, true]) {
      while (还原.length) 还原.pop()!();
      设开关(开);
      for (const 变体 of [组, { ...组, 只看某人: new Map<string, string>() } as 组织]) {
        for (const [j, p] of 补身份们.entries()) {
          const 我 = { id: `v${j}`, role: p.账号角色 };
          expect(能转出自己的(我, 变体), `${p.名} / 转出自己的 / 开=${开}`).toBe(false);
          expect(是经理(我, 变体), `${p.名} / 是经理 / 开=${开}`).toBe(false);
        }
      }
    }
  });
  it("开关缺键 / 没授权：按关走，结果和显式关一样", () => {
    设开关(false);
    const 关 = 全部结果();
    while (还原.length) 还原.pop()!();
    设开关(undefined);
    expect(全部结果()).toEqual(关);
  });
  it("开关开着时真的走了表（不是两边都走旧）：把销售格临时清掉，销售领公海变不放行", () => {
    const 行 = 策略表数据.动作能力.公海领取 as Record<string, unknown>;
    const 旧格 = 行.sales;
    设开关(true);
    const i = 人们.findIndex((p) => p.名 === "销售");
    expect(能领公海({ id: `u${i}` }, 组)).toBe(true);
    delete 行.sales;
    try { expect(能领公海({ id: `u${i}` }, 组)).toBe(false); } finally { 行.sales = 旧格; }
  });
  it("删除类也真的走了表：临时删掉 销售 的 删一些 格、总管理的 真删 格，结果跟着变，finally 还原", () => {
    const 一些 = 策略表数据.动作能力.删一些 as Record<string, unknown>;
    const 真 = 策略表数据.动作能力.真删 as Record<string, unknown>;
    const 旧一 = 一些.sales;
    const 旧真 = 真.director;
    设开关(true);
    const 销 = { id: `u${人们.findIndex((p) => p.名 === "销售")}` };
    const 老板 = { id: `u${人们.findIndex((p) => p.名 === "老板")}` };
    expect(能删一些(销, 组)).toBe(true);
    expect(能真删(老板, 组)).toBe(true);
    delete 一些.sales;
    delete 真.director;
    try {
      expect(能删一些(销, 组)).toBe(false);
      expect(能真删(老板, 组)).toBe(false);
    } finally { 一些.sales = 旧一; 真.director = 旧真; }
    expect(能删一些(销, 组)).toBe(true);
  });
  it("转让 / 管理类也真的走了表：临时删掉 销售 的 转出自己的 格、销售管理的 销售管理或总管理 格，结果跟着变，finally 还原", () => {
    const 转 = 策略表数据.动作能力.转出自己的 as Record<string, unknown>;
    const 经 = 策略表数据.动作能力.销售管理或总管理 as Record<string, unknown>;
    const 旧转 = 转.sales;
    const 旧经 = 经.sales_mgr;
    设开关(true);
    const 销 = { id: `u${人们.findIndex((p) => p.名 === "销售")}` };
    const 管 = { id: `u${人们.findIndex((p) => p.名 === "经理")}` };
    expect(能转出自己的(销, 组)).toBe(true);
    expect(是经理(管, 组)).toBe(true);
    delete 转.sales;
    delete 经.sales_mgr;
    try {
      expect(能转出自己的(销, 组)).toBe(false);
      expect(是经理(管, 组)).toBe(false);
    } finally { 转.sales = 旧转; 经.sales_mgr = 旧经; }
    expect(是经理(管, 组)).toBe(true);
  });
  it("设置 / 管理层类也真的走了表：临时删掉 总管理 的 进设置 格、教练的 管理层 格，结果跟着变，finally 还原；勾了不管设置的总管理开、关都进不了设置", () => {
    const 进 = 策略表数据.动作能力.进设置 as Record<string, unknown>;
    const 管 = 策略表数据.动作能力.管理层 as Record<string, unknown>;
    const 旧进 = 进.director;
    const 旧管 = 管.coach;
    设开关(true);
    const 老板 = { id: `u${人们.findIndex((p) => p.名 === "老板")}` };
    const 教 = { id: `u${人们.findIndex((p) => p.名 === "纯教练")}` };
    const 不管 = { id: `u${人们.findIndex((p) => p.名 === "总管理（不管设置）")}` };
    expect(能进设置(老板, 组)).toBe(true);
    expect(能改后台设置(老板, 组)).toBe(true);
    expect(能进设置(不管, 组)).toBe(false);
    expect(是管理层(教, 组)).toBe(true);
    delete 进.director;
    delete 管.coach;
    try {
      expect(能进设置(老板, 组)).toBe(false);
      expect(是管理层(教, 组)).toBe(false);
    } finally { 进.director = 旧进; 管.coach = 旧管; }
    expect(能进设置(老板, 组)).toBe(true);
    expect(是管理层(教, 组)).toBe(true);
  });
});
