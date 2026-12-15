"use client";

/**
 * 发票卡「上传发票自动填」（E-1296 第 1 条界面）：选一张图片 / PDF → POST /api/invoice/ocr → 只把认出来的填进空着的格子。
 * 规矩：不自己保存（财务点保存）；财务填过 / 改过的格子永远以财务为准；换文件时系统上次填的、财务没动过的清掉重填；
 * 慢的旧结果回来不盖新的（序号比对 + 旧请求中止）；任何失败只提示、不挡手填；接口 404（没开）安静退回手填、入口收起。
 * 合并规矩在 lib/invoice-ocr/ui-merge.ts（纯函数）。选的文件保存成功后由发票卡交给 ProofFiles 自动当附件传。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "antd";
import { LoadingOutlined } from "@ant-design/icons";
import { 是币种 } from "@/lib/currency";
import { 空字段, type 发票字段 } from "@/lib/invoice-ocr/fields";
import { 认出的值, 填进去, 清上次, 认出说明, 失败话, 摆着的格, type 格, type 草稿格 } from "@/lib/invoice-ocr/ui-merge";

export const 识别超时毫秒 = 60_000;
export const 识别accept = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
const 类型of = (f: File): string => f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.png$/i.test(f.name) ? "image/png" : /\.webp$/i.test(f.name) ? "image/webp" : "image/jpeg");

type 态 = { 种: "空闲" } | { 种: "识别中" } | { 种: "完成"; 话: string; 购方: string | null; 提示: string | null; 没认出: boolean; 币没认出: boolean } | { 种: "失败"; 话: string };
type 识别返回 = { ok?: boolean; 字段?: 发票字段; 提示?: string; 忙?: boolean };

export function useInvoiceOcr<T extends 草稿格>({ 值, 改值, 默认币, 录金额, 换文件 }: { 值: T; 改值: (d: T) => void; 默认币: string; 录金额: boolean; 换文件?: (f: File | null) => void }) {
  const 值ref = useRef(值);
  useEffect(() => { 值ref.current = 值; });
  const 动过 = useRef(new Set<格>());
  const 系统填ref = useRef(new Set<格>());
  const [系统填, set系统填] = useState<格[]>([]);
  const 序 = useRef(0);
  const 控 = useRef<AbortController | null>(null);
  const [文件, set文件] = useState<File | null>(null);
  const [预览, set预览] = useState<string | null>(null);
  const [态, set态] = useState<态>({ 种: "空闲" });
  const [不可用, set不可用] = useState(false);

  useEffect(() => () => { if (预览) URL.revokeObjectURL(预览); }, [预览]);
  useEffect(() => () => { 序.current++; 控.current?.abort(); }, []);

  const 放 = (d: 草稿格) => { const 新 = { ...值ref.current, ...d }; 值ref.current = 新; 改值(新); };
  const 定文件 = (f: File | null) => {
    set文件(f);
    set预览(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    换文件?.(f);
  };

  /** 财务自己改了哪格：记下来（以后系统不覆盖），并去掉那格的「系统认的」标记 */
  const 摸 = (旧: 草稿格, 新: 草稿格) => {
    let 变 = false;
    if (旧.币 !== 新.币) set态((x) => (x.种 === "完成" && x.币没认出 ? { ...x, 币没认出: false } : x));
    for (const k of ["号", "数", "币", "日"] as 格[]) {
      if (旧[k] !== 新[k]) { 动过.current.add(k); if (系统填ref.current.delete(k)) 变 = true; }
    }
    if (变) set系统填([...系统填ref.current]);
  };

  async function 选(f: File) {
    控.current?.abort();
    const 我 = ++序.current;
    // 换一张：系统上次填的、财务没动过的清掉重填
    if (系统填ref.current.size) { 放(清上次(值ref.current, 系统填ref.current, 默认币)); 系统填ref.current = new Set(); set系统填([]); }
    定文件(f);
    set态({ 种: "识别中" });
    const c = new AbortController();
    控.current = c;
    let 超时 = false;
    const t = setTimeout(() => { 超时 = true; c.abort(); }, 识别超时毫秒);
    try {
      const res = await fetch("/api/invoice/ocr", { method: "POST", headers: { "Content-Type": 类型of(f) }, body: f, signal: c.signal });
      if (我 !== 序.current) return;
      if (res.status === 404) { set不可用(true); set态({ 种: "空闲" }); 定文件(null); return; }
      if (!res.ok) {
        set态({ 种: "失败", 话: 失败话(res.status) });
        if (res.status === 413 || res.status === 415) 定文件(null);
        return;
      }
      const j = (await res.json().catch(() => ({}))) as 识别返回;
      if (我 !== 序.current) return;
      const 字段 = j.字段 ?? 空字段();
      const 认 = 认出的值(字段, 录金额, 是币种);
      const 摆 = 摆着的格(录金额);
      const { 草稿, 填了 } = 填进去(值ref.current, 认, 动过.current);
      if (填了.length) { 放(草稿); 系统填ref.current = new Set(填了); set系统填(填了); }
      const 认出格 = 摆.filter((k) => 认[k] != null);
      const 话 = j.忙 && j.提示 ? j.提示 : 认出说明(认出格, 摆, 默认币);
      set态({ 种: "完成", 话, 购方: 认出格.length && typeof 字段.购方名 === "string" && 字段.购方名.trim() ? 字段.购方名.trim() : null, 提示: 认出格.length && !j.忙 && j.提示 ? j.提示 : null, 没认出: !认出格.length, 币没认出: 认.币 == null && !动过.current.has("币") });
    } catch {
      if (我 !== 序.current) return;
      set态({ 种: "失败", 话: 失败话(超时 ? "超时" : "断网") });
    } finally { clearTimeout(t); }
  }
  /** 取消识别：只停识别，文件还在（保存后照样当附件传；要去掉点「不用这张」）；已填的格子留着，财务自己改 */
  const 取消 = () => { 序.current++; 控.current?.abort(); set态({ 种: "空闲" }); };
  const 去掉文件 = () => { 定文件(null); set态({ 种: "空闲" }); };

  return { 文件, 预览, 态, 系统填, 不可用, 选, 摸, 取消, 去掉文件 };
}

export type 识别 = ReturnType<typeof useInvoiceOcr>;

/** 一个格子：被系统填过就浅底色 + 小字「系统认的，请核对」 */
export function 格子({ 格: k, 识别, 类, children }: { 格: 格; 识别: 识别 | null; 类?: string; children: ReactNode }) {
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
          {态.购方 && <div className="muted" data-testid="invoice-ocr-buyer">购方：{态.购方}（仅供核对，不会保存）</div>}
        </div>
      )}
      {态.种 === "失败" && <div role="status" className="pi-ocr-msg is-miss" data-testid="invoice-ocr-fail">{态.话}</div>}
    </div>
  );
}
