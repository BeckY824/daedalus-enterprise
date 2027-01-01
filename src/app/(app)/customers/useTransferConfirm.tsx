"use client";

import { 转走项目预览of } from "@/actions/customer-actions";
import { useCarryConfirm } from "@/components/customer/useCarryConfirm";

/**
 * 换客户负责人之前先问一句（企业版 D-36，2026-10-24）：客户名下的项目会跟着走，
 * 转之前把「会一起转走的 N 个项目」列出来。批量分配、公海领取 / 分配、详情页改负责人、编辑客户共用。
 * 企业版 P-转-07（Even 口径，用户 11-10 定）：名下全部项目一起转——原负责人自己的、线索公海里的、同事待分配的（行尾写线索公海 / 待分配）、
 * 同事在推的（只说个数，Even C4）。
 * 没有项目 = 不弹框直接转（和原来一样）；数不出来不拦着——转本身照样会带走项目，这里只是提前说
 */
export function useTransferConfirm() {
  const 问一起转 = useCarryConfirm();

  /** true = 接着转；false = 点了取消。新负责人不传 = 转给自己（领取） */
  async function 先问转走的项目(ids: string[], 新负责人?: string): Promise<boolean> {
    if (!ids.length) return true;
    return 问一起转(() => 转走项目预览of(ids, 新负责人));
  }

  return { 先问转走的项目 };
}
