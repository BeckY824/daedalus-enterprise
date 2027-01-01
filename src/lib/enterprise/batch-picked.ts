/** 批量客户自动分配：勾的编号怎么认（从 assign-actions.ts 拆出） */

/** 客户列表勾几位一起转：一次最多这么多位（同批量自动分配线索） */
const 批量客户最多 = 200;
/** 勾的客户编号：只认字符串、去重；空 / 超上限回原因 */
export function 认勾的客户(customerIds: unknown): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids = [...new Set(Array.isArray(customerIds) ? customerIds.filter((x): x is string => typeof x === "string" && !!x) : [])];
  if (!ids.length) return { ok: false, error: "先勾选要分的客户" };
  if (ids.length > 批量客户最多) return { ok: false, error: `一次最多自动分配 ${批量客户最多} 位，分几次点` };
  return { ok: true, ids };
}
