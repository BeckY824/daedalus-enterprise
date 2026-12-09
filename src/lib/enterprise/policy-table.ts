/**
 * 统一权限表（二阶段 3.2）。
 *
 * 把「设置项修改权」（edit-perm-table.ts）、「字段 改 / 看 / 藏」（field-perm-table.ts）两张旧表的内容原样引进来，
 * 再留一列「动作能力」（增删改查、分配、转让、导出、导入、退回、公海领取）的结构，组成一份只读的策略表。
 *
 * 现状：设置项、字段两块还没有调用点（只被对拍用例读）；动作能力已搬公海类、删除类（删一些、真删）和转让 / 管理类（转出自己的、销售管理或总管理），由 permissions.ts 的 查表 在开关 策略表开关（policy-table，默认关）开着时调用，
 * 关着走 permissions.ts 里的旧判定，结果逐格相同。team-scope.ts、agent/tools.ts、前端还没接。
 * - 数据不复制：设置项、字段、推荐表、教练固定格全部从旧表 import 再组装；旧表改了，这里自动跟着变。
 * - 动作能力逐族从 permissions.ts 搬，没搬的动作没有格。
 * - 查表函数是纯函数，只读本文件组装出的表；tests/policy-table-parity.test.ts 逐格拿它和旧判定函数对拍。
 *
 * 兼角色并集（P-判定-01、P-教练-25 至 27）：同一个字段、几个角色的格子取最宽的一个；
 * 教练那一格不在配置里，是表里的固定格（教练格：电话「藏」，别的「看」），所以「教练那一格贡献看、电话贡献藏」
 * 靠 字段行.教练格 表达，不靠配置。纯教练（不兼别的角色）整个人走教练格，不查配置、不看规则开关。
 *
 * 纯数据和纯函数，客户端组件也能 import：只 import 两张 *-table.ts 和 org-core，不碰读库的模块。
 */
import { 管理员类别们of, 直属上级of, 虚线上级of, 是系统管理员of, type 组织 } from "./org-core";
import { 设置项, 设置项们, type 改权限配置, type 设置项名, type 能改的人 } from "./edit-perm-table";
import {
  字段, 字段名们, 推荐字段配置, 客户列字段, 项目列字段, 教练固定字段, 按教练字段,
  type 字段名, type 字段级别, type 字段配置,
} from "./field-perm-table";
import { 业务角色 } from "@/lib/sync/dept-policy";

// —— 一、设置项修改权（原 edit-perm-table.ts） ——

export type 设置项行 = { 键: 设置项名; 名: string; 可选: readonly 能改的人[]; 默认: readonly 能改的人[] };

// —— 二、字段（原 field-perm-table.ts） ——

export type 字段行 = {
  键: 字段名;
  名: string;
  用在: string;
  能藏: boolean;
  /** 推荐表里这一行的格（角色 → 看 / 藏）；没写的角色 = 改 */
  推荐: Readonly<Partial<Record<业务角色, "看" | "藏">>>;
  /** 教练那一格（固定，不看配置、不看规则开关）：教练固定字段里写了「藏」就藏，没写就是「看」。兼角色并集时这一格照样参与取最宽 */
  教练格: 字段级别;
  /** 客户表哪些列归这一行 */
  客户列: readonly string[];
  /** 项目表哪些列归这一行 */
  项目列: readonly string[];
};

// —— 三、动作能力（逐族从 permissions.ts 搬；已搬的在下面的表里） ——

