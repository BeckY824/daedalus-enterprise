"use client";
/** 新建客户弹窗最上面两颗：「粘贴聊天」「拍名片」（T-1457）。和向导只通过 填 这一个回调相连 */
import { useContext, useEffect, useRef, useState } from "react";
import { Button, Input } from "antd";
import { useBusiness } from "@/lib/business-client";
import { useViewAs } from "@/components/ViewAsContext";
import { WhyOff } from "@/components/SchemeC";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { 错的话 } from "@/lib/card-scan/download";
import { 走网页登录, 服务器预热 } from "@/lib/card-scan/cloud";
import { 抽聊天, 填进稿, 填完话, 可能是另一个人, 另一个人话, 撤名片, 手填还在话, 记一笔, 有认到, type 认出 } from "@/lib/enterprise/wizard-prefill";
import type { 稿 } from "@/lib/enterprise/wizard-draft-type";
import { 打字把手 } from "./quick-handle";
import { 名片待传, 名片图还在, 名片代, 丢名片图 } from "./wizard-card";

const 没留住话 = "名片原图没留住，要挂上请再拍一次";
const 没整理话 = { 没答上来: "AI 没整理好，请核对，或再拍一次", 太快: "拍得太快，AI 这次没整理，请核对" };

export default function WizardPrefill({ 稿: d, 企业版, 同事, 填 }: {
  稿: 稿;
  企业版: boolean;
  /** 我方成员姓名：聊天里他们说的号不往客户身上填 */
  同事: readonly string[];
  填: (并: (o: 稿) => 稿, 后: 稿) => void;
}) {
  const b = useBusiness();
  // 粘贴框的字记在向导自己的草稿里（稿.粘贴文）：关掉再开还在，建成、清空时一起清
  const 文 = d.粘贴文 ?? "";
  const [开贴, set开贴] = useState(!!文);
  // 挂上时草稿记着拍过、内存里却没图 = 刷新或关过一次，从草稿回来的
  const [话, set话] = useState<string | null>(() => (d.拍过名片 && !名片图还在() ? 没留住话 : null));
  // 认图要几秒，期间人可能在打字：按认完那一刻的稿和回调填
  const 现 = useRef({ d, 填 });
  useEffect(() => { 现.current = { d, 填 }; });
  const 把 = useContext(打字把手); // 回填前先交清：正在打、正在拼的算本人填的，不换掉（T-1475）
  const 视图中 = useViewAs();
  const 选 = useRef<HTMLInputElement>(null);
  const [进度, set进度] = useState<string | null>(null);
  const 认着 = 进度 !== null;

  // 分不清是不是同一个人的那张先搁着，点「换成这张」才填
  const [待换, set待换] = useState<{ 认: 认出; 收?: () => boolean; 尾?: string } | null>(null);

  /** 卡 = 名片或聊天截图（要记填了什么）；换 = 先撤掉上一张的 */
  const 用 = (认: 认出, 卡?: { 收?: () => boolean; 换?: boolean; 尾?: string }) => {
    把?.交清();
    const { d, 填 } = 现.current;
    if (卡?.换) 丢名片图();
    const 收了图 = 卡?.收?.() ?? false;
    const 并 = (o: 稿) => {
      const 底 = 卡?.换 ? 撤名片(o, 认) : o;
      const r = 填进稿(底, 认, 企业版, b.customer);
      const 出 = 记一笔(底, r.稿, 认, 卡 ? "名片记" : "粘贴记");
      return { 已填: r.已填, 留着: !!卡?.换 && !!(底.phone.trim() || 底.更多号码?.length), 稿: 收了图 ? { ...出, 拍过名片: true } : 出 };
    };
    const r = 并(d);
    if (r.已填.length || (卡 && 有认到(认))) 填((o) => 并(o).稿, r.稿);
    set待换(null);
    set话([填完话(认, r.已填), r.留着 && 手填还在话, 卡?.尾].filter(Boolean).join("；"));
  };
  const 收卡 = (认: 认出, 收?: () => boolean, 尾?: string) => {
    把?.交清();
    if (!可能是另一个人(现.current.d, 认)) { 用(认, { 收, 尾 }); return; }
    set待换({ 认, 收, 尾 });
    set话(另一个人话);
  };

  const 预热 = () => {
    走网页登录();
    void 服务器预热();
    void import("@/lib/card-scan/ocr");
  };

  // 认字、整理同首页名片键（dashboard/CardScanKey.tsx）；认不成表单原样，可再拍
  async function 认图(f: File) {
    set话(null);
    set待换(null);
    set进度("正在准备识别…");
    const 这代 = 名片代();
    const 收图 = 名片待传();
    try {
      预热();
      const [{ 认名片, AI整理, 没整理的原因 }, { 认微信截图 }, { 名片认出 }] = await Promise.all([
        import("@/lib/card-scan/ocr"), import("@/lib/card-scan/wechat"), import("@/lib/enterprise/wizard-prefill-card"),
      ]);
      const r = await 认名片(f, (话, 百分) => set进度(百分 != null ? `${话} ${Math.round(百分)}%` : 话));
      // 认字要几秒，期间点了「清空」：这张不再填
      if (这代 !== 名片代()) return;
      if (!r.框数) { 用({ 电话们: [] }); return; }
      const 微信 = 认微信截图(r.框们);
      if (微信) { 收卡({ 联系人: 微信.名字, 微信: 微信.微信号, 电话们: [] }); return; }
      set进度("正在整理");
      const 整 = await AI整理(r, []);
      if (这代 !== 名片代()) return;
      const 认 = 名片认出(整?.字段 ?? r.字段, 整?.附加);
      // 字认出来了、AI 没整理成（没开 AI 的不算）：说一句，填进去的要人核对
      const 没整理 = 整 ? "" : 没整理的原因();
      收卡(认, () => 收图(f, 认), 没整理 ? 没整理话[没整理] : undefined);
    } catch (e) {
      const 错 = 错的话(e);
      set话(错.能重试 ? "识别文件没下载下来：网络不稳，请再点一次「拍名片」，或手动填" : 错.话);
    } finally {
      set进度(null);
    }
  }

  return (
    <div className="cr-prefill" data-testid="wizard-prefill">
      <div className="cr-prefill-keys">
        <Button size="small" onClick={() => { set开贴(!开贴); set话(null); set待换(null); }}>粘贴聊天</Button>
        <WhyOff why={视图中 && 视图外部话}>
          <Button size="small" loading={认着} disabled={视图中} onPointerEnter={预热} onClick={() => 选.current?.click()}>拍名片</Button>
        </WhyOff>
        <input
          ref={选}
          type="file"
          aria-label="名片照片"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f?.type.startsWith("image/")) void 认图(f);
          }}
        />
      </div>
      {进度 && <span className="cr-hint" role="status">{进度}</span>}
      {开贴 && (
        <>
          <Input.TextArea aria-label="粘贴聊天内容" rows={4} autoFocus value={文} placeholder="把和客户的聊天粘到这里" onChange={(e) => { const 粘贴文 = e.target.value; 填((o) => ({ ...o, 粘贴文 }), { ...d, 粘贴文 }); }} />
          <div className="cr-prefill-keys">
            <Button size="small" type="primary" disabled={!文.trim()} onClick={() => 用(抽聊天(文, 同事))}>认一认</Button>
          </div>
        </>
      )}
      {话 && <span className="cr-hint" role="status">{话}</span>}
      {待换 && 话 === 另一个人话 && (
        <div className="cr-prefill-keys">
          <Button size="small" onClick={() => 用(待换.认, { 收: 待换.收, 换: true, 尾: 待换.尾 })}>换成这张</Button>
        </div>
      )}
    </div>
  );
}
