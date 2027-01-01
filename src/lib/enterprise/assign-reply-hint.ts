/**
 * 分配时「指定回复时间」那格下面的灰字（T-1145，E-1137 四-2）：不填的话销售最晚什么时候要回。
 * 时刻和超时转引擎同一套函数现算（reply-overdue.ts 的首条口径，停表接管时按停表估），只读不写。
 */
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织于 } from "@/lib/biz-core/org";
import { 刷新公司自定日, 在途算 } from "@/lib/biz-core/cn-workday";
import { 读周末钟 } from "./weekend-clock";
import { 超时自动转开着, 首条口径, 市场自留, 是销售 } from "./reply-overdue";
import { 首条提醒到期, 首条转出到期 } from "@/lib/biz-core/overdue-clock";
import { 北京墙钟转时刻, 截止钟点话 } from "@/lib/project-core/time-fields";

export async function 算分配回复提示(
  p: { ownerId?: string | null; 定时?: string | null; 我id: string },
  现在: Date = new Date(),
): Promise<string | null> {
  if (!有规矩("线索分配") || !(await 超时自动转开着())) return null;
  await 刷新公司自定日();
  const org = await 读组织于(prisma);
  const 人 = p.ownerId || "";
  // 不是销售的人指定给自己：引擎不计时、不转，不出字
  if (人 && 人 === p.我id && !是销售(org, 人)) return null;
  // 市场成员指定给自己 = 自留，不会转走
  if (人 && 市场自留(org, { ownerId: 人, creatorId: p.我id })) return null;
  const 定 = p.定时 ? 北京墙钟转时刻(p.定时) : null;
  const 起 = 定 && 定.getTime() > 现在.getTime() ? 定 : 现在;
  // 还没选接手人（含自动分配）按默认工作时间算
  const 认人 = 人;
  let 提醒: Date | null = null;
  let 转: Date | null = null;
  const 停起 = 认人 ? await (await import("./stop-clock-settings")).读停表接管(现在, true) : null;
  if (停起) {
    const r = await (await import("./stop-clock-settings")).停表该做(认人, { 按分配: true, since: 起, overdueAt: null, overdue2At: null, 夜里照常: false }, 现在, 停起, true);
    if (r) {
      if (!r.到点 || !r.收回) return null; // 这位停表中走不满：不给时刻
      [提醒, 转] = [r.到点, r.收回];
    }
  }
  if (!提醒 || !转) {
    const 钟 = await 读周末钟(现在);
    [提醒, 转] = 在途算(起, () => {
      const k = 认人 ? 首条口径(钟, 认人, { since: 起, overdueAt: null }) : { since: 起, 休息日照常: false };
      const 到 = 首条提醒到期(k.since, k.休息日照常);
      return [到, 首条转出到期({ overdueAt: 到 }, k.休息日照常)] as const;
    });
  }
  return `不填的话，销售最晚 ${截止钟点话(提醒, 现在)} 前没回会收到提醒，${截止钟点话(转, 现在)} 还没回就转给下一位`;
}
