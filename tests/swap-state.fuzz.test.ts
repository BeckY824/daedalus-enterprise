/**
 * 换人状态模块（src/lib/swap-state.ts）带种子随机顺序测试：要么全换、要么不换。
 * 事件乱序、超时、失败、忽略、撤销、带回。每步核：
 *  ① 卡的「现」只在核对到齐的那一刻、范围内同时变成最近一次点的那位；变之前候选、现值（本次令号）、项目（那位的）都已到；
 *  ② 写入的客户编号 = 行上那位 = 状态里的现；已写入 / 已忽略的卡不在范围里、不被换；
 *  ③ 失败后一张都没换、确认立刻恢复；核对中没有待回的请求 = 永久灰（不许）。
 * 故意写错的变体（忽略令号 / 写原来那位）各自要在不少于三成种子上红；没到齐就换、已写的也换在界面档与手工改 src 验证。
 * 数据编造；不碰时钟（令号由测试自己递增）。
 */
import { describe, expect, it } from "vitest";
import { 初始状态, 归约, 在换, 批能确认, 写给谁, 行标, 说明句, 卡可确认, type 事件, type 换人态 } from "../src/lib/swap-state";

const 种子数 = Number(process.env.SWAP_FUZZ_SEEDS ?? 300);
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type 变体 = "无" | "忽略令" | "写原";
type 请求 = { 类: "候选" | "现值" | "项目"; id: string; 令?: number; 客户?: string };
const 文们: Record<string, string> = { c1: "星河 · NO.00001", c2: "星河 · NO.00002", c3: "星河 · NO.00003" };
const 种类 = ["set_status", "update_customer", "add_followup", "set_status", "update_customer"];

