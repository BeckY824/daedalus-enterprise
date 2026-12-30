"use client";
/**
 * 项目「沟通记录」卡里的教练主题（11-17，销售教练角色 PR3a）：标「教练发起」。
 * 没关的（待回复、已回复）钉在沟通卡身最上面，不混进沟通记录那一串（那一串按时间分页，没回的会沉下去，11-17 评估）；
 * 已关闭的收在「已关闭的 N 条」里，点开才看。
 * 数据和每条能不能回 / 关 / 删都由服务端算好（packs/coach/lib/coach-topic-db.ts 读项目主题），这里只画、只调动作。
 * 发起入口是「发起点评 ▾」→「写点评」（教练点评改版 PR1，11-21：客户页挪到右上角，独立项目页留在沟通卡头）。
 * 回复、发起一步完成（不弹确认）；关闭、删除在这一条下面长出确认条（同删沟通）。不是沟通记录：不碰下一步计划、三态。
 */
import { useViewAs, 看别人时收 } from "@/components/ViewAsContext";
import AudioPlayer from "@/components/AudioPlayer";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 点评落点 } from "@/lib/project/proof-card";
import { useUnfold } from "@/app/(app)/projects/[id]/ProjectFold";
import { App, Button, Drawer, Dropdown, Grid, Input, Modal, Tag, type MenuProps } from "antd";
import { AudioOutlined, DownOutlined } from "@/components/icons";
import { fmtDateTime } from "@/lib/utils";
import { 教练发起标签, 主题标题上限, 主题内容上限, 回复上限 } from "@/packs/coach/lib/coach-topic";
import type { 项目主题们, 主题给界面 } from "@/packs/coach/lib/coach-topic-db";
import { 发主题动作, 回复主题动作, 关闭主题动作, 删主题动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useFormDraft } from "@/components/FormDraft";
import { 两行, 项目小标题 } from "@/app/(app)/projects/[id]/project-menu";
import { CoachRecUploadModal, CoachRecDrafts } from "@/app/(app)/projects/[id]/CoachRecUpload";
import { CoachRecLeftover } from "@/packs/coach/ui/projects/id/CoachRecLeftover";
import { HoldToTalkPanel } from "@/components/CoachRecorder/HoldToTalkPanel";
import { 开录音面板, useRecEntry } from "@/components/CoachRecorder/panel-store";

const 状态色: Record<string, string> = { 待回复: "orange", 已回复: "blue", 已关闭: "default" };

/** 「录音点评」还没开放（教练点评改版 PR1 只做页头，11-21 用户「相关按钮功能目前点不动即可」）：下拉里灰着，这句既是第二行小字也是悬停说明。
 * 录音点评 PR3（11-22）起录音可用（数据.录音.可录）时放开、打开录音面板；开关关着 / 不可用时照旧灰着 */
/** 点评卡头徽章（12-10 UI-11 2-二-2d）：上级类发的标自己的身份，销售教练和推不出身份的老数据仍写「教练发起」 */
export function 发起标(身份: string): string {
  return 身份 === "实线上级" || 身份 === "虚线上级" || 身份 === "条线总管理" || 身份 === "系统管理员" ? 身份 : 教练发起标签;
}
export const 录音点评未开放 = "录音点评即将开放";
/** 录音点评发出的主题：标签（话筒、虚线框）；转写下面的小字（改版方案 §4.5） */
export const 录音点评标签 = "录音点评";
/** 放开后「录音点评」第二行 */
const 录音说明 = "按住说话；录音会上传做转写";
/** 「传录音文件」第二行（E-539 11-29：点之前就让人知道录音会上传做转写） */
export const 上传说明 = "手机录音文件；录音会上传做转写";
const 机器识别话 = "机器识别，可能有错字，以录音为准";
const 读时长 = (毫秒: number) => `${Math.floor(毫秒 / 60000)}:${String(Math.floor((毫秒 / 1000) % 60)).padStart(2, "0")}`;

