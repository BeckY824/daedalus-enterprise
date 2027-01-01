/**
 * T-0814：飞书卡上人点了确认才写成的沟通，同手动记沟通补项目画像（人已确认，不看「写入前确认」；自动填入关着不请模型）。
 * 写成的卡先回，补完再换卡；出错只当没补，不影响已写成的沟通。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import type { SessionUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 沟通后补画像, type 已填回执 } from "@/lib/project/follow-autofill";
import { 画卡, 更新卡, 读卡片态, 带上态, 搜索页链接, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";

const prisma = 包库("飞书");

const 会写沟通的 = ["write", "pick", "contact"];

const 已填话 = (填: 已填回执): string => {
  const 尾 = 填.可撤 ? "不对的话在操作记录里逐项退回" : 填.推进 ? "已按规则推进，这次自动填入不能撤销，要改去项目画像里改" : "这次自动填入不能撤销，要改去项目画像里改";
  return `已填进项目「${填.项目名}」画像：${填.画像项.map((x) => `${x.名}（—→${x.新文}）`).join("、")}；${尾}${填.节点变了 ? "；节点刚变过，这次只填字段、没有推进" : ""}。`;
};

export async function 写后补画像(入站id: string, act: string, 态: { 模式: string; 终?: string }, 我: SessionUser, 依赖: 发卡依赖): Promise<void> {
  if (!会写沟通的.includes(act) || 态.模式 !== "已写入" || 态.终) return;
  try {
    const 跟进id = (await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { followUpId: true } }))?.followUpId;
    if (!跟进id) return;
    const 项目id = (await 读沟通原文("飞书").followUpProject.findUnique({ where: { followUpId: 跟进id }, select: { projectId: true } }))?.projectId;
    if (!项目id) return;
    const { 已填 } = await 沟通后补画像(我, await getBusiness(), 项目id, 跟进id, Date.now(), true);
    if (!已填) return;
    // 等模型时别的点击可能改过卡：按库里现在的态接上这一句；已撤销等终态的卡不动
    for (let k = 0; k < 4; k++) {
      const 底 = (await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } }))?.draftJson ?? null;
      const 现 = 读卡片态(底);
      if (!底 || !现 || 现.终) return;
      const 新 = { ...现, 已填话: 已填话(已填) };
      const r = await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, draftJson: 底 }, data: { draftJson: 带上态(底, 新) } });
      if (r.count !== 1) continue;
      await 更新卡(新, 画卡(新, [], 搜索页链接()), 依赖);
      return;
    }
    console.warn(`[feishu-card-autofill] 画像已补，卡上那句没写进去 id=${入站id}`);
  } catch (e) {
    console.warn(`[feishu-card-autofill] 自动填入没跑成 id=${入站id} ${e instanceof Error ? e.message : ""}`);
  }
}
