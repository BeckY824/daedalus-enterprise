"use client";
/**
 * 录音点评 ·「传录音文件」（11-22，录音点评 PR2：录音存储与上传，手机优先）。
 *
 * 入口：「发起点评 ▾ → 传录音文件」（电脑弹框；手机 ≤767 整屏，底部选择板见 CoachTopics.tsx StartReviewButton）；
 *       沟通卡最上面的录音草稿条（没传完的「接着传」、传完待提交的回放 / 删掉）。只有开关开着、我能对这个项目发主题时才有（服务端给 数据.录音）。
 * 怎么传（方案 §4.6）：浏览器把文件切成 5MB 一片按顺序 PUT /api/coach-rec/<id>/chunk/1/<片号>；一片失败自动重试 3 次（隔 2 / 5 / 15 秒），
 *       还不行就停下写「网络断了，已传 62%」和「继续」；服务器忙（429）按它说的秒数再试，不算进那 3 次（最多等 40 回，约两分钟）。传完 POST finish → 待提交。
 * 续传：本机 localStorage 只记「文件名 + 大小 + 修改时间 → 录音编号」（读写包 try，失败就当没有）；回来重新选同一个文件，先问服务器收到哪几片、只补没收到的。
 *       选的文件对不上草稿就问「换成这个文件重新传？」（旧的删掉）。「继续」时先问原来那条：已经是待提交（上次其实传完了）就直接显示完成，不新开、不重传。
 * 文件名：框里显示的本机原名也过 文件名打码（安卓通话录音的文件名带对方号码）。
 * 时长：浏览器读出来只给人看（不信它，服务端 PR4 用 ffprobe 算，交了以后卡上显示服务端算的）。
 * 「提交整理」（PR4）：录音可用（开关 + 密钥 + ffmpeg 自检）时能点；整理失败的给原因和「重试整理」；转写中、整理中的留在草稿条上、不能删。
 * 「继续确认」（PR5）：待确认、整理失败的打开确认框（CoachRecConfirm.tsx）；从「整理好了」通知点进来（地址带 crec=<编号>）直接打开那一条。
 * 录音（PR3，11-22）：录的（网页录 / 飞书原生录）待提交卡写打断（「录音在 0:42 被打断（…），已录部分已保存」）、给「再录一段」（打开录音面板补在后面）；
 *       录着页面关了 / 断网留下的「上传中」录音：写已传多少，给「保存已传的」（传完 / 退回待提交）和「删掉」。
 *       传文件按最近几片的速度估还要多久，超过 3 分钟提示「网络较慢……建议连 Wi-Fi」（uploader.ts 传文件慢话）。
 */
import { businessDayjs } from "@/lib/business-clock";
import AudioPlayer from "@/components/AudioPlayer";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Modal, Progress } from "antd";
import type { 录音给界面 } from "@/lib/enterprise/recording/rec-db";
import type { 项目主题们 } from "@/packs/coach-cards";
import { CoachRecConfirm } from "@/packs/coach-confirm-card";
import { 片上限字节, 文件上限字节, 建议WiFi字节, 选文件accept, 草稿保留天, 是停录因, 上传拒话 } from "@/lib/enterprise/recording/rec";
import { 文件名打码 } from "@/lib/enterprise/notice-mask";
import { HoldToTalkPanel } from "@/components/CoachRecorder/HoldToTalkPanel"; import { 沟通录音须知 } from "@/components/CoachRecorder/panel-util";
import { 开录音面板, useRecEntry } from "@/components/CoachRecorder/panel-store";
import { 传文件慢话, 建片队列, 再传没用 } from "@/components/CoachRecorder/uploader";
import { 能另存的段, 另存一段 } from "@/components/CoachRecorder/panel-util";
import { 忙原因数 } from "@/lib/swap-guard";
import { 建浏览器片存储, 按录音分组, 清死暂存, 有存不下记号, 清存不下记号, 尾丢话, type 片存储 } from "@/components/CoachRecorder/chunk-store";
import { 查服务端状态 } from "@/components/CoachRecorder/stash-sweep";
import { 别窗在录, 占录音锁 } from "@/components/CoachRecorder/rec-lock";
import { useHeldFiles } from "@/components/FormDraft";
import { 写记, 文件指纹, 读记 } from "@/components/CoachRecorder/upload-mark";
/** 字节数没有（空、0）写「—」，不写成 1KB */
const 读大小 = (n: number | null | undefined) => (!n ? "—" : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const 读时长 = (秒: number) => `${Math.floor(秒 / 60)}:${String(Math.floor(秒 % 60)).padStart(2, "0")}`;
const 百分 = (已: number, 总: number | null) => (总 ? Math.min(100, Math.floor((已 / 总) * 100)) : 0);
/** 录音面板正在录 / 正在传（本页登记的忙）：这时暂存里有还没进草稿列表的新条，不能当「对不上」清掉 */
const 面板在录 = () => 忙原因数("录音") + 忙原因数("录音上传") > 0;
/** 接着传暂存最多等多久（一直 401 / 断网不能无限等） */
const 续传总上限毫秒 = 10 * 60_000;
const 等 = (毫秒: number) => new Promise((r) => setTimeout(r, 毫秒));
const 重试间隔 = [2000, 5000, 15000];
/** 服务器忙（429）不算进重试次数，但也不无限等：最多等这么多回 */
const 忙等上限 = 40;

async function 调(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; 体: Record<string, unknown>; 等秒: number }> {
  const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  const 体 = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, status: r.status, 体, 等秒: Number(r.headers.get("retry-after") ?? 0) || 0 };
}
const 话 = (x: { 体: Record<string, unknown> }, 默认: string) => (typeof x.体.error === "string" ? x.体.error : 默认);
/** 草稿是不是这个文件：大小一样、名字一样（销售教练看到的名字里号码打了码，按打码后的比） */
const 是这个文件 = (d: 录音给界面, f: File) => d.总字节 === f.size && (d.文件名 === f.name || d.文件名 === 文件名打码(f.name));

