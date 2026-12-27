/**
 * 到账截图的文字行 → 给人看的候选（T-1182）。纯函数。
 * 只给建议：最多 3 个金额、2 个日期，各带它所在那一行的原文，人点「用这个」才填。拿不准的只列原文、不给数。
 */

export type 金额候选 = {
  /** null = 只列原文、不给「用这个」 */
  值: number | null;
  /** 只有紧挨着金额写明的币种才有；光一个 ¥ / $ 不算 */
  币: string | null;
  原文: string;
};
export type 日期候选 = { 值: string; 原文: string };
export type 收款认到 = {
  金额们: 金额候选[];
  日期们: 日期候选[];
  /** 有失败 / 处理中 / 审核 / 退款 / 预计一类字样，或没看到转账 / 付款 / 收款成功：只提醒，候选照列 */
  可疑: boolean;
};

const 不像到账 = /失败|失敗|未|没有成功|沒有成功|处理中|處理中|审核|審核|复核|覆核|退款|退回|退还|退還|返还|返還|退汇|撤销|撤銷|取消|关闭|關閉|待|预计|預計|预估|預估|将于|將於|\bfail|\bdeclin|\bpending|processing|\breview|refund|revers|cancel|reject|unsuccess|estimated|expected|will be|\bnot\b|n't\b/i;
const 到了 = /(?<![未不])(?:转账|轉賬|轉帳|付款|收款|支付|汇款|匯款)\s*成功|\b(?:payment|transfer)\s+(?:was\s+)?(?:successful|succeeded|completed)\b|\bsuccessful\s+(?:payment|transfer)\b/i;
/** 图上有万 / 千一类单位：认出的数对不上钱数，整张都不给「用这个」 */
const 带单位 = /\d\s*[万萬亿億千仟]|[万萬亿億千仟]\s*(?:元|美|港|日|欧|歐)|单位[^\n]{0,8}[万萬亿億千]|單位[^\n]{0,8}[万萬亿億千]|(?:人民币|人民幣|金额|金額)\s*[(:]?\s*[万萬亿億千]|thousand|million|billion|\d\s*[kKwWmM](?![A-Za-z])/i;

const 币名: [string, string][] = [
  ["人民币", "CNY"], ["人民幣", "CNY"], ["美元", "USD"], ["美金", "USD"], ["港币", "HKD"], ["港幣", "HKD"], ["港元", "HKD"], ["欧元", "EUR"], ["歐元", "EUR"],
  ["英镑", "GBP"], ["日元", "JPY"], ["新加坡元", "SGD"], ["新加元", "SGD"], ["澳元", "AUD"], ["加元", "CAD"], ["瑞士法郎", "CHF"],
];
const 代码 = "CNY|USD|EUR|GBP|JPY|HKD|AUD|CAD|SGD|CHF|NZD|KRW|RUB|AED|SAR|INR|THB|MYR|IDR|VND|PHP|BRL|MXN|TRY|ZAR|TWD|MOP";
const 中文币 = 币名.map(([k]) => k).join("|");
const 号 = String.raw`(?<![A-Za-z])(?:US|HK) ?\$|(?<![A-Za-z] ?)(?:A|C|S)\$|(?<![A-Za-z])(?:CN|JP) ?¥|€`;
const 前币 = new RegExp(`(${号}|(?<![A-Za-z])(?:${代码}|RMB)|${中文币})\\s*\\)?\\s*:?\\s*[+\\-−]?\\s*$`);
const 后币 = new RegExp(`^\\s*(€|(?:${代码}|RMB)(?![A-Za-z\\u4e00-\\u9fff])|${中文币})`);
const 号币: Record<string, string> = { "US$": "USD", "HK$": "HKD", "A$": "AUD", "C$": "CAD", "S$": "SGD", "CN¥": "CNY", "JP¥": "JPY", "€": "EUR", RMB: "CNY" };
const 记号币 = (t: string | undefined) => (t ? (号币[t.replace(/ /g, "")] ?? 币名.find(([k]) => k === t)?.[1] ?? t) : null);

const 月名 = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const 日期式 = new RegExp(
  `(20\\d\\d)\\s*[-/.年]\\s*(\\d{1,2})\\s*[-/.月]\\s*(\\d{1,2})日?|(?<![\\d.,])(\\d{1,2})[ -](${月名})[a-z]*\\.?,?[ -](20\\d\\d)|\\b(${月名})[a-z]*\\.? (\\d{1,2}),? (20\\d\\d)`,
  "gi",
);
/** 时:分(:秒)。紧挨着货币符号或别的数的不算时间（「¥500:00」是认错的小数点） */
const 时间式 = /(?<![¥$€\d.,:])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d.,:])/g;

