/** 从 lib/project/first-node-db 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";

export export async function 隐藏潜客培育开着(): Promise<boolean> {
  return (await 生效组织规则()).阶段.隐藏潜客培育 === true;
}