type 阶段 = { k: "选" } | { k: "问换"; 旧: 录音给界面 } | { k: "传"; 已: number } | { k: "停"; 已: number; 为什么: string } | { k: "完"; 录音: 录音给界面 };

/**
 * 传录音文件的框。续 = 从草稿条点进来、要接着传的那条（选的文件对不上就问换不换）
 */
export function CoachRecUploadModal({ projectId, 用途, 项目名, 续, 已有, 可提交 = false, 关 }: { projectId: string; /** 不带 = 录音点评（T-0519） */ 用途?: "沟通"; 项目名: string; 续?: 录音给界面 | null; /** 这个项目还没存的录音：选到同一个文件时说一句（T-1610） */ 已有?: 录音给界面[]; 可提交?: boolean; 关: () => void }) {
  const router = useRouter();
  const [文件, set文件] = useState<File | null>(null); const 记名 = 用途 ? `${projectId}:${用途}` : projectId;
  const [时长, set时长] = useState<number | null>(null);
  const [阶, set阶] = useState<阶段>({ k: "选" });
  useHeldFiles(文件 && 阶.k !== "完" ? 1 : 0);
  const [错, set错] = useState<string | null>(null);
  /** 最近几片的上行速度（字节 / 秒）：估还要多久，太慢提示连 Wi-Fi */
  const [速度, set速度] = useState<number | null>(null);
  const 样本 = useRef<{ 字节: number; 毫秒: number }[]>([]);
  const 停了 = useRef(false), 旧没了 = useRef<string | null>(null); // 草稿条那条已经不在了：后面只认本机记号
  const 选 = useRef<HTMLInputElement>(null);
  useEffect(() => () => { 停了.current = true; }, []);

  const 传中 = 阶.k === "传";
  const 选好 = (f: File | null) => {
    set错(null);
    set时长(null);
    set文件(f);
    set阶({ k: "选" });
    if (!f) return;
    if (f.size > 文件上限字节) return set错(`文件 ${读大小(f.size)}，超过 ${文件上限字节 / 1024 / 1024}MB，传不了；可以用录音机 App 分成几段再传`);
    if (f.size === 0) return set错("这个文件是空的");
    // 时长只给人看：浏览器读不出（amr 之类）就不写
    const url = URL.createObjectURL(f);
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => { if (Number.isFinite(a.duration)) set时长(a.duration); URL.revokeObjectURL(url); };
    a.onerror = () => URL.revokeObjectURL(url);
    a.src = url;
    if (续 && 续.status === "上传中" && !是这个文件(续, f)) set阶({ k: "问换", 旧: 续 });
  };

  /** 找这个文件能接着传的那条：草稿条点进来的、或本机记过的；服务器上还在上传中（接着传）或已经待提交（上次其实传完了）才算。
   *  没问到（断网、登录过期、服务器忙）回停的原因：不能当成没有，否则会新开一条、同一段录音存两份 */
  const 找续 = async (f: File): Promise<录音给界面 | { 没问到: string; 不行?: true } | null> => {
    const 候选 = 续?.status === "上传中" && 续.id !== 旧没了.current && 是这个文件(续, f) ? 续.id : 读记(记名)[文件指纹(f)];
    if (!候选) return null;
    const r = await 调(`/api/coach-rec/${候选}/status`).catch(() => null);
    if (!r) return { 没问到: "网络断了" };
    if (r.status === 401) return { 没问到: 话(r, "登录过期了，请重新登录") };
    if (r.status === 408 || r.status === 429 || r.status >= 500) return { 没问到: "服务器忙" };
    // 只有明说没有（404），或读到了但状态、大小对不上，才清记号新开；切着视图、先收起来了（403 / 409）说原因，记号留着
    if (!r.ok && r.status !== 404) return { 没问到: 上传拒话(话(r, "现在传不了，请稍后再试")), 不行: true };
    const 录 = r.ok ? (r.体.录音 as 录音给界面 | undefined) : null;
    if (r.ok && !录) return { 没问到: "网络断了" };
    if ((录?.status === "上传中" || 录?.status === "待提交") && 录.总字节 === f.size) return 录;
    // 记号指的就是刚查的这条才清：草稿条那条没了，记号可能指着后来新开的，再问那一条
    if (读记(记名)[文件指纹(f)] === 候选) 写记(记名, 文件指纹(f), null);
    if (候选 === 续?.id) { 旧没了.current = 候选; return 找续(f); }
    return null;
  };

  /** 选到这个项目已经传过的同一个文件：只说一句，不拦（T-1610）。本机记号还指着待提交那条的（回话断在路上），点开始会直接接上它，不说 */
  const 同文件话 = () => {
    const 同 = 文件 ? (已有 ?? []).filter((d) => d.id !== 续?.id && d.status !== "上传中" && 是这个文件(d, 文件)) : [];
    if (!同.length) return null;
    const 待交 = 同.filter((d) => d.status === "待提交");
    if (!待交.length) return "这个文件已经传过，在上面的录音里；再传会多出一条";
    if (待交.some((d) => d.id === 读记(记名)[文件指纹(文件!)])) return null;
    return `这个文件上一份已经传好了，点${用途 ? "上面那条的「转文字并整理」" : "沟通卡里那条的「提交整理」"}就行；再传会多出一条`;
  };

  const 传 = async () => {
    if (!文件) return;
    set错(null);
    停了.current = false;
    const 原已 = 阶.k === "停" ? 阶.已 : 续 && 是这个文件(续, 文件) ? 续.已收字节 : 0; // 没问到进度时照旧写原来传到几成，不退回 0%
    set阶({ k: "传", 已: 原已 });
    样本.current = [];
    set速度(null);
    const 续到 = await 找续(文件);
    if (停了.current) return; // 等着时框关了：不再新开
    if (续到 && "不行" in 续到) { set阶({ k: "选" }); return set错(续到.没问到); }
    if (续到 && "没问到" in 续到) return set阶({ k: "停", 已: 原已, 为什么: 续到.没问到 });
    let 录 = 续到;
    if (录?.status === "待提交") {
      // 上次「传完」其实成了（回话路上断了）：直接显示完成，不新开、不重传
      写记(记名, 文件指纹(文件), null);
      set阶({ k: "完", 录音: 录 });
      router.refresh();
      return;
    }
    if (!录) {
      const r = await 调("/api/coach-rec/start", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ 用途, projectId, sourceKind: "上传", fileName: 文件.name, bytes: 文件.size, mime: 文件.type }),
      }).catch(() => null);
      if (!r || !r.ok) {
        set阶({ k: "选" });
        return set错(r ? 话(r, "没开始传，请重试") : "网络断了，没开始传，请重试");
      }
      录 = r.体.录音 as 录音给界面;
      写记(记名, 文件指纹(文件), 录.id);
    }
    const 收过 = new Map(录.已收片.filter((x) => x.段 === 1).map((x) => [x.片, x.字节]));
    const 片数 = Math.ceil(文件.size / 片上限字节);
    let 已 = 0;
    for (let i = 0; i < 片数; i++) {
      const 起 = i * 片上限字节;
      const 片 = 文件.slice(起, Math.min(文件.size, 起 + 片上限字节));
      if (收过.get(i) === 片.size) {
        已 += 片.size;
        set阶({ k: "传", 已 });
        continue;
      }
      let 好 = false;
      let 最后话 = "网络断了";
      let 忙等 = 0;
      for (let 次 = 0; 次 <= 重试间隔.length && !好; 次++) {
        if (停了.current) return;
        const 片起 = performance.now();
        const r = await 调(`/api/coach-rec/${录.id}/chunk/1/${i}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: 片 }).catch(() => null);
        if (r?.ok) {
          样本.current = [...样本.current, { 字节: 片.size, 毫秒: Math.max(1, performance.now() - 片起) }].slice(-5);
          const 和 = 样本.current.reduce((a, x) => ({ 字节: a.字节 + x.字节, 毫秒: a.毫秒 + x.毫秒 }), { 字节: 0, 毫秒: 0 });
          set速度((和.字节 / 和.毫秒) * 1000);
          好 = true;
          break;
        }
        // 服务器明说不行的（没权限、格式不对、超了）不重试；网络断、超时、服务器忙才重试
        if (r && r.status !== 429 && r.status !== 408 && r.status < 500) { set阶({ k: "选" }); return set错(上传拒话(话(r, "没传上去"))); }
        if (r?.status === 429 && 忙等 < 忙等上限) {
          // 服务器忙：按它说的秒数等，不算进重试次数
          忙等 += 1;
          次 -= 1;
          await 等((r.等秒 || 3) * 1000);
          continue;
        }
        最后话 = r?.status === 429 ? "服务器忙" : "网络断了";
        if (次 < 重试间隔.length) await 等(重试间隔[次]);
      }
      if (!好) return set阶({ k: "停", 已, 为什么: 最后话 });
      已 += 片.size;
      set阶({ k: "传", 已 });
    }
    const f = await 调(`/api/coach-rec/${录.id}/finish`, { method: "POST" }).catch(() => null);
    // 项目进了公海 / 没权限了：再点「继续」也没用，不给
    if (f && !f.ok && 是停录因(f.体.error)) { set阶({ k: "选" }); return set错(上传拒话(f.体.error)); }
    if (!f || !f.ok) return set阶({ k: "停", 已, 为什么: f ? 话(f, "没传完") : "网络断了" });
    写记(记名, 文件指纹(文件), null);
    set阶({ k: "完", 录音: f.体.录音 as 录音给界面 });
    router.refresh();
  };

  const 换掉旧的 = async (旧: 录音给界面) => {
    const r = await 调(`/api/coach-rec/${旧.id}/abandon`, { method: "POST" }).catch(() => null);
    if (!r || !r.ok) return set错(r ? 话(r, "旧的没删掉，请重试") : "网络断了，请重试");
    set阶({ k: "选" });
    router.refresh();
  };

  const 关框 = () => {
    停了.current = true;
    if (阶.k === "传" || 阶.k === "停") router.refresh(); // 传了一半就关：草稿条马上出「接着传」
    关();
  };
  const 已传 = 阶.k === "传" || 阶.k === "停" ? 阶.已 : 0;
  const 慢 = 阶.k === "传" && 文件 ? 传文件慢话(文件.size - 已传, 速度) : null;
  const 底 = 阶.k === "完"
    ? [<Button key="ok" type="primary" onClick={关框} data-testid="crec-done">好了</Button>]
    : 阶.k === "问换"
      ? [
          <Button key="c" onClick={() => { set文件(null); set阶({ k: "选" }); }}>不换，重新选</Button>,
          <Button key="ok" type="primary" danger onClick={() => void 换掉旧的(阶.旧)}>换成这个文件重新传</Button>,
        ]
      : [
          <Button key="c" onClick={关框}>{传中 ? "先不传了" : "取消"}</Button>,
          阶.k === "停"
            ? <Button key="ok" type="primary" onClick={() => void 传()} data-testid="crec-resume">继续</Button>
            : <Button key="ok" type="primary" loading={传中} disabled={!文件 || !!错} onClick={() => void 传()} data-testid="crec-start">开始上传</Button>,
        ];
  return (
    <Modal open title="传录音文件" onCancel={关框} destroyOnHidden width={520} maskClosable={false} className="crec-modal" footer={底}>
      <div className="crec-form" data-testid="crec-upload">
        <div className="crec-notice" data-testid="crec-upload-notice">{用途 ? 沟通录音须知 : "录音会上传做转写。录音里可能有客户、同事的声音：原声只有你和项目负责人能听；转写和要点给能看这条点评的人看。"}</div>
        <div className="crec-row"><span className="crec-k">关联项目</span><span className="crec-v crec-ellipsis" title={项目名}>{项目名}</span></div>
        {阶.k !== "完" && (
          <>
            <input ref={选} type="file" accept={选文件accept} hidden aria-label="选录音文件" disabled={传中}
              onChange={(e) => { 选好(e.target.files?.[0] ?? null); e.target.value = ""; /* 出错后能重选同一个文件 */ }} data-testid="crec-file" />
            <Button block onClick={() => 选.current?.click()} disabled={传中}>{文件 ? "换一个文件" : "选录音文件"}</Button>
            <div className="crec-hint">手机录音机、通话录音录好的文件都能传：m4a、mp3、wav、aac、amr 等，单个不超过 {文件上限字节 / 1024 / 1024}MB、2 小时。</div>
          </>
        )}
        {文件 && (
          <div className="crec-file" data-testid="crec-file-info">
            <div className="crec-file-name" title={文件名打码(文件.name)}>{文件名打码(文件.name)}</div>
            <div className="crec-hint">{读大小(文件.size)}{时长 !== null ? ` · 约 ${读时长(时长)}` : ""}{文件.size > 建议WiFi字节 ? ` · 约 ${读大小(文件.size)}，建议连 Wi-Fi` : ""}</div>
            {阶.k === "选" && 同文件话() && <div className="crec-warn" role="status" data-testid="crec-same-file">{同文件话()}</div>}
          </div>
        )}
        {阶.k === "问换" && (
          <div role="alert" className="crec-warn">上次没传完的是「{阶.旧.文件名 ?? "录音"}」（{读大小(阶.旧.总字节)}），和这个文件对不上。换成这个文件重新传？上次传的那部分会删掉。</div>
        )}
        {(阶.k === "传" || 阶.k === "停") && 文件 && (
          <div className="crec-progress" aria-live="polite">
            <Progress percent={百分(已传, 文件.size)} status={阶.k === "停" ? "exception" : "active"} />
            {慢 && <div role="status" className="crec-warn" data-testid="crec-slow">{慢}</div>}
            {阶.k === "停" && <div role="alert" className="crec-warn" data-testid="crec-stopped">{阶.为什么}，已传 {百分(已传, 文件.size)}%。点「继续」从断的地方接着传。</div>}
          </div>
        )}
        {阶.k === "完" && <PendingCard 录={阶.录音} 可提交={可提交} />}
        {错 && <div role="alert" className="cd-task-err">{错}</div>}
      </div>
    </Modal>
  );
}

/** 卡上的状态字（PR4 起交了以后也留在草稿条上：转写中、整理中不能删，等它跑完） */
const 状态字 = (x: 录音给界面): string =>
  x.status === "转写中" ? "正在转写，好了会通知你" : x.status === "整理中" ? "转写好了，正在整理要点" : x.status === "整理失败" ? "没整理成" : x.status === "待确认" ? "整理好了，待确认" : "待提交";

/** 草稿哪天自动删（PR6）：「11 月 29 日」；按北京时间，和「明天到期」通知同一个钟（businessDayjs），不随浏览器时区差一天 */
const 到期日 = (iso: string) => businessDayjs(iso).format("M 月 D 日");

/**
 * 待提交卡：回放、「提交整理」、删掉。只有录的人看得到（数据只给录的人）。
 * PR4：可提交（录音可用：开关 + 密钥 + ffmpeg）时「提交整理」能点 → 转写中；整理失败的写原因、给「重试整理」。不可提交时按钮灰着
 */
export function PendingCard({ 录, 删, 可提交 = false, 开确认, 补段 }: { 录: 录音给界面; 删?: () => void; 可提交?: boolean; 开确认?: (x: 录音给界面) => void; 补段?: (x: 录音给界面) => void }) {
  const router = useRouter();
  const [交后, set交后] = useState<录音给界面 | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  // 交了以后先用接口回的那条；页面刷新拿到更新的（更新于不早于它）就用页面的
  const 现 = 交后 && 交后.id === 录.id && 交后.更新于 >= 录.更新于 ? 交后 : 录;
  const 交 = async (重试: boolean) => {
    set忙(true);
    set错(null);
    const r = await 调(`/api/coach-rec/${现.id}/${重试 ? "retry" : "submit"}`, { method: "POST" }).catch(() => null);
    set忙(false);
    if (!r || !r.ok) return set错(r ? 话(r, "没交上，请重试") : "网络断了，请重试");
    set交后(r.体.录音 as 录音给界面);
    router.refresh();
  };
  const 能删 = 现.status === "待提交" || 现.status === "整理失败" || 现.status === "待确认";
  const 灰话 = 可提交 ? undefined : "转写还没开放，开放后点这里开始整理";
  const 是录的 = 现.sourceKind !== "上传";
  const 名 = 现.文件名 ?? (是录的 ? `录音${现.段数 > 1 ? ` · ${现.段数} 段` : ""}` : "录音");
  return (
    <div className="crec-pending" data-testid="crec-pending" data-status={现.status}>
      <div className="crec-pending-h">
        <span className="crec-file-name" title={名}>{名}</span>
        <span className="crec-hint">{状态字(现)} · {读大小(现.总字节 || 现.已收字节)}{现.时长毫秒 ? ` · ${读时长(现.时长毫秒 / 1000)}` : ""}</span>
      </div>
      {(现.打断们 ?? []).map((d, i) => <div key={i} className="crec-hint" data-testid="crec-interrupted">录音在 {读时长(d.秒)} 被打断（{d.原因}），已录部分已保存</div>)}
      {现.能听 && (现.status === "待提交" && 现.段数 > 1
        ? Array.from({ length: 现.段数 }, (_, i) => (
            <AudioPlayer key={i} src={`/api/coach-rec/${现.id}/audio?seg=${i + 1}`} label={`回放第 ${i + 1} 段`} name={`第 ${i + 1} 段`} />
          ))
        : <AudioPlayer src={`/api/coach-rec/${现.id}/audio`} label="回放录音" durationMs={现.时长毫秒} />)}
      {现.status === "整理失败" && 现.错 && <div role="alert" className="crec-warn" data-testid="crec-fail">{现.错}</div>}
      {现.坏段话 && <div role="status" className="crec-warn" data-testid="crec-bad-seg">{现.坏段话}</div>}
      {现.到期于 && <div className="crec-hint" data-testid="crec-expire">没发出的草稿 {到期日(现.到期于)} 自动删除</div>}
      <div className="crec-acts">
        {删 && 能删 && <Button size="small" danger type="text" onClick={删}>删掉</Button>}
        {补段 && 可提交 && 现.status === "待提交" && 现.能补 && <Button size="small" disabled={忙} onClick={() => 补段(现)} data-testid="crec-add-seg">再录一段</Button>}
        {开确认 && 现.确认 && (现.status === "待确认" || 现.status === "整理失败") && <Button size="small" type={现.status === "待确认" ? "primary" : "default"} onClick={() => 开确认(现)} data-testid="crec-confirm-open">{现.status === "待确认" ? "继续确认" : "自己写了发出"}</Button>}
        {现.status === "待提交" && <Button size="small" type="primary" disabled={!可提交} loading={忙} title={灰话} onClick={() => void 交(false)} data-testid="crec-submit">提交整理</Button>}
        {现.status === "整理失败" && <Button size="small" type="primary" disabled={!可提交} loading={忙} title={灰话} onClick={() => void 交(true)} data-testid="crec-retry">重试整理</Button>}
      </div>
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </div>
  );
}

/**
 * 沟通卡最上面的录音草稿条（只有录的人自己看得到）：没传完的写「上次传到 62%」+「接着传」「删掉」；传完待提交的出待提交卡
 */
export function CoachRecDrafts({ projectId, 项目名, 草稿们, 可提交 = false, 已暂停 = false, 数据 }: { projectId: string; 项目名: string; 草稿们: 录音给界面[]; 可提交?: boolean; /** 录音点评开关被关：只留「保存 / 删掉」，不能接着传、新录、提交 */ 已暂停?: boolean; 数据?: 项目主题们 | null }) {
  const router = useRouter();
  const [续, set续] = useState<录音给界面 | null>(null);
  const [补, set补] = useState<录音给界面 | null>(null);
  const [确认, set确认] = useState<录音给界面 | null>(null);
  // 从「整理好了」通知点进来：地址带 crec=<录音编号>，是我这里的待确认 / 整理失败那条就直接打开确认框（只在进页面时看一次，参数从地址上去掉）
  useEffect(() => {
    let 号: string | null = null;
    try {
      号 = new URLSearchParams(window.location.search).get("crec");
    } catch {
      return;
    }
    const d = 号 ? 草稿们.find((x) => x.id === 号 && x.确认) : undefined;
    if (!d) return;
    // 下一拍再开（服务端渲染时没有地址，首屏不画框，免得水合对不上）；开了再去掉参数（开发模式下效果跑两遍，第一遍的定时被清掉）
    const 定时 = setTimeout(() => {
      set确认(d);
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete("crec");
        window.history.replaceState(window.history.state, "", u.toString());
      } catch {
        /* 去不掉参数也不要紧：只在进页面时看一次 */
      }
    }, 0);
    return () => clearTimeout(定时);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [问删, set问删] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  // 本机暂存（F-071 第二批）：本账号还有没传上去的片 → 草稿上写「有 N 段没传完，接着传 / 丢掉」；暂存里对不上草稿的（已传完、已删）安静清掉
  const 账号 = 数据?.填写人?.id;
  useRecEntry(草稿们.length ? projectId : null);
  /** 「再录一段」：面板挂在应用壳上（T-0905），这一条刷没了面板也还在 */
  const 开补 = (d: 录音给界面) => { set补(d); 开录音面板({ 面板: HoldToTalkPanel, projectId, 项目名, 续: d, 账号, 关: () => { set补(null); router.refresh(); } }); };
  const [暂存们, set暂存们] = useState<{ 录音: string; 段数: number; 片们: { 段: number; 片: number; 数据: Blob }[]; 待另存?: boolean }[]>([]);
  const 存储 = useRef<片存储 | null>(null);
  /** 页面被强杀、没切出来的那一小段：草稿条上说「最后约 N 秒没存上」（读本机「录到哪了」记号；正常结束的没有） */
  const [尾话们, set尾话们] = useState<Record<string, string>>({});
  const 先停 = useRef(false);
  /** 点「保存已传的」时本机还有没传的片：先问一句（段数 = 刚重新读到的） */
  const [问保存, set问保存] = useState<{ id: string; 段数: number | null } | null>(null); // 段数 null = 读不出本机有没有没传的片
  /** 接着传被明说「不收」的录音：再点也没用，那一行多给「另存这段录音」（整段都在本机的才给） */
  const [传不上, set传不上] = useState<string[]>([]);
  /** 点「丢掉」（本机没传的片）：和「删掉」一样先确认 */
  const [问丢, set问丢] = useState<string | null>(null);
  /** 续传 / 保存完写一句（不是错误） */
  const [话说, set话说] = useState<string | null>(null);
  const 草稿号们 = 草稿们.filter((d) => d.status === "上传中" && d.sourceKind !== "上传").map((d) => d.id).join(",");
  useEffect(() => {
    if (!账号) return;
    let 作废 = false;
    const 尾们: Record<string, string> = {};
    for (const 号 of 草稿号们.split(",").filter(Boolean)) { const 话 = 尾丢话(账号, 号); if (话) 尾们[号] = 话; }
    void (async () => {
      存储.current ??= 建浏览器片存储();
      const 库 = 存储.current;
      if (!库) return;
      const 组们 = 按录音分组(await 库.列(账号));
      if (!作废) set尾话们(尾们);
      const 在 = new Set(草稿号们.split(",").filter(Boolean));
      // 只清服务端明说「已不在上传中」的；本项目的片按草稿比对，别的项目的片只在过了草稿到期才清；查不到 / 失败都不清；旧片不清
      let 清了: string[] = [];
      if (!面板在录()) 清了 = await 清死暂存({ 库, 账号, 组们, 项目: projectId, 在草稿: 在, 现在: Date.now(), 保留毫秒: 草稿保留天 * 24 * 60 * 60 * 1000, 查: 查服务端状态 });
      const 清集 = new Set(清了);
      const 本项目片 = 组们.filter((g) => 在.has(g.录音) && !清集.has(g.录音));
      if (!作废) set暂存们(本项目片);
    })().catch(() => {});
    return () => { 作废 = true; };
  }, [账号, 草稿号们, projectId]);
  const 丢暂存 = async (录音: string) => {
    if (账号) { await 存储.current?.清录音(账号, 录音).catch(() => {}); 清存不下记号(账号, 录音); }
    set暂存们((x) => x.filter((g) => g.录音 !== 录音));
  };
  /** 接着传：把本机暂存的片按片号续传（服务端按片号覆盖，重复传不要紧），传完再 finish */
  /** 这条正在录或正在传（可能是别的窗口、也可能是本页的录音面板或另一次接着传；Web Locks 认得出时）：不去动它的片 */
  const 别窗话 = "这条正在录或正在传（可能在另一个窗口），等它完了再点";
  /** 点的这一刻重新读一遍本机列表（不用组件早先读到的：别的标签页可能已经传完或清掉了） */
  const 重读 = async (录音: string) => {
    if (!账号) return null;
    存储.current ??= 建浏览器片存储();
    const 库 = 存储.current;
    if (!库) return null;
    // 用「读失败会抛」的那个读法：读失败（抛错）和「一片不剩」（回 null）要分开，调用方才知道该原样不动还是该去掉那一行
    return 按录音分组(await (库.列读 ?? 库.列)(账号)).find((x) => x.录音 === 录音) ?? null;
  };
  const 接着传暂存 = async (旧: { 录音: string }) => {
    set忙(true);
    set错(null);
    set话说(null);
    if (await 别窗在录(旧.录音)) { set忙(false); return set错(别窗话); }
    // 接着传期间也占这条录音的同一把锁：别的窗口这时点「接着传 / 保存已传的 / 录」都认得出「正在传这条」，不会两边同时动同一批片
    const 放 = await 占录音锁(旧.录音);
    try {
      await 接着传内(旧.录音);
    } finally {
      放();
    }
  };
  const 接着传内 = async (录音: string) => {
    let g: Awaited<ReturnType<typeof 重读>> = null;
    try { g = await 重读(录音); } catch { set忙(false); return set错("读不出这台设备上暂存的片，稍后再点「接着传」（片没有动）"); }
    if (!g) { set忙(false); set暂存们((x) => x.filter((y) => y.录音 !== 录音)); return set错("这台设备上已经没有没传的片了（可能在别的窗口传完了），刷新看看"); }
    const q = 建片队列({ 每秒字节: 3000, 账号, 项目: g.项目 ?? projectId, 存储: 存储.current, 令牌: 草稿们.find((d) => d.id === g.录音)?.令牌 ?? undefined, 待另存: g.待另存 }); // 带这条录音现在的幂等号：服务端凭它认「这是录的人自己的草稿条在接着传」
    q.给编号(g.录音);
    // 带上每片原来的项目和存入时刻：重新写进暂存时不冲掉，到期清理才按原来的时刻算
    for (const x of g.片们) q.放(x.段, x.片, x.数据, { 项目: x.项目, 存入于: x.存入于 });
    先停.current = false;
    const 止 = Date.now() + 续传总上限毫秒;
    let 传完 = false;
    for (;;) {
      if (await q.等传完(5_000)) { 传完 = true; break; }
      const s = q.状态();
      if (s.错 || s.停了) break;
      if (先停.current || Date.now() >= 止) break;
    }
    if (!传完 && !q.状态().错) {
      q.停(true); // 不清暂存：片还在这台设备上，稍后能再点接着传
      set忙(false);
      return set错(先停.current ? "已停下，没传完的还在这台设备上，稍后再点「接着传」" : "没传完，稍后再点「接着传」");
    }
    const 失败 = q.状态().错;
    if (失败) {
      set忙(false);
      if (再传没用(q.状态())) set传不上((x) => [...x, g.录音]);
      // 不按状态码猜：失败后重读本机（队列被拒不清片，T-0871）：还有片就留着那一行（更新段数），一片不剩才去掉；读不出来就原样不动
      let 余: Awaited<ReturnType<typeof 重读>> = null;
      let 读成 = true;
      try { 余 = await 重读(g.录音); } catch { 读成 = false; }
      if (读成) set暂存们((x) => (余 && 余.段数 > 0 ? (x.some((y) => y.录音 === g.录音) ? x.map((y) => (y.录音 === g.录音 ? 余! : y)) : [...x, 余]) : x.filter((y) => y.录音 !== g.录音)));
      // 这条在别处已经结束：草稿条刷新后没有这一行了，没传上去的挪到 CoachRecLeftover 那几行，片不清（T-0871）
      if (q.状态().错码 === 409 && (await 查服务端状态(g.录音)) === "不在上传中") { router.refresh(); return set错(`${失败}。没传上去的还留在这台设备上`); }
      return set错(`${失败}（已传上去的还在，可以保存或删掉）`);
    }
    const r = await 调(`/api/coach-rec/${g.录音}/finish`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    set忙(false);
    set暂存们((x) => x.filter((y) => y.录音 !== g.录音));
    if (!r || !r.ok) return set错(r ? 话(r, "没保存上，请重试") : "网络断了，没保存上，请到草稿上点「保存已传的」");
    说漏了(g.录音);
    router.refresh();
  };
  /** 有「存不下」记号（尾部几片没存上、页面又被杀）的录音，传完 / 保存后说一句时长可能偏短，说完划掉记号 */
  const 说漏了 = (录音: string) => {
    if (!账号) return;
    const 尾 = 尾丢话(账号, 录音);
    if (!有存不下记号(账号, 录音) && !尾) return;
    清存不下记号(账号, 录音);
    set话说(`${尾 ?? "最后一小段没存上"}，时长可能偏短`);
  };
  if (!草稿们.length) return null;
  const 删 = async (id: string) => {
    set忙(true);
    set错(null);
    const r = await 调(`/api/coach-rec/${id}/abandon`, { method: "POST" }).catch(() => null);
    set忙(false);
    if (!r || !r.ok) return set错(r ? 话(r, "没删掉，请重试") : "网络断了，请重试");
    set问删(null);
    if (草稿们.find((d) => d.id === id)?.status === "上传中") void 丢暂存(id); // 已经传完的那条删掉，不连带本机另外没传上去的（CoachRecLeftover 那几行自己丢）
    router.refresh();
  };
  /** 录着断掉留下的「上传中」录音：这一段传上去了就传完（拼起来）；这一段一片没有、前面有段的退回待提交；都没有只能删 */
  const 保存已传 = async (d: 录音给界面) => {
    set问保存(null);
    set话说(null);
    set错(null);
    if (await 别窗在录(d.id)) return set错(别窗话);
    const 新段有片 = d.已收片.some((x) => x.段 > d.段数);
    set忙(true);
    set错(null);
    const r = await 调(`/api/coach-rec/${d.id}/${新段有片 ? "finish" : "drop"}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    set忙(false);
    if (!r || !r.ok) {
      set错(r ? 话(r, "没保存上，请重试") : "网络断了，请重试");
      if (r && r.status === 409) router.refresh(); // 刚又收到了一段：刷新草稿条再选
      return;
    }
    说漏了(d.id);
    void 丢暂存(d.id); // 保存后没传的几段就不要了（问过才走到这里）
    router.refresh();
  };
  /** 点「保存已传的」：本机还有没传的片就先问（开关关着也问）；点的这一刻重新读一遍 */
  const 请保存 = async (d: 录音给界面) => {
    set错(null);
    let g: Awaited<ReturnType<typeof 重读>> = null;
    try { g = await 重读(d.id); } catch { return set问保存({ id: d.id, 段数: null }); } // 读失败不当「没有」，也不卡死在报错：照样出确认条，让人选「先不保存 / 仍然保存」（直接保存会把没读到的片一起丢掉，所以必须问）
    if (g && g.段数 > 0) return set问保存({ id: d.id, 段数: g.段数 });
    void 保存已传(d);
  };
  return (
    <div className="crec-drafts" data-testid="crec-drafts" aria-label="我的录音草稿">
      {已暂停 && <div className="crec-hint" data-testid="crec-paused">录音点评已暂停，这些草稿只能保存或删掉，不能新录</div>}
      {草稿们.map((d) => (
        <div key={d.id} className="crec-draft" data-testid="crec-draft">
          {已暂停 ? (
            <div className="crec-draft-row">
              <span className="crec-draft-t" data-testid="crec-paused-row">{d.status === "上传中" ? `上次录音没传完，已传上去 ${读大小(d.已收字节)}` : "录音已保存，还没提交"}</span>
              <span className="crec-acts">
                <Button size="small" danger type="text" onClick={() => set问删(d.id)}>删掉</Button>
                {d.status === "上传中" && d.sourceKind !== "上传" && (d.已收片.some((x) => x.段 > d.段数) || d.段数 > 0) && <Button size="small" type="primary" loading={忙} onClick={() => void 请保存(d)} data-testid="crec-save-left">保存已传的</Button>}
              </span>
            </div>
          ) : d.status === "上传中" && d.sourceKind !== "上传" ? (
            <div className="crec-draft-row">
              <span className="crec-draft-t" data-testid="crec-rec-left">上次录音没传完（页面关了或断网），已传上去 {读大小(d.已收字节)}{尾话们[d.id] && !暂存们.some((g) => g.录音 === d.id) ? `；${尾话们[d.id]}` : ""}</span>
              <span className="crec-acts">
                <Button size="small" danger type="text" onClick={() => set问删(d.id)}>删掉</Button>
                {(d.已收片.some((x) => x.段 > d.段数) || d.段数 > 0) && <Button size="small" type="primary" loading={忙} onClick={() => void 请保存(d)} data-testid="crec-save-left">保存已传的</Button>}
              </span>
            </div>
          ) : d.status === "上传中" ? (
            <div className="crec-draft-row">
              <span className="crec-draft-t">「{d.文件名 ?? "录音"}」上次传到 {百分(d.已收字节, d.总字节)}%，重新选同一个文件接着传</span>
              <span className="crec-acts">
                <Button size="small" danger type="text" onClick={() => set问删(d.id)}>删掉</Button>
                <Button size="small" type="primary" onClick={() => set续(d)} data-testid="crec-continue">接着传</Button>
              </span>
            </div>
          ) : (
            <PendingCard 录={d} 删={() => set问删(d.id)} 可提交={可提交} 开确认={set确认} 补段={开补} />
          )}
          {!已暂停 && 补?.id !== d.id && !(d.status === "上传中" && d.sourceKind !== "上传" && 面板在录()) && 暂存们.filter((g) => g.录音 === d.id).map((g) => (
            <div key={g.录音} className="crec-draft-row" data-testid="crec-local-left">
              <span className="crec-draft-t">有 {g.段数} 段没传完（还在这台设备上）{尾话们[g.录音] ? `；${尾话们[g.录音]}` : ""}</span>
              <span className="crec-acts">
                <Button size="small" danger type="text" disabled={忙} onClick={() => set问丢(g.录音)} data-testid="crec-local-drop">丢掉</Button>
                {(g.待另存 || 传不上.includes(g.录音)) && 能另存的段(g.片们).map((x) => <Button key={x.段} size="small" disabled={忙} onClick={() => void 另存一段(x)} data-testid="crec-local-save">另存这段录音</Button>)}
                {忙 && <Button size="small" onClick={() => { 先停.current = true; }} data-testid="crec-local-stop">先停下</Button>}
                <Button size="small" type="primary" loading={忙} onClick={() => void 接着传暂存(g)} data-testid="crec-local-resume">接着传</Button>
              </span>
            </div>
          ))}
          {问保存?.id === d.id && (
            <div className="pd-del-band" role="group" aria-label="确认保存已传的" data-testid="crec-save-ask" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set问保存(null); } }}>
              <span className="pd-del-band-t">{问保存.段数 === null ? "读不出这台设备上有没有没传的片，保存后没传的就不要了" : `还有 ${问保存.段数} 段没传完，保存后这几段就不要了`}</span>
              <span className="pd-del-band-a">
                {/* 「先接着传」：点了直接开始接着传（接着传暂存自己重读本机，不从组件早先读到的列表里找）；开关关着时本机的片传不上去（服务端不收），没有意义：改成「先不保存」，只收起这句 */}
                <Button size="small" onClick={() => { set问保存(null); if (已暂停 || 问保存.段数 === null) return; void 接着传暂存({ 录音: d.id }); }} disabled={忙} data-testid="crec-save-ask-back">{已暂停 || 问保存.段数 === null ? "先不保存" : "先接着传"}</Button>
                <Button size="small" type="primary" danger loading={忙} autoFocus onClick={() => void 保存已传(d)} data-testid="crec-save-ask-go">仍然保存</Button>
              </span>
            </div>
          )}
          {问丢 !== null && 暂存们.some((g) => g.录音 === d.id && g.录音 === 问丢) && (
            <div className="pd-del-band" role="group" aria-label="确认丢掉这台设备上没传的片" data-testid="crec-drop-ask" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set问丢(null); } }}>
              <span className="pd-del-band-t">丢掉后这台设备上没传的片就没了，不能恢复</span>
              <span className="pd-del-band-a">
                <Button size="small" onClick={() => set问丢(null)} disabled={忙}>取消</Button>
                <Button size="small" type="primary" danger autoFocus onClick={() => { void 丢暂存(问丢); set问丢(null); }}>确认丢掉</Button>
              </span>
            </div>
          )}
          {问删 === d.id && (
            <div className="pd-del-band" role="group" aria-label="确认删掉这条录音" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set问删(null); } }}>
              <span className="pd-del-band-t">删掉后录音文件一起删，不能恢复</span>
              <span className="pd-del-band-a">
                <Button size="small" onClick={() => set问删(null)} disabled={忙}>取消</Button>
                <Button size="small" type="primary" danger loading={忙} autoFocus onClick={() => void 删(d.id)}>确认删掉</Button>
              </span>
            </div>
          )}
        </div>
      ))}
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
      {话说 && <div role="status" className="crec-hint" data-testid="crec-local-short">{话说}</div>}
      {续 && <CoachRecUploadModal projectId={projectId} 项目名={项目名} 续={续} 可提交={可提交} 关={() => set续(null)} />}
      {确认 && <CoachRecConfirm 录={确认} 数据={数据} 可整理={可提交} 关={() => set确认(null)} />}
    </div>
  );
}