function 跑(seed: number, 变: 变体): string | null {
  const r = rng(seed);
  const 选 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const n = 3 + Math.floor(r() * 3);
  const 卡种 = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, kind: 选(种类), customerId: i === n - 1 && r() < 0.3 ? "c9" : "c1" }));
  let s: 换人态 = 初始状态(卡种);
  let 令 = 0;
  const 待: 请求[] = [];
  const 发过 = new Set<string>();
  const 到过 = new Set<string>(); // 「候选|id」「现值|id|令」「项目|id|客户」
  let 最近: { 令: number; 目标: string } | null = null;
  const 原 = (id: string) => 卡种.find((k) => k.id === id)!.customerId;
  const 卡 = (id: string) => s.卡们.find((c) => c.id === id)!;
  const 补请求 = () => {
    const 要 = (q: 请求, k: string) => { if (!发过.has(k)) { 发过.add(k); 待.push(q); } };
    for (const c of s.卡们) {
      if (c.候选.态 === "取中") 要({ 类: "候选", id: c.id }, `候选|${c.id}|${重取.get(c.id) ?? 0}`);
      if (c.项目) for (const [客, t] of Object.entries(c.项目)) if (t === "在途" && (客 === c.现 || (s.换?.阶段 === "核对" && s.换.范围.includes(c.id) && s.换.目标 === 客))) 要({ 类: "项目", id: c.id, 客户: 客 }, `项目|${c.id}|${客}|${重项.get(`${c.id}|${客}`) ?? 0}|${s.换?.阶段 === "核对" && s.换.目标 === 客 ? s.换.令 : 0}`);
    }
    const w = s.换;
    if (w?.阶段 === "核对") for (const id of w.范围) if (卡(id).要现值 && !w.值们[id]) 要({ 类: "现值", id, 令: w.令 }, `现值|${id}|${w.令}`);
  };
  const 重取 = new Map<string, number>(), 重项 = new Map<string, number>();
  const 发 = (e: 事件): string | null => {
    let ev = e;
    if (变 === "忽略令" && (e.类 === "现值到" || e.类 === "现值败") && s.换) ev = { ...e, 令: s.换.令 };
    const 前 = s;
    s = 归约(s, ev);
    if (e.类 === "选人" && s !== 前) 最近 = { 令: e.令, 目标: e.目标 };
    if (e.类 === "开始" && s.换) 最近 = { 令: e.令, 目标: s.换.目标 };
    if (e.类 === "撤销好") for (const k of Object.keys(卡(e.id).项目 ?? {})) if (卡(e.id).项目![k] === "在途") 重项.set(`${e.id}|${k}`, (重项.get(`${e.id}|${k}`) ?? 0) + 1); // 撤销回来后卡里的钩子重新取
    // 带回把卡的「现」直接改成那位：卡里取项目的钩子按客户重跑，上一回失败 / 取消后留在途的也重取（备项目现在会把失败的改回在途）
    if (e.类 === "带回" && 前.卡们.find((x) => x.id === e.id)?.现 !== 卡(e.id).现 && 卡(e.id).项目?.[e.客户] === "在途") 重项.set(`${e.id}|${e.客户}`, (重项.get(`${e.id}|${e.客户}`) ?? 0) + 1);
    if (e.类 === "重试") for (const c of s.卡们) { if (c.候选.态 === "取中") 重取.set(c.id, (重取.get(c.id) ?? 0) + 1); for (const k of Object.keys(c.项目 ?? {})) if (c.项目![k] === "在途") 重项.set(`${c.id}|${k}`, (重项.get(`${c.id}|${k}`) ?? 0) + 1); }
    补请求();
    const 变了 = s.卡们.filter((c) => c.现 !== 前.卡们.find((x) => x.id === c.id)!.现);
    if (变了.length && e.类 !== "带回") {
      if (!最近 || 变了.some((c) => c.现 !== 最近!.目标)) return `现变成 ${变了.map((c) => c.现)}，最近点的是 ${最近?.目标}`;
      const 范围 = e.类 === "选人" ? [e.来自] : e.类 === "开始" ? (e.全 ? 前.换!.范围 : [前.换!.来自]) : 前.换?.范围 ?? [];
      if (变了.length !== 范围.filter((id) => 前.卡们.find((x) => x.id === id)!.写 === "idle" && !(e.类 === "忽略" && e.id === id)).length) return `范围内没有一起换 ${JSON.stringify({e,变了:变了.map(c=>c.id),范围,前换:前.换,卡:前.卡们.map(c=>[c.id,c.写,c.现,c.原])})}`;
      for (const c of 变了) {
        if (前.卡们.find((x) => x.id === c.id)!.写 !== "idle") return `${c.id} 已写入 / 已忽略却被换了`;
        if (!到过.has(`候选|${c.id}`)) return `${c.id} 候选没到就换了`;
        if (c.要现值 && !到过.has(`现值|${c.id}|${前.换!.令}`)) return `${c.id} 没取到本次现值就换了`;
        if (c.项目 && !到过.has(`项目|${c.id}|${c.现}`)) return `${c.id} 项目没到就换了`;
      }
    }
    if (前.换?.阶段 === "核对" && s.换?.阶段 === "败" && s.卡们.some((c, i) => c.现 !== 前.卡们[i].现)) return "失败了却换了一部分";
    if (s.换?.阶段 === "败" && 在换(s)) return "失败后确认没恢复";
    return null;
  };
  补请求();
  if (r() < 0.85) while (待.some((q) => q.类 === "候选")) { const q = 待.splice(待.findIndex((x) => x.类 === "候选"), 1)[0]; 到过.add(`候选|${q.id}`); const e = 发({ 类: "候选到", id: q.id, 文们: 原(q.id) === "c1" ? 文们 : null }); if (e) return e; }
  for (let step = 0; step < 60; step++) {
    const 动 = r();
    let 错: string | null = null;
    if (动 < 0.4 && 待.length) {
      const q = 待.splice(r() < 0.5 ? 0 : Math.floor(r() * 待.length), 1)[0], 败 = r() < 0.2;
      if (q.类 === "候选") { if (败) 错 = 发({ 类: "候选败", id: q.id }); else { 到过.add(`候选|${q.id}`); 错 = 发({ 类: "候选到", id: q.id, 文们: 原(q.id) === "c1" ? 文们 : null }); } }
      else if (q.类 === "现值") { if (败) 错 = 发({ 类: "现值败", id: q.id, 令: q.令!, 话: r() < 0.5 ? "超时" : "x" }); else { 到过.add(`现值|${q.id}|${q.令}`); 错 = 发({ 类: "现值到", id: q.id, 令: q.令!, 值: { followStatus: "初次接触" } }); } }
      else if (败) 错 = 发({ 类: r() < 0.5 ? "项目败" : "项目超时", id: q.id, 客户: q.客户! });
      else { 到过.add(`项目|${q.id}|${q.客户}`); 错 = 发({ 类: "项目到", id: q.id, 客户: q.客户! }); }
    } else if (动 < 0.7) {
      const c = 选(s.卡们.filter((x) => x.可换 && x.候选.态 === "到了" && x.写 === "idle"));
      if (c) { const 目标 = 选(["c1", "c2", "c3"].filter((x) => x !== c.现)); 令 += 1; 错 = 发({ 类: "选人", 来自: c.id, 目标, 文: 文们[目标], 令 }); }
    } else if (动 < 0.78) { if (s.换?.阶段 === "选") { 令 += 1; 错 = 发({ 类: "开始", 全: r() < 0.6, 令 }); } }
    else if (动 < 0.82) { if (s.换?.阶段 === "败") { 令 += 1; 错 = 发({ 类: "重试", 令 }); } else if (s.换 && r() < 0.5) 错 = 发({ 类: "取消" }); }
    else if (动 < 0.92) {
      const ids = s.卡们.filter((c) => c.写 === "idle").map((c) => c.id).filter(() => r() < 0.8);
      if (批能确认(s, ids)) for (const id of ids) {
        错 = 发({ 类: "写中", id }) ?? 错;
        const 写 = 变 === "写原" ? 原(id) : 写给谁(s, id);
        if (写 !== 卡(id).现) 错 = 错 ?? `${id} 写给 ${写}，行上是 ${卡(id).现}`;
        if (行标(s, id).文 !== undefined && 卡(id).候选.态 === "到了" && 文们[卡(id).现!] !== 行标(s, id).文) 错 = 错 ?? `${id} 行标签对不上`;
        错 = 发({ 类: "写好", id }) ?? 错;
      }
    } else if (动 < 0.93) { const c = 选(s.卡们.filter((x) => x.写 === "idle")); if (c) 错 = 发({ 类: "忽略", id: c.id }); }
    else if (动 < 0.96) { const c = 选(s.卡们.filter((x) => x.写 === "done")); if (c) 错 = 发({ 类: "撤销好", id: c.id }); }
    else { const c = 选(s.卡们.filter((x) => x.写 === "idle" && x.可换)); if (c) 错 = 发({ 类: "带回", id: c.id, 客户: 选(["c1", "c2", "c3"]) }); }
    说明句(s);
    if (!错 && s.换?.阶段 === "核对" && !待.length) 错 = "核对中没有待回的请求（永久灰）";
    if (错) return `seed ${seed} step ${step}: ${错}`;
  }
  // 收尾：请求全部送到（候选 / 现值 / 项目都到）；失败的重试；选范围的取消；剩下能确认的得能确认
  for (const c of s.卡们) if (c.写 === "idle" && c.项目 && c.现 && (c.项目[c.现] === "失败" || c.项目[c.现] === "超时")) { 重项.set(`${c.id}|${c.现}`, (重项.get(`${c.id}|${c.现}`) ?? 0) + 1); 发({ 类: "项目请求", id: c.id, 客户: c.现 }); }
  let 重试过 = false;
  for (let k = 0; k < 40 && (待.length || s.换); k++) {
    if (!待.length) { if (s.换?.阶段 === "败" && !重试过) { 令 += 1; 重试过 = true; 发({ 类: "重试", 令 }); } else { 重试过 = false; 发({ 类: "取消" }); } continue; }
    const q = 待.shift()!, 键 = q.类 === "候选" ? `候选|${q.id}` : q.类 === "现值" ? `现值|${q.id}|${q.令}` : `项目|${q.id}|${q.客户}`;
    到过.add(键);
    const e = q.类 === "候选" ? 发({ 类: "候选到", id: q.id, 文们: 原(q.id) === "c1" ? 文们 : null }) : q.类 === "现值" ? 发({ 类: "现值到", id: q.id, 令: q.令!, 值: { followStatus: "初次接触" } }) : 发({ 类: "项目到", id: q.id, 客户: q.客户! });
    if (e) return `seed ${seed} 收尾: ${e}`;
  }
  const 余 = s.卡们.filter((c) => c.写 === "idle").map((c) => c.id);
  if (s.换) return `seed ${seed} 收尾后还在换 ${JSON.stringify({换:s.换,待,卡:s.卡们.map(c=>[c.id,c.写,c.现,c.候选.态,c.项目,c.要现值])})}`;
  if (余.length && !批能确认(s, 余)) return `seed ${seed} 收尾后仍不能确认：${余.filter((id) => !卡可确认(s, id)).join(",")} ${JSON.stringify({待,卡:s.卡们.map(c=>[c.id,c.写,c.现,c.原,c.候选.态,c.项目])})}`;
  return null;
}

describe("换人状态：随机顺序（全换或不换）", () => {
  it(`正常实现 ${种子数} 个种子都不红`, () => {
    const 红: string[] = [];
    for (let i = 1; i <= 种子数; i++) { const e = 跑(i, "无"); if (e) 红.push(e); }
    expect(红.slice(0, 3).map(x=>x.slice(0,900))).toEqual([]);
  });
  for (const 变 of ["忽略令", "写原"] as const) {
    it(`故意写错「${变}」红的种子不少于三成`, () => {
      let 红 = 0;
      for (let i = 1; i <= 种子数; i++) if (跑(i, 变)) 红 += 1;
      console.log("变体", 变, "红", 红, "/", 种子数);
      expect(红).toBeGreaterThanOrEqual(种子数 * 0.3);
    });
  }
});
