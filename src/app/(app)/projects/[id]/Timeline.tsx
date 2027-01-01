"use client";

/**
 * 项目时间线（T-0727，E-1519）：沟通、项目进程、系统动态按时间一条线；清掉联系人记成项目进程的那几样界面也在这里。
 * 沟通那一行还是 ProjectDetail 画（传进来），这里只管混排、筛选、进程行、记完那句、手机顶上两行和「记一条」。
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { 就地加联系人, 加不了联系人 } from "@/components/add-contact-here";
import Link from "next/link";
import { Button, Input, Select, Tooltip } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { useViewAs } from "@/components/ViewAsContext";
import { LinkPending } from "@/components/NavProgress";
import { dayjs, fmtDateTime, smartTime } from "@/lib/utils";
import { NextStepTimeButton } from "@/components/NextStepTimeButton";
import { 改项目下一步时间 } from "../actions";
import { 请设主联系人话, 选不了联系人话, 别线联系人话 } from "@/lib/biz-core/follow-contact-gate-words";
import { 改项目进程Action } from "@/actions/project-process-actions";
import { 记完那句, 进程名, 进程类型们, type 进程行, type 进程类型 } from "@/lib/project-core/process-note-words";

export type 时间线条 = { id: string; at: string; 件: ReactNode };
export type 系统条 = { id: string; at: string; 字: string };
type 种 = "全部" | "沟通" | "项目进程" | "系统动态";

export default function TimelineList({ 沟通, 进程, 系统, 归位 }: { 沟通: 时间线条[]; 进程: 进程行[]; 系统: 系统条[]; 归位?: number }) {
  // 选的哪一类连同当时的跳次一起记：从手机顶上两行跳过来（跳次变了）就回到「全部」，要跳的那条一定在
  const [选, set选] = useState<{ 归位?: number; 种: 种 }>({ 归位, 种: "全部" });
  const 看 = 选.归位 === 归位 ? 选.种 : "全部", set看 = (名: 种) => set选({ 归位, 种: 名 });
  // 只有沟通的项目和原来一样：不摆筛选
  if (!进程.length && !系统.length) return <>{沟通.map((x) => <Fragment key={x.id}>{x.件}</Fragment>)}</>;
  const 条 = [
    ...(看 === "全部" || 看 === "沟通" ? 沟通 : []),
    ...(看 === "全部" || 看 === 进程名 ? 进程.map((x) => ({ id: x.id, at: x.occurredAt, 件: <ProcessRow x={x} /> })) : []),
    ...(看 === "全部" || 看 === "系统动态" ? 系统.map((x) => ({
      id: x.id, at: x.at, 件: <div className="tl-sys" data-testid="tl-system"><span>系统 · {x.字}</span><Tooltip title={fmtDateTime(x.at)}><span>{smartTime(x.at)}</span></Tooltip></div>,
    })) : []),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const 们: [种, number][] = [["全部", 沟通.length + 进程.length + 系统.length], ["沟通", 沟通.length], [进程名, 进程.length], ["系统动态", 系统.length]];
  return (
    <>
      <div className="tl-filter" role="group" aria-label="时间线看哪些">
        {们.map(([名, 数]) => <button key={名} type="button" className={看 === 名 ? "on" : undefined} aria-pressed={看 === 名} onClick={() => set看(名)}>{名}<span>{数}</span></button>)}
      </div>
      <p className="tl-hint">沟通会重新计时；项目进程、系统动态不会。</p>
      {条.map((x) => <Fragment key={x.id}>{x.件}</Fragment>)}
    </>
  );
}

function ProcessRow({ x }: { x: 进程行 }) {
  const router = useRouter();
  const 视图中 = useViewAs(); // 看别人视角：30 分钟内的「修改」不摆
  const [稿, set稿] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const 草 = useFormDraft({ 键: `改项目进程:${x.id}`, 开: 稿 !== null, 值: { content: 稿 ?? "" }, 带回: (v) => { if (v.content !== undefined) set稿(v.content); }, 紧凑: true });
  const 存 = async () => {
    if (稿 === null) return;
    set忙(true);
    const r = await 改项目进程Action(x.id, 稿).catch(() => ({ ok: false as const, error: "没存上，请重试" }));
    set忙(false);
    if (!r.ok) return set错(r.error);
    草.存好了();
    set稿(null);
    set错(null);
    router.refresh();
  };
  return (
    <div className="tl-proc" id={`note-${x.id}`} data-testid="tl-process">
      <div className="tl-proc-m">
        <span className="tl-proc-i" aria-hidden />
        <span className="tl-proc-who">{x.who}</span><span aria-hidden>·</span><span className="tl-proc-kind">{x.kind}</span>
        <span className="tl-proc-node">{x.node}</span>
        <Tooltip title={fmtDateTime(x.occurredAt)}><span className="tl-proc-t">{smartTime(x.occurredAt)}</span></Tooltip>
        {x.已修改 && <span className="tl-proc-node">已修改</span>}
        {x.可改到 && !视图中 && 稿 === null && <Tooltip title={`${dayjs(x.可改到).format("HH:mm")} 前可改`}><Button type="link" size="small" onClick={() => set稿(x.content)}>修改</Button></Tooltip>}
      </div>
      {稿 === null ? <div className="tl-proc-c">{x.content}</div> : (
        <div className="tl-proc-edit">
          <Input.TextArea aria-label="项目进程内容" autoFocus autoSize={{ minRows: 2, maxRows: 10 }} disabled={忙} value={稿} onChange={(e) => set稿(e.target.value)} />
          {草.提示}
          <div>
            <Button size="small" disabled={忙} onClick={() => { 草.丢掉(); set稿(null); set错(null); }}>取消</Button>
            <Button size="small" type="primary" loading={忙} onClick={() => void 存()}>保存</Button>
            {错 && <span role="alert" className="fm-err">{错}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

/** 记成项目进程后的那一句（跟进时钟没动，说清下一步还是哪天），旁边直接能改时间 */
export function ProcessDone({ projectId, 墙钟, 能改, 关 }: { projectId: string; 墙钟: string | null; 能改: boolean; 关: () => void }) {
  const 框 = useRef<HTMLDivElement>(null);
  useEffect(() => { 框.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  return (
    <div className="tl-done" role="status" ref={框} data-testid="process-done">
      <span>{记完那句(墙钟)}</span>
      {能改 && <span className="tl-done-time">改时间 <NextStepTimeButton projectId={projectId} 墙钟={墙钟} 能改 存={改项目下一步时间} /></span>}
      <Button type="text" size="small" aria-label="收起这句" onClick={关}>知道了</Button>
    </div>
  );
}

export type 联系人项 = { id: string; name: string; position: string | null };

/** 记一条顶上那格「对接联系人」：默认带出项目主联系人，可换、可清；清掉就是项目进程 */
export function ContactPick({ 值, 选项, 改, 加联系人去, 关窗, 带录音, 带附件, 先问, 看不到, 别线, 加不了: 没权加 }: { 值: string | null; 选项: 联系人项[]; 改: (v: string | null) => void; 加联系人去: string | null; /** 点「去加联系人」先关记沟通窗（草稿留着） */ 关窗: () => void; /** 带着录音记不成项目进程（进程不带附件） */ 带录音?: boolean; /** 选了截图 / 文件：草稿存不住它们 */ 带附件?: boolean; /** 带着没存的录音：先问放弃那一问，选了关窗才走 */ 先问?: ((走: () => void) => void) | null; /** 只负责项目、看不到这位客户 */ 看不到?: boolean; /** 别业务线的公海客户：联系人不下发 */ 别线?: boolean; /** 组员，加不了这位客户的联系人 */ 加不了?: boolean }) {
  const 选不了 = (看不到 || 别线 || 没权加) && !选项.length;
  const go = useNavGo();
  const [加不了, set加不了] = useState(false);
  const 去加 = (e: { preventDefault(): void }, 页: string) => {
    if (加不了联系人(页)) { e.preventDefault(); set加不了(true); return; }
    if (先问) { e.preventDefault(); 先问(() => { if (!就地加联系人(页)) go.push(页); }); return; }
    if (就地加联系人(页)) e.preventDefault();
    关窗();
  };
  return (
    <div data-fk="对接联系人">
      <div className="tl-label">对接联系人<span>{带录音 ? "带着录音要记成沟通" : "清掉 = 记项目进程"}</span></div>
      <Select
        aria-label="对接联系人" allowClear className="tl-full" value={值 ?? undefined}
        placeholder={选项.length ? "没选联系人" : 选不了 ? "没有可选的联系人" : "这个项目还没有联系人"}
        options={选项.map((c) => ({ value: c.id, label: c.position ? `${c.name} · ${c.position}` : c.name }))}
        onChange={(v?: string) => 改(v ?? null)}
      />
      {!值 && 选不了 && <div className="fm-help">{别线 ? 别线联系人话 : 看不到 ? `${选不了联系人话}。${请设主联系人话}` : 请设主联系人话}</div>}
      {!值 && !看不到 && !别线 && 没权加 && 选项.length > 0 && <div className="fm-help">点上面的框选一位联系人，就记成沟通</div>}
      {!值 && !看不到 && !别线 && !没权加 && 加联系人去 && <div className="fm-help">{选项.length ? "点上面的框选一位联系人，就记成沟通。聊过的这位还没建：" : "和客户聊过、但这位还没建联系人："}{加不了 ? <span role="alert">你加不了这位客户的联系人，请负责人或系统管理员帮着加</span> : <><Link href={加联系人去} onClick={(e) => 去加(e, 加联系人去)}>去加联系人<LinkPending /></Link>{带附件 ? "（写的字会留着；选好的截图、文件要回来重选）" : "（写的字会留着草稿）"}</>}</div>}
    </div>
  );
}

export function KindPick({ 值, 改 }: { 值: 进程类型; 改: (v: 进程类型) => void }) {
  return (
    <div>
      <div className="tl-label">进程类型</div>
      <div className="tl-filter" role="group" aria-label="进程类型">
        {进程类型们.map((k) => <button key={k} type="button" className={值 === k ? "on" : undefined} aria-pressed={值 === k} onClick={() => 改(k)}>{k}</button>)}
      </div>
      {值 === "下一步" && <div className="fm-help">项目的下一步计划仍在沟通里写</div>}
    </div>
  );
}

/**
 * 手机（≤767）项目页第一屏：最近一次和客户说了什么、之后我们做了什么，点开跳到时间线；「记一条」固定在左下（右下是 AI 浮标），
 * 打字时（键盘起着）收起。不动模块顺序。
 */
export function PhoneGlance({ 上次, 之后, 跳, 记 }: {
  上次: { id: string; at: string; 字: string } | null;
  之后: { 条: 进程行; 共: number } | null;
  跳: (锚: string) => void;
  记: (() => void) | null;
}) {
  const 钮 = useRef<HTMLButtonElement>(null);
  const 有钮 = !!记;
  // 往下滚时收起（不压住卡里的钮），往上滚一点或滚到底再出来；只挪走、不摘掉，键盘和读屏照样够得着
  useEffect(() => {
    if (!有钮) return;
    const 上次位 = new WeakMap<Element, number>();
    const 滚 = (e: Event) => {
      const el = 钮.current;
      const 器 = e.target === document ? document.scrollingElement : e.target as Element;
      if (!el || !器 || !器.contains(el)) return;
      const 现 = 器.scrollTop, 前 = 上次位.get(器) ?? 0;
      const 到底 = 现 <= 0 || 现 + 器.clientHeight >= 器.scrollHeight - 2; // 到顶也算：苹果手机顶部回弹时位置先负后回 0
      if (!到底 && Math.abs(现 - 前) < 4) return;
      上次位.set(器, 现);
      el.toggleAttribute("data-off", !到底 && 现 > 前);
    };
    document.addEventListener("scroll", 滚, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", 滚, { capture: true });
  }, [有钮]);
  return (
    <>
      {(上次 || 之后) && (
        <div className="tl-glance" data-testid="phone-glance">
          <button type="button" onClick={() => 跳(上次 ? `follow-${上次.id}` : "project-follow-body")}>
            <b>上次和客户</b><span>{上次 ? `${smartTime(上次.at)}：${上次.字}` : "—"}</span>
          </button>
          <button type="button" onClick={() => 跳(之后 ? `note-${之后.条.id}` : "project-follow-body")}>
            <b>之后我们做了</b><span>{之后 ? `${之后.条.kind}：${之后.条.content}${之后.共 > 1 ? `（共 ${之后.共} 件）` : ""}` : "—"}</span>
          </button>
        </div>
      )}
      {记 && <button ref={钮} type="button" className="tl-fab" onClick={记}>记一条</button>}
    </>
  );
}
