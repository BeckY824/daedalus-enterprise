/**
 * 企业版报错告警（E-417 阶段 1）：每 2 分钟由 systemd timer 跑一次（安装脚本是阶段 2），看过去 10 分钟的运行记录 + 探活，
 * 命中规则就发飞书自定义群机器人。不在进程里计数：c2 多进程各写各的文件，进程挂了计数也没了，外面的定时任务还能报。
 *
 *   node scripts/ent-alert.mjs --dir <数据目录> [--dry] [--now <ISO 时刻>]
 *
 * <数据目录> 下：telemetry/（运行记录，lib/telemetry/store.ts 写的）、.alert-env（配置，权限 600）、alert-state.json（本脚本的状态）。
 * .alert-env（KEY=VALUE，# 开头是注释）：
 *   ALERT_WEBHOOK_OURS / ALERT_SECRET_OURS   我方技术群：收全部（报警、恢复、心跳）
 *   ALERT_WEBHOOK_EVEN / ALERT_SECRET_EVEN   客户群：只收 3 类（同类 ≥5 次且不止 1 人、≥3 位员工同时撞上、数据库类 ≥3 次）及其恢复；可空，空就不发
 *   ALERT_HEALTH_URLS                        探活地址，逗号分隔（每个进程端口一个，如 http://127.0.0.1:3010/api/health）；空就不探
 *   ALERT_AT_EVEN                            客户群消息最前面 @ 的当班负责人：飞书 open_id（ou_ 开头），逗号分隔；可空，空就不 @；只对客户群，我方群不带；格式不对的跳过并在我方群提醒一次
 *   ALERT_INSTANCE                           消息里的实例名，默认「企业版」
 * 密钥空 = 不签名（群机器人没开签名校验时）。签名：timestamp(秒) + "\n" + secret 作 HmacSHA256 的 key、内容为空，取 base64。
 *
 * 规则（过去 10 分钟，先松后紧，阈值常量在下面）：
 *   R1 同一「错误名 + 错误码 + 路由」≥5 次（服务端出错 + 浏览器错误边界）→ 只有 1 个人撞上算单员工个案，只发我方；≥2 人发客户群
 *   R2 服务端出错合计 ≥15 次 → 只发我方；≥3 个不同的人碰到错 → 发客户群
 *   R3 数据库类（错误码 P20xx）合计 ≥3 次 → 发客户群
 *   （R1 / R3 不统计夜扫行，夜扫只走 R5）
 *   R5 夜扫任务（nightly.ts 那 15 项）同一项连续失败 ≥3 次 → 只发我方（记录由 lib/telemetry/job-error.ts 写，带连败次数 n，不带客户数据）
 *   R4 探活连续 2 次不通 → 只发我方（「服务挂了」不在客户群那 3 类里）
 * 去重 / 静默：同一条 60 分钟内只报一次；还在发生每满 60 分钟补一条；连续 30 分钟为 0 发「已恢复」（探活通了立即恢复）；
 * 全局每小时最多 6 条（心跳、肯定没送到的不算），超出的存进状态「留」：还在报的下次照发，报错停了的下一小时合并补发一条（T-0985）；每天北京 09:00 起第一次运行发一条心跳（只发我方，带 24 小时摘要）。
 * 状态写不了（磁盘满）：只发「状态写不了」和 R4；系统临时目录也写不了时，只在整点发一条、带探活结果（T-1016）。
 * 说不清收没收到的（超时）：R4、心跳、配置提醒满 60 分钟才再试。
 * 发送失败只写 stderr，不重试，退出码 0（不影响任何业务）。--dry：不发、不写状态，只把「将发什么」打印出来。
 * 消息里没有姓名、客户数据、号码（运行记录本来就没有，见 lib/telemetry-fields.ts）；时间：我方群北京 + 伦敦，客户群只写北京。
 * 读运行记录复用 scripts/telemetry-daily.mjs 的 读记录 / 汇总，部署时两个文件放同一目录。只用 node 自带模块。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { 读记录, 汇总 } from "./telemetry-daily.mjs";

export const 窗口毫秒 = 10 * 60_000;
export const 阈值 = { R1次数: 5, R2总量: 15, R2人数: 3, R3次数: 3, R5夜扫连败: 3, 探活连败: 2 };
export const 重报毫秒 = 60 * 60_000;
export const 探活补毫秒 = 10 * 60_000; // 「服务挂了」类超时（说不清收没收到）后先隔 10 分钟补一次，再不清回到 60 分钟（T-1057）
export const 换域名重报毫秒 = 24 * 60 * 60_000; // AI 域名不认识：要改代码才会好，一天提醒一次（T-1057）
export const 恢复毫秒 = 30 * 60_000;
const 夜扫跑成类 = "夜扫任务跑成"; // 同 src/lib/telemetry/job-error.ts
export const 每小时上限 = 6;
const 单条最多补 = 40;
const 数据库码 = /^P20\d{2}$/;
const 夜扫出错 = (x) => x.type === "夜扫任务出错" && x.route?.startsWith("夜扫/");
const 开放号 = /^ou_[0-9a-z]+$/;

/** ALERT_AT_EVEN → { 有效: open_id[], 无效: string[] }；空配置两个都是空 */
export function 解析艾特(串) {
  const 有效 = [];
  const 无效 = [];
  for (const x of (串 || "").split(",").map((v) => v.trim()).filter(Boolean)) {
    if (!开放号.test(x)) 无效.push(x);
    else if (!有效.includes(x)) 有效.push(x);
  }
  return { 有效, 无效 };
}
/** 客户群文本：北京时间 + 最前面 @ 当班负责人（没配就不加） */
export const 客户群文本 = (内容, 有效) => `${有效.map((id) => `<at user_id="${id}"></at>`).join("")}${有效.length ? " " : ""}${仅北京(内容)}`;

/* ---------------- 配置 / 状态 ---------------- */

