"use client";

/**
 * 合同自动识别的界面（T-1131，E-1606）：选文件 → 核对单（原文、页码、逐项确认）→「填进去」才进草稿 → 人自己点保存。
 * 金额一律要人对原文确认；认出的数只填空着的格子，手填的不盖（规矩同 packs/finance/lib/invoice-ocr/ui-merge.ts）。
 * 合同保存成功后：文件作为合同附件传一次；认到付款阶段的问一句要不要也填（打开付款阶段编辑框带好，核对后自己存）。
 * 样式在 contract-ocr.css（由两个项目页引入）。
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "antd";
import AmountInput from "@/components/AmountInput";
import SideDrawer from "@/components/kit/SideDrawer";
import { useHeldFiles } from "@/components/FormDraft";
import { 传附件, 预备附件, type 备好的 } from "@/lib/attachment-upload";
import { 类型转分类 } from "@/lib/project/attach-kind-rules";
import { 重试前查, 在别处话, 查不了话, type 试过 } from "@/lib/project/attach-retry";
import { 币种名, 金额 } from "@/lib/currency";
import { 千分位 } from "@/lib/money-input";
import type { 合同认到, 金额项, 项 } from "@/lib/contract-ocr/fields";
import { 不一样话, 两格, 动, 拦币话, 认出的币, type 一对, type 动作 } from "@/lib/contract-ocr/pair";
import type { 带来的段 } from "@/packs/finance/ui/projects/id/finance/StageCard";
import { 带初值打开付款阶段 } from "@/packs/finance/ui/projects/id/finance/stage-prefill";

export const 等久话 = "还在认，前面可能还有一份，请稍等";
export const 大小话 = "最多 10 MB，扫描件大就分几份传";
export const 已有阶段话 = "已有付款阶段，请自己核对";
const 认不了大话 = "文件超过 10 MB，认不了，请手填；保存后仍会作为附件上传";
const 最大字节 = 10 * 1024 * 1024;

type 草稿格 = { 号: string; 数: number | null; 币: string };
type 果 = 合同认到 & { 提示?: string; 认了页数?: number; 页数?: number; 份: number };

/** 这一项不用单独确认就能填：把握高、又没带说明（金额永远不算） */
const 直接能用 = (x: 项<string>) => x.把握 === "高" && !x.说明;

/** 一处金额：原文并排摆着，挑一个或改数，点「确认」才算数。币 = 确认时一起认的那个币种（阶段金额没有自己的币种） */
function Money认额({ 名, 项: x, 数, 改, 已认, 认, 币, 缺币 }: { 名: string; 项: 金额项; 数: number | null; 改: (v: number | null) => void; 已认: boolean; 认: () => void; 币: string | null; /** 合同金额那一处才给：币种写明在确认旁边，没认出给「就用」 */ 缺币?: { 默认: string; 用: () => void } | "不缺" }) {
  return (
    <div className="cocr-money">
      {x.说明 && <div className="cocr-warn">{x.说明}</div>}
      {x.候选.map((c, i) => (
        <label className="cocr-cand" key={i}>
          {x.候选.length > 1 && <input type="radio" name={`cocr-${名}`} aria-label={`${名}用 ${c.值}`} checked={数 === c.值} onChange={() => 改(c.值)} />}
          <span className="cocr-cand-v num">{c.币 ?? 币 ? 金额(c.值, c.币 ?? 币!) : 千分位(c.值)}</span>
          <q className="cocr-src">{c.原文}</q>
          <span className="muted">第 {c.页} 页</span>
        </label>
      ))}
      <div className="cocr-confirm">
        <AmountInput 原因在格下 aria-label={`${名}确认数`} placeholder="对着原文填" min={0.01} max={1e12} precision={2} currency={币} value={数} onChange={改} />
        {缺币 && (币 ? <span data-testid="cocr-pair-cur">{币种名(币)}</span> : 缺币 !== "不缺" && <Button aria-label={`就用${币种名(缺币.默认)}`} onClick={缺币.用}>就用{币种名(缺币.默认)}</Button>)}
        <Button type={已认 ? "default" : "primary"} disabled={数 == null || !(数 > 0) || (!!缺币 && !币)} aria-label={`确认${名}`} onClick={认}>{已认 ? "已确认" : "确认"}</Button>
      </div>
    </div>
  );
}

