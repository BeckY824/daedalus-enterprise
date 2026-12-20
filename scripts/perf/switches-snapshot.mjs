/**
 * c2q.py switches 的快照解析 + 两组开关态的算法（T-0607，供 enterprise-p95.mjs --switches 用）。
 * 快照每行 `键 = 值`（值是 JSON；名单、长串只给「长度N」，解析时跳过）。
 * 只认值为 true / false 的键当「开关」：
 *   现值组（on）：按 c2 现值原样写入（c2 开着的开、关着的关）
 *   全关组（off）：同一批键全写 false
 * 两组都只写量速用的本机库，绝不碰 c2。
 */
export function 解析快照(文本) {
  const 开关 = {};
  for (const 行 of String(文本).split(/\r?\n/)) {
    const m = /^\s*([^\s=]+)\s*=\s*(.+?)\s*$/.exec(行);
    if (!m) continue;
    if (m[2] === "true" || m[2] === "false") 开关[m[1]] = m[2] === "true";
  }
  return 开关;
}

export function 两组(开关) {
  const 现值 = { ...开关 };
  const 全关 = Object.fromEntries(Object.keys(开关).map((k) => [k, false]));
  return [
    { 名: "现值", 值: 现值 },
    { 名: "全关", 值: 全关 },
  ];
}

/** 写进库（node:sqlite）；Setting.value 存 JSON 文本，updatedAt 用毫秒（Prisma sqlite 的 DateTime 存法） */
export async function 写入开关(库路径, 值) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(库路径);
  const sql = db.prepare("INSERT INTO Setting (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt");
  for (const [k, v] of Object.entries(值)) sql.run(k, JSON.stringify(v), Date.now());
  db.close();
}
