import type { 项目详情Props } from "./ProjectDetail";

export { useViewAs, 看别人时收 } from "@/components/ViewAsContext";

/**
 * 看别人视角时的项目页：能动手的旗全关（能改 = false 就是「只能看」那套收法），数据一样不少。
 * 项目详情里新加「能××」旗且会摆出写入钮的，在这里一并关掉。
 */
export function 项目只看({ p }: 项目详情Props): Partial<项目详情Props> {
  return {
    能改: false,
    p: {
      ...p,
      改不了话: "正在看别人的视角，只能看",
      能放公海: false, 能领取: false, 能删: false, 删除设定: undefined, 并进: null, 跨并: null, 能换客户: false, 能加组员: false, 能改组员: false, 能申请入组: false,
      能记沟通: false, 能记售后回访: false, 能排下次回访: false, 能改下一步时间: false, 能改节点: false, 能转让: false, 可改沟通: false, 可删沟通: false,
      回款汇率能改: false, 底价提示: null, 不给推谁能推: null, 撤销确认入口: [],
      定时分配: p.定时分配 && { ...p.定时分配, 能动: false },
      金额待核: p.金额待核 && { ...p.金额待核, 能切: false },
      结算: p.结算 && { ...p.结算, 能填: false, 能撤销: false },
      提成: p.提成 && { ...p.提成, 能标线下结清: false, 能判待判定: false, 能改: false, 能填底价: false, 能更正: false },
      合同卡: p.合同卡 && { ...p.合同卡, 能写: false },
      凭证卡: p.凭证卡 && { 发票卡: { ...p.凭证卡.发票卡, 能写: false }, 回款: { ...p.凭证卡.回款, 能确认: false, 能撤销: false, 能传: false, 能管回款: false } },
      项目附件: p.项目附件 && { ...p.项目附件, 只读: true },
      联系人附件: p.联系人附件 && { ...p.联系人附件, 只读: true },
    },
  };
}
