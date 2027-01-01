"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Image, Select, Spin, Upload } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import AttachImage from "@/components/AttachImage";
import { AudioOutlined, DeleteOutlined, DownloadOutlined, PaperClipOutlined, CloseOutlined } from "@/components/icons";
import { 合并附件, 沟通附件本人删分钟, 是图片, 是音频, 收的沟通类型含文件, 纪要原文分类, 读大小, type 附件 } from "@/lib/attachment-rules";
import { 附件类型们 } from "@/lib/enterprise/tri-state-quota";
import { 文件类型, 文件类型们 } from "@/lib/enterprise/follow-attach-kind";
import { 传附件 } from "@/lib/attachment-upload";
import { usePasteUpload, 粘贴标记 } from "@/lib/paste-upload";
import { useViewAs } from "@/components/ViewAsContext";
import FollowRecording from "@/components/FollowRecording";
import AttachPending from "@/components/FollowRec/AttachPending";
import { RecordingStarButton } from "@/packs/recording-star-card";
import AudioPlayer from "@/components/AudioPlayer";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { useHeldFiles } from "@/components/FormDraft";

/**
 * 企业版沟通记录上的截图、录音（F-跟进-07）：挂在一条沟通上（Attachment.followUpId），上传、存放、下载、上限和项目附件同一套。
 * 图片出缩略图、点开看大图；录音就地播放（AudioPlayer，下载、提名、删除收在「⋯」里）。不做 AI 纪要。
 * 能传 = 记这条的人、总管理员、经理（服务端 api/attachments/access.ts 认沟通 同一个判断）；
 * 能删（P-删-11，E-490 第 6 条）按每个附件算：系统管理员任何时候；上传人本人传后 30 分钟内（刚传的这一批也算）；负责人也不行。
 * 服务端给 附件.可删 / 删截止，界面到点不再出删除钮，服务端照旧再判一次（lib/enterprise/follow-attach-del.ts）
 *
 * 显示的列表 = prop 里的附件 + 自己刚传的 - 自己刚删的（合并附件，11-02）：记沟通时这一行先以空附件挂上、传完才 refresh，
 * 只在挂载时 useState 一次的话后来的 prop 进不来，要整页刷新才看得到。
 * on变了：一批传完（有传成的）或删掉一个后叫一次，外面 router.refresh，项目附件卡的沟通格和合计跟着变
 * 粘贴截图（11-17）：焦点在这块或这条沟通里（data-paste-scope，含改沟通内容的文本框，剪贴板里没文字时）Ctrl+V / ⌘V，
 * 走和点选同一个 传一个（lib/paste-upload.ts）
 */
