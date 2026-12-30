"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import { Button, Input, Modal, Upload } from "antd";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import { 出错原话 } from "@/lib/stale-deploy";
import type { 批次行, 核对预览, 确认结果, 预览格 } from "@/packs/finance/lib/recon-page";
import type { 写结果, 撤结果 } from "@/packs/finance/lib/recon-batch";
import { 写核对表一段, 撤核对表一段 } from "@/packs/finance/ui/invoicing/recon-actions";
import ImportUnfixed from "@/packs/finance/ui/settings/ImportUnfixed";
import { useHeldFiles } from "@/components/FormDraft";
import { 导入图标 } from "@/components/IoIcons";

/**
 * 开票页「导入核对表」（T-0611）：选表 → 看这次改哪些 → 财务点确认才写 → 能整批撤回。
 * 写和撤都分段，做一段回来一次；中途关掉页面，已写的都记着，再进来「接着写」或「撤回」。
 * 手机上不摆上传（表在电脑上填），没做完的批次照样能看、能接着做。
 */
type 写好 = Extract<写结果, { ok: true }>;
type 撤好 = Extract<撤结果, { ok: true }>;
type 步骤 =
  | { 在: "选表" }
  | { 在: "预览"; 文件: File; 看: 核对预览 }
  | { 在: "写"; id: string; 果: 写好 | null }
  | { 在: "撤"; id: string; 果: 撤好 | null };

const 先列 = 50;
const 数 = (n: number) => n.toLocaleString("en-US");
const 空字 = (s: string) => s || "空";
const 单字 = (x: { 客户: string; 订单: string }) => [x.客户, x.订单].filter(Boolean).join(" · ") || "认不出的订单";
const 位字 = (x: { 页: string; 行号: number }) => `${x.页} 第 ${x.行号} 行`;

/** 「另有 N 格、M 行没写」：数字由服务端给，都写了就不出 */
function 没写条({ 数们, sub, actions }: { 数们: { 格: number; 行: number }; sub: string; actions?: ReactNode }) {
  const 几 = [数们.格 > 0 && `${数(数们.格)} 格`, 数们.行 > 0 && `${数(数们.行)} 行`].filter(Boolean).join("、");
  return 几 ? <SchemeBar kind="warn" label="没写全" testid="recon-left" sub={sub} actions={actions}>另有 {几}没写</SchemeBar> : null;
}

/** 一段清单：先列 50 条，点了再全列 */
function ReconList<T>({ 题, 说, 们, 画, 警 }: { 题: string; 说?: string; 们: readonly T[]; 画: (x: T) => ReactNode; 警?: boolean }) {
  const [全, set全] = useState(false);
  if (!们.length) return null;
  return (
    <section className="recon-sec">
      <h4 className={警 ? "recon-h recon-warn" : "recon-h"}>{题}</h4>
      {说 && <p className="recon-note">{说}</p>}
      <ul className="recon-list">{(全 ? 们 : 们.slice(0, 先列)).map((x, i) => <li key={i}>{画(x)}</li>)}</ul>
      {!全 && 们.length > 先列 && <Button size="small" type="text" onClick={() => set全(true)}>还有 {数(们.length - 先列)} 条，全部列出</Button>}
    </section>
  );
}
const 头行 = (x: { 客户: string; 订单: string; 页: string; 行号: number }) => <div className="recon-who"><span>{单字(x)}</span><span className="recon-note">{位字(x)}</span></div>;
const 改行 = (g: 预览格) => <>{头行(g)}<div className="recon-diff"><span>{g.字段}</span><s>{空字(g.现)}</s><span aria-label="改成">→</span><b>{空字(g.新)}</b></div>{g.因 && <div className="recon-note">{g.因}</div>}</>;

