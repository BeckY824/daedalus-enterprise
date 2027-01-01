/**
 * 数据库报错不带值（T-0831）：Prisma 的校验错误会把整份参数（客户名、号码、金额）印进报错全文，原生 SQL 报错会带出引号里的原文。
 * 值进日志有两条路，都在客户端这一层收口，各处 console.error(e) / e.message / 给人看的报错 / Next 自己打的 / 运行记录都不用改：
 * 1. Prisma 自己打的 prisma:error 行：日志改成事件（日志档），由这里抹完再打
 * 2. 抛出来的错：在客户端的出口（_request，模型方法、裸 SQL、事务里的都经过它）就地改 message / stack / meta
 *
 * 错误对象还是原来那个：类型、name、code、meta.target / modelName 原样，按 code、instanceof、「UNIQUE constraint failed: 表.列」判断的地方不受影响。
 * 留下的：哪个模型哪个动作、错在哪个字段、参数里有哪些字段名（不带值）、错误码、调用栈。
 * 只在出错时才干活，成功的查询多一层 Promise 接错。开发环境（NODE_ENV=development）留全文。
 * 网址、邮箱、长号的抹法用 telemetry/fields.ts 那一套。_request 是 Prisma 内部方法（版本钉死 6.16.2），升级后还在不在由 tests/prisma-log-mask.test.ts 守
 */
import { 抹网址邮箱, 抹长号 } from "@/lib/telemetry-fields";

const 留全文 = () => process.env.NODE_ENV === "development";

/** PrismaClient 的 log 配置：开发照旧直接打；别的环境改成事件，由 藏值 抹完再打 */
export function 日志档(): ("error" | "warn")[] {
  // 事件那种写法会把 PrismaClient 的类型参数带偏（和各处的 PrismaClient 对不上），类型上仍按级别列表给
  return 留全文() ? ["error", "warn"] : ([{ emit: "event", level: "error" }] as unknown as "error"[]);
}

/** 表名、字段名这类才留（可带点）；夹了别的字、5 位以上数字、长得像 id 的一律 … */
const 留名 = (s: string): string => (/^\$?[A-Za-z_][\w.$]{0,80}$/.test(s) && !/\d{5,}/.test(s) && !/^c[a-z0-9]{24}$/.test(s) ? s : "…");