export default function FollowAttachments({ followUpId, 附件: 起始, 能传: 能传参, 可挂, on变了 }: { followUpId: string; 附件: 附件[]; 能传: boolean; 可挂?: boolean; on变了?: () => void }) {
  /** 就地提示（g.save）：传不上、删不掉的原因写在这一块里，不弹顶部提示；不自己收（T-0759：传大文件时人不盯着，几秒就收等于没说），点 ×、再传或再删才收。一批里几个没传上的都列 */
  const [错, set错] = useState<string[]>([]);
  const 说错 = (话: string) => set错((x) => (x.includes(话) ? x : [...x, 话]));
  // 切换视图（只读预览）：看图、听录音照旧，不能传、删、下载（服务端同样拒）
  const 视图中 = useViewAs();
  const 能传 = 能传参 && !视图中;
  // 限时删的截止靠这个钟：渲染里不直接读 Date.now()，每 30 秒走一格，到点删除钮自己收起来
  const [现在, set现在] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => set现在(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [新传, set新传] = useState<附件[]>([]);
  const [删了, set删了] = useState<string[]>([]);
  const [传着, set传着] = useState(0);
  /** 下一批传的类型（E-848）：普通 / 聊天记录 / 通话记录，默认普通 */
  const [类型, set类型] = useState<string>("普通");
  // 同一批选的多个文件各走一遍 传一个：全传完才告诉外面一次，不每个都 refresh
  const 这批 = useRef({ 在传: 0, 传成: 0 });
  // 服务端那份已经带上了就从「新传」里拿掉：以后别人删了它，这里不会还留着
  const 到了 = 新传.filter((a) => 起始.some((x) => x.id === a.id));
  if (到了.length) set新传(新传.filter((a) => !到了.includes(a)));
  const 列表 = 合并附件(起始, 新传, 删了);
  /** 这个附件现在能不能删：服务端算好的 可删 + 截止；刚传的（新传里）是自己传的，从入库时刻起算 30 分钟 */
  const 能删 = (a: 附件) => {
    if (视图中) return false;
    if (a.可删 === "总") return true;
    const 止 = a.可删 === "限时" && a.删截止 ? Date.parse(a.删截止) : 新传.some((x) => x.id === a.id) ? Date.parse(a.createdAt) + 沟通附件本人删分钟 * 60_000 : NaN;
    return 现在 <= 止;
  };
  const 根 = useRef<HTMLDivElement>(null);

  async function 传一个(f: File) {
    if (这批.current.在传++ === 0) set错([]);
    set传着((n) => n + 1);
    try {
      const r = await 传附件({ followUpId }, f, 类型 === "普通" ? null : 类型);
      if (!r.ok) return void 说错(r.error);
      这批.current.传成++;
      const 新 = r.附件;
      if (新) set新传((x) => [...x, 新]);
    } finally {
      set传着((n) => n - 1);
      if (--这批.current.在传 === 0) {
        const 有传成 = 这批.current.传成 > 0;
        这批.current.传成 = 0;
        set类型("普通"); // 每批传完类型回到普通，下一批别沿用上一批选的（审查建议 6）
        if (有传成) on变了?.();
      }
    }
  }

  /** 删附件：就地确认一次（P-界面-40）；没删掉回原因，问句留着、原因写在块顶上 */
  async function 删(a: 附件): Promise<{ ok: true } | { ok: false; error: string }> {
    let 因: string;
    set错([]);
    try {
      const r = a.录音 ? await fetch(`/api/coach-rec/${a.id}/abandon`, { method: "POST" }) : await fetch(`/api/attachments/${a.id}`, { method: "DELETE" });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (r.ok) {
        set删了((x) => [...x, a.id]);
        on变了?.();
        return { ok: true };
      }
      因 = j.error ?? "没删掉";
    } catch {
      因 = "没删掉，请检查网络后再试";
    }
    说错(因);
    return { ok: false, error: 因 };
  }

  // 粘贴截图：能传、不在传（和「加截图 / 录音」按钮灰掉同一个条件）才接，交给同一个 传一个
  usePasteUpload(根, 能传 && 传着 === 0, (们) => { for (const f of 们) void 传一个(f); });

  if (!列表.length && !能传) return null;
  const 图们 = 列表.filter((a) => 是图片(a.mime));
  const 录音们 = 列表.filter((a) => a.录音);
  const 别的 = 列表.filter((a) => !是图片(a.mime) && !a.录音);
  const 删问 = (a: 附件) => (a.录音 ? "删掉这条录音？删了找不回来，沟通记录留着" : "删掉这个？");
  const 删钮 = (a: 附件) => 能删(a) && (
    <span className="att-del">
      <InlineConfirm 问={删问(a)} 是="删掉" 做={() => 删(a)}>
        <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`删掉 ${a.name}`} />
      </InlineConfirm>
    </span>
  );

  return (
    <div className="follow-att" data-testid="follow-attachments" ref={根} {...(能传 ? { [粘贴标记]: "" } : {})}>
      {错.length > 0 && (
        <div className="att-note att-note-err" role="alert">
          {错.join("；")} <Button size="small" type="text" aria-label="收起提示" onClick={() => set错([])}><CloseOutlined aria-hidden /></Button>
        </div>
      )}
      {图们.length > 0 && (
        <Image.PreviewGroup>
          <div className="follow-att-pics">
            {图们.map((a) => (
              <div key={a.id} className="follow-att-pic" title={`${a.name} · ${读大小(a.size)}${a.类型 ? ` · ${a.类型}` : ""}`}>
                <AttachImage id={a.id} 名={a.name} 边={64} 带名 />
                {删钮(a)}
              </div>
            ))}
          </div>
        </Image.PreviewGroup>
      )}
      {别的.map((a) => 是音频(a.mime) ? (
        <RecordingStarButton key={a.id} attachmentId={a.id}>
          {({ 提名, 旁 }) => (
            <AudioPlayer src={`/api/attachments/${a.id}`} label={`播放 ${a.name}`} name={a.name}
              下载={视图中 ? undefined : { href: `/api/attachments/${a.id}?download`, name: a.name }}
              提名={提名} 删={能删(a) && { 问: 删问(a), 做: () => 删(a) }}
              extra={<>{a.类型 && <span className="muted follow-att-kind" data-testid="follow-att-kind">{a.类型}</span>}{旁}</>} />
          )}
        </RecordingStarButton>
      ) : (
        <div key={a.id} className="follow-att-file">
          <PaperClipOutlined />
          <span className="follow-att-name" title={a.name}>{a.name}</span>
          {a.类型 && <span className="muted follow-att-kind" data-testid="follow-att-kind">{a.类型}</span>}
          {!视图中 && <a href={`/api/attachments/${a.id}?download`} download={a.name} aria-label={`下载 ${a.name}`}><DownloadOutlined /></a>}
          {删钮(a)}
        </div>
      ))}
      {录音们.map((a) => <FollowRecording key={a.id} 录={a} 删={能删(a) && { 问: 删问(a), 做: () => 删(a) }} 删钮={删钮(a)} />)}
      {能传 && 可挂 && <AttachPending followUpId={followUpId} on挂上={on变了} />}
      {能传 && (
        <div className="follow-att-add">
          {/* 传着时灰掉（重复点不会多传一遍）；同一次选的多个文件照样都传 */}
          <Select size="small" value={类型} onChange={set类型} disabled={传着 > 0} aria-label="附件类型" className="follow-att-type" options={附件类型们.map((v) => ({ value: v, label: v }))} />
          <Upload multiple disabled={传着 > 0} showUploadList={false} accept={收的沟通类型含文件} beforeUpload={(f) => { void 传一个(f); return false; }}>
            <Button size="small" type="link" disabled={传着 > 0} icon={<PaperClipOutlined />} title="也可以直接粘贴截图" style={{ paddingInline: 0 }}>加截图 / 录音</Button>
          </Upload>
          {传着 > 0 ? <span className="muted"><Spin size="small" /> 正在传 {传着} 个…</span> : null}
        </div>
      )}
    </div>
  );
}

