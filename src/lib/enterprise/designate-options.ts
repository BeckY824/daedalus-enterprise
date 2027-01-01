/**
 * 指定分配的选人下拉（审核 11-18 追加：只列能被指定的人，不等服务端拒）。纯函数，客户端、服务端都能用。
 * 可指定 = 服务端 assign-eta.ts 可指定的人（在职销售 / 销售管理、参与状态正常，和 指定问题 同一口径）；没给（老数据、非企业版）= 不筛。
 * 我自己照列（指定给自己 = 记在自己名下，服务端不查参与状态）。现在选着、但不能指定的那位留在下拉里、灰掉，免得格子里露出内部编号
 */
import { 按方向挑, type 指定候选表 } from "@/lib/biz-core/assign-direction-pick-core";
import { 是业务线 } from "@/lib/biz-core/assign-line";

export type 选项 = { value: string; label: string; disabled?: boolean };

/**
 * 新线索向导「指定分配」负责人下拉能列的人（P-转-26，11-20）：可指定（参与状态正常）再叠方向——市场成员选了业务线内贸 / 外贸，
 * 只留这个方向能挑的人（同客户转让框 按方向挑；服务端 assign-direction-pick.ts 新建指定方向挡 同一张表）。
 * 没给候选表（不是市场成员、兼管理的）、业务线没选 / 暂不分配 = 只按可指定（原样）
 */
export function 方向可指定(可指定: readonly string[] | null | undefined, 表: 指定候选表 | null | undefined, 业务线: string | null | undefined): string[] | undefined {
  if (!表 || (业务线 !== "内贸" && 业务线 !== "外贸")) return 可指定 ? [...可指定] : undefined;
  const 向 = new Set(按方向挑(表, 业务线));
  return (可指定 ?? [...向]).filter((id) => 向.has(id));
}

/**
 * 新建时选负责人只列所选业务线的人（T-0605，E-1412 第 08 条）：和服务端 新建跨线问题 同一把尺（线成员 = 接手线成员 算好下发）。
 * 业务线没选 / 暂不分配、名单没取到 = 不筛（服务端照拦）；我自己：不受线管或同线才列（自己可 由 use-same-line-owner 按线锁算）
 */
export function 本方向能选(线成员: 指定候选表 | null | undefined, 业务线: string | null | undefined, 我: { id?: string | null; 自己可: boolean }): (id: string) => boolean {
  if (!线成员 || !是业务线(业务线)) return () => true;
  const 本线 = new Set(线成员[业务线]);
  return (id) => (id === 我.id ? 我.自己可 : 本线.has(id));
}
/** 选了人再改业务线、人对不上被清空时的提示 */
export const 清空负责人话 = (线: string) => `原来的负责人不是${线}的，已清空，请重新选`;

export function 指定选项(全部: readonly 选项[], 可指定: readonly string[] | null | undefined, 我id?: string | null, 现值?: string | null, 暂停可指定?: readonly string[] | null): 选项[] {
  if (!可指定) return [...全部];
  const 能 = new Set(可指定);
  if (我id) 能.add(我id);
  // 被管理员暂停接收的人（成员选项 已把他置灰、原因写在名字后面）不进「可指定」名单，但要照列、灰着写原因，不能让他凭空消失（T-0384）
  // 灰着露的只限「除了暂停其余都合格」（服务端给的 暂停可指定，调用方已按方向 / 线过滤）：别的角色、别的线的暂停同事不露
  const 灰 = new Set(暂停可指定 ?? []);
  const 出: 选项[] = 全部.filter((o) => 能.has(o.value) || (o.disabled && 灰.has(o.value)));
  if (现值 && !出.some((o) => o.value === 现值)) {
    const 原 = 全部.find((o) => o.value === 现值);
    if (原) 出.push({ value: 原.value, label: `${原.label}（不能被指定）`, disabled: true });
  }
  return 出;
}

/**
 * 手工退回放开暂停灰（1215A-06c）：勾 / 打开的这些对象，每一个都在「待手工退回」给同一位异议人（手拨暂停）时，才把这位从暂停话里去掉；
 * 有一个对不上（别的异议人、异议已结、不是待退回的）= 照灰。待退回 = 服务端给的 对象 id → 异议人们（只含系统管理员操作、手拨暂停的）
 */
export function 手工退回放灰(话们: Record<string, string> | undefined, 待退回: Record<string, readonly string[]> | undefined, 对象们: readonly string[]): Record<string, string> | undefined {
  if (!话们 || !待退回 || !对象们.length) return 话们;
  let 共 = new Set(待退回[对象们[0]] ?? []);
  for (const id of 对象们.slice(1)) { const 有 = new Set(待退回[id] ?? []); 共 = new Set([...共].filter((x) => 有.has(x))); }
  if (!共.size) return 话们;
  return Object.fromEntries(Object.entries(话们).filter(([id]) => !共.has(id)));
}
