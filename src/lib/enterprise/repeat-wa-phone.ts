/**
 * 重复咨询（出口 C）的「外贸记 WhatsApp 要先有手机号」：按这次真会落库的那条线判，在换人、建线索、交上级之前（T-0958）。
 *  - 会按沉睡收回公海重新分：看那条现有线索的线；没填就是它的流转线（换上的新人就是按这条线挑的）
 *  - 负责人接不了、交上级指定：看待指定的线；客户、号码都看不出（null）不拦，指定后才定成外贸的由 补建后提醒补号 提醒
 *  - 新建线索：看 出口C的线（建项目写的就是它）
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { getBusiness } from "@/lib/business";
import { 读线部门 } from "./assign-eta";
import { 是项目线 } from "@/lib/biz-core/assign-line";
import { 超时转的线 } from "./flow-line-core";
import type { 客户参 } from "./repeat-sleep";
import { 沉睡会收回 } from "./repeat-inquiry-v1-run";
import { 出口C的线, 待指定线 } from "./repeat-inquiry";
import { 规则开着 } from "@/lib/biz-core/rules";
import type { 权限组织 } from "@/lib/biz-core/org";
import { notify } from "./notify";
import { 待补建栏链接 } from "./repeat-unbuilt";
import type { 未建线索记录 } from "@/lib/biz-core/unbuilt-record";
import { WhatsApp缺手机号, 挡缺手机号, 是WhatsApp } from "@/lib/biz-core/wa-need-phone";
import { 号没写加号话, type 缺手机号回 } from "@/lib/biz-core/wa-need-phone-text";

type 组织 = NonNullable<Awaited<ReturnType<typeof 权限组织>>>;

/** 不换人 = 沉睡支已经走过、没收回：只按新建 / 待指定的线判 */
export async function 出口C缺手机号(org: 组织, 我id: string, 客户: 客户参, 交销售: boolean, 沟通: { type?: string | null; method?: string | null }, 不换人 = false): Promise<缺手机号回 | null> {
  if (!是WhatsApp(沟通) || !(await 规则开着("WhatsApp要手机号"))) return null;
  const 参 = { 沟通, 记录人: 我id, customerId: 客户.id };
  if (!不换人) {
    const 项目 = 交销售 ? null : await 看全部(() => 沉睡会收回(我id, 客户.id));
    if (项目) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: 项目.id }, select: { bizLine: true, flowLine: true } }));
      const 线 = 是项目线(p?.bizLine) ? p!.bizLine : 超时转的线(org, await 读线部门(), p?.flowLine, 项目.ownerId);
      return 挡缺手机号({ ...参, projectId: 项目.id, 线: 线 ?? "内贸" });
    }
  }
  const 线 = 交销售 ? await 待指定线(org, 客户.salesOwnerId, 客户.id, 我id) : await 出口C的线(org, 客户.salesOwnerId, 客户.id, 我id);
  return 挡缺手机号({ ...参, 线: 线 ?? "内贸" });
}

/** 上级补建成外贸线索、当时那条 WhatsApp 沟通又没有号：不拦上级、沟通留着，给记录人（交的市场同事）发一条请他补号 */
export async function 补建后提醒补号(r: 未建线索记录, 沟通: { type?: string | null; method?: string | null }, 线索: { id: string; 名: string }, 线: "内贸" | "外贸" | null, 接手人名: string): Promise<void> {
  const 缺 = await WhatsApp缺手机号({ 沟通, 记录人: r.交的人.id, projectId: 线索.id, 线 });
  if (!缺) return;
  const 客户叫 = (await getBusiness()).customer;
  await notify([r.交的人.id], {
    kind: "重复咨询待补建", key: `repeat-unbuilt-phone:${线索.id}`, link: 待补建栏链接,
    title: `请补手机号：${r.客户编号}`,
    body: `你交的${客户叫} ${r.客户编号} 那次咨询已建成外贸线索「${线索.名}」，沟通方式是 WhatsApp，但${缺 === 号没写加号话 ? 缺 : `这位${客户叫}还没有手机号`}。请补上手机号，自己改不了的请 ${接手人名} 补`,
  });
}