const 金额标 = /金额|金額|到账|到賬|实付|实收|amount|total/i;
const 别的钱 = /余额(?!宝)|餘額|手续费|手續費|服务费|电报费|限额|额度|优惠|结余|balance|available|\bfees?\b|charges?|limit/i;
const 号码行 = /账号|賬號|账户|卡号|尾号|单号|订单号|流水|编号|account|reference/i;

const 两位 = (n: number) => String(n).padStart(2, "0");
function 成日(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${两位(m)}-${两位(d)}` : null;
}

export function 认收款(原行们: readonly string[]): 收款认到 {
  const 行们 = 原行们.map((x) => x.normalize("NFKC").trim()).filter(Boolean);
  const 全文 = 行们.join("\n");
  const 单位 = 带单位.test(全文);
  // 数字断行：行尾挂着小数点 / 逗号，或下一行从小数点开头
  const 断行 = 行们.some((x) => /\d\s*[.,。]$|^[.,。]\s*\d/.test(x));

  /** 这一行只有数和币种时，带上上一行（多半是标签） */
  const 原文of = (i: number) => {
    const 光 = !/[\u4e00-\u9fffA-Za-z]{2}/.test(行们[i].replace(new RegExp(`${代码}|RMB|${中文币}`, "g"), ""));
    return (光 && i > 0 ? `${行们[i - 1]} / ${行们[i]}` : 行们[i]).slice(0, 80);
  };

  const 日们: (日期候选 & { 序: number })[] = [];
  const 钱们: (金额候选 & { 序: number })[] = [];
  行们.forEach((行, i) => {
    const 原文 = 原文of(i);
    for (const m of 行.matchAll(日期式)) {
      const 后 = 行.slice(m.index + m[0].length);
      // 日子后面还粘着字母、数字，或隔一个空格又一位数（认错了）的不认
      if (/^[\dA-Za-z]|^ \d(?!\d?:)/.test(后)) continue;
      const 月 = (s: string) => 月名.split("|").indexOf(s.toLowerCase()) + 1;
      const 值 = m[1] ? 成日(+m[1], +m[2], +m[3]) : m[4] ? 成日(+m[6], 月(m[5]), +m[4]) : 成日(+m[9], 月(m[7]), +m[8]);
      const 序 = /预计|預計|预估|打印|expected|estimated/i.test(原文) ? 2 : /到账|到賬|入账|交易|转账|付款|transaction|value date/i.test(原文) ? 0 : 1;
      if (值 && !日们.some((x) => x.值 === 值)) 日们.push({ 值, 原文, 序 });
    }

    const 净 = 行.replace(日期式, " / ").replace(时间式, " / ");
    for (const m of 净.matchAll(/\d(?:[\dOolI]|[.,。:](?=[\dOolI])| (?=\d{3}(?!\d)))*/g)) {
      const 串 = m[0];
      const 前 = 净.slice(0, m.index);
      const 后 = 净.slice(m.index + 串.length);
      if (/^\s*(?:年|月|日|号|號|单元|楼|室|笔|次|%|个|张|:)/.test(后) || /[\d:]:$/.test(前)) continue;
      const 币a = 记号币(前.match(前币)?.[1]);
      const 币b = 记号币(后.match(后币)?.[1]);
      const 有记号 = !!(币a || 币b) || /[¥$€£₩₹]\s*[+\-−]?\s*(?:[lOI][.,]?)?$/.test(前);
      const 标 = 金额标.test(行) || (原文 !== 行 && 金额标.test(原文));
      const 像钱 = 有记号 || /[.,]\d{2}(?!\d)/.test(串) || /\d,\d{3}/.test(串) || 标;
      if (!像钱 || (!有记号 && (/^\d{9,}$/.test(串) || (号码行.test(行) && !标)))) continue;
      const 合规 = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(串) && !/(?<![A-Za-z])[lOI][.,]?$/.test(前);
      const 数 = 合规 ? Number(串.replace(/,/g, "")) : NaN;
      if (合规 && !(数 >= 0.01 && 数 <= 1e12)) continue;
      const 值 = 合规 && !单位 && !断行 ? 数 : null;
      const 币 = 币a && 币b && 币a !== 币b ? null : (币a ?? 币b);
      const 序 = 别的钱.test(原文) ? 3 : 金额标.test(原文) ? 0 : 有记号 ? 1 : 2;
      if (!钱们.some((x) => (值 === null ? x.原文 === 原文 : x.值 === 值 && x.币 === 币))) 钱们.push({ 值, 币, 原文, 序 });
    }
  });

  const 排 = <T extends { 序: number }>(a: T[], n: number) => [...a].sort((x, y) => x.序 - y.序).slice(0, n);
  return {
    金额们: 排(钱们, 3).map(({ 值, 币, 原文 }) => ({ 值, 币, 原文 })),
    日期们: 排(日们, 2).map(({ 值, 原文 }) => ({ 值, 原文 })),
    可疑: 不像到账.test(全文) || !到了.test(全文),
  };
}