export const 动作能力名们 = [
  "增", "删", "改", "查", "分配", "转让", "导出", "导入", "退回", "公海领取",
  // 第二步（公海类）新增的项：原 permissions.ts 里同名函数各占一项
  "拨参与暂停", "看公海小标", "管公海", "新建和领取",
  // 第三步（删除类）：删一些 = 列表摆不摆删除按钮，真删 = 回收站彻底删；单行软删（认负责人）和恢复（认回收站副手）带数据状态，不进表
  "删一些", "真删",
  // 第四步（转让 / 管理类）：转出自己的 = 负责人把自己名下的转出去（不含转的是不是他的、在不在公海）；销售管理或总管理 = 总管理、销售管理（不看只读 / 只看）
  "转出自己的", "销售管理或总管理",
] as const;
export type 动作能力名 = (typeof 动作能力名们)[number];
/** 一个动作能力对每个业务角色给什么：放行 / 不放行；有条件的（本人负责、同业务线……）写条件名，条件另在判定里认 */
export type 动作格 = "放行" | "不放行" | { 条件: string };
export type 动作能力行 = Readonly<Partial<Record<业务角色, 动作格>>>;
/** 条件名：由调用方（permissions.ts）按「身份 + 组织」现算，表里只记名字 */
export type 动作条件名 = "可写" | "非只读" | "系统管理员" | "系统管理员可写";
export type 动作能力表 = Readonly<Partial<Record<动作能力名, 动作能力行>>>;

export type 策略表 = {
  设置项: readonly 设置项行[];
  字段: readonly 字段行[];
  动作能力: 动作能力表;
};

/**
 * 公海类动作能力（第二步，原 permissions.ts：能分配线索 / 能拨参与暂停 / 能看公海小标 / 能管公海 / 能领公海 / 能新建和领取）。
 * 一个人几个角色，任一角色的格放行（或条件成立）即放行。条件：
 * - 可写：不是只读角色、也没设「只看某人」；非只读：不是只读角色；系统管理员：是系统管理员（director 且没设线或带标记）。
 * 没写的角色 = 不放行。「不是企业版」走老规矩，不在表里，仍在 permissions.ts 的 老() 分支。
 */
const 可写 = { 条件: "可写" } as const;
const 非只读 = { 条件: "非只读" } as const;
const 公海类动作能力: 动作能力表 = {
  分配: { director: 可写, sales_mgr: 可写, marketing_mgr: 可写 },
  拨参与暂停: { director: { 条件: "系统管理员" }, marketing_mgr: 可写 },
  看公海小标: { director: 非只读, sales_mgr: 非只读 },
  管公海: { director: 可写, sales_mgr: 可写 },
  公海领取: { sales: 可写, sales_mgr: 可写, director: 可写 },
  新建和领取: Object.fromEntries(业务角色.map((r) => [r, 非只读])),
};
/** 删除类（第三步）：系统管理员可写 = 是系统管理员、且不是只读、没设只看某人 */
const 删除类动作能力: 动作能力表 = {
  删一些: { sales: 可写, sales_mgr: 可写, channel_ops: 可写, director: { 条件: "系统管理员可写" } },
  真删: { director: { 条件: "系统管理员" } },
};

/** 转让 / 管理类（第四步）：转出自己的 = 可写；销售管理或总管理 = 只认角色，不看只读、只看某人（同旧判定 是经理） */
const 转让类动作能力: 动作能力表 = {
  转出自己的: { sales: 可写, sales_mgr: 可写, channel_ops: 可写, marketing_mgr: 可写, director: 可写 },
  销售管理或总管理: { director: "放行", sales_mgr: "放行" },
};

const 按列 = (m: Readonly<Record<string, 字段名>>, 名: 字段名): string[] => Object.entries(m).filter(([, v]) => v === 名).map(([k]) => k);

export function 组装策略表(): 策略表 {
  return {
    设置项: 设置项们.map((键) => ({ 键, 名: 设置项[键].名, 可选: 设置项[键].可选, 默认: 设置项[键].默认 })),
    字段: 字段名们.map((键) => ({
      键,
      名: 字段[键].名,
      用在: 字段[键].用在,
      能藏: 字段[键].能藏,
      推荐: 推荐字段配置[键] ?? {},
      教练格: 教练固定字段[键] ?? "看",
      客户列: 按列(客户列字段, 键),
      项目列: 按列(项目列字段, 键),
    })),
    动作能力: { ...公海类动作能力, ...删除类动作能力, ...转让类动作能力 },
  };
}

export const 策略表数据: 策略表 = 组装策略表();

// —— 查表（纯函数） ——

const 设置项行of = (项: 设置项名): 设置项行 => 策略表数据.设置项.find((r) => r.键 === 项)!;
const 字段行of = (名: 字段名): 字段行 => 策略表数据.字段.find((r) => r.键 === 名)!;

