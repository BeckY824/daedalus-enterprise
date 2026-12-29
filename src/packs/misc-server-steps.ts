/** 装配层：只在服务端用的零散口（解耦，T-1706）。浏览器代码要的放 misc-steps.ts，别混（会把查库代码带进浏览器）。顶层不许调用口 */
import { 装着 } from "./installed";
import { 飞书登录凭据 } from "@/lib/enterprise/feishu-login";
import type { 包名 } from "@/lib/pack-slots";

export function 服务端零散口of(装: (包: 包名) => boolean = 装着) {
  return {
    /** 没装飞书 = 没接飞书登录，照旧谁都能用密码登 */
    飞书登录凭据: async () => (装("飞书") ? 飞书登录凭据() : null),
  };
}
export const 服务端零散口 = 服务端零散口of();
