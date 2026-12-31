import type { MenuProps } from "antd";
import { 独自一人 } from "@/lib/utils";
import { 移交中灰话 } from "@/lib/enterprise/project-handover-text";
import type { 项目详情Props } from "./ProjectDetail";

/**
 * 客户详情右上角「更多操作 ▾」（原「项目操作 ▾」）里、对当前项目生效的那几项（11-12 用户：「项目操作包括新建项目，项目转让，项目退回公海，删除项目」）。
 * 给不给、灰不灰、灰着写什么，和项目详情页头那几颗按钮是同一套判断（ProjectDetail 也从这里取），改一处两边一起变。
 * 点了做什么还在 ProjectDetail 里（弹框、确认都是它的），客户页只把 key 递过去
 */
/** move = 换客户（合并客户第一批，11-25）：框在客户页 MergeHost 里，客户页「更多操作 ▾」直接开，不经嵌入版 ProjectDetail。
 *  merge = 并进另一个项目（第二批 2a）：同在 MergeHost 里（项目详情页自己也挂一份），同样不经嵌入版 ProjectDetail */
export type 项目动作键 = "claim" | "transfer" | "pool" | "move" | "merge" | "xmerge" | "delete";
/** 「并进另一个项目」那一项的两行说明（客户页菜单、项目详情「⋯」同一句） */
export const 并进说明 = "同一位负责人的重复项目：并过去，这个结束为重复线索";
/** 「把同事的项目并进来」（跨负责人合并，E-380 阶段 2）那一项的说明 */
export const 跨并说明 = "同客户下同事负责的重复项目：你发申请，对方负责人的上级确认后并进来";
export type 项目菜单项 = { key: 项目动作键; 字: string; /** 灰着的原因；有 = 点不了 */ 灰?: string; /** 悬停说明 */ 注?: string; 危险?: boolean };

/** 线索还在等复核 / 终判：暂时不能退回公海（项目详情页头同一句） */
export const 等复核说法 = (p: 项目详情Props["p"]) =>
  p.线索验证?.待 === "市场复核" ? "等管理员复核" : p.线索验证?.待 === "总管理终判" ? "等管理员最终确认" : undefined;

/** 这个项目正在移交：负责人本人不能再转（先撤回）；上级、管理照旧能直接转，那笔移交随之作废（T-1777） */
const 移交挡转 = (p: 项目详情Props["p"]) => !!p.移交中 && !!p.转让要;

/** 企业版换负责人（10-30 / 11-01）：按 能转让 给，和 lib/project/db.ts 改项目 同一个判断；公海里的、只有自己一个人时不给 */
export const 能项目转让 = (p: 项目详情Props["p"], 候选: 项目详情Props["候选"]) => !!(p.企业版 && !p.pooled && p.能转让 && !移交挡转(p) && !独自一人(候选, p.ownerId));

/** 1213A：转让入口摆着但这位转不了：项目转让灰着，悬停写原因（企业版、不在公海、有原因才给） */
export const 项目转让灰话 = (p: 项目详情Props["p"]): string | null => (p.企业版 && !p.pooled && (移交挡转(p) ? 移交中灰话(p.移交中!) : !p.能转让 && p.转让不给)) || null;

export function 项目菜单项们({ p, 候选 }: Pick<项目详情Props, "p" | "候选">): 项目菜单项[] {
  const 项们: 项目菜单项[] = [];
  if (p.能领取) 项们.push({ key: "claim", 字: "领取" });
  else if (p.领取不给) 项们.push({ key: "claim", 字: "领取", 灰: p.领取不给 });
  if (能项目转让(p, 候选)) 项们.push({ key: "transfer", 字: "项目转让", 注: "只转当前项目，客户不动" });
  else if (项目转让灰话(p)) 项们.push({ key: "transfer", 字: "项目转让", 灰: 项目转让灰话(p) ?? undefined });
  if (p.能放公海) {
    const 等 = 等复核说法(p);
    项们.push({ key: "pool", 字: "项目退回公海", 注: "只退回当前项目，客户不动", 灰: p.移交中 ? 移交中灰话(p.移交中) : 等 ? `${等}，暂时不能退回公海` : undefined });
  }
  if (p.能换客户) 项们.push({ key: "move", 字: "换客户", 注: "项目挂错了客户：连沟通、项目联系人挪到另一位客户" });
  if (p.并进) 项们.push({ key: "merge", 字: "并进另一个项目", 注: 并进说明, 灰: p.并进.灰 });
  if (p.跨并) 项们.push({ key: "xmerge", 字: "把同事的项目并进来", 注: 跨并说明, 灰: p.跨并.灰 });
  if (p.能删) 项们.push({ key: "delete", 字: p.删除设定?.申请 ? "申请删除项目" : "删除项目", 危险: true, 灰: p.移交中 ? 移交中灰话(p.移交中) : undefined });
  return 项们;
}

