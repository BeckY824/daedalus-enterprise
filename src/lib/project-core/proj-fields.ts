/** 从 lib/project/proj-fields 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */

/** 合同状态七项，顺序固定（界面下拉就按这个排） */
export export const 合同状态们 = ["起草中", "待对方确认", "待我方确认", "对方修改中", "我方修改中", "已生效", "已终止"] as const;

export export type 合同状态 = (typeof 合同状态们)[number];

export const 默认合同状态: 合同状态 = "起草中";

/** 必填里「合同已生效」认的那一项 */
export const 生效的合同状态: 合同状态 = "已生效";

/**
 * 物流状态字典（projLogistics）默认项里算「已签收」的那一项的默认名（客户 11-19 定稿：物流要选到已签收才算）。
 * 字典能改名：判的时候按这一项的默认 id 认，见 dict.ts 已签收物流状态；这里只是默认名（没建字典 / 没读库时用）
 */
export const 默认已签收 = "已签收";

/**
 * 物流状态字典默认项里「运输中」那一项的默认名（dict-projLogistics-1）。客户原话：「当物流状态变为运输中时必填」物流单号——
 * 所有保存入口（就地改、编辑框、完成节点框、ProjectTeam）都走 db.ts 改项目，在那里拦；判的时候按默认 id 认，见 dict.ts 运输中物流状态
 */
export const 默认运输中 = "运输中";

/**
 * 新建项目时写进去的默认值（企业版；别的版本什么都不写，列留空，也不显示）：
 *   - 合同状态落「起草中」（V-合同状态 默认值）；
 *   - 分配方式（F-项目-15）、项目来源（渠道 id，「新建项目时默认带客户来源」）每条建项目的路都要说清：给 null = 这条路不写，在调用处写明为什么。
 * 建项目的路都得经过这里（tests/project-create-guard.test.ts 扫源码守着，11-18 复盘第 5 类：几条路默认值各缺一样）
 */
export function 新项目默认值(
  企业: boolean,
  来: { 分配方式: string | null; 项目来源: string | null },
): { contractStatus?: 合同状态; assignMode?: string; channelId?: string } {
  if (!企业) return {};
  return {
    contractStatus: 默认合同状态,
    ...(来.分配方式 ? { assignMode: 来.分配方式 } : {}),
    ...(来.项目来源 ? { channelId: 来.项目来源 } : {}),
  };
}
