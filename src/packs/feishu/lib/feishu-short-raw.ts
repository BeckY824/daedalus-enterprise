/**
 * 飞书转来的聊天「原文太短」（271-5）：纪要写得再长，按原文判（242-1）它也不算有效沟通；
 * 二期三条（凑字 / 敷衍短句 / 重复上一条 / 整词重复）之外，「太短 / 占位词」原本不弹，飞书转来的聊天要弹，并说清「聊天原文不足 N 个字」。
 * 页上弹窗（页上挑客户写入）与飞书卡上那一句（选客户写入、直写成功）共用 未计入判；网页表单不走这里。不看真实今天。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 短沟通提示 } from "@/lib/enterprise/tri-state-detail";
import { 中文字数, 英文单词数, 去说话人, 门槛of, 无效原因话, 无效沟通原因of, 二期无效原因, type 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";

/** 没读出文字（正文是占位句、没补够字、附件也不算有效）：页上弹窗和卡上同一句 */
export const 没读出未计入话 = "没读出文字，这条不算有效沟通；可以补上聊了什么";
async function 没读出不算有效(跟进id: string): Promise<boolean> {
  const f = await 看全部(() => 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true, createdAt: true } }));
  if (!f?.content.includes(没读出占位句)) return false;
  const 词 = await 读占位词();
  const 附 = (await 读沟通附件们([跟进id], 词)).get(跟进id);
  return 无效沟通原因of(f.content, { 占位词: 词, 写入: f.createdAt, 附件: 附 }) !== null;
}
import type { 卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 没读出占位句 } from "@/lib/biz-core/feishu-raw-note";

const prisma = 包库("飞书");

/** 有聊天原文、按原文判「太短 / 占位词」、且去掉说话人后不够门槛 = 原文不足的门槛字数；否则 null */
export async function 原文不足字数(跟进id: string): Promise<number | null> {
  const f = await 看全部(() => 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true, createdAt: true } }));
  if (!f) return null;
  const 词 = await 读占位词();
  const 附 = (await 读沟通附件们([跟进id], 词)).get(跟进id);
  const 原文 = 附?.原文;
  if (!原文?.trim()) return null;
  const 因 = 无效沟通原因of(f.content, { 占位词: 词, 写入: f.createdAt, 附件: 附 });
  if (因 !== "太短" && 因 !== "占位词" && 因 !== "空") return null; // 空 = 只有没读出字的图片
  const 门 = 门槛of({ 占位词: 词, 写入: f.createdAt });
  const 净 = 去说话人(原文);
  return 中文字数(净) < 门.字 && 英文单词数(净) < 门.词 ? 门.字 : null;
}

/** 挂完附件后按库里现状判：这条跟进现在算有效沟通吗（查不到 = null，不当「算有效」） */
export async function 现状算有效(跟进id: string): Promise<boolean | null> {
  const f = await 看全部(() => 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true, createdAt: true } }));
  if (!f) return null;
  const 词 = await 读占位词();
  const 附 = (await 读沟通附件们([跟进id], 词)).get(跟进id);
  return 无效沟通原因of(f.content, { 占位词: 词, 写入: f.createdAt, 附件: 附 }) === null;
}

/** 这条跟进挂着聊天原文时按现状给出不算有效的原因（算有效 = 因 null）；没挂原文 / 查不到 = null */
export async function 挂着原文的判(跟进id: string): Promise<{ 因: 无效沟通原因 | null } | null> {
  const f = await 看全部(() => 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true, createdAt: true } }));
  if (!f) return null;
  const 词 = await 读占位词();
  const 附 = (await 读沟通附件们([跟进id], 词)).get(跟进id);
  if (!附?.原文?.trim()) return null;
  return { 因: 无效沟通原因of(f.content, { 占位词: 词, 写入: f.createdAt, 附件: 附 }) };
}

/** 这条已存但不算有效沟通：先照旧判二期；没有结果再看原文太短 */
export async function 未计入判(跟进id: string): Promise<{ 未计入: 无效沟通原因; 原文不足?: number; 没读出?: true } | null> {
  const 因 = await 短沟通提示(跟进id).catch(() => null);
  if (因 && 二期无效原因.includes(因)) return { 未计入: 因 };
  const 字 = await 原文不足字数(跟进id).catch(() => null);
  if (字 !== null) return { 未计入: "太短", 原文不足: 字 };
  return (await 没读出不算有效(跟进id).catch(() => false)) ? { 未计入: "空", 没读出: true } : null;
}

/** 卡上那一句（飞书没有弹窗）：判不出 / 算有效 = 不写 */
export async function 未计入话of(跟进id: string): Promise<{ 未计入话?: string }> {
  const 果 = await 未计入判(跟进id).catch(() => null);
  if (!果) return {};
  if (果.没读出) return { 未计入话: 没读出未计入话 };
  const 因话 = 果.原文不足 !== undefined ? `聊天原文不足 ${果.原文不足} 个字` : 无效原因话[果.未计入];
  return { 未计入话: `这条已保存，但不算有效沟通（${因话}），不会重置超时计时` };
}

/** 挂完附件、改完内容 / 删完附件后按库里现状重算一次：现在算有效就去掉那句，仍不算就留 / 补上 */
export async function 重算未计入话(态: 卡片态, 跟进id: string): Promise<卡片态> {
  const { 未计入话: _旧, ...余 } = 态;
  void _旧;
  return { ...余, ...(await 未计入话of(跟进id)) };
}