/** 付款阶段里只有金额的那一段 */
function Money段额({ 名, 项: x, 认过, 认, 币 }: { 名: string; 项: 金额项; 认过: number | undefined; 认: (v: number | undefined) => void; 币: string }) {
  const [数, set数] = useState<number | null>(x.值);
  return <Money认额 名={名} 项={x} 数={数} 改={(v) => { set数(v); 认(undefined); }} 已认={认过 !== undefined} 认={() => 认(数!)} 币={币} />;
}

/** 认 不给 = 这一项不单独确认（币种和金额一起确认） */
function 认字({ 名, 项: x, 已认, 认, 显示 }: { 名: string; 项: 项<string>; 已认?: boolean; 认?: () => void; 显示: (v: string) => string }) {
  return (
    <div className="cocr-mod" data-testid={`cocr-${名}`}>
      <div className="cocr-head"><b>{名}</b>{x.值 == null ? <span className="muted">没认出</span> : <><span className="num">{显示(x.值)}</span><span className={直接能用(x) ? "cocr-ok" : "cocr-warn"}>{直接能用(x) ? "把握高" : "把握低，请核对"}</span></>}</div>
      {x.说明 && <div className="cocr-warn">{x.说明}</div>}
      {x.原文 && <div><q className="cocr-src">{x.原文}</q> <span className="muted">第 {x.页} 页</span></div>}
      {认 && x.值 != null && !直接能用(x) && <Button size="small" aria-label={`确认${名}`} onClick={认}>{已认 ? "已确认" : "确认"}</Button>}
    </div>
  );
}

