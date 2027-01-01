/**
 * 领取、重复咨询的话和两个纯函数：弹框（DedupeClaimKey、RepeatInquiryKey）和新建表单里的槽（PoolClaimMarket）共用。
 * 单独放：引它的地方不必把弹框连带引进来
 */
import { 主渠道入口前缀, 渠道显示名 } from "@/lib/enterprise/channel-main-core";

export const 查重领取说明 = "只能自动分配：领了直接按客户区域分给销售（不落在你名下），客户连项目一起给对方；这条沟通记在领到的项目上";
export const 查重领取新建说明 = "只能自动分配：领了另建一条线索项目（这次的渠道、对接人），连客户和原来的项目一起按客户区域分给销售（不落在你名下）；沟通记在新建的线索项目上。客户原来的来源、联系人不改";
export const 指定领取说明 = "选一位销售：客户连项目一起给对方（不落在你名下），这条沟通记在领到的项目上";
export const 指定领取新建说明 = "选一位销售：领了另建一条线索项目（这次的渠道、对接人），连客户和原来的项目一起给对方（不落在你名下）；沟通记在新建的线索项目上。客户原来的来源、联系人不改";
/** 带进来的渠道（向导给 id、AI 卡给渠道名）：在这次能选的里才带，认不出就空着让人选 */
export type 带进来的渠道 = { id?: string | null; 名?: string | null };
export function 认带进来的(带: 带进来的渠道 | null | undefined, 们: { id: string; name: string }[]): string | null {
  if (带?.id && (带.id.startsWith(主渠道入口前缀) || 们.some((c) => c.id === 带.id))) return 带.id;
  const 名 = 带?.名?.trim();
  if (!名) return null;
  const 中 = 们.filter((c) => c.name === 名 || 渠道显示名(c.name) === 名);
  return 中.length === 1 ? 中[0].id : null;
}

/**
 * 领成了凭票传附件：全传上回 null；没票 / 有没传上的回一句（领取照旧成了）。
 * 领完客户就归了接手的销售，领取人（渠运 / 市场管理）补不了（时间线不让传、项目页要负责人或记的人、没票 403）：叫他找负责人补传
 */
export async function 领后传附件(文件们: File[], 票: { followUpId: string; 票: string } | undefined, 接手人: string): Promise<string | null> {
  if (!文件们.length) return null;
  const 找谁 = `请让负责人 ${接手人} 在这条沟通上补传`;
  if (!票) return `领好了，截图 / 录音没传上：没拿到上传凭据，${找谁}`;
  const { 传沟通附件 } = await import("@/components/FollowAttachments");
  const 错 = await 传沟通附件(票.followUpId, 文件们, 票.票);
  if (!错.length) return null;
  return 错.length === 文件们.length
    ? `领好了，截图 / 录音没传上（${错[0]}），${找谁}`
    : `领好了，${文件们.length} 个截图 / 录音传上 ${文件们.length - 错.length} 个，${错.length} 个没传上（${错[0]}），${找谁}`;
}

export const 按规则分配提示 = "该线索按系统规则自动分配";
export const 指定分配提示 = "这位客户在公海，可以领取并指定给一位销售";

export const 出口C说明 = (负责人: string, 交销售 = false) =>
  交销售
    ? `客户负责人 ${负责人} 现在接不了新线索（账号停用、暂停接收或不是销售）：交了先不建线索，由他的直属上级手动指定一位销售跟进（没有直属上级就由系统管理员定），指定后才建线索（标「老客户重复咨询」），创建人记你、项目来源记这次的渠道，这次的沟通记在新线索上。客户的负责人、来源、联系人和原来的项目都不改；处理结果会通知你`
    : `在${负责人}名下新建一条线索（标「老客户重复咨询」，指定分配给对方、计入对方本月已分），进线索验证由对方判；创建人记你、项目来源记这次的渠道，这次的沟通记在新线索上。客户的负责人、来源、联系人和原来的项目都不改；建好后你在项目列表里能看到进度`;
