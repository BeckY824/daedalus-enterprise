/**
 * 守卫：`$transaction(async …)` 回调体里不许直接调外部网络（短板清单 Q3）。
 *
 * 事务一开就占着一个库连接（企业版 SQLite 是整库写锁），回调里去等飞书 / 钉钉 / LLM / 中转站，
 * 对方慢一秒，全站写入就排队一秒；对方挂了，事务卡到超时才回滚。要发消息、问 LLM、拉外部数据，
 * 一律放到事务提交之后（先在事务里记下要发什么，提交完再发）。审查清单见 crm-merge skill。
 *
 * 只查回调体里「直接调用」下面这些名字，不跟进被调函数里面（那要类型信息，静态扫不出来）。
 * 名单（2026-11-30 自己 grep 出来的，新加了外部调用的函数记得补进来）：
 *   - fetch（含 globalThis.fetch）
 *   - LLM / 中转站：chatJSON、chatMessagesJSON、chatTools、chatTextStream、testLlm（src/lib/llm.ts），
 *     AI整理名片（card-scan/server/ai-call.ts）、AI补清洗（enterprise-import/ai-clean.ts）、选通道（research/channel.ts）
 *   - 飞书：推通知们、飞书租户令牌（enterprise/feishu-push.ts）、换飞书身份（feishu-login.ts）、
 *     签JSAPI（feishu-jsapi.ts）、测试飞书连接（feishu-connect.ts）
 *   - 飞书 / 钉钉拉数据：同步一次、拉全量试跑（enterprise-import/sync.ts）、同步通讯录（enterprise/org-sync.ts）
 *   - 短信 / 邮件：sendCode（tenant/notify.ts）
 *
 * 白名单只许减不许增：现有命中写在 白名单 里，每条「文件 + 函数 + 一句理由」；
 * 新增命中就红（改成提交后再调，别往白名单里加）；白名单里的条目不再命中也红，提示把它删掉。
 * 2026-11-30 起点：src 里 0 处命中，白名单为空。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 网络函数 = [
  "fetch",
  "chatJSON", "chatMessagesJSON", "chatTools", "chatTextStream", "testLlm",
  "AI整理名片", "AI补清洗", "选通道",
  "推通知们", "飞书租户令牌", "换飞书身份", "签JSAPI", "测试飞书连接",
  "同步一次", "拉全量试跑", "同步通讯录",
  "sendCode",
];

/** 「相对路径::函数名」→ 理由。只许减不许增。 */
const 白名单: Record<string, string> = {};

const 根 = path.resolve(__dirname, "..");

function* 源文件(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      yield* 源文件(p);
    } else if (/\.(ts|tsx)$/.test(e.name)) yield p;
  }
}

/** 把注释和引号字符串里的内容抹成空格（保长度），免得里面的括号 / 函数名干扰。模板字符串不动。 */
function 抹掉(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === "/" && s[i + 1] === "/") {
      const e = s.indexOf("\n", i);
      const end = e < 0 ? s.length : e;
      out += " ".repeat(end - i);
      i = end;
    } else if (c === "/" && s[i + 1] === "*") {
      const e = s.indexOf("*/", i + 2);
      const end = e < 0 ? s.length : e + 2;
      out += s.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < s.length && s[j] !== c && s[j] !== "\n") j += s[j] === "\\" ? 2 : 1;
      out += c + " ".repeat(Math.max(0, j - i - 1)) + (s[j] === c ? c : "");
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function 事务回调体们(src: string): string[] {
  const s = 抹掉(src);
  const 体: string[] = [];
  const re = /\$transaction\(\s*async\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const 起 = s.indexOf("(", m.index);
    let 深 = 0;
    let j = 起;
    for (; j < s.length; j++) {
      if (s[j] === "(") 深++;
      else if (s[j] === ")" && --深 === 0) break;
    }
    体.push(s.slice(起, j));
  }
  return 体;
}

function 扫(): { 命中: string[]; 事务数: number } {
  const 命中 = new Set<string>();
  let 事务数 = 0;
  const 调用 = new RegExp(`(?<![\\w$\\u4e00-\\u9fa5.])(?:globalThis\\.)?(${网络函数.join("|")})\\s*\\(`, "g");
  for (const f of 源文件(path.join(根, "src"))) {
    const 体们 = 事务回调体们(fs.readFileSync(f, "utf8"));
    事务数 += 体们.length;
    const rel = path.relative(根, f);
    for (const 体 of 体们) for (const c of 体.matchAll(调用)) 命中.add(`${rel}::${c[1]}`);
  }
  return { 命中: [...命中].sort(), 事务数 };
}

describe("事务回调里不调外部网络", () => {
  const { 命中, 事务数 } = 扫();

  it("扫得到事务回调（防正则失效、守卫形同虚设）", () => {
    expect(事务数).toBeGreaterThan(50);
  });

  it("新增命中就红：事务里别等外部网络，放到提交之后", () => {
    const 新增 = 命中.filter((k) => !(k in 白名单));
    expect(新增, "事务回调里直接调了外部网络；改成事务提交后再调，别加白名单").toEqual([]);
  });

  it("白名单里已不再命中的条目要删掉（只许减不许增）", () => {
    const 多余 = Object.keys(白名单).filter((k) => !命中.includes(k));
    expect(多余, "这些条目已不再命中，请从 白名单 里删掉").toEqual([]);
  });

  it("白名单每条都写了理由", () => {
    for (const [k, why] of Object.entries(白名单)) expect(why.trim().length, k).toBeGreaterThan(4);
  });
});
