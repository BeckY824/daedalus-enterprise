/**
 * 建议回复（T-0660）的纯判断：聊天里最后一句是不是我方说的；草稿里哪些数字是模型自己编的。
 */
import { 消息头, 说话人, 字段名 } from "../enterprise/wizard-prefill";

/** 认不出说话人（如显示的是微信昵称）回 false：照常去拟，提示词里让模型回空 */
export function 最后是我方(原文: string, 我名: string): boolean {
  const 名们 = ["我", "我方", "本人", 我名].map((x) => x.trim()).filter(Boolean);
  let 是 = false;
  for (const 行 of 原文.split(/\r?\n/)) {
    const 头 = 行.trim().match(消息头)?.[1] ?? 行.trim().match(说话人)?.[1];
    if (头 && !字段名.test(头)) 是 = 名们.some((n) => 头 === n || (n.length > 1 && 头.startsWith(n)));
  }
  return 是;
}

type 类 = "价格" | "时间" | "数字";
type 数 = { 起: number; 长: number; 值: string; 类: 类 | null };

const 汉 = "零一二两三四五六七八九十百千万亿半";
const 字值: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const 位值: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000, 亿: 100000000 };

/** 「三万五」「两百」「1.5万」这类写法折成数值，好跟聊天里的另一种写法对上 */
function 数值(s: string): number {
  const 阿 = s.match(/^(\d+(?:\.\d+)?)(.*)$/);
  if (阿) {
    let n = Number(阿[1]), 位 = 1;
    for (const c of 阿[2]) {
      if (c in 位值) n *= (位 = 位值[c]);
      else n += (Number(c) * 位) / 10; // 「2万8」
    }
    return n;
  }
  let 总 = 0, 节 = 0, 个 = 0, 末位 = 1;
  for (const c of s) {
    if (c === "半") { 个 += 0.5; continue; }
    if (c in 字值) { 个 = 字值[c]; if (c === "零") 末位 = 1; continue; }
    const 位 = 位值[c];
    if (位 >= 10000) { 总 = (总 + 节 + 个) * 位; 节 = 0; }
    else 节 += (个 || 1) * 位;
    个 = 0;
    末位 = 位;
  }
  return 总 + 节 + (末位 >= 100 ? (个 * 末位) / 10 : 个);
}

const 钱单位 = "元|块钱|块|美元|美金|欧元|折";
const 时单位 = "个工作日|工作日|个星期|个礼拜|个月|个小时|小时|分钟|天|周|年|月|号|日|点";
const 阿数 = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const 率单位 = "个点";
const 样 = new RegExp(
  [
    String.raw`(?<周>(?:周|星期|礼拜)[一二三四五六日天])`,
    String.raw`百分之(?!百)(?<率>${阿数}|[${汉}]+)`,
    String.raw`(?<符>[¥￥$]\s?)?(?<阿>${阿数})(?:(?<千>[kK])(?![A-Za-z]|\s?(?:屏|分辨|画质|清晰|高清|摄像))|(?<倍>[十百千万亿]+(?:\d(?![\d.]))?)?(?:\s?(?<尾>${率单位}|${钱单位}|${时单位}|%|成))?)`,
    // 汉字数带单位，或是「三千八」这种带百千万的才算数（「一下」「一起」不是），在 找数 里筛
    String.raw`(?<![第统唯同之万])(?<汉数>[${汉}]+)(?<汉尾>${率单位}|${钱单位}|${时单位}|成)?(?![一-龥]?般)`,
  ].join("|"),
  "g",
);
const 钱尾 = new RegExp(`^(?:${钱单位})$`);
const 时尾 = new RegExp(`^(?:${时单位})$`);

const 量词 = /^[多余来]?\s?(?:台|套|个|件|人|家|次|张|只|条|批|箱|米|吨|公斤|页|位|份|款|种|分)/;
// 「单价」「一共」在数前面，「一台」「/套」「含税」在数后面
const 价前 = /(?:价格?|报价?|费用?|钱|预算|一共|总共|合计|总计|卖|收|每[台套个件]|一[台套件])(?:是|为|在|大概|约|要)?[ \t:：]*$/;
const 价后 = /^\s?(?:(?:一|每|[/／])[台套个件]|含税)/;
const 时段前 = /(?:上午|下午|早上|晚上|中午|凌晨|明早|今晚)$/;