function ReconPreview({ 看 }: { 看: 核对预览 }) {
  const 挑 = (...们: 预览格["结果"][]) => 看.格们.filter((g) => 们.includes(g.结果));
  const 暂 = 挑("暂缓");
  const 没写处 = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="recon-bars sc-bar-multi">
        <没写条 数们={看.另没写} sub="确认写入也不会写这些" actions={<SchemeAct onClick={() => 没写处.current?.scrollIntoView({ block: "start" })}>看是哪些</SchemeAct>} />
        {看.含确认 && <SchemeBar kind="warn" label="撤回" testid="recon-confirm-note" sub="要写的格里有确认">写入后只有系统管理员能撤回这一批</SchemeBar>}
        {看.带确认 && 看.会固定.length > 0 && <SchemeBar kind="warn" label="固定提成">写入后会当场固定提成 {数(看.会固定.length)} 单</SchemeBar>}
      </div>
      <p className="recon-sum">这次会改 <b>{数(看.计数.单)}</b> 单、<b>{数(看.计数.要写)}</b> 格。还没有写入，核对后点「确认写入」。{看.计数.已是 > 0 && `另有 ${数(看.计数.已是)} 格系统里已经是表里的数，不用改。`}</p>
      {看.提示.map((t) => <p key={t} className="recon-note">{t}</p>)}
      <ReconList 警 题="会当场固定提成的单" 们={看.带确认 ? 看.会固定 : []} 画={单字} />
      <ReconList 题={`要改的 ${数(看.计数.要写)} 格`} 们={挑("要写")} 画={改行} />
      <div ref={没写处}>
      <ReconList 警 题={`以系统为准，不改 ${数(看.计数.以系统为准)} 格`} 说="导出之后系统里已经改过。要改成表里的数，请重新导出一份再填，或在页面上直接改" 们={挑("以系统为准")}
        画={(g) => <>{头行(g)}<div className="recon-diff"><span>{g.字段}</span><span>导出时 {空字(g.原)}，系统现在 <b>{空字(g.现)}</b>，表里填 {空字(g.新)}</span></div>{g.因 && <div className="recon-note">{g.因}</div>}</>} />
      <ReconList 警 题={`不能写 ${数(看.计数.不写)} 格`} 们={挑("不写")} 画={(g) => <>{头行(g)}<div className="recon-diff"><span>{g.字段}</span><span>{g.因}</span></div></>} />
      <ReconList 题={`这次先不写 ${数(暂.length)} 格`} 们={暂} 画={(g) => <>{头行(g)}<div className="recon-diff"><span>{g.字段}</span><span>{g.因}</span></div></>} />
      <ReconList 警 题={`整行没收 ${数(看.整行不写.length)} 行`} 们={看.整行不写} 画={(x) => <>{头行(x)}<div>{x.因}</div></>} />
      </div>
      <ReconList 警 题={`外币结算没有汇率 ${数(看.外币缺汇率.length)} 单`} 们={看.外币缺汇率} 画={(x) => <>{单字(x)}<div className="recon-note">{x.币种}：{x.自动 ? "写入前按进订单那天自动取，取不到这一单不写" : "先在项目里补赢单日汇率再导"}</div></>} />
      <ReconList 题={`提成已固定，不随这次改动变 ${数(看.提成已固定.length)} 单`} 们={看.提成已固定} 画={单字} />
      <ReconList 题={`表里写了备注 ${数(看.备注们.length)} 条`} 说="备注不会写进系统，要在页面上处理" 们={看.备注们} 画={(x) => <>{头行(x)}<div>{x.文字}</div></>} />
    </>
  );
}

async function 传<T>(项: Record<string, string | File>): Promise<T> {
  const fd = new FormData();
  for (const [k, v] of Object.entries(项)) fd.append(k, v);
  const res = await fetch("/api/invoicing/recon", { method: "POST", body: fd });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(j.error ?? `上传没成功（${res.status}），请重试`);
  return j;
}

