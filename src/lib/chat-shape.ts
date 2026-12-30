/**
 * 粘进框里的是不是一段聊天（T-1643）。首页和记沟通的框共用这一份。只看形状不看内容：
 * WhatsApp 导出（消息头认得出），或三行以上、六十字以上（微信多选复制）。纯函数，页面可引。
 */
import { 像WhatsApp } from "./enterprise/chat-export";

export const 像一段聊天 = (文: string): boolean =>
  像WhatsApp(文) || (文.split(/\r?\n/).filter((l) => l.trim()).length >= 3 && 文.trim().length >= 60);

/** 记沟通的框：粘了要不要问「按聊天整理」 */
export const 要问聊天 = (文: string, 态: { aiEnabled: boolean; 已用完: boolean; 视图中: boolean; 只读: boolean }): boolean =>
  态.aiEnabled && !态.已用完 && !态.视图中 && !态.只读 && 像一段聊天(文);
