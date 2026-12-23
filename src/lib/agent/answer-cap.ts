import { 别线公海没算句 } from "./pool-line-note";

/**
 * 最终回答的输出上限，和真写满时怎么说（T-0891 实操带出）。
 *
 * max_tokens 是「思考 + 正文」共用的。原来 1800：真模型写 1200–1500 字，光思考就用 519–1838，正文常被挤断。
 * 6000 = 1500 字正文约 1100（表格多时到 1800）+ 思考留到量到的最多一次的两倍多。
 * 模型被认出会思考时 llm.ts 还会再加 2500，所以实际最多发 8000（见 回答封顶）：
 * 按量到的每秒 97–128 个，写满 8000 要 63–83 秒，在回答那一趟的 120 秒总时限以内。
 * 只是上限，短回答用多少算多少，不会因此变贵。
 */
export const 回答上限 = 6000;

/** 第一步没查数就先写出来的草稿（人看不到）超过这么多字就不放回对话里：模型会当成已经说过，从草稿后面接着写 */
export const 草稿最长 = 200;

/** 8000 是真模型试过能正常返回的数；上游嫌大（上限更小的模型）就退回原来的 1800 再试一次 */
export const 回答封顶 = { 最多: 8000, 被拒退回: 1800 };

/** 写满上限时接在正文后面的那句（正文照留） */
export const 写满话 = "回答太长，先写到这里，可以让我接着写。";

/**
 * 上一轮回答带进上文时只留 上限 个字。平常留开头。
 * 写满的那轮留「开头三分之一 + … + 末尾」：开头是结论和口径，末尾是断在哪（说「接着写」要用）；我们自己加的写满话去掉，免得模型照抄。
 * 写满话后面最多还会再补一段固定提示（api/ai/stream 的「没有写入」），那段留着。
 */
export function 收上文答(答: string, 上限: number): string {
  const a = 答.trim();
  const 记号 = `\n\n${写满话}`;
  const i = a.lastIndexOf(记号);
  const 补 = i < 0 ? "" : a.slice(i + 记号.length);
  if (i < 0 || !/^(\n\n[^\n]+)?$/.test(补)) return a.slice(0, 上限);
  const 文 = a.slice(0, i);
  const 可用 = 上限 - 补.length;
  const 头 = Math.floor(上限 / 3);
  if (文.length <= 可用) return 文 + 补;
  return 可用 > 头 + 1 ? `${文.slice(0, 头)}…${文.slice(头 + 1 - 可用)}${补}` : a.slice(0, 上限);
}

/** 接着写时放宽到多少字：问句给全（要写几块、每块多少字都在里面），断掉的那一答给到写满时最长的一万字出头 */
export const 接写上限 = { 问: 1000, 答: 12_000 };

/** 这句话是不是让接着写（短句才算，免得「继续跟进这位客户吗」这类正常问题也当成接着写） */
export const 要接着写 = (问: string): boolean => {
  const s = 问.trim();
  return s.length <= 60 && (/^(那|好的?|可以|行|请|麻烦)?[，,\s]*你?再?(接着|继续)(往下|上面的?|刚才的?)?(写|说|讲|列|输出|吧|。|！|!|$)/.test(s) || /往下写|没写完|剩下的.{0,6}写/.test(s));
};

/** 写满的那一答去掉程序补在后面的话，只剩模型自己写的；没写满 = null */
function 写满正文(答: string): string | null {
  const a = 答.trim();
  const 记号 = `\n\n${写满话}`;
  const i = a.lastIndexOf(记号);
  if (i < 0 || !/^(\n\n[^\n]+)?$/.test(a.slice(i + 记号.length))) return null;
  const 文 = a.slice(0, i).trimEnd();
  return 文.endsWith(别线公海没算句) ? 文.slice(0, -别线公海没算句.length).trimEnd() : 文;
}

/**
 * 收整段上文。平常每轮照 单问 / 单答 截；上一答写满了、这次又让接着写时：
 *   - 那一答给全文并标 断（run.ts 拼提示词时说清没写完、从哪接），只给头尾模型会以为已经写完；
 *   - 一路「接着写」往回找到最早那句要求，问句都给全。
 */
export function 收上文们(轮: { q: string; a: string }[], 问: string, 单问: number, 单答: number): { q: string; a: string; 断?: true }[] {
  const 出: { q: string; a: string; 断?: true }[] = 轮.map((x) => ({ q: x.q.trim().slice(0, 单问), a: 收上文答(x.a, 单答) }));
  const 末 = 轮.length - 1;
  const 文 = 末 >= 0 && 要接着写(问) ? 写满正文(轮[末].a) : null;
  if (!文) return 出;
  const 头 = Math.floor(接写上限.答 / 3);
  出[末] = { q: "", a: 文.length <= 接写上限.答 ? 文 : `${文.slice(0, 头)}…${文.slice(头 + 1 - 接写上限.答)}`, 断: true };
  for (let i = 末; i >= 0; i--) {
    出[i].q = 轮[i].q.trim().slice(0, 接写上限.问);
    if (!要接着写(轮[i].q) || i === 0 || 写满正文(轮[i - 1].a) === null) break;
  }
  return 出;
}
