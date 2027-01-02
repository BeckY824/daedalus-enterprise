/** 装配层：只在服务端用的零散口（解耦，T-1706）。浏览器代码要的放 misc-steps.ts，别混（会把查库代码带进浏览器）。顶层不许调用口 */
import { 在用, 装着 } from "./installed";
import { 飞书登录凭据 } from "@/packs/feishu/lib/feishu-login";
import { 飞书推送开着, 推送凭据 } from "@/packs/feishu/lib/feishu-push";
import { 写入记号, 记入站编号 } from "@/packs/feishu/lib/feishu-write-mark";
import { 卡键of } from "@/packs/feishu/lib/feishu-card-key";
import { 财务换人补到账 } from "@/packs/finance/lib/board/finance-swap";
import type { 包名 } from "@/lib/pack-slots";

export type { 飞书登录失败 } from "@/packs/feishu/lib/feishu-login";

export function 服务端零散口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  return {
    /** 财务换人（改名单、停用）之后补到账提醒（T-1741） */
    财务换人: async (前: readonly string[]) => { if (用("财务")) await 财务换人补到账(前); },
    /** 没装飞书 = 没接飞书登录，照旧谁都能用密码登 */
    飞书登录凭据: async () => (装("飞书") ? 飞书登录凭据() : null),
    飞书推送开着: async () => (装("飞书") ? 飞书推送开着() : false),
    推送凭据: async () => (装("飞书") ? 推送凭据() : null),
    /** 这一次写入是不是从飞书消息点出来的 */
    从飞书写入中: () => 装("飞书") && !!写入记号.getStore(),
    /** 和写跟进同一个事务；出错照抛，整笔退回 */
    记入站编号: async (...参: Parameters<typeof 记入站编号>) => { if (用("飞书")) await 记入站编号(...参); },
    /** 没装飞书 = 只认「谁 + 卡的内容」，和平时那一支一个字不差 */
    卡键of: (...参: Parameters<typeof 卡键of>) => (装("飞书") ? 卡键of(...参) : `${参[0]}:${JSON.stringify({ ...参[1], 现值: undefined })}`),
  };
}
export const 服务端零散口 = 服务端零散口of();