const 半角 = (s: string) => s.replace(/[０-９．％]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

function 找数(文: string): 数[] {
  const 出: 数[] = [];
  for (const m of 文.matchAll(样)) {
    const g = m.groups!;
    const 起 = m.index, 长 = m[0].length;
    if (g.周) { 出.push({ 起, 长, 值: `周${g.周.slice(-1).replace("天", "日")}`, 类: "时间" }); continue; }
    // 型号（A3、5G）和行首序号（「1. 」「2、」）不是报数
    if (g.阿 && !g.符 && !g.倍 && !g.尾) {
      if (/[A-Za-z]/.test((文[起 - 1] ?? "") + (文[起 + 长] ?? ""))) continue;
      if (/(?:^|\n)[ \t]*$/.test(文.slice(0, 起)) && /^(?:[.、)）](?!\d))/.test(文.slice(起 + 长))) continue;
    }
    if (g.率) { 出.push({ 起, 长, 值: String(数值(g.率.replace(/,/g, ""))), 类: "数字" }); continue; }
    const 尾 = g.尾 ?? g.汉尾 ?? "";
    let 汉数 = g.汉数, 实长 = 长;
    const 前 = 文.slice(Math.max(0, 起 - 6), 起);
    if (汉数) {
      // 「三千八一台」的「一」是后面「一台」的
      if (!尾 && /[一二两三四五六七八九百千万亿]一$/.test(汉数) && 量词.test(文.slice(起 + 长))) { 汉数 = 汉数.slice(0, -1); 实长 -= 1; }
      // 固定说法：万一、这两天、过两天、半天、一点、两点说明
      if (文.startsWith("万一", 起)) continue;
      if (汉数 === "半" && 尾 === "天") continue;
      if (汉数 === "两" && 尾 === "天" && /[这那过前头]$/.test(前)) continue;
      if ((汉数 === "一" || 汉数 === "两") && 尾 === "点" && !时段前.test(前)) continue;
      if (!尾) {
        if (!/[百千万亿]/.test(汉数) || !/[一二两三四五六七八九十]/.test(汉数)) continue;
        if (!/[万亿]/.test(汉数) && 量词.test(文.slice(起 + 实长))) continue;
      }
    }
    // 「五个点返点」是报数，「还有一个点」不是
    if (尾 === 率单位 && !/返|佣|扣|让利|优惠|降|税|利润|提成/.test(前 + 文.slice(起 + 长, 起 + 长 + 6))) continue;
    const 串 = g.阿 ? g.阿.replace(/,/g, "") + (g.倍 ?? "") : 汉数!;
    let 类: 类 | null = g.符 || 钱尾.test(尾) ? "价格" : 时尾.test(尾) ? "时间" : 尾 ? "数字" : null;
    const 后 = 文.slice(起 + 实长);
    // 没带单位的：不是在数东西，且写着 k、百千万，或紧挨着价钱的字，就是价格
    if (!类 && !量词.test(后) && (g.千 || /[百千万亿]/.test(串) || 价前.test(前) || 价后.test(后))) 类 = "价格";
    出.push({ 起, 长: 实长, 值: String(数值(串) * (g.千 ? 1000 : 1)), 类 });
  }
  return 出;
}

const 消息时间 = /(?:(?:\d{2,4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?\s+)?\d{1,2}[:：]\d{2}(?::\d{2})?\s*$/;

/** 草稿里的数字，聊天和资料里都没有的换成空位，由销售自己填 */
export function 编数换空位(草稿: string, 依据: string): string {
  // 消息头里的时间不是依据
  const 净依据 = 半角(依据).split(/\r?\n/).map((行) => (消息头.test(行.trim()) ? 行.replace(消息时间, "") : 行)).join("\n");
  const 有 = 找数(净依据);
  const 文 = 半角(草稿);
  let 出 = "", 到 = 0;
  for (const n of 找数(文)) {
    // 价格只认依据里的价格
    if (有.some((y) => y.值 === n.值 && (n.类 === "价格" ? y.类 === "价格" : !y.类 || !n.类 || y.类 === n.类))) continue;
    出 += `${草稿.slice(到, n.起)}〔${n.类 ?? "数字"}〕`;
    到 = n.起 + n.长;
  }
  return 出 + 草稿.slice(到);
}