/** 项目区正在提交（领取、退回公海…）时客户页「更多操作 ▾」里项目那几项灰着写这句 */
export const 项目忙说法 = "正在处理上一步，稍等";

/** 菜单项两行：上面是名字，下面一行淡色小字说明（灰着的原因、会跳过哪几步…） */
export function 两行(名: string, 注?: string) {
  return (
    <div className="menu-2l">
      <div>{名}</div>
      {注 && <div className="menu-2l-note">{注}</div>}
    </div>
  );
}

/** 菜单里项目那组的小标题：「项目 · 名称（节点）」，「发起点评 ▾」「更多操作 ▾」同一句（设计语言 D2 · M1-b） */
export const 项目小标题 = (名: string, 节点?: string | null) => `项目 · ${名}${节点 ? `（${节点}）` : ""}`;

type 菜单项们 = NonNullable<MenuProps["items"]>;
/** 一组里：普通项在前，危险项（danger）放最后；两边都有才隔一条细线 */
function 危险放后(项们: 菜单项们, key: string): 菜单项们 {
  const 危 = (x: 菜单项们[number]) => !!(x as { danger?: boolean } | null)?.danger;
  const 常 = 项们.filter((x) => !危(x)), 险 = 项们.filter(危);
  return [...常, ...(常.length && 险.length ? [{ type: "divider" as const, key }] : []), ...险];
}

/**
 * 客户页 / 受限客户页右上角「更多操作 ▾」（教练点评改版 PR1，11-21：原「项目操作 ▾」+「客户操作 ▾」合成一颗，方案 §2）：
 *   项目 · <项目名>（<当前节点>）（小标题，一行省略、悬停看全；设计语言 D2 · M1-b，规范 11-21 去掉「当前：」）→ 新建项目 → 领取 / 项目转让 / 项目退回公海
 *   ────  客户（小标题）→ 客户转让 / 客户退回公海
 *   危险项（删除、退回公海）放在所属那一组的最后、红字、和上一项隔一条细线（12-25 改版，乙第 4 条）：删除项目在项目组末尾，删除客户在客户组末尾
 * 每项给不给、灰不灰、点了走哪个确认都沿用原来两颗菜单的判断，这里只负责排；哪组一项都没有就连小标题一起不出，
 * 返回空数组 = 页头不摆这颗（销售教练、只读管理员就是这样）
 */
export function 更多操作菜单({ 项目, 客户 }: {
  /** 没有项目区（不是客户详情合并、或受限页没有项目）= null */
  项目: {
    当前名: string | null; 当前节点?: string | null; 能建: boolean; /** 不能建、要说原因的（设了「只看某人」，T-0929）：灰着写这句 */ 建挡话?: string; 开建?: () => void; 项们: 项目菜单项[]; 忙: boolean;
    /** 点了当前项目的哪项；不给 = 由调用方在 Dropdown 的 menu.onClick 里按 key 接（受限页：动作口是 ref，渲染时不能传进函数） */
    点?: (key: 项目动作键) => void;
  } | null;
  客户: 菜单项们;
}): 菜单项们 {
  const 组们: 菜单项们[] = [];
  if (项目) {
    const { 当前名, 当前节点, 忙, 点 } = 项目;
    const 项们: 菜单项们 = 危险放后([
      ...(项目.能建 && 项目.开建 ? [{ key: "new", label: "新建项目", onClick: 项目.开建 }] : 项目.建挡话 ? [{ key: "new", disabled: true, label: 两行("新建项目", 项目.建挡话) }] : []),
      ...项目.项们.map((x) => {
        const 灰 = x.灰 ?? (忙 ? 项目忙说法 : undefined);
        const 危险 = x.key === "pool" || x.key === "delete";
        return { key: x.key, ...(危险 ? { danger: true } : {}), disabled: !!灰, label: 灰 ? 两行(x.字, 灰) : x.注 ? <span title={x.注}>{x.字}</span> : x.字, ...(点 ? { onClick: () => 点(x.key) } : {}) };
      }),
    ], "d-project");
    if (项们.length) {
      const 题 = 当前名 ? 项目小标题(当前名, 当前节点) : "项目";
      组们.push([{ type: "group", key: "g-project", label: <span className="rec-menu-cur-t" title={题}>{题}</span>, children: 项们 }]);
    }
  }
  if (客户.length) 组们.push([{ type: "group", key: "g-customer", label: <span className="rec-menu-cur-t">客户</span>, children: 危险放后(客户, "d-customer") }]);
  return 组们.flatMap((g, i) => (i ? [{ type: "divider" as const, key: `d${i}` }, ...g] : g));
}
