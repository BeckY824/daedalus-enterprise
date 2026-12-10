/**
 * 设置页「授权信息」只读卡的数据（2.2）：把授权状态 + 已用席位整理成显示用的纯数据。
 * 纯函数、不碰库、不读时钟：「到期」只原样显示，不与现在比较，不变色、不弹窗、不倒计时（安排 2.2）。
 * 停用靠换授权文件或关开关（部署动作），这里不做任何拦截。
 */
import { 能力表, 二阶段前已有 } from "@/lib/capability-data";
import type { 授权状态 } from "@/lib/license";
import { beijingDay } from "@/lib/business-clock";

export type 授权信息视图 = {
  有效: boolean;
  /** 没有有效授权时的原因；有效时 null */
  原因: string | null;
  版本: string;
  类型: string;
  功能们: { key: string; 名: string }[];
  功能说明: string;
  席位已用: number;
  /** 「不限」 / 数字 / 「—」（没有有效授权） */
  席位上限: string;
  /** 授权文件里的到期时刻换成北京日期（只转格式，不比较）；没有写「—」 */
  有效期至: string;
};

const 名表: Record<string, string> = Object.fromEntries(Object.entries(能力表).map(([名, key]) => [key, 名]));
const 全部 = Object.values(能力表) as string[];

function 转功能(keys: readonly string[]) {
  return keys.map((key) => ({ key, 名: 名表[key] ?? key }));
}

/** 原因文案里的服务器路径不外露（只读管理员也看得到）：「…：/某/路径」整段尾巴去掉 */
function 去路径(原因: string): string {
  return 原因.replace(/[：:]\s*\S*[/\\]\S*\s*$/, "");
}

/** 授权文件是外部输入：到期值解析不出合法时刻就写「—」，不抛错 */
function 转到期日(到期: unknown): string {
  if (!到期) return "—";
  const d = new Date(到期 as string);
  return Number.isNaN(d.getTime()) ? "—" : beijingDay(d);
}

export function 整理授权信息(状: 授权状态, 已用席位: number): 授权信息视图 {
  if (状.状态 !== "有效") {
    return {
      有效: false, 原因: 去路径(状.原因), 版本: "—", 类型: "没有有效授权文件（按现状能力）",
      功能们: 转功能(二阶段前已有), 功能说明: "现有功能，仍按各自开关；新增功能关闭",
      席位已用: 已用席位, 席位上限: "—", 有效期至: "—",
    };
  }
  const a = 状.授权;
  const 试验田 = a.试验田 === true;
  const 全开 = 试验田 || a.启用功能.includes("*");
  return {
    有效: true, 原因: null, 版本: `v${a.版本}`,
    类型: 试验田 ? "试验田授权（全部功能开）" : 全开 ? "标准授权（全部功能）" : "标准授权",
    功能们: 转功能(全开 ? 全部 : a.启用功能), // 空数组由卡片显示「—」
    功能说明: 全开 ? "全部功能" : `共 ${a.启用功能.length} 项`,
    席位已用: 已用席位, 席位上限: a.席位 === null ? "不限" : String(a.席位),
    有效期至: 转到期日(a.到期),
  };
}

/** 登录页页脚：只企业版且非托管才有；读授权出错显示「—」，不拦登录 */
export function 登录页页脚(要显示: boolean, 读: () => 授权状态): string | undefined {
  if (!要显示) return undefined;
  let 有效期至 = "—";
  try {
    有效期至 = 整理授权信息(读(), 0).有效期至;
  } catch {
    /* 读不出就写「—」 */
  }
  return `商业版 · 有效期至 ${有效期至}`;
}
