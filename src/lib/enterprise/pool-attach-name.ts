/**
 * 客户在公海时附件名里的号码打码（通话录音的文件名常带对方号码）：客户页、项目详情、飞书收件页、附件接口列表、下载下来的文件名同一把尺。
 * 只改给人看的名字，库里仍存原名。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 文件名打码 } from "@/lib/biz-core/notice-mask";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";

/** 名字末尾的扩展名（.3gp、.tar.gz、.3gp.zip）：每段最多 4 个字符、必须带字母、数字最多头尾各一个。138.1234.5678 的末段是号码，不算；账号至少 5 位，也不会被当成扩展名放过 */
const 扩展名 = /(?:[.．](?=[A-Za-z0-9]{1,4}(?:[.．]|$))\d?[A-Za-z]{1,4}\d?[A-Za-z]?)+$/;

/**
 * 先拆下扩展名（「13800001234.3gp」的 .3 紧挨号码，不拆会一起被打掉、文件打不开），剩下的先按文件名认（认得下划线、点号分段的号码），
 * 再按文字认一遍微信号、座机：不比原来飞书收件页打得少
 */
export const 公海附件名 = (name: string, 在公海: boolean): string => {
  if (!在公海) return name;
  const 尾 = 扩展名.exec(name)?.[0] ?? "";
  return 公海文字打码(文件名打码(name.slice(0, name.length - 尾.length)), true) + 尾;
};

export const 附件名公海码 = <T extends { name: string }>(们: T[], 在公海: boolean): T[] => (在公海 ? 们.map((a) => ({ ...a, name: 公海附件名(a.name, true) })) : 们);

type 挂着 = { id?: string; opportunityId?: string | null; leadId?: string | null; contactId?: string | null; projectId?: string | null; followUpId?: string | null };

/** 附件挂的那条记录现在的客户在不在公海。只拿来判打不打码（能不能看由调用方先认过），不看打开的人看不看得到 */
export async function 附件客户在公海(a: 挂着): Promise<boolean> {
  const 选 = { select: { customerId: true } } as const;
  const 行 = await 看全部(async () =>
    a.followUpId ? prisma.followUp.findUnique({ where: { id: a.followUpId }, ...选 })
      : a.projectId ? prisma.project.findUnique({ where: { id: a.projectId }, ...选 })
      : a.contactId ? prisma.contact.findUnique({ where: { id: a.contactId }, ...选 })
      : a.leadId ? prisma.lead.findUnique({ where: { id: a.leadId }, ...选 })
      : a.id ? prisma.entInvalidProof.findUnique({ where: { attachmentId: a.id }, ...选 }) : null);
  return !!行?.customerId && (await 在公海的客户们([行.customerId])).has(行.customerId);
}
