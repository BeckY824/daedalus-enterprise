"use client";

/**
 * 发票卡「上传发票自动填」（E-1296 第 1 条界面）：选一张图片 / PDF → POST /api/invoice/ocr → 只把认出来的填进空着的格子。
 * 规矩：不自己保存（财务点保存）；财务填过 / 改过的格子永远以财务为准；换文件时系统上次填的、财务没动过的清掉重填；
 * 慢的旧结果回来不盖新的（序号比对 + 旧请求中止）；任何失败只提示、不挡手填；接口 404（没开）安静退回手填、入口收起。
 * 合并规矩在 packs/finance/lib/invoice-ocr/ui-merge.ts（纯函数）。选的文件保存成功后由发票卡交给 ProofFiles 自动当附件传。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "antd";
import { LoadingOutlined } from "@/components/icons";
import { 是币种 } from "@/lib/currency";
import { 附件上限字节 } from "@/lib/attachment-rules";
import { 空字段, type 发票字段 } from "@/packs/finance/lib/invoice-ocr/fields";
import { 认出的值, 填进去, 清上次, 认出说明, 失败话, 附件读不出话, 摆着的格, 不一致话, 太大不识别话, 超附件上限话, 通用没认出提示, type 格, type 草稿格 } from "@/packs/finance/lib/invoice-ocr/ui-merge";

export const 识别超时毫秒 = 60_000;
/** 识别接口收的上限（和服务端 handle.ts 的 最大字节 一致）：超了先缩图 / 不识别，不白传 */
export const 识别上限字节 = 5 * 1024 * 1024;
export const 识别图长边 = 1600;
export const 识别accept = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
const 类型of = (f: File): string => f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.png$/i.test(f.name) ? "image/png" : /\.webp$/i.test(f.name) ? "image/webp" : "image/jpeg");

/** 显示用的格：4 个录入格 + 「整」= 含多个订单时的整张金额 */
export type 显示格 = 格 | "整";
type 带多单 = 草稿格 & { 多单?: boolean; 整张?: number | null };
type 态 =
  | { 种: "空闲" }
  | { 种: "识别中" }
  | { 种: "完成"; 话: string; 购方: string | null; 提示: string | null; 金额提示: string | null; 没认出: boolean; 币没认出: boolean; 可重试: boolean }
  | { 种: "失败"; 话: string; 可重试: boolean };
type 识别返回 = { ok?: boolean; 字段?: 发票字段; 提示?: string; 金额提示?: string; 忙?: boolean };

/** 图片缩到长边 识别图长边（JPEG）：解不开 / 浏览器不支持返回 null */
async function 缩图(f: File): Promise<Blob | null> {
  try {
    const 图 = await createImageBitmap(f);
    const 比 = Math.min(1, 识别图长边 / Math.max(图.width, 图.height));
    const w = Math.max(1, Math.round(图.width * 比)), h = Math.max(1, Math.round(图.height * 比));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (!g) { 图.close?.(); return null; }
    g.fillStyle = "white"; g.fillRect(0, 0, w, h); g.drawImage(图, 0, 0, w, h); 图.close?.();
    return await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  } catch { return null; }
}