/**
 * 「发起点评 ▾」（教练点评改版 PR1，11-21；原沟通卡头的「发起主题」）：能发才摆（P-教练-11/12/13，数据.能发 由服务端算，不新增规则）。
 * 客户页摆在右上角、「更多操作 ▾」左边；独立项目页（看不到客户的上级留在 /projects/<id>）摆在沟通卡头。
 * 下拉：灰字小标题「项目 · 名字（节点）」（设计语言 D2 · M1-b，和「更多操作 ▾」同一句）→「写点评」（原「发起主题」那只框，字段、服务端都不变）→「录音点评」（灰着、点不动，第二行写为什么）
 * 录音点评 PR2（11-22）：开关开着时（服务端给了 数据.录音）多一项「传录音文件」；手机（≤767）上改成从底部弹出的选择板，三项纵排、整行可点。
 * 开关关着时没有 数据.录音，和原来一模一样；PR4 起还要 数据.录音.可录（密钥 + ffmpeg 自检过）才出「传录音文件」
 * PR3（11-22）：可录时「录音点评」放开（第二行「按住说话；录音会上传做转写」），打开录音面板 components/CoachRecorder/HoldToTalkPanel.tsx
 */
export function StartReviewButton({ 数据, projectId, size }: { 数据: 项目主题们 | null | undefined; projectId: string; size?: "small" }) {
  const [开, set开] = useState<"写" | "传" | null>(null);
  const [板, set板] = useState(false);
  const 屏 = Grid.useBreakpoint();
  const 视图中 = useViewAs();
  useRecEntry(数据?.能发 && !视图中 ? projectId : null);
  if (!数据?.能发 || 视图中) return null;
  // 录音面板挂在应用壳上（panel-store.ts，T-0905）：这颗钮因为进公海、换项目没了，开着的面板不跟着没
  const 开录 = () => 开录音面板({ 面板: HoldToTalkPanel, projectId, 项目名: 数据.项目名, 账号: 数据.填写人?.id, 改传文件: () => set开("传") });
  const 当前 = 项目小标题(数据.项目名, 数据.当前节点);
  // PR4：开关开着还要能用（密钥 + ffmpeg 自检过）才出「传录音文件」；不能用时下拉和开关关着一样（已有的草稿在沟通卡上照样显示）
  const 录音 = !!数据.录音?.可录;
  const 写项 = { key: "write", label: <span data-testid="coach-review-write">{两行("写点评", "打字写，和原来的「发起主题」一样")}</span>, onClick: () => set开("写") };
  const 传项 = { key: "upload", label: <span data-testid="coach-review-upload">{两行("传录音文件", 上传说明)}</span>, onClick: () => set开("传") };
  const 录项 = 录音
    ? { key: "voice", label: <span data-testid="coach-review-voice">{两行("录音点评", 录音说明)}</span>, onClick: 开录 }
    : { key: "voice", disabled: true, label: <span data-testid="coach-review-voice" title={录音点评未开放}>{两行("录音点评", 录音点评未开放)}</span> };
  const items: MenuProps["items"] = [{
    type: "group",
    key: "cur",
    label: <span className="rec-menu-cur-t" title={当前}>{当前}</span>,
    children: 录音 ? [写项, 传项, 录项] : [写项, 录项],
  }];
  // 手机底部选择板只在录音开着时用（关着时下拉照旧，页面和原来一样）；md 没算出来之前（首屏）按电脑
  const 用板 = 录音 && 屏.md === false;
  const 选 = (k: "写" | "传" | "录") => { set板(false); if (k === "录") 开录(); else set开(k); };
  return (
    <>
      {用板
        ? <Button size={size} data-testid="coach-topic-new" onClick={() => set板(true)}>发起点评 <DownOutlined /></Button>
        : (
          <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items, className: "rec-head-menu" }}>
            <Button size={size} data-testid="coach-topic-new">发起点评 <DownOutlined /></Button>
          </Dropdown>
        )}
      {用板 && (
        <Drawer open={板} placement="bottom" height="auto" onClose={() => set板(false)} title={<span className="rec-menu-cur-t" title={当前}>{当前}</span>} className="crec-sheet" destroyOnHidden>
          <div className="crec-sheet-list" data-testid="coach-review-sheet">
            <button type="button" className="crec-sheet-item" onClick={() => 选("写")}>{两行("写点评", "打字写，和原来的「发起主题」一样")}</button>
            <button type="button" className="crec-sheet-item" onClick={() => 选("传")} data-testid="coach-review-upload">{两行("传录音文件", 上传说明)}</button>
            <button type="button" className="crec-sheet-item" onClick={() => 选("录")} data-testid="coach-review-voice">{两行("录音点评", 录音说明)}</button>
          </div>
        </Drawer>
      )}
      {开 === "写" && <NewTopicModal 数据={数据} projectId={projectId} 关={() => set开(null)} />}
      {开 === "传" && <CoachRecUploadModal projectId={projectId} 项目名={数据.项目名} 可提交={录音} 关={() => set开(null)} />}
    </>
  );
}

