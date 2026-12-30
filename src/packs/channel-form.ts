/** 装配层：建客户时就地新建渠道（解耦，T-1707），浏览器里用；和 channel-steps.ts 分开，别把查库代码带进来。没装渠道：建不了，话照实说 */
import { 装着 } from "./installed";
import { saveChannel as 渠道saveChannel } from "@/app/(app)/channels/actions";

export const saveChannel = async (...参: Parameters<typeof 渠道saveChannel>): ReturnType<typeof 渠道saveChannel> => (装着("渠道") ? 渠道saveChannel(...参) : { ok: false, error: "渠道管理暂未开通" });
