/**
 * 「沟通带什么附件」（含 AI 复核结论）的开机登记口（T-1909）：读法留在 enterprise/tri-state-attach.ts，加载即登记。没登记时打日志、按没有附件判，业务照走。
 */
import type { 判定词表 } from "@/lib/biz-core/tri-state-quota";
import type { 沟通附件 } from "@/lib/biz-core/tri-state-attach-type";
import { 全进程一份 } from "@/lib/process-als";

/** db = 调用方手上的库或事务（事务里要传同一个 tx），原样交给读法 */
type 读法 = (ids: readonly string[], 词: 判定词表, db?: unknown) => Promise<Map<string, 沟通附件>>;

const 口 = 全进程一份<{ 读?: 读法 }>("读法@follow-attach-enroll", () => ({}));

/** 仅 enterprise/tri-state-attach.ts 调 */
export function 登记读沟通附件(f: 读法): void {
  口.读 = f;
}

export const 读附件: 读法 = async (ids, 词, db) => {
  if (!口.读) {
    console.error("[沟通附件] 读法没接上，按没有附件判");
    return new Map();
  }
  return 口.读(ids, 词, db);
};
