/**
 * 首页和麦麦聊久了带哪些上文（T-1829）。浏览器和服务端共用，纯函数，不另调模型。
 * 最近几轮照原样；更早的带「本人说过的话」，麦麦的答只留开头；整段超了按 收带上文 里的顺序减。
 * 接着写（断、长）那套还在 answer-cap.ts。
 */
import { 找接写链, 挑上文轮, 收上文们, 收上文答, 写完还接着写, 接写上限 } from "./answer-cap";

export const 带法 = { 近轮: 8, 近问: 1000, 近答: 1200, 早轮: 60, 早问: 600, 早答: 120, 总: 16_000 };
const 最多轮 = 带法.近轮 + 带法.早轮;
/** 一条伪造的超长上文先砍到这么长再做别的处理；真的一答到不了 */
const 原文封顶 = 接写上限.答 * 3;

export type 带的轮 = { q: string; a: string; 断?: true; 已完?: true; 长?: string; 早?: true; 序?: number };
type 问答 = { q: string; a: string; 序: number };

/** 长的话（粘进来的聊天记录）留头留尾：要求常写在开头或末尾 */
export function 留头尾(s: string, 限: number): string {
  if (s.length <= 限) return s;
  const 头 = Math.floor(限 / 2);
  return `${s.slice(0, 头)}…${s.slice(s.length - (限 - 头 - 1))}`;
}

/** 浏览器那头：挑轮、每条先收短。接着写那一路的原文不动，服务端要靠答末尾那句认出写满了 */
export function 挑带上文(轮: readonly { q: string; a: string }[], 问: string): { q: string; a: string; 序: number }[] {
  const 带 = 挑上文轮(轮.map((x, i) => ({ q: x.q, a: x.a, 序: i + 1 })), 问, 最多轮);
  const 链 = new Set(找接写链(带, 问)?.链);
  if (写完还接着写(带, 问, 带法.近答)) 链.add(带.length - 1); // 写完的长稿也给全，服务端好说清已经写完
  return 带.map((x, i) => {
    if (链.has(i)) return x;
    const 早 = i < 带.length - 带法.近轮;
    return { q: 留头尾(x.q.trim(), 早 ? 带法.早问 : 带法.近问), a: 收上文答(x.a, 早 ? 带法.早答 : 带法.近答), 序: x.序 };
  });
}

/** 查数、打听的问法，而且不带定主意、定规矩、改口、做选择的话：超长时先丢这种。拿不准的不算，宁可多带 */
const 是闲问 = (q: string): boolean =>
  /[?？吗呢]\s*$|多少|哪些|哪个|哪几|几个|几位|几家|查一?下|看一?下|看看|列一?下/.test(q) && !/别|不要|不用|记住|记一下|以后|定了|决定|就按|改成|改为|先不|只要|必须|我要|我想|我打算|换|还是|改|选|按|照|用|统一|先|[行好]吗|可以吗|对吗|行不行|好不好/.test(q);

/** 服务端那头：浏览器带来的一律当不可信输入，条数、每条、总长重新卡一遍 */
export function 收带上文(v: readonly unknown[], 问: string): 带的轮[] {
  let 上一序 = 0;
  const 轮: 问答[] = v
    .slice(-最多轮)
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .map((x) => ({ q: typeof x.q === "string" ? x.q.trim() : "", a: typeof x.a === "string" ? x.a : "", 序: x.序 }))
    .filter((x) => x.q && x.a.trim())
    .map((x) => {
      // 轮号只用来写「第几轮」和数漏了几轮：不是递增的正整数就顺着排
      上一序 = typeof x.序 === "number" && Number.isInteger(x.序) && x.序 > 上一序 && x.序 <= 10_000 ? x.序 : 上一序 + 1;
      return { q: 留头尾(x.q, 带法.近问), a: 留头尾(x.a, 原文封顶), 序: 上一序 };
    });
  const 收 = 收上文们(轮, 问, 带法.近问, 带法.近答);
  // 收上文们 会把断掉的那一答挪到最后，原文跟着挪，两边一一对上
  const 原 = [...轮];
  const 接 = 收.at(-1)?.断 ? 找接写链(轮, 问) : null;
  if (接) 原.push(...原.splice(接.断, 1));
  const 链 = new Set(接?.链.map((i) => 轮[i]));

  const 链序 = new Set([...链].map((x) => x.序));
  const 分段 = 收.length > 带法.近轮;
  let 出: 带的轮[] = 收.map((x, i): 带的轮 => {
    if (i >= 收.length - 带法.近轮) return 分段 ? { ...x, 序: 原[i].序 } : x;
    return { ...x, q: 链.has(原[i]) ? x.q : 留头尾(x.q, 带法.早问), a: 收上文答(原[i].a, 带法.早答), 早: true, 序: 原[i].序 };
  }).filter((x) => x.a);

  let 总 = 出.reduce((n, x) => n + x.q.length + x.a.length, 0);
  const 超 = () => 总 > 带法.总;
  const 改 = (x: 带的轮, k: "q" | "a", 新: string) => { 总 -= x[k].length - 新.length; x[k] = 新; };
  const 丢早 = (要丢: (x: 带的轮) => boolean) => {
    出 = 出.filter((x) => {
      if (!超() || !x.早 || 链序.has(x.序!) || !要丢(x)) return true; // 接着写那条链不丢：里头有原来要写什么
      总 -= x.q.length + x.a.length;
      return false;
    });
  };
  // 依次减：早先的答 → 最近几轮的长答 → 最早的闲问 → 早先本人的话 → 还超（接着写带着长稿）才动最近几轮
  for (const x of 出) if (超() && x.早) 改(x, "a", "");
  for (const x of 出.slice(0, -1)) if (超() && !x.早 && !x.断) 改(x, "a", 收上文答(x.a, 300));
  丢早((x) => 是闲问(x.q));
  丢早(() => true);
  for (const x of 出) if (超() && !x.断 && !x.已完) 改(x, "a", 收上文答(x.a, 带法.早答));
  for (const x of 出) if (超() && !x.断) 改(x, "q", 留头尾(x.q, 200));
  return 出;
}
