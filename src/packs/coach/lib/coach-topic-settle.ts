/** 消息联动里只有教练用的：主题办结。公用的在 ./notice-settle.ts，规矩见那份开头。 */
import { 标这些已读 } from "@/lib/enterprise/notice-settle";

/** 只标要他回的（发起、追问）；关闭、回复等本人看 */
export const 主题办结 = (主题: string, 人: string) => 标这些已读({ 键: [`coach-topic:${主题}:发起`], 前缀: [`coach-topic:${主题}:发起:`, `coach-topic:${主题}:追问:`], 人 });