export default function ReconImport({ 批次们, 还有更早 }: { 批次们: 批次行[]; 还有更早: boolean }) {
  const router = useRouter();
  const [开, set开] = useState(false);
  const [步, set步] = useState<步骤>({ 在: "选表" });
  useHeldFiles(步.在 === "预览" ? 1 : 0);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const [撤谁, set撤谁] = useState<string | null>(null);
  const [原因, set原因] = useState("");
  const 没完 = 批次们.filter((b) => b.状态 === "没写完" || b.状态 === "没撤完");

  const 占着 = useRef(false); // 连点时状态还没刷新，靠它当场挡住
  const 做 = async (f: () => Promise<void>) => {
    if (占着.current) return;
    占着.current = true; set忙(true); set错("");
    try { await f(); } catch (e) { set错(出错原话(e, "没做完，请稍后再试")); } finally { 占着.current = false; set忙(false); }
  };
  const 预览 = (文件: File) => 做(async () => { set步({ 在: "预览", 文件, 看: await 传<核对预览>({ 做: "预览", 表: 文件 }) }); });
  const 写 = async (id: string) => {
    let 抛: unknown;
    set步({ 在: "写", id, 果: null });
    try {
      for (;;) {
        const r = await 写核对表一段(id);
        if (!r.ok) { if (r.不能写) set步({ 在: "选表" }); throw new Error(r.error); } // 不许接着写的回列表，那里能撤
        set步({ 在: "写", id, 果: r });
        if (r.完了) return;
      }
    } catch (e) { 抛 = e; throw e; } finally { 连着才刷新(router, 抛); }
  };
  const 撤 = async (id: string, 因: string) => {
    set步({ 在: "撤", id, 果: null }); set撤谁(null);
    let 抛: unknown;
    try {
      for (;;) {
        const r = await 撤核对表一段(id, 因);
        if (!r.ok) throw new Error(r.error);
        set步({ 在: "撤", id, 果: r });
        if (r.完了) return;
      }
    } catch (e) { 抛 = e; throw e; } finally { 连着才刷新(router, 抛); }
  };
  const 确认 = (文件: File, 看: 核对预览) => 做(async () => {
    let r: Extract<确认结果, { ok: true }>;
    try {
      r = await 传({ 做: "确认", 表: 文件, 摘要: 看.摘要, 看过: JSON.stringify(看.格们.filter((g) => g.结果 === "要写").map((g) => g.键)), 看过固定: JSON.stringify(看.会固定.map((x) => x.编号)) });
    } catch (e) { 连着才刷新(router, e); throw e; } // 可能已经开了批、只是回话没收到：刷新后在「没写完」里看得到
    if (!r.批次Id) { set步({ 在: "预览", 文件, 看: await 传<核对预览>({ 做: "预览", 表: 文件 }) }); throw new Error("没有要写的了，下面是重新比对的结果"); }
    await 写(r.批次Id);
  });
  const 回去 = () => { set步({ 在: "选表" }); set错(""); set撤谁(null); };
  const 关 = () => { set开(false); if (!忙) 回去(); };

  const 要写 = 步.在 === "预览" ? 步.看.计数.要写 : 0;
  const 做完 = (步.在 === "写" || 步.在 === "撤") && !!步.果?.完了;
  const 页脚 = 步.在 === "预览"
    ? [<Button key="b" disabled={忙} onClick={回去}>换一张表</Button>, <Button key="w" type="primary" loading={忙} disabled={!要写} onClick={() => void 确认(步.文件, 步.看)}>{要写 ? `确认写入 ${数(要写)} 格` : "没有要写的"}</Button>]
    : 步.在 !== "选表" && !忙 ? [<Button key="b" onClick={回去}>返回</Button>, <Button key="c" type="primary" onClick={关}>{做完 ? "完成" : "关闭"}</Button>] : null;

  return (
    <>
      <Button icon={<导入图标 />} className={没完.length ? "recon-open recon-open-left" : "recon-open"} onClick={() => set开(true)}>{没完.length ? "核对表没做完" : "导入核对表"}</Button>
      <Modal rootClassName="recon-modal" open={开} title="导入核对表" width={820} footer={页脚} mask={{ closable: false }} onCancel={关}>
        {错 && <div className="recon-bars sc-bar-multi"><SchemeBar kind="err" label="没做成" role="alert">{错}</SchemeBar></div>}
        {步.在 === "选表" && (
          <>
            <div className="recon-pick">
              <Upload accept=".xlsx" maxCount={1} showUploadList={false} disabled={忙} beforeUpload={(f) => { void 预览(f); return false; }}>
                <Button type="primary" loading={忙}>选择核对表</Button>
              </Upload>
              <p className="recon-note">选填好的核对表（.xlsx，用「导出核对表」导出的那份）。先列出要改哪些数，点确认才写入；文件不会留在系统里。</p>
            </div>
            <p className="recon-note recon-phone">上传请在电脑上操作。</p>
            {批次们.length > 0 && <h4 className="recon-h">导入过的</h4>}
            <ul className="recon-list">
              {批次们.map((b) => {
                const 未写 = b.状态 === "没写完", 撤中 = b.状态 === "没撤完";
                return (
                  <li key={b.id} data-batch={b.id}>
                    <div className="recon-who"><span>{b.时刻} · {b.谁}</span><b className={未写 || 撤中 ? "recon-warn" : undefined}>{b.状态}</b></div>
                    <div className="recon-note">共 {数(b.总步)} 步，写成 {数(b.写成步)} 步{b.没写步 > 0 && `，没写成 ${数(b.没写步)} 步`}{b.在动 && "；正在另一处做，断了的话 5 分钟后能接着来"}</div>
                    {b.状态 !== "撤回了" && (
                      <div className="recon-acts">
                        <Button size="small" danger disabled={忙 || b.在动 || !!b.不能撤} onClick={() => { set撤谁(b.id); set原因(""); }}>{撤中 ? "接着撤" : "撤回"}</Button>
                        {b.状态 === "写完了" && <Button size="small" disabled={忙} onClick={() => void 做(() => 写(b.id))}>{b.没写步 > 0 ? "看没写成的" : "看结果"}</Button>}
                        {未写 && <Button size="small" type="primary" disabled={忙 || b.在动 || !!b.不能写} onClick={() => void 做(() => 写(b.id))}>接着写</Button>}
                        {b.不能撤 && <span className="recon-note">{b.不能撤}</span>}
                      </div>
                    )}
                    {b.不能写 && <p className="recon-note">{b.不能写}</p>}
                    {撤谁 === b.id && (
                      <div className="recon-undo">
                        <Input aria-label="撤回原因" maxLength={100} placeholder="撤回原因（必填）" value={原因} onChange={(e) => set原因(e.target.value)} />
                        <Button type="text" onClick={() => set撤谁(null)}>先不撤</Button>
                        <Button danger type="primary" disabled={忙 || !原因.trim()} onClick={() => void 做(() => 撤(b.id, 原因))}>确认撤回这一批</Button>
                        <p className="recon-note">写进去的格还原成导入前的数；之后又被人改过的格留着现在的，并列出来。</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {还有更早 && <p className="recon-note">这里只列最近写完的。更早的在页面上撤不了，要由系统管理员在服务器上撤。</p>}
          </>
        )}
        {步.在 === "预览" && <ReconPreview 看={步.看} />}
        {步.在 === "写" && (
          <div aria-live="polite">
            <p className="recon-sum">{步.果?.完了 ? <>写完了：写成 <b>{数(步.果.写成步)}</b> 步，没写成 <b>{数(步.果.没写.length)}</b> 步{步.果.固定了 > 0 && `；固定提成 ${数(步.果.固定了)} 单`}。</>
              : 忙 ? <>正在写入 {步.果 ? `${数(步.果.写成步 + 步.果.没写.length)} / ${数(步.果.总步)} 步` : "…"}。现在离开也不会丢，回来能接着写。</> : "还没写完，已写的都记着。返回后可以接着写，或整批撤回。"}</p>
            {步.果?.完了 && <ImportUnfixed />}
            {步.果 && <没写条 数们={步.果.另没写} sub="是哪些、为什么，见下面" />}
            <ReconList 警 题={`有 ${数(步.果?.红字们.length ?? 0)} 张红字对应的原票已作废`} 们={步.果?.红字们 ?? []} 画={(x) => <><div>{x.订单}</div><div className="recon-note">发票号码 {x.号码}</div></>} />
            <ReconList 警 题="没写成的" 们={步.果?.没写 ?? []} 画={(x) => <><div>{位字(x)}：{x.字段.join("、")}</div><div className="recon-note">{x.因}</div></>} />
            <ReconList 警 题="没写的格" 们={步.果?.另没写.格们 ?? []} 画={(x) => <><div>{位字(x)}：{x.字段}</div><div className="recon-note">{x.因}</div></>} />
            <ReconList 警 题="整行没写的" 们={步.果?.另没写.行们 ?? []} 画={(x) => <><div>{位字(x)}：整行</div><div className="recon-note">{x.因}</div></>} />
          </div>
        )}
        {步.在 === "撤" && (
          <div aria-live="polite">
            <p className="recon-sum">{步.果?.完了 ? <>撤完了：还原 <b>{数(步.果.撤了步)}</b> 步，留下 <b>{数(步.果.留下.length)}</b> 处。</> : 忙 ? `正在撤回${步.果 ? `，已还原 ${数(步.果.撤了步)} 步` : ""}…` : "还没撤完，返回后可以接着撤。"}</p>
            <ReconList 警 题="没有还原的" 们={步.果?.留下 ?? []} 画={(x) => <><div>{位字(x)}：{x.字段.join("、")}</div><div className="recon-note">{x.因}</div></>} />
          </div>
        )}
      </Modal>
    </>
  );
}
