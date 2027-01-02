import { 回收原因前缀 } from "@/lib/project-core/timeout";

const 退回行头 = new RegExp(`^(?:名下[^\\n；]*进了(?:线索|项目)公海，客户[^\\n；]*；)?${回收原因前缀}`);

/**
 * 退回时选的回收原因：库里存成「回收原因：X」（项目放回在 pool-release 留痕里，客户放回 / 客户跟着项目进公海在 CustomerPool.reason 里，
 * 后者前面可能还有 pool-link.ts 写的那句「名下…进了线索（老数据：项目）公海，客户…；」）。只认行首这两种位置，后面整段是人写的原句。没选的 = null
 */
export function 拆退回原因(reason: string | null | undefined): string | null {
  const s = reason ?? "";
  const 头 = 退回行头.exec(s);
  return 头 ? s.slice(头[0].length).trim() || null : null;
}
