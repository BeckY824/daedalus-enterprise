/**
 * 读行数预算（T-0580）的取句钩子：`NODE_OPTIONS=--require 本文件`，`ROWREAD_LOG=<文件>` 时才生效。
 * 不改 src：在 Prisma 查询引擎（.node）加载处把它的构造器包一层，打开引擎自带的查询日志，每条 SQL 和参数写一行 JSON。
 * 只给本机 / CI 的压测假库用（参数原样落盘）。
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- NODE_OPTIONS --require 只能挂 CommonJS
const fs = require("node:fs");

const 出 = process.env.ROWREAD_LOG;
if (出) {
  const 原dlopen = process.dlopen;
  process.dlopen = function (mod, file, ...rest) {
    const r = 原dlopen.call(this, mod, file, ...rest);
    const 原 = /query_engine/.test(String(file)) && mod.exports?.QueryEngine;
    if (原) {
      mod.exports = {
        ...mod.exports,
        QueryEngine: class extends 原 {
          constructor(opts, log, ...more) {
            super({ ...opts, logQueries: true }, (msg) => {
              let e = null;
              try { e = JSON.parse(msg); } catch { /* 不是 JSON 的原样往下传 */ }
              if (typeof e?.query === "string") fs.appendFileSync(出, JSON.stringify({ q: e.query, p: e.params }) + "\n");
              return log(msg);
            }, ...more);
          }
        },
      };
    }
    return r;
  };
}
