/**
 * 飞书入站直写的回执：处理完一条转发消息，回一句话给发送人（5.1）。
 *
 *   - 复用 feishu-push 的发消息（令牌缓存、消息体、uuid 去重），不另写一套；
 *   - 只在「飞书直写」开着时回（入口已经判过，这里再判一次兜底）；
 *   - 发送失败只记日志，从不抛，不影响落表和写入；
 *   - 标题、正文发出前过 通知文字打码（客户名是号码 / 夹号码的不外露，同 feishu-push 推通知）；
 *   - 发起后不等结果（发消息没有超时，不能堵住入站串行队列），失败照样只记日志；
 *   - 同一条入站只回一次：进程内记着回过的入站 id，再带 uuid = 入站 id（飞书一小时内同 uuid 也只发一次）。
 */
import { 发飞书消息给, 完整链接 } from "@/packs/feishu/lib/feishu-push";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 回执标题, 回执待挑页路径 } from "@/packs/feishu/lib/feishu-receipt-text";

export type 回执发送 = (
  openId: string,
  m: { 标题: string; 正文: string; 链接: string | null; uuid: string },
) => Promise<unknown>;

const 回过 = new Set<string>();
const 回过上限 = 2000;

/** 测试用：清掉「回过」记录 */
export function 清回执记录() {
  回过.clear();
}

/** 回一句。链接 = 站内路径（可空），拼不出完整地址就不带链接 */
export async function 回执(
  入站id: string,
  openId: string,
  正文: string,
  选项: { 待挑页链接?: boolean; 链接路径?: string; 发?: 回执发送 } = {},
): Promise<void> {
  try {
    if (!飞书直写开着() || !openId.trim()) return;
    if (回过.has(入站id)) return;
    if (回过.size >= 回过上限) 回过.clear();
    回过.add(入站id);
    const 失败 = (e: unknown) =>
      console.warn(
        `[feishu-receipt] 回执没发出去 id=${入站id} ${e instanceof Error ? e.message : ""}`,
      );
    // 不 await 结果：发消息没有超时，等它会堵住入站串行队列里后面的消息
    void Promise.resolve()
      .then(() =>
        (选项.发 ?? 发飞书消息给)(openId, {
          标题: 通知文字打码(回执标题),
          正文: 通知文字打码(正文),
          链接: 完整链接(选项.链接路径 ?? (选项.待挑页链接 ? 回执待挑页路径 : null)),
          uuid: `rcpt-${入站id}`,
        }),
      )
      .catch(失败);
  } catch (e) {
    console.warn(
      `[feishu-receipt] 回执没发出去 id=${入站id} ${e instanceof Error ? e.message : ""}`,
    );
  }
}
