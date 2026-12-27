/** 首页 AI 建线索：认卡上的渠道 / 渠道触点（apply.ts 建成项目 用） */
import { 录入渠道们, 认打码渠道 } from "@/lib/enterprise/channel-main";
import { 认渠道, 候选说明 } from "@/lib/enterprise/channel-match";
import { 认渠道触点 } from "@/lib/enterprise/touchpoint";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 有打码样子 } from "@/lib/enterprise/name-restore";

export async function 认卡上渠道(source: string, meId: string) {
  // 认渠道排在查重前面：查重的重复咨询分支会把来源写进沟通和待补建记录，要交认出的原名（T-1200）
  // 企业版新建线索要选渠道：卡上只有来源一格，按整名 / 只含一个渠道名 / 竖线前平台前缀唯一来认（lib/enterprise/channel-match.ts，卡片预选同一个函数），对上多个不猜
  // 历史渠道（P-渠道-06）只承载历史客户、主渠道停用了的子渠道（P-渠道-13）也不能选：AI 新建线索同样不认（可选渠道条件，和新建的渠道下拉同一个）
  // 只有主渠道（没有子渠道）的也认：按主渠道名对，对上的是占位 id，建档向导里落成子渠道名留空的那条渠道（channel-main.ts 落到渠道）
  const 渠道们 = await 录入渠道们();
  // 渠道和渠道触点至少一个（P-渠道-08）：卡上来源一字不差是触点（公司资源 / 客户介绍），又没有同名渠道，就主渠道留空、记触点
  const 卡上触点 = 认渠道触点(source);
  const 触点 = 卡上触点 && !渠道们.some((c) => c.name === 卡上触点) ? 卡上触点 : null;
  let { 渠道, 候选 } = 触点 ? { 渠道: null, 候选: [] } : 认渠道(source, 渠道们);
  if (!触点 && 有打码样子(source)) ({ 渠道, 候选 } = await 认打码渠道(source, 渠道们, meId)); // 看不到完整号的人，卡上下拉给的是打码名（T-1200）
  const 渠道不行 = async () => {
    const 打 = await 名字打码器(meId); // 报错里的候选名也按看的人打码
    return {
      ok: false as const,
      error: 候选.length > 1
        ? `卡上的渠道「${source}」对上了好几个渠道（${候选说明(候选.map((c) => ({ name: 打.名(c.name, c.id) })))}）：请在卡上重新选渠道`
        : `卡上的渠道「${source}」对不上启用中的渠道：请在卡上重新选渠道`,
    };
  };
  return { 渠道, 触点, 渠道不行 };
}