/** 这一项现在由谁改：配置里有就用配置，没有用表里的默认，再只留表里可选的人 */
export function 查谁能改(配置: 改权限配置, 项: 设置项名): readonly 能改的人[] {
  const 行 = 设置项行of(项);
  return (配置[项] ?? 行.默认).filter((p) => 行.可选.includes(p));
}

/** 我能不能改这一项（和 edit-perm-table 的 能改设置 同一套判法，谁能改 换成查本表） */
export function 查能改设置(org: 组织, 我: { id: string; role: string }, 项: 设置项名, 配置: 改权限配置, 目标?: string): boolean {
  const 类们 = 管理员类别们of(org, 我.id);
  const m = org.成员.get(我.id);
  if (类们.has("总管理员") && (是系统管理员of(org, 我.id) || 项 === "线索配额")) return !m?.不管设置;
  const 谁 = 查谁能改(配置, 项);
  if ([...类们].some((类) => 类 !== "管理员" && 谁.includes(类))) return true;
  if (!目标) return false;
  return (谁.includes("直属上级") && 直属上级of(org, 目标) === 我.id) || (谁.includes("虚线上级") && 虚线上级of(org, 目标) === 我.id);
}

const 宽度: Record<字段级别, number> = { 改: 2, 看: 1, 藏: 0 };

/** 单个角色在这个字段上的格：教练 = 表里的教练格；别的 = 配置里有就用，没有 = 改 */
export function 查角色格(配置: 字段配置, 名: 字段名, 角色: 业务角色): 字段级别 {
  return 角色 === "coach" ? 字段行of(名).教练格 : 配置[名]?.[角色] ?? "改";
}

/**
 * 一个人（几个角色）在这个字段上的级别，规则开着时的结果：
 * 纯教练整个人走教练格；没角色 = 藏；兼几个角色取最宽（教练那一格也参与，贡献「看」或电话的「藏」）。
 * 规则没开的情况（全是「改」，纯教练除外）由调用方判，和 字段权限of 一样。
 */
export function 查字段级别(配置: 字段配置, 名: 字段名, 角色们: readonly 业务角色[]): 字段级别 {
  if (按教练字段(角色们)) return 字段行of(名).教练格;
  if (!角色们.length) return "藏";
  return 角色们.map((r) => 查角色格(配置, 名, r)).reduce<字段级别>((a, b) => (宽度[b] > 宽度[a] ? b : a), "藏");
}

/** 规则没开时：纯教练照教练格，别人全是「改」 */
export function 查字段级别规则关(名: 字段名, 角色们: readonly 业务角色[]): 字段级别 {
  return 角色们.length && 按教练字段(角色们) ? 字段行of(名).教练格 : "改";
}

/** 动作能力查表：表里没这一格 = undefined（没搬或不放行） */
export function 查动作能力(动作: 动作能力名, 角色: 业务角色): 动作格 | undefined {
  return 策略表数据.动作能力[动作]?.[角色];
}

/** 统一权限表（3.2）开关键：模块内常量，不进能力表（capability-new-key-guard），缺键 = 关；开关本身由 permissions.ts 用 新功能开着 判 */
export const 策略表开关 = "policy-table";

/** 条件格要的三个现算值（调用方按「身份 + 组织」填） */
export type 动作状态 = { 只读: boolean; 只看: boolean; 系统管理员: boolean };

/**
 * 几个角色里任一格放行就放行；条件格按 状 现算（可写 = 非只读且没设只看某人；认不得的条件名按不放行）。
 * 不看「是不是企业版」、不看 org 在不在，这些由调用方先判。
 */
export function 查动作放行(动作: 动作能力名, 角色们: readonly 业务角色[], 状: 动作状态): boolean {
  const 条件判 = (c: string) => (c === "可写" ? !状.只读 && !状.只看 : c === "非只读" ? !状.只读 : c === "系统管理员" ? 状.系统管理员 : c === "系统管理员可写" ? 状.系统管理员 && !状.只读 && !状.只看 : false);
  return 角色们.some((r) => {
    const 格 = 查动作能力(动作, r);
    return 格 === "放行" || (typeof 格 === "object" && 条件判(格.条件));
  });
}
