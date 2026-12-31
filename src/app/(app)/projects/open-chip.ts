/** 项目列表「统计口径」「没结局的」几枚标签写什么（从 ProjectsView.tsx 拆出，只搬不改） */

/** open=mine 实际收到谁名下（看板阶段卡点进来，list.ts）；没收人 = 不给 */
export type 名下式 = "自己" | "本组";
type 参 = [键: "stat" | "open", 字: string, 说明: string, 值?: string, 前缀?: string, 读屏名?: string];

/** open=mine 收了人就一定挂一枚说清收到谁、能去掉的标签；异常状态本身是有结局的，不写「没结局」 */
function 没结局标参(open: string | undefined, node: string | undefined, 名下: 名下式 | undefined): 参 | null {
  if (open === "mine" && 名下) {
    const 谁 = 名下 === "自己" ? "自己名下" : "本组";
    return ["open", node === "异常状态" ? `${谁}的` : `${谁}没结局的`, "和看板上那张卡数的是同一批人名下的项目；去掉就列你看得到的全部", "mine"];
  }
  // 没有范围可收（总管理等手改地址）：和 open=1 一样；异常状态没加任何条件，不挂
  if (node === "异常状态" && open === "mine") return null;
  return ["open", "没结局的", "只列还没有结局的项目，条数和渠道页一致", open === "mine" ? "mine" : "1", "只看：", "只看没结局的"];
}

export function 统计和结局标参(open: string | undefined, node: string | undefined, 名下: 名下式 | undefined): 参[] {
  const 结局 = 没结局标参(open, node, 名下);
  return [
    ["stat", "仅统计口径", "和渠道页统计同一口径：排掉不进统计的和还在走的待认领，条数 = 渠道页漏斗上的「列表 N」"],
    ["stat", "在跟（不含待认领）", "和看板上点的那一格同一口径：还在推的，待认领和仅记录用的不算，条数 = 那一格上的数", "2"],
    ["stat", "在跟（含待认领）", "和看板「新线索」那一格同一口径：还在推的，仅记录用的不算，条数 = 那一格上的数", "3"],
    ...(结局 ? [结局] : []),
  ];
}