function NewTopicModal({ 数据, projectId, 关 }: { 数据: 项目主题们; projectId: string; 关: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  // 打了没发的字留草稿（复盘第 1 类：刷新、发版后重开带回）；发出去了、点取消就删
  const 稿 = useFormDraft({ 键: `教练主题:${projectId}`, 值: { title, body }, 带回: (v) => { if (v.title !== undefined) setTitle(v.title); if (v.body !== undefined) setBody(v.body); } });
  const 不要了 = () => { 稿.丢掉(); 关(); };
  /*
    设计语言 E1（D03 / D14，同 D4 新建沟通框）：提交键「发送」（F-076：原「保存」，员工说不直白）一直能点，点了还缺的在格子下面报红、焦点跳到第一处，
    * 在标签前（原来「发出」灰着，不说缺什么）
  */
  const [试过, set试过] = useState(false);
  const 错们: [格: string, 话: string | null][] = [["主题", !title.trim() ? "请写一句主题" : null], ["内容", !body.trim() ? "请写点评或建议" : null]];
  const 格错 = (格: string) => (试过 ? 错们.find(([k]) => k === 格)?.[1] ?? null : null);
  const 发 = async () => {
    if (错们.some(([, 话]) => 话)) {
      set试过(true);
      const 第一处 = 错们.find(([, 话]) => 话)![0];
      window.setTimeout(() => document.querySelector<HTMLElement>(`.cth-form [data-fk="${第一处}"] :is(input, textarea)`)?.focus(), 0);
      return;
    }
    set忙(true);
    set错(null);
    const r = await 发主题动作(projectId, { title, body }).catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "没发出去，请重试") }));
    set忙(false);
    if (!r.ok) return set错(r.error);
    稿.存好了();
    关();
    router.refresh();
  };
  const 行 = (名: string, 值: ReactNode, 必填 = false) => (
    <div className="cth-form-row" data-fk={必填 ? 名 : undefined}>
      <span className="cth-form-k">{必填 && <span className="fm-req" aria-hidden>*</span>}{名}</span>
      <span className="cth-form-v">{值}{必填 && 格错(名) && <div className="fm-err" role="alert">{格错(名)}</div>}</span>
    </div>
  );
  return (
    <Modal open title="写点评" onCancel={不要了} destroyOnHidden width={520}
      footer={[
        <Button key="c" onClick={不要了} disabled={忙}>取消</Button>,
        <Button key="ok" type="primary" loading={忙} onClick={() => void 发()} data-testid="coach-topic-send">发送</Button>,
      ]}>
      {稿.提示}
      <div className="cth-form">
        {行("关联项目", <span className="cth-ellipsis" title={数据.项目名}>{数据.项目名}（当前项目）</span>)}
        {行("关联节点", <span>{数据.当前节点 || "—"}（当前节点）</span>)}
        {行("主题", <Input aria-label="主题" aria-required maxLength={主题标题上限} showCount placeholder="一句话" status={格错("主题") ? "error" : undefined} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />, true)}
        {行("内容", <Input.TextArea aria-label="内容" aria-required maxLength={主题内容上限} autoSize={{ minRows: 3, maxRows: 10 }} placeholder="点评或建议" status={格错("内容") ? "error" : undefined} value={body} onChange={(e) => setBody(e.target.value)} />, true)}
        {行("填写人", <span>{数据.填写人 ? `${数据.填写人.name}（${数据.填写人.身份}）` : "—"}</span>)}
        {行("会通知", <span>{数据.负责人 ? `项目负责人 · ${数据.负责人.name}` : "—"}</span>)}
      </div>
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </Modal>
  );
}

