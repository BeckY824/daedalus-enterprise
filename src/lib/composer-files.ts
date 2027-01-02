/**
 * AI 输入框里选好还没发的附件（T-1789）。只放内存，不落本地存储：刷新整页就没了。
 *
 * 放模块级而不是组件 state：窗口跨过 767px 时输入框会重新挂一次，组件里的附件跟着丢。
 * 按「用户 + 会话范围（屏）」分开放，甲的、别的屏的看不到。
 * 换屏、换对话、删对话、退出换人时整份清掉（清附件）；清之前开始读的文件，读完也不再放回来（代）。
 */
/**
 * 问一句的时候带上一个文件。
 *
 * **文件不离开这台机器，除了被发给你选的那个模型。** 在浏览器里读成文本，
 * 跟着这一问发出去，不落库、不写磁盘、不进操作日志——所以「我的数据在我自己机器上」
 * 这句话在带文件提问时仍然成立。关掉这一问，内容就没了。
 *
 * 收**文本**：txt / md / csv / tsv / json / log。Excel 和 PDF 不收——
 * 它们要在客户端拖一个解析库进来，而解析出来的东西未必是人以为的那份
 * （合并单元格、多工作表、扫描件），不如让人自己另存成 csv，至少他知道发出去的是什么。
 *
 * 也收**图**（png / jpg / webp / bmp，2026-11-17 员工反馈「附件不支持截图」）：模型只收文字，
 * 所以图先过名片识别那套 OCR（lib/card-scan/ask-image.ts），认出的字当这份附件的文本。图只在识别时传到自己的服务器，服务器认完就丢；
 * 原件留在这台电脑的内存里（附件.原件），这一问建新线索时人可以勾选存成附件（11-18）
 */
export type 附件 = {
  name: string; text: string; size: number; 图?: boolean;
  /**
   * 图的原件（11-18 员工反馈「录入的时候添加不了截图」）：只在这台电脑的内存里，不发给模型、不进对话记录。
   * 这一问出了新线索卡、人在卡上勾了「存成这条线索的附件」，确认时才传成新线索首条沟通的附件（lib/card-scan/originals.ts 对话截图）
   */
  原件?: File;
};

const 仓 = new Map<string, { 屏: string; files: 附件[] }>();
const 屏代 = new Map<string, number>();
let 总代 = 0;
const 空: 附件[] = [];
const listeners = new Set<() => void>();

const 键 = (人: string, 屏: string) => `${人}\n${屏}`;

export const 订附件 = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const 读附件 = (人: string, 屏: string): 附件[] => 仓.get(键(人, 屏))?.files ?? 空;

/** 这一屏清过几回 */
export const 附件代 = (屏: string): number => 总代 + (屏代.get(屏) ?? 0);

/** 代 = 拿到写入口那一刻的 附件代：对不上说明中间清过，这次写入丢掉 */
export function 写附件(人: string, 屏: string, 代: number, 新: 附件[] | ((现: 附件[]) => 附件[])): void {
  if (代 !== 附件代(屏)) return;
  const files = typeof 新 === "function" ? 新(读附件(人, 屏)) : 新;
  if (files.length) 仓.set(键(人, 屏), { 屏, files });
  else 仓.delete(键(人, 屏));
  listeners.forEach((l) => l());
}

/** 清掉一屏的附件；不给屏 = 全清 */
export function 清附件(屏?: string): void {
  if (屏 === undefined) {
    总代++;
    仓.clear();
  } else {
    屏代.set(屏, (屏代.get(屏) ?? 0) + 1);
    for (const [k, v] of 仓) if (v.屏 === 屏) 仓.delete(k);
  }
  listeners.forEach((l) => l());
}
