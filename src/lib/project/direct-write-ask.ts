/** AI 直写前问一声（T-0662）。记沟通挂项目那份下沉到 lib/biz-core/follow-needs-project.ts 时，这一个按单子留在项目块 */
import { 定项目 } from "@/lib/biz-core/follow-needs-project";
import { 读放权档 } from "@/lib/biz-core/ai-level-read";
import type { 谁 } from "@/lib/biz-core/permissions";

/** 直写之前问：这条会挂到的项目是不是每步都问。挂不上的不在这里说，写的时候自有话 */
export async function 直写要先问(me: 谁, customerId: string, projectId?: string | null): Promise<boolean> {
  const 定 = await 定项目(me, customerId, projectId);
  return 定.ok && (await 读放权档(定.projectId)) === "每步都问";
}