/** 记沟通时先挑好的截图、录音：记下之后拿到 followUpId 再一个个传（传不上的逐条报，沟通照样记下了） */
function PickFollowAttachments({ 文件们, on改, disabled = false }: { 文件们: File[]; on改: (x: File[]) => void; disabled?: boolean }) { // 英文名：钩子规则只认大写字母开头的组件
  const 视图中 = useViewAs();
  // 粘贴截图（11-17）：焦点在这个弹窗里（含沟通内容等文本框，剪贴板里没文字时）Ctrl+V / ⌘V，和点选一样先挑上、记下后再传
  const 根 = useRef<HTMLDivElement>(null);
  useHeldFiles(文件们.length);
  // disabled：外面在交着 / 交完了（如查重领取框），挑了也交不上，按钮、粘贴、删都停
  usePasteUpload(根, !视图中 && !disabled, (们) => on改([...文件们, ...们]));
  return (
    <div ref={根} {...(视图中 || disabled ? {} : { [粘贴标记]: "" })}>
      {/* 一次选了几个：beforeUpload 每个文件各调一次、拿的都是同一份旧的 文件们，逐个 on改 只剩最后一个；在第一个时整批加上（F-054 查出） */}
      <Upload multiple showUploadList={false} accept={收的沟通类型含文件} disabled={视图中 || disabled} beforeUpload={(f, 列) => { if (f === 列[0]) on改([...文件们, ...列]); return false; }}>
        <Button size="small" icon={<PaperClipOutlined />} disabled={视图中 || disabled} title={视图中 ? 视图外部话 : undefined}>加截图 / 录音 / 聊天记录</Button>
      </Upload>
      {文件们.length > 0 && (
        <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
          {文件们.map((f, i) => (
            <div key={`${f.name}-${i}`} className="follow-att-file">
              {是图片(f.type) ? <PaperClipOutlined /> : <AudioOutlined />}
              <span className="follow-att-name" title={f.name}>{f.name}</span>
              <span className="muted">{读大小(f.size)}</span>
              {文件类型(f) !== 纪要原文分类 && <Select size="small" value={文件类型(f)} disabled={disabled} aria-label={`${f.name} 的类型`} className="follow-att-type" options={附件类型们.map((v) => ({ value: v, label: v }))} onChange={(v) => { 文件类型们.set(f, v); on改([...文件们]); }} />}
              <Button size="small" type="text" icon={<DeleteOutlined />} aria-label={`不传 ${f.name}`} disabled={disabled} onClick={() => on改(文件们.filter((_, j) => j !== i))} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { PickFollowAttachments as 选沟通附件 };

/** 记下之后传：返回没传上的那几句。票：建档时首条沟通的附件票（11-18），建好就分走了也传得上。没成：没传上的文件收进这里，好再传 */
export async function 传沟通附件(followUpId: string, 文件们: File[], 票?: string | null, 没成?: File[]): Promise<string[]> {
  const 错: string[] = [];
  for (const f of 文件们) {
    const 型 = 文件类型(f);
    const r = await 传附件({ followUpId }, f, 型 === "普通" ? null : 型, 票);
    if (!r.ok) { 错.push(r.error); 没成?.push(f); }
  }
  return 错;
}