/** .alert-env → 对象。不存在回 {}；去掉两端引号 */
export function 读配置(目录) {
  const 配置 = {};
  let 文本;
  try {
    文本 = fs.readFileSync(path.join(目录, ".alert-env"), "utf8");
  } catch {
    return 配置;
  }
  for (const 行 of 文本.split(/\r?\n/)) {
    if (行.trim().startsWith("#")) continue;
    const m = 行.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    配置[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return 配置;
}

/** 坏了的状态文本里把「留」那一段捞出来：按括号配对截（字符串里的括号不算）；没有或没写完回 null */
function 捞留(文本) {
  const 起 = 文本.indexOf('"留":{') + 4;
  if (起 < 4) return null;
  let 层 = 0;
  for (const m of 文本.slice(起).matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    层 += m[0] === "{" ? 1 : m[0] === "}" ? -1 : 0;
    if (层) continue;
    try {
      return JSON.parse(文本.slice(起, 起 + m.index + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 状态文件在、但解析不出（T-0986）：不当新的（每小时上限会清零、留着的会丢）。原文另存成 alert-state.json.bad-<它的修改时刻>，
 * 这一小时当已经用满；留着的能捞就捞回来，捞不出写 stderr
 */
function 重建状态(目录, 文本, dry, 现在) {
  const 文件 = path.join(目录, "alert-state.json");
  const 留 = 捞留(文本);
  let 存 = dry ? "--dry 不另存" : "";
  if (!dry) {
    try {
      const 另 = `${文件}.bad-${Math.round(fs.statSync(文件).mtimeMs)}`;
      存 = `原文另存 ${path.basename(另)}`;
      fs.linkSync(文件, 另); // 硬链：读不了、磁盘满时也留得住；随后写状态是改名换上新文件，不动这份
    } catch (e) {
      if (e?.code !== "EEXIST") 存 = `原文没能另存（${e?.code ?? "Error"}）`;
    }
  }
  console.error(`[ent-alert] 状态文件坏了，重建：${存}；本小时按已用满算；${留 ? `留着没发的捞回 ${Object.keys(留).length} 条` : "留着没发的读不出，可能有告警没补发"}`);
  return { sent: Array(每小时上限).fill(现在), 留 };
}

function 读状态(目录, dry, 现在) {
  try {
    let 文本 = "";
    let s = null;
    try {
      文本 = fs.readFileSync(path.join(目录, "alert-state.json"), "utf8");
      s = JSON.parse(文本);
    } catch (e) {
      if (e?.code === "ENOENT") throw e;
    }
    if (!s || typeof s !== "object" || Array.isArray(s)) s = 重建状态(目录, 文本, dry, 现在);
    if (s && typeof s === "object" && !Array.isArray(s)) {
      // 字段类型不对（手改出来的 null、字符串等）当没有，用默认，不让后面 .filter / 下标处抛错（审查可改 7）
      const 对象 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
      return {
        ...s,
        alerts: 对象(s.alerts) ? Object.fromEntries(Object.entries(s.alerts).filter(([, v]) => 对象(v))) : {},
        sent: Array.isArray(s.sent) ? s.sent.filter((t) => typeof t === "number" && Number.isFinite(t)) : [],
        疑: Array.isArray(s.疑) ? s.疑.filter((x) => 对象(x) && Number.isFinite(x.t) && Array.isArray(x.群)) : [],
        到: Array.isArray(s.到) ? s.到.filter((x) => 对象(x) && Number.isFinite(x.t)) : [], 试过: 对象(s.试过) ? Object.fromEntries(Object.entries(s.试过).filter(([, v]) => 对象(v))) : {},
        留: 对象(s.留) ? Object.fromEntries(Object.entries(s.留).filter(([, v]) => 对象(v) && Array.isArray(v.群) && Number.isFinite(v.起) && Number.isFinite(v.止))) : {},
        补过: 对象(s.补过) ? s.补过 : {},
        health: 对象(s.health) ? s.health : {},
        heartbeatDay: typeof s.heartbeatDay === "string" ? s.heartbeatDay : "",
      };
    }
  } catch {
    /* 没有：当新的 */
  }
  return { alerts: {}, sent: [], 疑: [], 到: [], 试过: {}, 留: {}, 补过: {}, health: {}, heartbeatDay: "" };
}

const 锁陈旧毫秒 = 10 * 60_000;
/** 非 --dry 运行的排他锁：数据目录下 alert-state.lock，O_EXCL 建，退出时删；超过 10 分钟视为陈旧可抢。拿到返回释放函数，拿不到返回 null；锁文件本身建不了（权限、磁盘）时不挡运行（内层 catch 里写失败会重新抛出，由外层 catch 接住，按建不了锁处理，返回空释放函数）。 */
function 取锁(目录, 现在) {
  const 文件 = path.join(目录, "alert-state.lock");
  for (let 次 = 0; 次 < 2; 次++) {
    try {
      const fd = fs.openSync(文件, "wx");
      try {
        fs.writeSync(fd, String(process.pid));
      } catch (we) {
        // 磁盘满等写不进去：别留一个空锁（会让之后每 10 分钟才真跑一轮）
        try {
          fs.unlinkSync(文件);
        } catch {
          /* 没了 */
        }
        throw we;
      } finally {
        fs.closeSync(fd);
      }
      return () => {
        try {
          fs.unlinkSync(文件);
        } catch {
          /* 已经没了 */
        }
      };
    } catch (e) {
      if (!e || e.code !== "EEXIST") return () => {};
      try {
        const 龄 = Math.max(Date.now(), 现在) - fs.statSync(文件).mtimeMs;
        if (龄 <= 锁陈旧毫秒) return null;
        fs.unlinkSync(文件); // 陈旧：抢
      } catch {
        /* 刚被别人删了：再试一次 */
      }
    }
  }
  return null;
}

/** 先写临时文件再改名换上；没写成就把临时文件删掉再抛（磁盘满时会先建出一个空的，T-1016） */
function 换上(文件, 文本) {
  const 临时 = `${文件}.tmp${process.pid}`;
  try {
    fs.writeFileSync(临时, 文本);
    fs.renameSync(临时, 文件);
  } catch (e) {
    try {
      fs.unlinkSync(临时);
    } catch {
      /* 没建出来 */
    }
    throw e;
  }
}
const 写状态 = (目录, 状态) => 换上(path.join(目录, "alert-state.json"), JSON.stringify(状态));

/**
 * 状态写不了时的退路：系统临时目录（写不了再试内存盘）里按数据目录区分的小文件，{ 上次, 探活? }。
 * 上次 = 「状态写不了」上次发的时刻；探活 = { health, alerts }：这期间探活连败几次、「服务挂了」发没发过（T-1016），状态又写得了就并回去、从这里去掉
 */
// 两处退路：系统临时目录；它常和数据盘是同一块盘，一起写满时改记内存盘（T-1057）
const 退路文件们 = (目录, 内存盘) => [os.tmpdir(), 内存盘].filter(Boolean).map((d) => path.join(d, `ent-alert-unwritable-${process.getuid?.() ?? "u"}-${crypto.createHash("sha1").update(path.resolve(目录)).digest("hex").slice(0, 12)}`));
function 读退路(目录, 内存盘) {
  const 有 = [];
  for (const f of 退路文件们(目录, 内存盘)) {
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      有.push(typeof j === "number" ? { 上次: j } : j); // 旧版只写一个时刻
    } catch {
      /* 没有 */
    }
  }
  const j = 有.sort((a, b) => (Number(b?.写于) || 0) - (Number(a?.写于) || 0))[0]; // 两处都有：认后写的
  if (!j) return { 上次: 0 }; // 没有：当没发过
  const 对象 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const 干净 = (x) => Object.fromEntries(Object.entries(x).filter(([, v]) => 对象(v)));
  return { 上次: Number(j.上次) || 0, ...(对象(j.探活?.health) && 对象(j.探活.alerts) ? { 探活: { health: 干净(j.探活.health), alerts: 干净(j.探活.alerts) } } : {}) };
}
function 写退路(目录, 内存盘, 退, 现在) {
  for (const f of 退路文件们(目录, 内存盘)) {
    try {
      换上(f, JSON.stringify({ ...退, 写于: 现在 }));
      // 另一处的旧记录删掉：留着的话，这一处日后被清掉它就成了「最新」，多发「已恢复」「服务挂了」（T-1057）
      for (const 另 of 退路文件们(目录, 内存盘)) if (另 !== f) try { fs.rmSync(另, { force: true }); } catch { /* 删不掉就靠写于分先后 */ }
      return true;
    } catch {
      /* 试下一处 */
    }
  }
  return false;
}
const 探活条们 = (alerts) => Object.fromEntries(Object.entries(alerts).filter(([键]) => 键.startsWith("R4:")));

/* ---------------- 时间 ---------------- */

const 北京 = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(5, 16).replace("T", " ");
function 伦敦(ms) {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(ms)
        .map((x) => [x.type, x.value]),
    );
    return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
  } catch {
    return `${new Date(ms).toISOString().slice(5, 16).replace("T", " ")} UTC`;
  }
}
/** 给客户群的稿按约定只写北京时间：去掉「 / 伦敦 …」 */
export const 仅北京 = (文本) => 文本.replace(/ \/ 伦敦 \d{2}-\d{2} \d{2}:\d{2}( UTC)?/g, "");
const 双时区 = (ms) => `北京 ${北京(ms)} / 伦敦 ${伦敦(ms)}`;
const 北京日 = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const 北京时 = (ms) => new Date(ms + 8 * 3600_000).getUTCHours();

/* ---------------- 规则 ---------------- */

/** 进规则的记录：服务端出错 + 浏览器错误边界 */
const 算数 = (x) => x.k === "err" && x.type !== "夜扫完成" && (x.src === "server" || (x.src === "browser" && x.type === "错误边界"));
const 组键 = (x) => `${x.name ?? ""}|${x.code ?? ""}|${x.route ?? "?"}`;
const 计 = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
const 角色串 = (rs) => {
  const m = new Map();
  for (const x of rs) 计(m, x.role ?? "?");
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}×${v}`).join(" ") || "—";
};
const 人数 = (rs) => new Set(rs.filter((x) => x.u).map((x) => x.u)).size;
const 样例 = (rs) => [...rs].reverse().find((x) => x.digest)?.digest;
const 时刻 = (t) => Date.parse(t);

function 明细(rs, 行们, 夜扫 = false) {
  const ts = rs.map((x) => 时刻(x.t));
  const 样 = 样例(rs);
  return [...行们, 夜扫 ? `人数：${人数(rs)}　窗口内出错记录 ${rs.length} 条` : `人数：${人数(rs)}　角色：${角色串(rs)}`, `首次：${双时区(Math.min(...ts))}`, `最近：${双时区(Math.max(...ts))}`, ...(样 ? [`编号样例：${样}`] : [])].join("\n");
}

/**
 * 算出现在命中的规则。
 * @param {object[]} 记录 过去 60 分钟的记录（已按 算数 过滤）
 * @param {number} 现在 毫秒
 * 回 [{ 键, 名, 客户, 近10, 近60, 内容 }]：近10 是 10 分钟窗口里的条数，近60 是 60 分钟里同一条规则对应的条数，客户 = 是否发客户群
 */
export function 评规则(记录, 现在) {
  // 夜扫完成是耗时记录（k=info），不是报错：直接传进来也不算数
  const 近 = 记录.filter((x) => x.type !== "夜扫完成" && 时刻(x.t) >= 现在 - 窗口毫秒);
  const 出 = [];
  // R1
  // 夜扫行（type=夜扫任务出错）不进 R1 / R3：它们有 R5 管，且不该借 P 码把夜扫出错推到客户群
  const 非夜扫 = 近.filter((x) => !夜扫出错(x));
  const 组 = new Map();
  for (const x of 非夜扫) {
    const k = 组键(x);
    if (!组.has(k)) 组.set(k, []);
    组.get(k).push(x);
  }
  for (const [k, rs] of 组) {
    if (rs.length < 阈值.R1次数) continue;
    // 0 人（未登录 / 认不出员工）和 1 人都算「不够人」：只发我方，不发客户群
    const 人 = 人数(rs);
    const 不够人 = 人 < 2;
    const x = rs[0];
    出.push({
      键: `R1:${k}`,
      名: "同类错误连发",
      客户: !不够人,
      近10: rs.length,
      近60: 记录.filter((y) => !夜扫出错(y) && 组键(y) === k).length,
      内容: 明细(rs, [`规则：同一类错误 10 分钟内 ${rs.length} 次（线 ${阈值.R1次数}）${不够人 ? (人 === 0 ? "，认不出员工" : "，仅 1 位员工（个案）") : ""}`, `错误：${x.name || "?"}${x.code ? ` / ${x.code}` : ""}　路由：${x.route ?? "?"}`]),
    });
  }
  // R2：总量（只我方）、人数（客户）
  const 服务端 = 非夜扫.filter((x) => x.src === "server");
  if (服务端.length >= 阈值.R2总量) {
    出.push({ 键: "R2:total", 名: "服务端报错总量突增", 客户: false, 近10: 服务端.length, 近60: 记录.filter((x) => !夜扫出错(x) && x.src === "server").length, 内容: 明细(服务端, [`规则：服务端出错 10 分钟内合计 ${服务端.length} 次（线 ${阈值.R2总量}）`]) });
  }
  if (人数(非夜扫) >= 阈值.R2人数) {
    出.push({ 键: "R2:people", 名: "多位员工同时撞上报错", 客户: true, 近10: 非夜扫.length, 近60: 记录.filter((x) => !夜扫出错(x)).length, 内容: 明细(非夜扫, [`规则：10 分钟内 ${人数(非夜扫)} 位员工碰到报错（线 ${阈值.R2人数}），共 ${非夜扫.length} 次`]) });
  }
  // R3
  const 库 = 非夜扫.filter((x) => 数据库码.test(x.code ?? ""));
  if (库.length >= 阈值.R3次数) {
    const m = new Map();
    for (const x of 库) 计(m, x.code);
    const 码串 = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(" ");
    出.push({ 键: "R3:db", 名: "数据库类报错", 客户: true, 近10: 库.length, 近60: 记录.filter((x) => !夜扫出错(x) && 数据库码.test(x.code ?? "")).length, 内容: 明细(库, [`规则：数据库类错误码 10 分钟内 ${库.length} 次（线 ${阈值.R3次数}）`, `错误码：${码串}`]) });
  }
  // R5：夜扫某一项连续失败（只发我方）。记录里的 n 是该任务到这次为止连续失败几次，成功一次清零
  const 夜扫组 = new Map();
  for (const x of 近) {
    if (!夜扫出错(x) || !(Number(x.n) >= 阈值.R5夜扫连败)) continue;
    if (!夜扫组.has(x.route)) 夜扫组.set(x.route, []);
    夜扫组.get(x.route).push(x);
  }
  for (const [路由, rs] of 夜扫组) {
    const 最大 = Math.max(...rs.map((x) => Number(x.n)));
    const x = rs[rs.length - 1];
    出.push({
      键: `R5:${路由}`,
      名: "夜扫任务连续失败",
      客户: false,
      重报: x.name === "AiBalanceHostUnknown" ? 换域名重报毫秒 : 重报毫秒,
      近10: rs.length,
      近60: 记录.filter((y) => 夜扫出错(y) && y.route === 路由).length,
      内容: 明细(rs, [`规则：夜扫任务连续失败 ${最大} 次（线 ${阈值.R5夜扫连败}）`, `任务：${路由.slice(3)}　错误：${x.name || "?"}${x.code ? ` / ${x.code}` : ""}`], true),
    });
  }
  return 出;
}

/** 键对应的「最近 30 分钟还有没有记录」：恢复判断用 */
function 键还在发生(键, 记录, 现在) {
  const 近 = 记录.filter((x) => 时刻(x.t) >= 现在 - 恢复毫秒);
  if (键.startsWith("R1:")) return 近.some((x) => !夜扫出错(x) && `R1:${组键(x)}` === 键);
  if (键.startsWith("R5:")) return 近.some((x) => 夜扫出错(x) && x.route === 键.slice(3));
  if (键 === "R2:total") return 近.some((x) => !夜扫出错(x) && x.src === "server");
  if (键 === "R2:people") return 近.some((x) => !夜扫出错(x));
  if (键 === "R3:db") return 近.some((x) => !夜扫出错(x) && 数据库码.test(x.code ?? ""));
  return false;
}

/* ---------------- 发送 ---------------- */

/** 飞书自定义机器人签名：timestamp + "\n" + secret 作 key 的 HmacSHA256（内容空），base64 */
export function 签名(timestamp, secret) {
  return crypto.createHmac("sha256", `${timestamp}\n${secret}`).update("").digest("base64");
}

/** 连接都没建起来：对方肯定没收到 */
const 没连上码 = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "ENETDOWN", "UND_ERR_CONNECT_TIMEOUT"]);

/**
 * 发一条文本；失败只写 stderr，不抛、不重试。
 * 返回 true = 送到；false = 肯定没送到（非 2xx、飞书 code≠0、连不上）；null = 说不清对方收没收到（超时、504、中途断开）
 */
export async function 发(取, 地址, 密钥, 文本, 现在, 谁) {
  try {
    const body = { msg_type: "text", content: { text: 文本 } };
    if (密钥) {
      const ts = String(Math.floor(现在 / 1000));
      body.timestamp = ts;
      body.sign = 签名(ts, 密钥);
    }
    const r = await 取(地址, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    let j = null;
    try {
      j = await r.json();
    } catch {
      /* 非 JSON 也行 */
    }
    if (!r.ok || (j && typeof j.code === "number" && j.code !== 0)) {
      console.error(`[ent-alert] 发往${谁}失败：HTTP ${r.status}${j && j.code ? ` code ${j.code}` : ""}`);
      return r.status === 504 ? null : false;
    }
    return true;
  } catch (e) {
    console.error(`[ent-alert] 发往${谁}失败：${e && e.name ? e.name : "Error"}`);
    return 没连上码.has(e?.cause?.code ?? e?.code) ? false : null;
  }
}

async function 探活(取, 地址) {
  try {
    const r = await 取(地址, { signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

/* ---------------- 主流程 ---------------- */

const 规则名 = { "R2:total": "服务端报错总量", "R2:people": "多位员工撞上报错", "R3:db": "数据库类报错" };

/**
 * @param {{ 目录: string; dry?: boolean; 现在?: number; 取?: typeof fetch; 输出?: (s: string) => void; 内存盘?: string }} 选项
 * @returns {Promise<{ 发出: { 内容: string; 客户: boolean }[] }>} 本次发的（dry 时是将发的）
 */
export async function 运行(选项) {
  if (选项.dry) return 运行内(选项);
  const 放 = 取锁(选项.目录, 选项.现在 ?? Date.now());
  if (!放) {
    console.error("[ent-alert] 另一个运行正在写状态（alert-state.lock），本次不跑");
    return { 发出: [] };
  }
  try {
    return await 运行内(选项);
  } finally {
    放();
  }
}

async function 运行内(选项) {
  const { 目录, dry = false, 现在 = Date.now(), 取 = fetch, 输出 = (s) => console.log(s), 内存盘 } = 选项;
  const 配置 = 读配置(目录);
  const 实例 = 配置.ALERT_INSTANCE || "企业版";
  const 状态 = 读状态(目录, dry, 现在);
  const 退 = 读退路(目录, 内存盘);
  if (退.探活) {
    // 上几轮状态写不了：探活以退路里记的为准
    状态.health = 退.探活.health;
    状态.alerts = { ...Object.fromEntries(Object.entries(状态.alerts).filter(([键]) => !键.startsWith("R4:"))), ...探活条们(退.探活.alerts) };
  }
  const 艾特 = 解析艾特(配置.ALERT_AT_EVEN);
  const 发出提醒 = [];
  const 待发 = []; // { 优先, 内容, 客户, 应用() }

  // 记录
  let 记录 = [];
  let 全部 = []; // 不分是不是报错：判「系统还在写记录」、夜扫真跑成用
  let 读到了 = false;
  const 遥测目录 = path.join(目录, "telemetry");
  try {
    // 夜扫告警要看到最后出错以后的「跑成」：隔了很久才跑的任务、脚本自己停过，都不能漏看
    const 夜扫起 = Object.entries(状态.alerts).filter(([k, v]) => k.startsWith("R5:") && Number.isFinite(v.末错 ?? v.首次)).map(([, v]) => v.末错 ?? v.首次);
    全部 = 读记录(遥测目录, Math.min(现在 - 重报毫秒, ...夜扫起), 现在).记录;
    记录 = 全部.filter((x) => 时刻(x.t) >= 现在 - 重报毫秒 && 算数(x));
    读到了 = true;
  } catch (e) {
    console.error(`[ent-alert] 读不了运行记录 ${遥测目录}：${e && e.code ? e.code : "Error"}`);
  }

  // 探活
  const 地址们 = (配置.ALERT_HEALTH_URLS || "").split(",").map((x) => x.trim()).filter(Boolean);
  const 新健康 = {};
  for (const u of 地址们) {
    const 好 = await 探活(取, u);
    const 旧 = 状态.health[u];
    新健康[u] = { fails: 好 ? 0 : (旧?.fails ?? 0) + 1, ...(好 ? { 通自: 旧?.fails === 0 && Number.isFinite(旧.通自) ? 旧.通自 : 现在 } : {}) };
  }
  // 配置里已经删掉的探活地址：状态里的 R4 条目一起清掉（审查可改 8），以后同一地址加回来又不通时当新告警发
  // 只在拿到非空地址列表时清：.alert-env 一时读不到（地址为空）不能把全部 R4 记录清掉（审查 s2 可改 7）
  if (地址们.length) {
    for (const 键 of Object.keys(状态.alerts)) {
      if (键.startsWith("R4:") && !地址们.includes(键.slice(3))) delete 状态.alerts[键];
    }
  }
  const 端口 = (u) => {
    try {
      return new URL(u).host;
    } catch {
      return u;
    }
  };
  for (const u of 地址们) {
    const 键 = `R4:${u}`;
    const 败 = 新健康[u].fails;
    // 「已恢复」说不清收没收到、还没再试就又挂了：当新告警
    if (败 >= 阈值.探活连败 && 状态.alerts[键]?.恢复试) delete 状态.alerts[键];
    const 条 = 状态.alerts[键];
    // 应用(不清)：说不清收没收到的也记发送时刻，满 60 分钟再试（挂了的走「仍在发生」），不每轮发（T-1016）
    if (败 >= 阈值.探活连败 && !条) {
      待发.push({ 键, 探活: true, 优先: 0, 内容: `[告警] ${实例} 服务挂了\n探活连续 ${败} 次不通：${端口(u)}\n时间：${双时区(现在)}`, 客户: false, 应用: (不清) => (状态.alerts[键] = { 客户: false, 首次: 现在, 上次发: 现在, ...(不清 ? { 不清: 1 } : {}) }) });
    } else if (败 >= 阈值.探活连败 && 条 && 现在 - 条.上次发 >= (条.不清 === 1 ? 探活补毫秒 : 重报毫秒)) {
      待发.push({ 键, 探活: true, 优先: 0, 内容: `[告警·仍在发生] ${实例} 服务仍然不通\n${端口(u)} 已连续 ${败} 次探活不通，首次 ${双时区(条.首次)}\n时间：${双时区(现在)}`, 客户: false, 应用: (不清) => { 条.上次发 = 现在; if (不清) 条.不清 = (条.不清 ?? 0) + 1; else delete 条.不清; } });
    } else if (败 === 0 && 条 && !(现在 - 条.恢复试 < 重报毫秒)) {
      待发.push({ 键, 探活: true, 优先: 2, 内容: `[已恢复] ${实例} 服务探活恢复\n${端口(u)}，首次不通 ${双时区(条.首次)}\n时间：${双时区(现在)}`, 客户: false, 应用: (不清) => (不清 ? (条.恢复试 = 现在) : delete 状态.alerts[键]) });
    }
  }

  // 夜扫某一项最后出错的时刻（另存在状态「末错」）：告警的「首次」是发出时刻，会晚于后来的「跑成」，不能拿来比；旧状态没有这格，退回用首次
  const 夜扫末错 = (键, 条) => {
    const 错们 = 全部.filter((x) => 夜扫出错(x) && x.route === 键.slice(3)).map((x) => 时刻(x.t));
    return 错们.length ? Math.max(...错们) : (条?.末错 ?? 条?.首次 ?? 0);
  };

  // 规则
  const 命中 = 评规则(记录, 现在);
  const 命中键 = new Set(命中.map((h) => h.键));
  for (const h of 命中) {
    // 恢复消息只发出去一半又犯了：当新告警
    if (状态.alerts[h.键]?.恢复欠) delete 状态.alerts[h.键];
    const 条 = 状态.alerts[h.键];
    const 客户 = h.客户 || !!条?.客户;
    if (条?.欠?.length && 条.客户 === 客户 && 现在 - 条.上次发 < 重报毫秒) {
      // 上次有一个群没发出去：只补那个群（满 60 分钟走下面「仍在发生」，两个群都发）
      待发.push({ 键: h.键, 优先: 1, 内容: `[告警] ${实例} ${h.名}\n${h.内容}`, 客户, 只: 条.欠, 应用: () => {} });
    } else if (!条) {
      待发.push({ 键: h.键, 优先: 1, 内容: `[告警] ${实例} ${h.名}\n${h.内容}`, 客户, 应用: () => (状态.alerts[h.键] = { 客户, 首次: 现在, 上次发: 现在 }) });
    } else if (!条.客户 && 客户) {
      // 之前只发过我方，现在升级成要发客户群：不等 60 分钟去重，当次立即按新告警发（我方 + 客户群）
      待发.push({
        键: h.键,
        优先: 1,
        内容: `[告警] ${实例} ${h.名}\n${h.内容}`,
        客户,
        应用: () => {
          条.客户 = true;
          条.上次发 = 现在;
        },
      });
    } else if (现在 - 条.上次发 >= (h.重报 ?? 重报毫秒)) {
      待发.push({
        键: h.键,
        优先: 1,
        内容: `[告警·仍在发生] ${实例} ${h.名}，过去 60 分钟 ${h.近60} 次\n${h.内容}`,
        客户,
        应用: () => {
          条.上次发 = 现在;
          条.客户 = 客户;
        },
      });
    }
  }
  // 恢复（探活的上面已处理）。没有数据不等于没有出错（T-0885）：
  //   夜扫 = 最后一次出错之后真跑成过；别的 = 运行记录读得到，且这 30 分钟系统确实活着：写过记录，配了探活的主地址（第一个）还要一直通
  const 主 = 新健康[地址们[0]];
  const 活着 = 全部.some((x) => 时刻(x.t) >= 现在 - 恢复毫秒) && (!主 || (主.fails === 0 && 现在 - 主.通自 >= 恢复毫秒));
  const 夜扫跑成了 = (键, 条) => 全部.some((x) => x.route === 键.slice(3) && x.type === 夜扫跑成类 && 时刻(x.t) >= 夜扫末错(键, 条));
  for (const [键, 条] of Object.entries(状态.alerts)) {
    if (键.startsWith("R4:") || 命中键.has(键)) continue;
    if (!读到了 || !(键.startsWith("R5:") ? 夜扫跑成了(键, 条) : 活着)) continue;
    if (!键还在发生(键, 记录, 现在)) {
      const 谁 = 键.startsWith("R5:") ? `夜扫任务连续失败：${键.slice(3)}` : 键.startsWith("R1:") ? `同类错误：${键.slice(3).replace(/\|/g, " / ")}` : (规则名[键] ?? 键);
      // 告警没到过客户群的，恢复也不发客户群
      待发.push({ 键, 恢复: true, 只: 条.恢复欠, 优先: 2, 内容: `[已恢复] ${实例} 过去 30 分钟没有再出现\n${谁}\n首次 ${双时区(条.首次)}\n时间：${双时区(现在)}`, 客户: !!条.客户 && !条.欠?.includes("客户群"), 应用: () => delete 状态.alerts[键] });
    }
  }

  // 状态写不了（磁盘满 / 无写权限）：去重、上限、心跳都失效，照常发会每轮刷屏，所以先试写一次
  if (!dry) {
    try {
      写状态(目录, 状态);
    } catch (e) {
      const 码 = e && e.code ? e.code : "Error";
      console.error(`[ent-alert] 状态写不了：${码}`);
      // 本轮不发客户群、不发常规告警，也不发心跳；往我方群只发「状态写不了」和探活类（服务挂了 / 仍不通 / 恢复，T-1016）。
      // 限频和探活连败不能靠状态文件，记在 退路文件；「状态写不了」满 60 分钟才再发。
      const 送 = (内容) => 发(取, 配置.ALERT_WEBHOOK_OURS, 配置.ALERT_SECRET_OURS, 内容, 现在, "我方群");
      const 头 = `[告警] ${实例} 告警状态写不了（${码}）\n数据目录磁盘满或无写权限；去重和限频失效，已暂停常规告警和客户群通知`;
      const 发出 = [];
      const 新退 = { 上次: 退.上次, 探活: { health: 地址们.length ? 新健康 : 状态.health, alerts: 探活条们(状态.alerts) } };
      const 记 = () => 写退路(目录, 内存盘, 新退, 现在);
      if (!记()) {
        // 退路也写不了：什么都记不住，只在每个整点头 3 分钟里发一条，带上这次探活通不通（每 2 分钟一轮，一小时 1 到 2 条）
        console.error("[ent-alert] 系统临时目录也写不了，只在整点发一条");
        if (配置.ALERT_WEBHOOK_OURS && 现在 % 3600_000 < 3 * 60_000) {
          const 内容 = `${头}；系统临时目录也写不了，只在每个整点提醒，请尽快处理。${地址们.length ? `\n探活：${地址们.map((u) => `${端口(u)} ${新健康[u].fails ? "不通" : "正常"}`).join("；")}` : ""}\n时间：${双时区(现在)}`;
          if (await 送(内容)) 发出.push({ 内容, 客户: false });
        }
        return { 发出 };
      }
      if (!配置.ALERT_WEBHOOK_OURS) return { 发出 };
      // 都是先记上再发，肯定没送到的退回去、下一轮再发
      for (const 项 of 待发.filter((x) => x.探活)) {
        const 原 = structuredClone(状态.alerts[项.键]);
        项.应用(true);
        新退.探活.alerts = 探活条们(状态.alerts);
        if (!记()) continue;
        const 果 = await 送(项.内容);
        if (果) {
          项.应用(false);
          发出.push({ 内容: 项.内容, 客户: false });
        } else if (果 === false) {
          if (原) 状态.alerts[项.键] = 原;
          else delete 状态.alerts[项.键];
        }
        新退.探活.alerts = 探活条们(状态.alerts);
        记();
      }
      if (现在 - 退.上次 >= 重报毫秒 || 现在 < 退.上次) {
        新退.上次 = 现在;
        const 内容 = `${头}，每小时提醒一次，请尽快处理。\n时间：${双时区(现在)}`;
        const 果 = 记() ? await 送(内容) : null;
        if (果) 发出.push({ 内容, 客户: false });
        else if (果 === false) {
          新退.上次 = 退.上次;
          记();
        }
      }
      return { 发出 };
    }
  }

  // @ 配置里有不合法的 open_id：只发我方、不计每小时上限；同一组不合法值只提醒一次（记在状态里），配置改对后清掉
  const 无效串 = 艾特.无效.join(",");
  const 刚试过 = (t) => Number.isFinite(t) && 现在 >= t && 现在 - t < 重报毫秒; // 说不清收没收到的：满 60 分钟再试（T-1016）
  if (无效串 && 状态.cfgWarnAt !== 无效串 && !(状态.cfgWarn试?.串 === 无效串 && 刚试过(状态.cfgWarn试.t))) {
    const 内容 = `[告警] ${实例} 配置提醒：ALERT_AT_EVEN 有 ${艾特.无效.length} 个 open_id 格式不对（应为 ou_ 开头的小写字母数字），已跳过，客户群这几位不会被 @\n时间：${双时区(现在)}`;
    if (dry) {
      发出提醒.push({ 内容, 客户: false });
      输出(`--- 将发：仅我方（配置提醒）---\n${内容}`);
    } else {
      // 发送失败不记「已提醒」，下一轮再提醒；没配我方群时照旧记上，免得每轮空跑
      const 成功 = 配置.ALERT_WEBHOOK_OURS ? await 发(取, 配置.ALERT_WEBHOOK_OURS, 配置.ALERT_SECRET_OURS, 内容, 现在, "我方群") : true;
      if (成功) {
        发出提醒.push({ 内容, 客户: false });
        状态.cfgWarnAt = 无效串;
      }
      if (成功 === null) 状态.cfgWarn试 = { 串: 无效串, t: 现在 };
      else delete 状态.cfgWarn试;
    }
  } else if (!无效串 && 状态.cfgWarnAt && !dry) delete 状态.cfgWarnAt;

  // 每小时上限（T-0885）：
  //   sent = 送到了的；疑 = 说不清收没收到的（群）、只补一个群送到的（补），两样合计最多占一半；肯定没送到的不占
  //   试过 = 哪条告警往哪个群发过、说不清收没收到：再发要等这个群的「疑」有空位，不然每 2 分钟刷一条
  const 一小时内 = (t) => t > 现在 - 3600_000;
  状态.sent = 状态.sent.filter(一小时内);
  状态.疑 = 状态.疑.filter((x) => 一小时内(x.t)); 状态.到 = 状态.到.filter((x) => 一小时内(x.t));
  for (const [键, 群] of Object.entries(状态.试过)) {
    for (const [名, t] of Object.entries(群)) if (!一小时内(t)) delete 群[名];
    if (!Object.keys(群).length) delete 状态.试过[键];
  }
  const 一半 = 每小时上限 / 2;
  const 满了 = () => 状态.sent.length + Math.min(一半, 状态.疑.length) >= 每小时上限;
  const 疑满了 = (名) => 状态.疑.filter((x) => x.群.includes(名) || x.补?.includes(名)).length >= 一半; // 按群分开数：一个群坏不耽误另一个群补发
  // 到 = 这个群这一小时收到的和说不清收没收到的（新告警、补发都算，T-0984）：满 6 条先不往它发，留到下一小时；别的群照发
  const 群歇着 = (名) => 状态.到.filter((x) => x.名 === 名).length >= 每小时上限;
  // 同优先里发客户群的排前面，上限满了也不让客户那 3 类被我方的个案 / 心跳类挤掉（审查 s1 可改 6）
  // 只补一个群的排在新告警后面
  待发.sort((a, b) => a.优先 - b.优先 || Number(!!a.只) - Number(!!b.只) || Number(b.客户) - Number(a.客户));
  // 探活类（R4：服务挂了 / 仍不通 / 恢复）不计入、也不受每小时上限，否则前几轮报错类用满后「服务挂了」要晚最多 60 分钟（审查 s2b 必改 3）
  const 探活项 = 待发.filter((x) => x.探活);
  const 常规项 = 待发.filter((x) => !x.探活);
  let 留下 = 0;

  const 发出 = [...发出提醒];
  // 被上限挡下的告警（T-0985）：状态.留[键] = { 名, 说, 起, 止, 群 }，群 = 还没收到的；恢复消息不用记，条目还在、下一轮自己会再发。
  // 往这个群发过、说不清收没收到的（试过）不算挡下
  const 命中表 = new Map(命中.map((h) => [h.键, h]));
  const 待发键 = new Set(常规项.map((x) => x.键));
  const 记留 = (项, 名们) => {
    const h = 命中表.get(项.键);
    const 群 = 名们.filter((名) => !状态.试过[项.键]?.[名]);
    if (项.探活 || 项.恢复 || !h || !群.length) return;
    const 旧 = 状态.留[项.键];
    状态.留[项.键] = { 名: h.名, 说: h.内容.split("\n").slice(0, 2).join("　"), 起: 旧?.起 ?? 现在, 止: 现在, 群: [...new Set([...(旧?.群 ?? []), ...群])] };
  };
  const 销留 = (键, 名) => {
    const 条 = 状态.留[键];
    if (!条) return;
    条.群 = 条.群.filter((x) => x !== 名);
    if (!条.群.length) delete 状态.留[键];
  };
  // 报错已经停了的：每个群合并成一条，算在上限里；一个群一小时最多补一条，免得一直占住新告警的位子。还在报的走下面单独发
  const 补留 = async () => {
    if (满了()) return;
    let 占了 = false;
    for (const [名, 地址, 密钥] of [["我方群", 配置.ALERT_WEBHOOK_OURS, 配置.ALERT_SECRET_OURS], ["客户群", 配置.ALERT_WEBHOOK_EVEN, 配置.ALERT_SECRET_EVEN]]) {
      const 全 = Object.entries(状态.留).filter(([键, x]) => x.群.includes(名) && !待发键.has(键));
      if (!地址 || !全.length || 群歇着(名) || 疑满了(名) || 一小时内(状态.补过[名] ?? 0)) continue;
      const 们 = 全.slice(0, 单条最多补); // 列不下的还留着，再下一小时补
      const 行们 = 们.map(([键, x], i) => `${i + 1}. ${x.名}　${x.说}\n   时间：${双时区(x.起)}${x.止 > x.起 ? ` 至 ${双时区(x.止)}` : ""}${x.恢复过 && !键还在发生(键, 记录, 现在) ? "　现已不再报" : ""}`);
      const 内容 = `[告警·补发] ${实例} 之前满了每小时 ${每小时上限} 条、没发出的 ${们.length} 条，合并补发\n${行们.join("\n")}\n补发时间：${双时区(现在)}`;
      if (dry) 输出(`--- 将发：仅${名}（合并补发）---\n${名 === "客户群" ? 客户群文本(内容, 艾特.有效) : 内容}`);
      const 果 = dry || (await 发(取, 地址, 密钥, 名 === "客户群" ? 客户群文本(内容, 艾特.有效) : 内容, 现在, 名));
      if (果 === false) continue; // 肯定没送到：下一轮再补
      状态.到.push({ t: 现在, 名 });
      状态.补过[名] = 现在;
      if (果) {
        占了 = true;
        发出.push({ 内容, 客户: 名 === "客户群" });
        for (const [键] of 们) {
          销留(键, 名);
          const 条 = 状态.alerts[键];
          if (条?.欠) 条.欠 = 条.欠.filter((x) => x !== 名);
          if (条 && 名 === "客户群") 条.客户 = true;
        }
      } else 状态.疑.push({ t: 现在, 群: [名] });
      // 当场存：后面半路退出，重启后也不重复补发
      if (!dry) {
        try {
          写状态(目录, 状态);
        } catch (e) {
          console.error(`[ent-alert] 状态写不了：${e && e.code ? e.code : "Error"}`);
        }
      }
    }
    if (占了) 状态.sent.push(现在);
  };
  for (const 项 of [...探活项, 补留, ...常规项]) {
    if (项 === 补留) {
      await 补留();
      continue;
    }
    const 该发群 = [配置.ALERT_WEBHOOK_OURS && "我方群", 项.客户 && 配置.ALERT_WEBHOOK_EVEN && "客户群"].filter((名) => 名 && (!项.只 || 项.只.includes(名)));
    if (!项.探活 && (满了() || (项.只 && 项.只.every(疑满了)))) {
      留下++;
      记留(项, 该发群);
      continue;
    }
    if (dry) {
      if (项.只) 状态.疑.push({ t: 现在, 群: [], 补: 项.只 });
      else if (!项.探活) 状态.sent.push(现在);
      发出.push({ 内容: 项.内容, 客户: 项.客户 });
      输出(`--- 将发${项.客户 ? "：我方 + 客户群" : "：仅我方"} ---\n${项.内容}`);
      if (项.客户) 输出(`--- 客户群实际文本 ---\n${客户群文本(项.内容, 艾特.有效)}`);
      continue;
    }
    const 群们 = [
      配置.ALERT_WEBHOOK_OURS && { 名: "我方群", 送: () => 发(取, 配置.ALERT_WEBHOOK_OURS, 配置.ALERT_SECRET_OURS, 项.内容, 现在, "我方群") },
      项.客户 && 配置.ALERT_WEBHOOK_EVEN && { 名: "客户群", 送: () => 发(取, 配置.ALERT_WEBHOOK_EVEN, 配置.ALERT_SECRET_EVEN, 客户群文本(项.内容, 艾特.有效), 现在, "客户群") },
    ].filter((g) => g && (!项.只 || 项.只.includes(g.名)));
    const 试键 = `${项.恢复 ? "恢复 " : ""}${项.键}`;
    const 先不发 = (名) => !项.探活 && (群歇着(名) || ((!!项.只 || !!状态.试过[试键]?.[名]) && 疑满了(名)));
    const 要发 = 群们.filter((g) => !先不发(g.名));
    记留(项, 该发群.filter(先不发));
    if (群们.length && !要发.length) {
      留下++;
      continue;
    }
    const 欠 = 群们.filter((g) => !要发.includes(g)).map((g) => g.名);
    const 说不清 = [];
    let 探活不清 = false;
    for (const g of 要发) {
      const 果 = await g.送();
      if (项.探活 && 果 === null) 探活不清 = true;
      else if (!果) 欠.push(g.名);
      else if (!项.恢复) 销留(项.键, g.名);
      if (项.探活) continue; if (果 !== false) 状态.到.push({ t: 现在, 名: g.名 });
      if (果 === null) {
        说不清.push(g.名);
        (状态.试过[试键] ??= {})[g.名] = 现在;
      } else if (果) delete 状态.试过[试键]?.[g.名];
    }
    if (!项.探活) {
      const 送到 = !群们.length || 欠.length < 群们.length;
      if (送到 && !项.只) 状态.sent.push(现在);
      else if (送到 || 说不清.length) 状态.疑.push({ t: 现在, 群: 说不清, 补: 要发.map((g) => g.名).filter((名) => !欠.includes(名)) });
    }
    // 一个群都没发出去：不记已报 / 已恢复，下一轮再发；只差一个群的记着，下一轮只补那个群
    if (群们.length && 欠.length === 群们.length) continue;
    const 旧条 = 状态.alerts[项.键];
    if (!探活不清) 发出.push({ 内容: 项.内容, 客户: 项.客户 });
    项.应用(探活不清);
    if (项.恢复 && 状态.留[项.键]) 状态.留[项.键].恢复过 = true; // 另一个群还留着没收到的那条：补发时写明现已不再报
    if (项.恢复 && 欠.length) 状态.alerts[项.键] = { ...旧条, 恢复欠: 欠 };
    else if (状态.alerts[项.键]) {
      if (欠.length) 状态.alerts[项.键].欠 = 欠;
      else delete 状态.alerts[项.键].欠;
    }
  }

  if (留下) console.error(`[ent-alert] 每小时上限 ${每小时上限} 条，本次 ${留下} 条留到下次`);

  for (const [键, 条] of Object.entries(状态.alerts)) if (键.startsWith("R5:") && 读到了) 条.末错 = 夜扫末错(键, 条);

  // 心跳：北京 09:00 起当天第一次，只发我方
  const 今天 = 北京日(现在);
  if (北京时(现在) >= 9 && 状态.heartbeatDay !== 今天 && !刚试过(状态.心跳试)) {
    let 摘要 = "";
    try {
      const 起 = 现在 - 24 * 3600_000;
      摘要 = 汇总(读记录(遥测目录, 起, 现在).记录, { 起, 止: 现在, top: 8 });
    } catch {
      摘要 = "（运行记录读不了）";
    }
    if (摘要.length > 3000) 摘要 = `${摘要.slice(0, 3000)}\n…（已截断）`;
    const 内容 = `[心跳] ${实例} 告警通道正常\n时间：${双时区(现在)}${地址们.length ? `\n探活：${地址们.map((u) => `${端口(u)} ${新健康[u].fails ? "不通" : "正常"}`).join("；")}` : ""}\n\n${摘要}`;
    if (dry) 输出(`--- 将发：仅我方（心跳）---\n${内容}`);
    const 成功 = dry || !配置.ALERT_WEBHOOK_OURS || (await 发(取, 配置.ALERT_WEBHOOK_OURS, 配置.ALERT_SECRET_OURS, 内容, 现在, "我方群"));
    if (成功) 发出.push({ 内容, 客户: false });
    if (成功 && !dry) 状态.heartbeatDay = 今天;
    if (成功 === null) 状态.心跳试 = 现在;
    else if (!dry) delete 状态.心跳试;
  }

  if (!dry) {
    if (地址们.length) 状态.health = 新健康;
    try {
      写状态(目录, 状态);
      if (退.探活 && !写退路(目录, 内存盘, { 上次: 退.上次 }, 现在)) for (const f of 退路文件们(目录, 内存盘)) fs.rmSync(f, { force: true }); // 已经并进状态，不能再盖回来
    } catch (e) {
      console.error(`[ent-alert] 状态写不了：${e && e.code ? e.code : "Error"}`);
    }
  }
  return { 发出 };
}

// 比对真实路径：用软链指到脚本时 argv[1] 是软链，import.meta.url 是真实路径，不解析会静默什么都不做（审查可改 9）
const 是入口 = (() => {
  try {
    return !!process.argv[1] && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
})();
if (是入口) {
  const 参数 = process.argv.slice(2);
  const 取值 = (名) => {
    const i = 参数.indexOf(名);
    return i >= 0 ? 参数[i + 1] : undefined;
  };
  const 目录 = 取值("--dir");
  const 现在 = 取值("--now") ? Date.parse(取值("--now")) : Date.now();
  if (!目录 || !Number.isFinite(现在)) {
    console.error("用法：node scripts/ent-alert.mjs --dir <数据目录> [--dry] [--now <ISO 时刻>]");
    process.exit(2);
  }
  try {
    await 运行({ 目录, dry: 参数.includes("--dry"), 现在, 内存盘: "/dev/shm" });
  } catch (e) {
    console.error(`[ent-alert] 出错：${e && e.message ? e.message : e}`);
  }
  process.exit(0);
}