/** 沟通卡身最上面那一段：没有主题就什么都不画 */
function CoachTopics({ 数据, projectId }: { 数据: 项目主题们 | null | undefined; projectId?: string }) {
  const [看关的, set看关的] = useState(false);
  const 展开 = useUnfold();
  useLinkFocus(点评落点, projectId ?? "", (u) => !!projectId && 指着(u, 点评落点), () => { 展开(); if (!数据?.们.some((t) => t.status !== "已关闭")) set看关的(true); }); // 点评的消息点进来；只剩关了的就先展开；沟通卡收着也先展开
  // 录音草稿（录音点评 PR2，只有录的人自己的；开关关着没有 数据.录音）：钉在主题上面
  const 草稿 = 数据?.录音?.草稿们.length && projectId ? <CoachRecDrafts projectId={projectId} 项目名={数据.项目名} 草稿们={数据.录音.草稿们} 可提交={数据.录音.可录} 已暂停={!!数据.录音.已暂停} 数据={数据} /> : null;
  // 本机没传上去、这条又在别处结束了的（T-0871）：项目进了公海时没有 数据.录音，也要能另存
  const 剩下 = 数据?.我 && projectId ? <CoachRecLeftover projectId={projectId} 账号={数据.我} 已暂停={!!数据.录音?.已暂停} 在传={(数据.录音?.草稿们 ?? []).filter((d) => d.status === "上传中").map((d) => d.id).join(",")} /> : null;
  if (!数据 || !数据.们.length) return <>{草稿}{剩下}</>;
  const 开着 = 数据.们.filter((t) => t.status !== "已关闭");
  const 关了 = 数据.们.filter((t) => t.status === "已关闭");
  return (
    <div className="cth-list" id={点评落点} data-testid="coach-topics" aria-label="教练主题">
      {草稿}
      {剩下}
      {数据.冻结 && <div className="muted cth-frozen">项目在公海或回收站里，主题只能看</div>}
      {开着.map((t) => <TopicItem key={t.id} t={t} />)}
      {关了.length > 0 && (
        <button type="button" className="cth-closed-toggle" aria-expanded={看关的} onClick={() => set看关的(!看关的)} data-testid="coach-topics-closed">
          {看关的 ? "收起已关闭的主题" : `已关闭的主题 ${关了.length} 条`}
        </button>
      )}
      {看关的 && 关了.map((t) => <TopicItem key={t.id} t={t} />)}
    </div>
  );
}

/** 「谁于何时关闭」：关的人空 = 项目进公海时系统自动关的 */
const 关闭说法 = (t: 主题给界面) => (t.status !== "已关闭" || !t.closedAt ? "" : t.关的人 ? ` · ${t.关的人} 于 ${fmtDateTime(t.closedAt)} 关闭` : ` · 项目进公海，${fmtDateTime(t.closedAt)} 自动关闭`);

