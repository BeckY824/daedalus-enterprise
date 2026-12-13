/** 设置 → 操作日志「客户编号」筛选的共用小件（页面和服务端动作都用；放在 use server 文件外，那里只能导出异步函数） */
export type 客户日志行 = { id: string; at: string; userName: string; action: string; entity: string; summary: string; detail: string | null; 批次号: string };
export type 客户日志结果 = { ok: true; 编号: string; 行们: 客户日志行[] } | { ok: false; error: string };

/** 销售管理 / 非全看的人：「没有这位客户」和「有客户但没有你能看的记录」说同一句，不让人借此探出别人的客户存在与否 */
export const 没有你能看到的记录话 = "没有你能看到的记录，请核对客户编号";

export const 没这位客户话 = "没有这位客户，请核对客户编号（如 NO.00123）";

/** 批次号：脚本批量写的留痕摘要以「[批次 xxx ·」开头；页面上的批量操作没有批次号，用这条日志自己的编号末 8 位代（同一次操作同一个号） */
export function 批次号of(r: { id: string; summary: string }): string {
  const m = /^\[批次 ([^\s·\]]+)/.exec(r.summary);
  return m ? m[1] : r.id.slice(-8);
}
