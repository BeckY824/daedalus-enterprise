/** 线索卡「联系方式」几行。放在企业版块里：出卡工具和出卡留底两边都要用，不让两块互相引用 */
export type 线索联系方式 = { kind: string; value: string };

/**
 * 这张卡的联系方式几行（空号去掉）。新卡用「联系方式」；老卡（11-17 之前生成的、名片认出来的）没有这格，
 * 按老格子算：电话当手机，微信、邮箱、WhatsApp 各自那一类
 */
export function 线索号码行(p: { 联系方式?: 线索联系方式[]; phone?: string; wechat?: string; email?: string; whatsapp?: string }): 线索联系方式[] {
  if (Array.isArray(p.联系方式)) return p.联系方式.filter((x) => x.value.trim());
  return ([["phone", p.phone], ["wechat", p.wechat], ["email", p.email], ["phone", p.whatsapp]] as const)
    .flatMap(([kind, v]) => (v?.trim() ? [{ kind, value: v.trim() }] : []));
}