function TopicItem({ t }: { t: 主题给界面 }) {
  const router = useRouter();
  const [回, set回] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [问, set问] = useState<"关" | "删" | null>(null);
  const [看转写, set看转写] = useState(false);
  // 回复打了没交的字留草稿（复盘第 1 类，教练主题回复）；回出去了就删
  const 稿 = useFormDraft({ 键: t.能回 ? `主题回复:${t.id}` : null, 值: { 回 }, 带回: (v) => { if (v.回 !== undefined) set回(v.回); }, 紧凑: true });
  const { message } = App.useApp();
  const 跑 = async (f: () => Promise<{ ok: boolean; error?: string; 提示?: string }>) => {
    set忙(true);
    set错(null);
    const r = await f().catch((出错): { ok: boolean; error?: string; 提示?: string } => ({ ok: false, error: 动作出错话(出错, "没成，请重试") }));
    set忙(false);
    if (!r.ok) return set错(r.error ?? "没成，请重试");
    if (r.提示) message.success(r.提示, 6);
    稿.存好了();
    set回("");
    set问(null);
    router.refresh();
  };
  return (
    <div className={`cth-item${t.status === "待回复" ? " cth-wait" : ""}`} id={`coach-topic-${t.id}`} data-testid="coach-topic">
      <div className="cth-head">
        <Tag color="purple" bordered={false}>{发起标(t.作者.身份)}</Tag>
        {t.录音 && <Tag className="cth-rec-tag" icon={<AudioOutlined />} data-testid="coach-topic-rec">{录音点评标签}</Tag>}
        <Tag color={状态色[t.status]}>{t.status}</Tag>
        <span className="cth-meta">@{t.node || "—"} · {fmtDateTime(t.createdAt)}{t.录音?.时长毫秒 ? ` · 录音 ${读时长(t.录音.时长毫秒)}` : ""}</span>
      </div>
      <div className="cth-title" title={t.title}>{t.title}</div>
      <div className="cth-body">{t.body}</div>
      {t.录音 && (
        <div className="cth-rec" data-testid="coach-topic-rec-box">
          {t.录音.音频没了
            ? <div className="cth-meta">录音已过保留期</div>
            : t.录音.能听
              ? <AudioPlayer src={`/api/coach-rec/${t.录音.id}/audio`} label="播放录音" durationMs={t.录音.时长毫秒} />
              : <div className="cth-meta">原声只有发起人和项目负责人能听</div>}
          {t.录音.转写 && (
            <>
              <button type="button" className="cth-closed-toggle" aria-expanded={看转写} onClick={() => set看转写(!看转写)} data-testid="coach-topic-transcript-toggle">{看转写 ? "收起转写全文" : "看转写全文"}</button>
              {看转写 && (
                <>
                  <pre className="crec-transcript-t" data-testid="coach-topic-transcript">{t.录音.转写}</pre>
                  <div className="cth-meta">{机器识别话}</div>
                </>
              )}
            </>
          )}
        </div>
      )}
      <div className="cth-meta">填写人：{t.作者.name}（{t.作者.身份}）{关闭说法(t)}</div>
      {t.回复们.length > 0 && (
        <div className="cth-replies">
          {t.回复们.map((r) => (
            <div key={r.id} className="cth-reply">
              <span className="cth-reply-who">↳ {r.name}{r.是负责人 ? "（负责人）" : ""}：</span>
              <span className="cth-reply-body">{r.body}</span>
              <span className="cth-meta"> · {fmtDateTime(r.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
      {(t.能回 || t.能关 || t.能删) && (
        <div className="cth-acts">
          {t.能回 && 稿.提示}
          {t.能回 && (
            <Input.TextArea aria-label="回复这个主题" className="cth-reply-input" maxLength={回复上限} autoSize={{ minRows: 1, maxRows: 6 }} placeholder="回复…" value={回} disabled={忙} onChange={(e) => set回(e.target.value)} />
          )}
          <span className="cth-btns">
            {t.能删 && <Button size="small" danger type="text" disabled={忙} onClick={() => set问("删")}>删除</Button>}
            {t.能关 && <Button size="small" disabled={忙} onClick={() => set问("关")} data-testid="coach-topic-close">关闭</Button>}
            {t.能回 && <Button size="small" type="primary" disabled={!回.trim()} loading={忙 && !问} onClick={() => void 跑(() => 回复主题动作(t.id, 回))} data-testid="coach-topic-reply">回复</Button>}
          </span>
        </div>
      )}
      {问 && (
        <div className="pd-del-band" role="group" aria-label={问 === "关" ? "确认关闭这个主题" : "确认删除这个主题"} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set问(null); } }}>
          <span className="pd-del-band-t">{问 === "关" ? "关闭后只能看，不能再回复" : "删了谁都看不到，不能恢复"}</span>
          <span className="pd-del-band-a">
            <Button size="small" onClick={() => set问(null)} disabled={忙}>取消</Button>
            <Button size="small" type="primary" danger={问 === "删"} loading={忙} autoFocus onClick={() => void 跑(() => (问 === "关" ? 关闭主题动作(t.id) : 删主题动作(t.id)))}>
              {问 === "关" ? "确认关闭" : "确认删除"}
            </Button>
          </span>
        </div>
      )}
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </div>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(CoachTopics, ({ 数据 }) => ({ 数据: 数据 && { ...数据, 能发: false, 录音: undefined, 我: undefined, 们: 数据.们.map((t) => ({ ...t, 能回: false, 能关: false, 能删: false })) } }));
