import type { ReactNode } from "react";
import type { 公海行 } from "@/lib/enterprise/unified-pool";

/** 公海页脚总数文案（从 PoolView 挪出来，方便单测；UI-1208g 三.4 / 1214A 别线说明） */
export function 分页总数文案(总数: number, 分项: { 客户: number; 项目: number }, 数: (n: number) => string = (n) => n.toLocaleString("zh-CN"), 定宽 = false, 别线行数 = 0): ReactNode {
  // 公海按业务线开着、「全部」页里含别线只显示名称的行：页脚写清「其中 Y 行是别的业务线」，免得和页签数字并排像对不上（别线数是页面已算好的数，不另查）；
  // 「其中…」那半句整块换行（窄屏放不下时不截断）。别线为 0 / 开关关着 = 和原来一字不差
  const 内 = 别线行数 > 0 ? (
    <>共 <span className={定宽 ? "list-total-n pool-n-num" : "list-total-n"}>{数(总数)}</span> 行<span className="pool-pg-other" data-testid="pool-pg-other">，其中 <span className={定宽 ? "pool-n-num" : undefined}>{数(别线行数)}</span> 行是别的业务线、只显示名称</span></>
  ) : (
    <>共 <span className={定宽 ? "list-total-n pool-n-num" : "list-total-n"}>{数(总数)}</span> {分项.项目 ? `行（客户 ${数(分项.客户)} 位、项目 ${数(分项.项目)} 个）` : "位客户"}</>
  );
  // 先出行时包一层 pool-pg-total：「共 N 位」贴分页条左端，页码在右端伸缩，数到了左边的字不挪位（pool-page.css）
  return 定宽 ? <span className="pool-pg-total">{内}</span> : 内;
}

export const 行名 = (r: 公海行) => (r.种 === "项目" ? r.项目名 ?? r.客户名 : r.客户名 ?? r.项目名) ?? "这一行";
/** 提示条里叫这一行：项目行写明是项目，别读成客户被领走 / 分走（11-03 B2-6：只动了项目，提示写的是客户名） */
export const 叫 = (r: 公海行) => (r.种 === "项目" && r.项目名 ? `项目「${r.项目名}」` : `「${行名(r)}」`);