export function useInvoiceOcr<T extends 带多单>({ 值, 改值, 默认币, 录金额, 换文件, 整理, 项目 }: { /** 带给识别接口认外贸 */ 项目?: string; 值: T; 改值: (d: T) => void; /** 识别填格、清格之后再过一遍（按抬头和金额对开票申请） */ 整理?: (前: T, 后: T) => T; 默认币: string; 录金额: boolean; 换文件?: (f: File | null) => void }) {
  const 值ref = useRef(值);
  useEffect(() => { 值ref.current = 值; });
  const 动过 = useRef(new Set<显示格>());
  const 系统填ref = useRef(new Set<显示格>());
  const [系统填, set系统填] = useState<显示格[]>([]);
  const 序 = useRef(0);
  /** 这张文件是从「上传附件」带来的：识别 415 时文件留着，照常当附件存 */
  const 来自附件 = useRef(false);
  const 控 = useRef<AbortController | null>(null);
  const [文件, set文件] = useState<File | null>(null);
  const [预览, set预览] = useState<string | null>(null);
  const [态, set态] = useState<态>({ 种: "空闲" });
  const [不可用, set不可用] = useState(false);
  /** 这次识别认出的值和摆着的格：「不一致」提示按它和格子当前的值现算（改成一致就没了），不在识别完那一刻算死 */
  const [认快照, set认快照] = useState<{ 认: Partial<{ 号: string; 数: number; 币: string; 日: string }>; 摆: 格[] } | null>(null);

  useEffect(() => () => { if (预览) URL.revokeObjectURL(预览); }, [预览]);
  useEffect(() => () => { 序.current++; 控.current?.abort(); }, []);

  const 放 = (d: Partial<带多单>) => { const 前 = 值ref.current; const 后 = { ...前, ...d } as T; const 新 = 整理 ? 整理(前, 后) : 后; 值ref.current = 新; 改值(新); };
  const 定文件 = (f: File | null) => {
    set文件(f);
    set预览(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    换文件?.(f);
  };
  /** 系统上次填的、财务没动过的格子清回空（币种回默认；整张金额清空） */
  const 清系统填 = () => {
    if (!系统填ref.current.size) return;
    const 四格 = new Set([...系统填ref.current].filter((k): k is 格 => k !== "整"));
    const 草稿: Partial<带多单> = 清上次(值ref.current, 四格, 默认币);
    if (系统填ref.current.has("整")) 草稿.整张 = null;
    放(草稿);
    系统填ref.current = new Set(); set系统填([]);
  };

  /** 财务自己改了哪格：记下来（以后系统不覆盖），并去掉那格的「系统认的」标记 */
  const 摸 = (旧: 带多单, 新: 带多单) => {
    let 变 = false;
    if (旧.币 !== 新.币) set态((x) => (x.种 === "完成" && x.币没认出 ? { ...x, 币没认出: false } : x));
    for (const k of ["号", "数", "币", "日"] as 格[]) {
      if (旧[k] !== 新[k]) { 动过.current.add(k); if (系统填ref.current.delete(k)) 变 = true; }
    }
    if (旧.整张 !== 新.整张) { 动过.current.add("整"); if (系统填ref.current.delete("整")) 变 = true; }
    if (变) set系统填([...系统填ref.current]);
  };

  /** 勾 / 取消勾「含多个订单」：系统认的、没动过的金额在「本单金额」和「整张金额」之间挪（不算财务动过） */
  const 切多单 = (勾: boolean) => {
    const 当 = 值ref.current;
    const 新: Partial<带多单> = { 多单: 勾 };
    const 系 = 系统填ref.current;
    if (勾 && 系.has("数") && !动过.current.has("数") && 当.数 != null && 当.整张 == null && !动过.current.has("整")) {
      新.整张 = 当.数; 新.数 = null; 系.delete("数"); 系.add("整");
    } else if (!勾 && 系.has("整") && !动过.current.has("整") && !动过.current.has("数") && 当.整张 != null && 当.数 == null) {
      新.数 = 当.整张; 新.整张 = null; 系.delete("整"); 系.add("数");
    }
    放(新);
    set系统填([...系]);
  };

  const 太大态 = (): 态 => ({ 种: "失败", 话: 太大不识别话, 可重试: false });

  /** 识别一次：文件已经定好，只管送去识别（再识别一次也走这里，不用重选文件） */
  async function 识(f: File) {
    控.current?.abort();
    const 我 = ++序.current;
    set态({ 种: "识别中" });
    const c = new AbortController();
    控.current = c;
    let 超时 = false;
    const t = setTimeout(() => { 超时 = true; c.abort(); }, 识别超时毫秒);
    try {
      let 体: Blob = f, 型 = 类型of(f);
      if (f.size > 识别上限字节) {
        // 5 MB 以上：PDF 不识别；图片先缩到长边 1600 再送，缩不了或缩完还大就不识别；附件仍传原文件
        const 小 = 型 === "application/pdf" ? null : await 缩图(f);
        if (我 !== 序.current) return;
        if (!小 || 小.size > 识别上限字节) { set态(太大态()); return; }
        体 = 小; 型 = "image/jpeg";
      }
      const res = await fetch(`/api/invoice/ocr${项目 ? `?projectId=${encodeURIComponent(项目)}` : ""}`, { method: "POST", headers: { "Content-Type": 型 }, body: 体, signal: c.signal });
      if (我 !== 序.current) return;
      if (res.status === 404) { set不可用(true); set态({ 种: "空闲" }); 定文件(null); return; }
      if (!res.ok) {
        if (res.status === 413) { set态(太大态()); return; }
        if (res.status === 415) { if (来自附件.current) { set态({ 种: "失败", 话: 附件读不出话, 可重试: false }); return; } set态({ 种: "失败", 话: 失败话(415), 可重试: false }); 定文件(null); return; }
        const 原话 = res.status === 429 ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
        if (我 !== 序.current) return;
        set态({ 种: "失败", 话: 原话 ? `${原话}，也可以手动填写` : 失败话(res.status), 可重试: res.status === 429 || res.status >= 500 });
        return;
      }
      const j = (await res.json().catch(() => ({}))) as 识别返回;
      if (我 !== 序.current) return;
      const 字段 = j.字段 ?? 空字段();
      const 认 = 认出的值(字段, 录金额, 是币种);
      const 摆 = 摆着的格(录金额);
      const 多 = !!值ref.current.多单 && 认.数 != null;
      // 含多个订单：系统认出的总额放「整张金额」，本单金额留空请财务填
      const 整填 = 多 && !动过.current.has("整") && 值ref.current.整张 == null;
      const 除数 = { ...认 }; delete 除数.数;
      const { 草稿, 填了 } = 填进去(值ref.current, 多 ? 除数 : 认, 动过.current as Set<格>);
      set认快照({ 认, 摆 });
      const 新填: 显示格[] = [...填了, ...(整填 ? (["整"] as 显示格[]) : [])];
      if (新填.length) { 放({ ...草稿, ...(整填 ? { 整张: 认.数 } : {}) }); 系统填ref.current = new Set(新填); set系统填(新填); }
      const 认出格 = 摆.filter((k) => 认[k] != null);
      const 话 = j.忙 && j.提示 ? j.提示 : !认出格.length && j.提示 && j.提示 !== 通用没认出提示 ? j.提示 : 认出说明(认出格, 摆, 默认币);
      set态({ 种: "完成", 话, 购方: 认出格.length && typeof 字段.购方名 === "string" && 字段.购方名.trim() ? 字段.购方名.trim() : null, 提示: 认出格.length && !j.忙 && j.提示 ? j.提示 : null, 金额提示: 录金额 && j.金额提示 ? j.金额提示 : null, 没认出: !认出格.length, 币没认出: 认.币 == null && !动过.current.has("币"), 可重试: !!j.忙 });
    } catch {
      if (我 !== 序.current) return;
      set态({ 种: "失败", 话: 失败话(超时 ? "超时" : "断网"), 可重试: true });
    } finally { clearTimeout(t); }
  }

  async function 选(f: File, 附件来的 = false) {
    来自附件.current = 附件来的;
    控.current?.abort();
    序.current++;
    // 换一张：系统上次填的、财务没动过的清掉重填
    清系统填();
    // 超过附件上限（20 MB）：附件也传不了，去掉文件并说明
    if (f.size > 附件上限字节) { 定文件(null); set态({ 种: "失败", 话: 超附件上限话, 可重试: false }); return; }
    定文件(f);
    await 识(f);
  }
  /** 取消识别：只停识别，文件还在（保存后照样当附件传；要去掉点「不用这张」）；已填的格子留着，财务自己改 */
  const 取消 = () => { 序.current++; 控.current?.abort(); set态({ 种: "空闲" }); };
  /** 不用这张：去掉文件，系统填的、财务没动过的格子一起清掉 */
  const 去掉文件 = () => { 序.current++; 控.current?.abort(); 清系统填(); 定文件(null); set态({ 种: "空闲" }); };
  const 再识别 = () => { if (文件) void 识(文件); };

  // 现算：系统填的格（没被财务动过）不比；整张金额是系统填的、含多单时本单金额不比
  const 当前草稿: 草稿格 = { ...值, 数: 值.多单 && 认快照?.认.数 != null ? (系统填.includes("整") ? null : (值.整张 ?? null)) : 值.数 };
  const 不一致 = 态.种 === "完成" && 认快照 ? 不一致话(认快照.认, 当前草稿, 系统填.filter((k): k is 格 => k !== "整"), 认快照.摆) : [];

  return { 文件, 预览, 态, 系统填, 不一致, 不可用, 选, 摸, 取消, 去掉文件, 再识别, 切多单 };
}

export type 识别 = ReturnType<typeof useInvoiceOcr>;

/** 一个格子：被系统填过就浅底色 + 小字「系统认的，请核对」 */
export function 格子({ 格: k, 识别, 类, children }: { 格: 显示格; 识别: 识别 | null; 类?: string; children: ReactNode }) {
  const 系统 = !!识别?.系统填.includes(k);
  const 币待核 = k === "币" && 识别?.态.种 === "完成" && 识别.态.币没认出;
  return (
    <span className={`pi-fld${系统 ? " is-ocr" : ""}${币待核 ? " is-warn" : ""}${类 ? ` ${类}` : ""}`} data-testid={系统 ? `invoice-ocr-field-${k}` : 币待核 ? "invoice-ocr-field-币-待核" : undefined}>
      {children}
      {系统 && <span className="pi-ocr-tag" data-testid="invoice-ocr-tag">系统认的，请核对</span>}
      {币待核 && <span className="pi-ocr-tag is-warn" data-testid="invoice-ocr-cur-tip">没认出，请核对</span>}
    </span>
  );
}

export function OcrBar({ 识别 }: { 识别: 识别 }) {
  const 选 = useRef<HTMLInputElement>(null);
  const { 态, 文件, 预览 } = 识别;
  const 整填 = 识别.系统填.includes("整");
  if (识别.不可用) return null;
  const 中 = 态.种 === "识别中";
  return (
    <div className="pi-ocr" data-testid="invoice-ocr">
      <div className="pi-ocr-bar">
        <Button className="pi-ocr-pick" icon={中 ? <LoadingOutlined /> : undefined} data-testid="invoice-ocr-pick" onClick={() => 选.current?.click()}>{中 ? "识别中…" : 文件 ? "换一张发票" : "上传发票自动填"}</Button>
        <input ref={选} type="file" hidden accept={识别accept} data-testid="invoice-ocr-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void 识别.选(f); }} />
        {中 && <Button type="link" size="small" data-testid="invoice-ocr-cancel" onClick={识别.取消}>取消识别</Button>}
        {文件 && !中 && <Button type="link" size="small" data-testid="invoice-ocr-drop" onClick={识别.去掉文件}>不用这张</Button>}
        {!文件 && 态.种 === "空闲" && <span className="muted pi-ocr-hint">选图片或 PDF，系统先填，核对后再保存</span>}
      </div>
      {文件 && (
        <div className="pi-ocr-file" data-testid="invoice-ocr-file">
          {/* 本地 blob 预览，不走 next/image */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {预览 && <img className="pi-ocr-img" src={预览} alt="所选发票预览" />}
          <span className="pi-ocr-name">{文件.name}</span>
          <span className="muted">保存发票后会自动作为附件上传</span>
        </div>
      )}
      {态.种 === "完成" && (
        <div role="status" className={`pi-ocr-msg${态.没认出 ? " is-miss" : ""}`} data-testid="invoice-ocr-msg">
          {态.话}
          {态.提示 && <div data-testid="invoice-ocr-note">{态.提示}</div>}
          {态.金额提示 && <div data-testid="invoice-ocr-amount-note">{态.金额提示}</div>}
          {态.购方 && <div className="muted" data-testid="invoice-ocr-buyer">购方：{态.购方}（仅供核对，不会保存）</div>}
          {识别.不一致.map((x) => <div key={x} data-testid="invoice-ocr-diff">{x}</div>)}
          {整填 && <div data-testid="invoice-ocr-multi-note">这张票含多个订单：认出的金额放在「整张金额」，本单金额请您填</div>}
          {态.可重试 && <Button type="link" size="small" data-testid="invoice-ocr-retry" onClick={识别.再识别}>再识别一次</Button>}
        </div>
      )}
      {态.种 === "失败" && <div role="status" className="pi-ocr-msg is-miss" data-testid="invoice-ocr-fail">{态.话}{态.可重试 && <Button type="link" size="small" data-testid="invoice-ocr-retry" onClick={识别.再识别}>再识别一次</Button>}</div>}
    </div>
  );
}