/** SQLite 的原话：只认几种固定句式，别的留到第一个引号 / 冒号 / 非英文为止 */
function 抹SQLite话(原: string): string {
  const m = 原.trim();
  let x: RegExpMatchArray | null;
  if ((x = m.match(/^((?:UNIQUE|NOT NULL|CHECK|FOREIGN KEY|PRIMARY KEY) constraint failed)(?:: ([\s\S]+))?$/))) {
    return x[2] === undefined ? x[1] : `${x[1]}: ${/^[\w., ']+$/.test(x[2]) && !/\d{5,}/.test(x[2]) ? x[2] : "…"}`;
  }
  if ((x = m.match(/^(no such [a-z ]+|ambiguous column name|duplicate column name): (\S+)$/))) return `${x[1]}: ${留名(x[2])}`;
  if ((x = m.match(/^table (\S+) (?:has no column named (\S+)|already exists)$/))) return x[2] ? `table ${留名(x[1])} has no column named ${留名(x[2])}` : `table ${留名(x[1])} already exists`;
  if (/^near "[\s\S]*": syntax error$/.test(m)) return 'near "…": syntax error';
  if (/^fts5: syntax error near/.test(m)) return "fts5: syntax error near …";
  const 断 = m.search(/["'`“‘「]|: |[^\x20-\x7e]/);
  return 抹长号(断 < 0 ? m : `${m.slice(0, 断)}${m.startsWith(": ", 断) ? ": " : ""}…`);
}

/** 报错的最后那段（去掉「Invalid … invocation」和参数之后） */
function 抹尾(原: string): string {
  const t = 原.trim();
  let x: RegExpMatchArray | null;
  if ((x = t.match(/Raw query failed\. Code: `([^`]*)`\. Message: `([\s\S]*)`$/))) return `Raw query failed. Code: \`${/^\w{1,12}$/.test(x[1]) ? x[1] : "…"}\`. Message: \`${抹SQLite话(x[2])}\``;
  if (/^Error occurred during query execution/.test(t)) {
    x = t.match(/extended_code: (\d+), message: Some\("([\s\S]*)"\)/);
    return `Error occurred during query execution: ${x ? `SqliteError { extended_code: ${x[1]}, message: ${抹SQLite话(x[2])} }` : "…"}`;
  }
  // 唯一约束只带字段名 / 索引名
  if (/^Unique constraint failed on the [a-z ]+: \([\w`,.' ]+\)$/.test(t)) return t;
  // 超时、连接、事务类：没有值，毫秒数和连接数排查要用
  if (/^(?:Transaction API error|Transaction failed|Timed out|Operations timed out|Socket timeout|Can't reach|Server has closed)/.test(t)) return 抹网址邮箱(t);
  // 太长的不逐段配引号（没合上的引号多时是平方级）；截断又会切开引号露出值，所以从头一个引号起全略去
  if (t.length > 2000) return 抹尾(`${t.slice(0, 2000).split(/["'`“‘「]/)[0].slice(0, 200)}…`);
  return 抹长号(
    抹网址邮箱(t)
      .replace(/(\b(?:value|from) )`[^`]*`/gi, "$1`…`")
      .replace(/["“][\s\S]*["”]/g, '"…"')
      .replace(/(?<!\w)'[\s\S]*'(?!\w)/g, "'…'")
      .replace(/`([^`]*)`/g, (_, 里: string) => `\`${留名(里)}\``),
  )
    .replace(/(?<![\w.-])-?\d[\d.,]*(?:e[+-]?\d+)?(?![\w-])/gi, "#")
    .replace(/[^\x00-\x7f…]+/g, "…");
}

const 字段上限 = 30;
/** 校验错误印出来的那份参数 → 出错的字段路径（下面画了 ~~~ 的、前面带 + 的缺项）和给了哪些字段。只取键名 */
function 读字段(参数: string): { 错: string[]; 给: string[] } {
  const 错 = new Set<string>();
  const 给 = new Set<string>();
  let 栈: { 列: number; 名: string; 缺: boolean }[] = [];
  const 路 = () => 栈.map((x) => x.名).join(".");
  for (const 行 of 参数.split("\n").slice(0, 5000)) {
    if (/^\s*~+\s*$/.test(行)) {
      const 列 = 行.indexOf("~");
      const 到 = 栈.filter((x) => x.列 <= 列);
      if (到.length) 错.add(到.map((x) => x.名).join("."));
      continue;
    }
    const m = 行.match(/^(\s*)([+?]?)(\s*)(?:"((?:[^"\\]|\\.)*)"|([^\s"':{}[\]]+?))\??: (.*)$/);
    if (!m || m[2] === "?") continue;
    const 列 = m[1].length + m[2].length + m[3].length;
    栈 = 栈.filter((x) => x.列 < 列);
    const 上缺 = 栈.some((x) => x.缺);
    栈.push({ 列, 名: 留名(m[4] ?? m[5]), 缺: m[2] === "+" });
    if (m[2] === "+") {
      if (!上缺) 错.add(路());
    } else if (!/[{[]$/.test(m[6])) 给.add(路());
  }
  return { 错: [...错].slice(0, 字段上限), 给: [...给].slice(0, 字段上限) };
}

/** 报错全文 → 不带值的全文。「Invalid `prisma.模型.动作()` invocation:」那句留着，参数只留字段名 */
export function 抹报错值(全文: string): string {
  const 头 = 全文.match(/^\s*Invalid `([\s\S]*?)` invocation(?: in\n([^\n]*:\d+:\d+))?:?[ \t]*(?=\n|$)/);
  if (!头) return 抹尾(全文);
  const 方法 = 头[1].match(/((?:\$?\w+\.)*\$?\w+)\(\)?$/)?.[1] ?? "…";
  const 新头 = `\nInvalid \`${方法}()\` invocation${头[2] ? ` in\n${头[2]}` : ""}:\n\n`;
  const 身 = 全文.slice(头[0].length);
  // 参数那一大段以单独一行的 } 或 }) 收尾；字符串里的换行都是转义过的，不会冒充
  const 收 = [...身.matchAll(/^[ \t]*\}\)?[ \t]*$/gm)].at(-1);
  // 有参数的才是校验错误。原生 SQL 报错自己可能带换行，不按这个切
  if (收 && !身.includes("Raw query failed. Code:") && !身.includes("Error occurred during query execution")) {
    const { 错, 给 } = 读字段(身.slice(0, 收.index));
    // 标签用英文：各处「报错里有中文就直接给人看」的判断不能被它带偏
    return [`${新头}${抹尾(身.slice(收.index + 收[0].length))}`, 错.length ? `Fields in error: ${错.join(", ")}` : "", 给.length ? `Fields given: ${给.join(", ")}` : ""].filter(Boolean).join("\n");
  }
  // 非生产格式在尾巴前还印了几行源代码：只取最后一段
  const 尾 = 头[2] ? (身.match(/(?:Raw query failed\. Code:|Error occurred during query execution)[\s\S]*$/)?.[0] ?? 身.trim().split(/\n\s*\n/).at(-1)!) : 身;
  return `${新头}\n${抹尾(尾)}`;
}

/** meta 里只有表名、字段名、约束名的几项，原样留着（各处拿它判是哪个唯一键） */
const 留的meta = new Set(["modelName", "model_name", "target", "constraint", "field_name", "column", "column_name", "table", "code"]);
function 抹meta(meta: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(meta).map(([k, v]) => {
      if (留的meta.has(k) || v === null || typeof v === "boolean") return [k, v];
      if (typeof v !== "string") return [k, "…"];
      return [k, k === "message" && "code" in meta ? 抹SQLite话(v) : k === "message" || k === "cause" ? 抹尾(v) : "…"];
    }),
  );
}

/** 是 Prisma 抛的才动（限定钩子里抛的 只读错误 等是我们自己写给人看的话）；就地改，还是同一个对象 */
export function 抹错误(e: unknown): void {
  if (!(e instanceof Error) || !/^PrismaClient\w*Error$/.test(e.name)) return;
  try {
    const 旧 = e.message;
    const 栈 = e.stack ?? "";
    const 在 = 旧 ? 栈.indexOf(旧) : -1;
    const 帧 = 在 >= 0 ? 栈.slice(在 + 旧.length) : 栈.slice(Math.max(0, 栈.search(/\n\s+at /)));
    e.message = 抹报错值(旧);
    e.stack = `${e.name}: ${e.message}${帧.startsWith("\n") ? 帧 : ""}`;
    const o = e as { meta?: unknown };
    if (o.meta && typeof o.meta === "object") o.meta = 抹meta(o.meta as Record<string, unknown>);
  } catch {
    // 抹的时候自己出错：宁可少一条线索，也不把值放出去
    e.message = "数据库报错（内容没能脱敏，已略去）";
    e.stack = `${e.name}: ${e.message}`;
  }
}

const 藏过 = new WeakSet<object>();
type 内部 = { _originalClient?: 内部; _request?: (...a: unknown[]) => Promise<unknown>; $on?: (ev: "error", f: (x: { message: string }) => void) => void };

/** 刚 new 出来的客户端套上（在 $extends 之前）；扩展出来的、事务里的客户端都从它继承，不用再套 */
export function 藏值<T extends object>(client: T): T {
  if (留全文()) return client;
  const c = client as 内部;
  const 底 = c._originalClient ?? c;
  const 原 = 底._request;
  if (typeof 原 !== "function") {
    console.error("[数据库报错脱敏] 没套上：Prisma 内部的 _request 不见了，报错可能带出值");
    return client;
  }
  if (藏过.has(底)) return client;
  藏过.add(底);
  底._request = function (this: unknown, ...a: unknown[]) {
    return 原.apply(this, a).catch((e: unknown) => {
      抹错误(e);
      throw e;
    });
  };
  c.$on?.("error", (x) => console.error("prisma:error", 抹报错值(x.message)));
  return client;
}
