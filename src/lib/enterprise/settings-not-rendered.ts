/** 服务端算「本版不渲染的设置项」：设置页和顶部全局搜索共用（T-1120） */
import { 判断可用 } from "@/lib/jev/client";
import { 接收日历开着 } from "./receive-tier";
import { 停表开着 } from "./stop-clock-settings";
import { 本版不渲染项 } from "./settings-registry";
import { 不能接的原因 } from "@/lib/mcp/ent-keys";

/** 能改设置：导入认列那一块只给能改设置的人（查自动判断 本机说了算） */
export async function 不渲染设置项(企业版: boolean, 能改设置: boolean, userId?: string): Promise<string[]> {
  return 本版不渲染项({ 外部AI可接: 企业版 && !!userId && !(await 不能接的原因(userId)),  企业版, 停表开: 企业版 && (await 停表开着()), 接收日历开: 企业版 && 接收日历开着(), 认列可用: 能改设置 && 判断可用() });
}