export function useContractOcr<T extends 草稿格 & { kind: string }>({ projectId, 识别, 新, set新, 空草稿 }: {
  projectId: string;
  /** 服务端给了才有入口（开关开着、能录合同、不是外贸项目） */
  识别?: { 已有阶段: boolean };
  新: T | null;
  set新: (f: (d: T | null) => T | null) => void;
  空草稿: () => T;
}) {
  const router = useRouter();
  const 选 = useRef<HTMLInputElement>(null);
  const 轮 = useRef(0);
  const 停 = useRef<AbortController | null>(null);
  const [文件, set文件] = useState<File | null>(null);
  const [认中, set认中] = useState(false);
  const [久, set久] = useState(false);
  const [话, set话] = useState<string | null>(null);
  const [果, set果] = useState<果 | null>(null);
  const [开单, set开单] = useState(false);
  const [认过, set认过] = useState<Record<string, number>>({});
  /** 金额和币种这一对（规矩见 lib/contract-ocr/pair.ts）；改它只走 动对() */
  const [对, set对] = useState<一对 | null>(null);
  const 动对 = (a: 动作) => set对((p) => 动(p, a));
  /** 填进去过哪几项确认、合同号是不是系统填的 / 人改过 */
  const [填过, set填过] = useState<readonly string[]>([]);
  const [缺认, set缺认] = useState<string | null>(null);
  const 号来 = useRef({ 系统: false, 人改: false });
  const [旁, set旁] = useState<string[]>([]);
  const [附件, set附件] = useState<{ 话: string; 重传?: File } | null>(null);
  const [问阶段, set问阶段] = useState<{ 行们: 带来的段[]; 漏: number; 原有: boolean } | null>(null);
  const [阶段话, set阶段话] = useState<string | null>(null);
  // 点了「填付款阶段」、卡还没挂上：记下问的是哪一次；不问了、换项目、离开页面都不再等
  const [等卡, set等卡] = useState<typeof 问阶段>(null);
  useEffect(() => {
    if (!等卡 || 等卡 !== 问阶段) return;
    return 带初值打开付款阶段(projectId, 等卡.行们, (开了) => {
      set等卡(null);
      set阶段话(开了 ? null : "这里打不开付款阶段，请到「财务办理」里的付款阶段填");
    });
  }, [projectId, 等卡, 问阶段]);
  const 备 = useRef<备好的 | undefined>(undefined);
  const 试过们 = useRef<试过[]>([]);
  const 传着 = useRef(false);
  useHeldFiles(文件 ? 1 : 0);

  const 中止 = () => { 轮.current++; 停.current?.abort(); 停.current = null; set认中(false); set久(false); };
  useEffect(() => () => { 停.current?.abort(); }, []);

  /** 上一份带来的值全部退掉；人手改过的留着 */
  function 退回() {
    if (号来.current.系统) set新((d) => (d ? { ...d, 号: "" } : d));
    号来.current.系统 = false;
    动对({ 做: "换文件" });
    set果(null); set认过({}); set旁([]); set话(null); set开单(false); set填过([]); set缺认(null);
  }

  async function 认(f: File) {
    中止();
    if (f.size > 最大字节) { set话(认不了大话); return; }
    const 号 = 轮.current;
    const c = new AbortController();
    停.current = c;
    set认中(true); set话(null);
    const 久钟 = setTimeout(() => { if (轮.current === 号) set久(true); }, 8000);
    const 超钟 = setTimeout(() => c.abort(), 120_000);
    try {
      const res = await fetch(`/api/contract/ocr?${new URLSearchParams({ projectId })}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f, signal: c.signal });
      const r = (await res.json().catch(() => ({}))) as Partial<果> & { ok?: boolean; error?: string; 忙?: boolean };
      if (轮.current !== 号) return;
      if (!res.ok || !r.ok || !r.总金额) set话(r.error ?? "识别没成功，请手动填写");
      else if (r.忙) set话(r.提示 ?? "识别的人多，请稍后再试，或手动填写");
      else {
        const 到 = r as 果;
        set果({ ...到, 份: 号 });
        动对({ 做: "选候选", 金额: 到.总金额.值, 币: 认出的币(到, 到.总金额.值), 份: 号 });
        set话(r.提示 ?? null); set开单(true);
      }
    } catch {
      if (轮.current === 号) set话(c.signal.aborted ? "识别太久没回，已停止，请手动填写" : "网络断了，没识别成，请手动填写");
    } finally {
      clearTimeout(久钟); clearTimeout(超钟);
      if (轮.current === 号) { set认中(false); set久(false); 停.current = null; }
    }
  }

  function 选了(f: File) {
    退回();
    set文件(f);
    set附件(null); set问阶段(null); set阶段话(null);
    set新((d) => d ?? 空草稿());
    void 认(f);
  }
  function 去掉() { 中止(); 退回(); set文件(null); }
  /** 关框（取消新增、改去改别的合同） */
  function 清() { 去掉(); set对(null); 号来.current = { 系统: false, 人改: false }; }

  /** 表单里看到的草稿：金额、币种两格以这一对为准 */
  const 值 = 新 && { ...新, ...两格(对, 新) };

  /** 表单里人改的 */
  function 改(d: T, 选了币?: boolean) {
    if (值 && d.号 !== 值.号) 号来.current = { 系统: false, 人改: true };
    if (值 && (!Object.is(d.数, 值.数) || d.币 !== 值.币 || (选了币 && 对?.来源 !== "识别"))) 动对({ 做: "手改", 金额: d.数, 币: d.币 || null, 选了币 });
    set新(() => d);
  }

  const 字值 = (x: 项<string>, 名: string) => (x.值 != null && (直接能用(x) || 认过[名] !== undefined) ? x.值 : undefined);
  const 额认了 = 对?.来源 === "识别" && 对.确认过;

  function 填进去() {
    if (!果 || !新) return;
    // 填过的项又改了、还没重新确认：不关核对单，点名是哪一项
    const 缺 = 填过.filter((k) => (k === "总金额" ? 对?.来源 === "识别" && !对.确认过 : 认过[k] === undefined));
    if (缺.length) { set缺认(`${缺.map((k) => (k === "总金额" ? "合同金额" : k.startsWith("阶段") ? `第 ${Number(k.slice(2)) + 1} 段金额` : k)).join("、")}改过还没确认，确认后再填`); return; }
    set缺认(null);
    set填过([...Object.keys(认过), ...(额认了 ? ["总金额"] : [])]);
    动对({ 做: "填进去" });
    const 号 = 字值(果.合同号, "合同号")?.slice(0, 60);
    const 旁话: string[] = [];
    if (号 !== undefined) {
      if (!号来.current.人改 && (!新.号.trim() || 号来.current.系统)) { set新((d) => (d ? { ...d, 号 } : d)); 号来.current.系统 = true; }
      else if (新.号 !== 号) 旁话.push(`认出的合同号是 ${号}，和您填的不一样`);
    }
    set旁(旁话); set开单(false);
  }

  /** 选了文件之后不按默认币悄悄存（规矩见 拦币话） */
  const 拦存 = 新 ? 拦币话(对, 果, 新, 文件 ? { 认中 } : null) : null;

  /** 交给服务端的识别记录；有它时金额要按「确认过」的样子交 */
  const 记录 = () => (果 ? { 合同号: 果.合同号.值, 币种: 果.币种.值, 总金额: 果.总金额.候选.map((c) => c.值) } : undefined);

  function 阶段行们() {
    const 行们: 带来的段[] = [];
    let 漏 = 0;
    for (const [i, s] of (果?.阶段 ?? []).entries()) {
      const 数 = 认过[`阶段${i}`];
      // 有比例按比例走（把握低要点过确认）；只有金额的必须确认过金额
      if (s.比例 != null ? s.把握 !== "高" && 数 === undefined : 数 === undefined) { 漏++; continue; }
      行们.push({ name: s.名称, percent: s.比例, amount: s.比例 != null ? null : 数, triggerEvent: s.起算, days: s.天数, dayKind: s.日种 });
    }
    return { 行们, 漏 };
  }

  async function 传(f: File, 重试: boolean) {
    if (传着.current) return;
    传着.current = true;
    set附件({ 话: "合同附件正在传" });
    try {
      if (!备.current) { try { 备.current = await 预备附件(f); } catch { /* 准备不了让上传自己报错 */ } }
      const 本次: 试过 = { 类型: "合同", 回款: null };
      // 上次可能已经存上了（回应丢了）：先查，不传第二份
      if (重试) {
        const 查 = await 重试前查({ projectId, 名: 备.current?.名 ?? f.name, 体: 备.current?.体 ?? f, 本次, 试过们: 试过们.current, 列凭证: async () => null });
        if (查.结果 === "已在当前") { set附件({ 话: "合同附件已经传上了" }); router.refresh(); return; }
        if (查.结果 !== "没有") { set附件({ 话: 查.结果 === "在别处" ? 在别处话(查.类型) : 查不了话, 重传: f }); return; }
      }
      试过们.current = [本次];
      const x = await 传附件({ projectId }, f, 类型转分类("合同"), null, 备.current).catch(() => ({ ok: false as const, error: "没传上，请检查网络后再试" }));
      if (!x.ok) { set附件({ 话: `合同已保存，附件没传上：${x.error}`, 重传: f }); return; }
      set附件({ 话: `合同附件已传上${x.自动推到?.length ? `；必填齐了，自动推进到 ${x.自动推到.join(" → ")}` : ""}` });
      router.refresh();
    } finally { 传着.current = false; }
  }

  /** 合同存成功后：传附件、问付款阶段 */
  function 存好了() {
    const f = 文件;
    const { 行们, 漏 } = 阶段行们();
    const 认到阶段 = !!果?.阶段.length;
    中止();
    set文件(null); set果(null); set认过({}); set对(null); 号来.current = { 系统: false, 人改: false }; set旁([]); set话(null); set开单(false); set填过([]); set缺认(null);
    if (认到阶段 && 识别) set问阶段({ 行们, 漏, 原有: 识别.已有阶段 });
    if (f) { 备.current = undefined; 试过们.current = []; void 传(f, false); }
  }

  const 低数 = 果 ? (果.合同号.值 != null && !直接能用(果.合同号) && 认过.合同号 === undefined ? 1 : 0) + (果.总金额.候选.length && 对?.来源 === "识别" && !对.确认过 ? 1 : 0) : 0;
  const 记 = (名: string) => (v: number | undefined) => { set缺认(null); set认过((m) => { const n = { ...m }; if (v === undefined) delete n[名]; else n[名] = v; return n; }); };
  const 手归 = 对?.来源 === "手填";
  /** 核对单里换数（挑候选或对着原文改）：币种跟着这个数走，没认出就留着人刚选的 */
  const 挑数 = (v: number | null) => { if (!果) return; set缺认(null); 动对({ 做: "选候选", 金额: v, 币: 认出的币(果, v) ?? 对?.币 ?? null, 份: 果.份 }); };
  const 默认币 = 空草稿().币;
  /** 核对单上币种那一栏写的：选中的金额自带另一种币就写它 */
  const 带币 = 果 && 认出的币(果, 对?.金额 ?? null);
  const 币项: 项<string> = !果 ? { 值: null, 把握: "没认出", 原文: null, 页: null }
    : 带币 && 带币 !== 果.币种.值 ? { ...(果.总金额.候选.find((c) => c.值 === 对?.金额) ?? { 原文: null, 页: null }), 值: 带币, 把握: "低", 说明: "按您选的金额带的币种" } : 果.币种;
  const 单币 = 对?.币 ?? 果?.币种.值 ?? (新?.币 || "CNY");

  const 抽屉 = 果 && (
    <SideDrawer 宽={640} rootClassName="cocr-drawer" title="合同识别核对" open={开单} onClose={() => set开单(false)}
      footer={<div className="cocr-foot">{缺认 ? <span className="cocr-warn" role="alert">{缺认}</span> : 低数 > 0 && <span className="muted">有 {低数} 项没确认，不会填</span>}<Button onClick={() => set开单(false)}>先不填</Button><Button type="primary" onClick={填进去}>填进去</Button></div>}>
      <div data-testid="cocr-sheet" className="cocr-sheet">
        {果.提示 && <div className="cocr-mod cocr-warn">{果.提示}</div>}
        <div className="cocr-mod" data-testid="cocr-总金额">
          <div className="cocr-head"><b>合同金额</b>{果.总金额.把握 === "没认出" ? <span className="muted">没认出</span> : <span className="cocr-warn">要核对</span>}</div>
          {手归 ? (
            <div className="cocr-money" data-testid="cocr-own">
              <div className="cocr-warn">金额或币种您自己填过，以表单里的为准</div>
              {果.总金额.候选.map((c, i) => <div className="cocr-cand" key={i}><span className="cocr-cand-v num">{c.币 ?? 果.币种.值 ? 金额(c.值, c.币 ?? 果.币种.值!) : 千分位(c.值)}</span><q className="cocr-src">{c.原文}</q><span className="muted">第 {c.页} 页</span></div>)}
            </div>
          ) : (
            <Money认额 名="合同金额" 项={果.总金额} 数={对?.金额 ?? null} 改={挑数} 已认={!!对?.确认过} 认={() => { set缺认(null); 动对({ 做: "确认", 份: 果.份 }); }} 币={对?.币 ?? null}
              缺币={果.币种.值 ? "不缺" : { 默认: 默认币, 用: () => 动对({ 做: "选候选", 金额: 对?.金额 ?? null, 币: 默认币, 份: 果.份 }) }} />
          )}
        </div>
        <认字 名="币种" 项={币项} 显示={币种名} />
        <认字 名="合同号" 项={果.合同号} 已认={认过.合同号 !== undefined} 认={() => 记("合同号")(1)} 显示={(v) => v} />
        {果.阶段.map((s, i) => (
          <div className="cocr-mod" key={i} data-testid="cocr-stage">
            <div className="cocr-head"><b>{s.名称}</b><span className="num">{s.比例 != null ? `${s.比例}%` : ""}</span><span>{s.起算}{s.天数 != null ? (s.日种 ? `后 ${s.天数} 个${s.日种}` : `后 ${s.天数} 天（工作日还是自然日没分清，带过去后请选）`) : ""}</span><span className={s.把握 === "高" ? "cocr-ok" : "cocr-warn"}>{s.把握 === "高" ? "把握高" : "把握低，请核对"}</span></div>
            <div><q className="cocr-src">{s.原文}</q> <span className="muted">第 {s.页} 页</span></div>
            {s.比例 == null && s.金额 ? <Money段额 key={果.份} 名={`第 ${i + 1} 段金额`} 项={s.金额} 认过={认过[`阶段${i}`]} 认={记(`阶段${i}`)} 币={单币} />
              : s.把握 !== "高" && <Button size="small" aria-label={`确认第 ${i + 1} 段`} onClick={() => 记(`阶段${i}`)(1)}>{认过[`阶段${i}`] === undefined ? "确认" : "已确认"}</Button>}
          </div>
        ))}
      </div>
    </SideDrawer>
  );

  /** 合同卡里常在的那一段：入口、识别进度、附件和付款阶段的后续 */
  const 条 = (
    <>
      {识别 && (
        <div className="cocr-bar">
          <Button onClick={() => 选.current?.click()}>{文件 && 新 ? "换文件" : "上传合同自动认"}</Button>
          <input ref={选} type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" data-testid="cocr-input"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) 选了(f); }} />
          <span className="muted">{大小话}</span>
          {文件 && 新 && (
            <div className="cocr-file" data-testid="cocr-file">
              <span className="cocr-name">{文件.name}</span>
              <span className="muted">保存合同后作为附件上传</span>
              {果 && <Button type="link" size="small" onClick={() => set开单(true)}>看核对单</Button>}
              {!果 && !认中 && 文件.size <= 最大字节 && <Button type="link" size="small" onClick={() => void 认(文件)}>再认一次</Button>}
              <Button type="link" size="small" onClick={去掉}>去掉文件</Button>
            </div>
          )}
          {认中 && <div role="status">{久 ? 等久话 : "正在认"}</div>}
          {话 && !认中 && <div role="status" className="cocr-warn">{话}</div>}
          {旁.map((x) => <div key={x} className="cocr-warn" data-testid="cocr-diff">{x}</div>)}
          {果 && 不一样话(对, 果).map((x) => <div key={x} className="cocr-warn" data-testid="cocr-diff">{x}</div>)}
        </div>
      )}
      {附件 && <div role="status" className="cocr-after" data-testid="cocr-attach">{附件.话}{附件.重传 && <Button size="small" onClick={() => void 传(附件.重传!, true)}>再传一次</Button>}</div>}
      {问阶段 && (问阶段.原有 ? <div role="status" className="cocr-after" data-testid="cocr-stage-ask">{已有阶段话}</div> : !识别?.已有阶段 && (
        <div className="cocr-after" data-testid="cocr-stage-ask">
          {问阶段.行们.length > 0 && <><span>付款阶段也按这个填吗</span>
            <Button size="small" type="primary" loading={等卡 === 问阶段} onClick={() => { set阶段话(null); set等卡(问阶段); }}>填付款阶段</Button></>}
          {问阶段.漏 > 0 && <span className="muted">有 {问阶段.漏} 段没确认，没带过去</span>}
          <Button size="small" type="link" onClick={() => set问阶段(null)}>不用</Button>
          {阶段话 && <span className="cocr-warn">{阶段话}</span>}
        </div>
      ))}
      {抽屉}
    </>
  );

  /** 写在币种那一格旁的话；核对单还没填进去时不催 */
  const 币话 = 手归 || !果 ? 拦存 : null;

  return { 条, 值, 改, 清, 记录, 存好了, 拦存, 币话 };
}
