"use client";

/**
 * 企业版客户详情左栏的「客户背调」卡（2026-11-12）。左栏窄（约 240–300），三种样子：
 *
 *   没背调过   一句说明 +「开始背调」
 *   进行中     第几步 / 共 6 步、这一步在做什么 + 等待计时（AiWait）；任务挂在 ai-jobs 上（research:<客户>），切走再回来还在。
 *              别人（或我另一个标签页）在跑：写谁在跑，不给再发起（服务端同样按客户锁着，ent-limits.ts）
 *   有结果     真实性灯、相关性分、五项基本信息（国家 / 城市、成立、规模、主营、官网，一行放不下省略号、悬停看全文）、
 *              更新时间和发起人；按的公司名和客户资料上的不一样时写「按『X』背调」；「看完整报告」开右侧宽抽屉（ResearchCard 整份报告）
 *
 * 发起（11-12 用户：「开始背调，是一定要弹窗的，要用户确定公司名称」）：「开始背调」「重新背调」、抽屉里失败后的「重新背调」
 * 都先弹同一个框——公司名称必填（客户有就预填、可改）、写今天还剩几次（用完确定键灰掉）。确定后：
 *   客户原来没有公司名：先把填的写进客户公司字段（patchCustomer，同记录页行内改那条路，权限 / 字段权限闸门照走），写不上不发起；
 *   客户已有公司名、弹窗里改了：只用于这一次，不改客户资料，服务端存下这次用的公司名（EntCustomerResearch.usage.公司）。
 * 不再走「名字 + 电话找公司」那一步（找公司 + 背调算两次，11-12 用户定整次只算 1 次）。
 *
 * 结果是服务端跑完自动存的（EntCustomerResearch，lib/research/ent-store.ts），这里只读最新一行。
 * 谁能发起由页面算好传进来（能发起：能编辑这位客户的人，只读 / 只读管理员 / 切换视图都不行），服务端发起时再判一遍
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AI流错误码 } from "@/lib/ai-stream-codes";
import { 收尾挡话, 背调未开话 } from "@/lib/research/stream-texts";
import { App, Button, Card, Form, Input, Modal } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { useBusiness } from "@/lib/business-client";
import { useJob, clearJob } from "@/lib/ai-jobs";
import { runStream, cancelStream, type StreamJob } from "@/lib/agent/ai-stream";
import { useCopy } from "@/lib/clipboard";
import AiWait from "@/components/AiWait";
import ResearchCard from "@/components/research/ResearchCard";
import ResearchRun, { type 背调答案 } from "@/components/research/ResearchRun";
import { 企业客户背调, 背调价目 } from "@/actions/research-actions";
import { 不算提交 } from "@/lib/stale-submit";
import { patchCustomer } from "@/actions/customer-actions";
import type { 客户档案 } from "@/lib/research/subject";
import { 报告文本 } from "@/lib/research/report";
import { 阶段表 } from "@/lib/research/types";
import type { 背调状态 } from "@/lib/research/state";
import { dayjs } from "@/lib/utils";
import { useCloseFocus } from "@/lib/close-focus";
// 样式（ent-rs-*）在 research.css，跟 ResearchCard 一起进来

type 卡数据 = Awaited<ReturnType<typeof 企业客户背调>>;

const 灯名 = { green: "可信", yellow: "留意", red: "高危", gray: "没法判断" } as const;
const 五项 = [
  { key: "country", label: "国家 / 城市" },
  { key: "founded", label: "成立" },
  { key: "size", label: "规模" },
  { key: "business", label: "主营" },
  { key: "site", label: "官网" },
] as const;

/** 跑到第几步（1–6）、这一步叫什么：第一个还没做完的那一步 */
export function 当前步(s: 背调状态 | undefined): { 第: number; 名: string } {
  if (!s) return { 第: 1, 名: 阶段表[0].label };
  const i = 阶段表.findIndex((x) => s.stages[x.id].status !== "done");
  const k = i < 0 ? 阶段表.length - 1 : i;
  return { 第: k + 1, 名: 阶段表[k].label };
}

const 同名 = (a?: string | null, b?: string | null) => (a ?? "").trim().replace(/\s+/g, " ").toLowerCase() === (b ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const 无订阅 = () => () => {};

type 弹窗 = { 预填: string; 还剩: number | null; 重新: boolean; 回: HTMLElement | null };

export default function EntResearchCard({
  customerId,
  customerName,
  档案,
  能发起,
}: {
  customerId: string;
  customerName: string;
  档案?: Omit<客户档案, "name">;
  /** 能编辑这位客户（页面按 ent-store.ts 能发起客户背调 算的）：不能的只看历史，不摆发起按钮 */
  能发起: boolean;
}) {
  const 视图中 = useViewAs();
  const b = useBusiness();
  const { message } = App.useApp();
  const 拷 = useCopy();
  const 键 = `research:${customerId}`;
  const job = useJob<StreamJob<背调答案>>(键);
  const 客户公司 = (档案?.company ?? "").trim();
  const router = useRouter();
  const [数据, set数据] = useState<卡数据 | null>(null);
  const [抽屉, set抽屉] = useState<null | "报告" | "过程">(null);
  const [框, set框] = useState<弹窗 | null>(null);
  const [提交中, set提交中] = useState(false);
  // 弹窗要预先挂好表单（开框时先填公司名）；服务端画不出传送门，水合完才挂，否则整页对不上（T-1302）
  const 水合了 = useSyncExternalStore(无订阅, () => true, () => false);
  const [本次公司, set本次公司] = useState<string>("");
  /** 这次发起前把弹窗里填的公司名先写进了客户资料：发起被拒时提示里说一句，免得人以为没存 */
  const [先写了公司名, set先写了公司名] = useState(false);
  const [form] = Form.useForm<{ 公司: string }>();
  const 回位 = useRef<HTMLElement | null>(null);
  const 焦 = useCloseFocus(框 !== null);
  const 跑着 = job?.status === "loading";

  // 上次背调、有没有人在跑：挂上取一次，自己的任务跑完 / 出错再取（跑完服务端已经存好了）
  useEffect(() => {
    let 活 = true;
    不算提交(企业客户背调, customerId).then((r) => 活 && set数据(r)).catch(() => {});
    return () => {
      活 = false;
    };
  }, [customerId, job?.status]);
  // 别人在跑：隔一会儿再看一眼（跑完就能看到结果）
  const 别人在跑 = !跑着 && !!数据?.在跑;
  useEffect(() => {
    if (!别人在跑) return;
    const id = window.setInterval(() => void 不算提交(企业客户背调, customerId).then(set数据).catch(() => {}), 15_000);
    return () => window.clearInterval(id);
  }, [别人在跑, customerId]);

  /** 开弹窗：先问今天还剩几次（问不到就不写数、不拦），预填客户公司名或上次用的 */
  const 开框 = async (重新: boolean, 预填 = 客户公司, 回: HTMLElement | null = document.activeElement as HTMLElement | null) => {
    回位.current = 回;
    const 价 = await 背调价目().catch(() => null);
    // 背调已被系统管理员关掉：不开弹窗（否则确定时会先把公司名写进客户再被服务端挡），提示后刷新让入口消失
    if (价 && !价.可用 && 价.原因 === 背调未开话) {
      message.warning("背调已关闭");
      router.refresh();
      return;
    }
    form.setFieldsValue({ 公司: 预填 });
    set框({ 预填, 还剩: 价 && 价.可用 ? 价.还剩 : null, 重新, 回 });
  };
  const 关框 = () => {
    if (提交中) return;
    set框(null);
  };
  const 交着 = useRef(false);
  const 确定 = async () => {
    // 防连点：确定键转圈时再点、回车连按都不再发（state 还没刷新那一下用 ref 挡）
    if (交着.current || !框) return;
    let 公司: string;
    try {
      公司 = (await form.validateFields()).公司.trim();
    } catch {
      return;
    }
    交着.current = true;
    set提交中(true);
    try {
      // 客户原来没有公司名：先写进客户资料（同记录页行内改），写不上就不发起
      if (!客户公司) {
        const r = await patchCustomer(customerId, "school", 公司).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "没写上，稍后再试" }));
        if (!r.ok) {
          message.error({ content: `公司名没写进${b.customer}资料，这次没开始背调：${r.error}`, duration: 10 });
          return;
        }
      }
      set先写了公司名(!客户公司);
      clearJob(键);
      set本次公司(公司);
      runStream<背调答案>(键, { mode: "research", company: 公司, customerId }, undefined, { 名: `背调 ${公司}`.slice(0, 18), 去: `/customers/${customerId}` });
      set框(null);
    } finally {
      交着.current = false;
      set提交中(false);
    }
  };

  // 卡上摆哪一份：自己刚跑完、服务端没存上（存失败）时用任务里的；否则用存下的最新一行
  const 刚跑的 = job?.status === "done" && !job.value?.answer?.存了 ? job.value?.answer?.research : undefined;
  const 上次 = 刚跑的
    ? { 状态: 刚跑的, at: new Date().toISOString(), 谁: "我", 不完整: !!刚跑的.done?.不完整, 公司: 本次公司 || 刚跑的.目标.name }
    : 数据?.上次 && !("收起" in 数据.上次)
      ? { 状态: 数据.上次.状态, at: 数据.上次.at, 谁: 数据.上次.谁, 不完整: !!数据.上次.用量.不完整, 公司: 数据.上次.用量.公司 ?? 数据.上次.状态.目标.name }
      : null;
  /** 回避期内收起正文的那一次（T-0841）：只写那一句，不给看报告 */
  const 收起的 = !刚跑的 && 数据?.上次 && "收起" in 数据.上次 ? 数据.上次 : null;
  /** 这次按的公司名和客户资料上的不一样（弹窗里改过）：卡和抽屉上说一句 */
  const 另按 = 上次 && 上次.公司 && !同名(上次.公司, 客户公司) ? 上次.公司 : null;
  // 服务端开跑前就拒了（次数用完、别人在跑、没权限）：任务里的状态还是 runStream 垫的初始状态，一步都没动 → 当没有结果、把原因摆出来
  const 动过 = (r?: 背调状态) => !!r && Object.values(r.stages).some((x) => x.status !== "idle");
  // 跑完收尾被挡（客户进了公海 / 不能再改）：任务里的步骤是动过的，但这一句必须说清「没存、照常算 1 次」，认服务端的固定码
  const 收尾被挡 = job?.status === "error" && job.code === AI流错误码.收尾挡;
  const 出错原 = 收尾被挡 ? 收尾挡话 : job?.status === "error" && !job.value?.answer?.research && !动过(job.value?.research) ? job.error : undefined;
  const 出错 = 出错原 && 先写了公司名 ? `${出错原}（公司名已写进${b.customer}资料）` : 出错原;
  // 被挡下说明这位客户的权限 / 归属变了：刷新服务端算的「能发起」，按钮跟着现状走
  const 挡了刷新 = useRef<number>(0);
  useEffect(() => {
    if (收尾被挡 && job && 挡了刷新.current !== job.startedAt) {
      挡了刷新.current = job.startedAt;
      router.refresh();
    }
  }, [收尾被挡, job, router]);
  // 流里收到「背调已关」：同样刷新，入口跟着现状走
  const 背调关了 = job?.status === "error" && job.code === AI流错误码.背调未开;
  const 关了刷新 = useRef<number>(0);
  useEffect(() => {
    if (背调关了 && job && 关了刷新.current !== job.startedAt) {
      关了刷新.current = job.startedAt;
      // 和开框问价目那条路同一句：点了「开始背调」只看到刷新、入口消失时，说明是被关掉了
      message.warning("背调已关闭");
      router.refresh();
      // 旧错误留在全局任务里：刷新后再开背调会又冒出来、多刷一次并显示「背调未开启」，这里清掉
      clearJob(键);
    }
  }, [背调关了, job, router, 键, message]);
  const 能点 = !视图中 && 能发起 && !跑着 && !别人在跑;
  const 用完 = 框?.还剩 === 0;

  let 身: React.ReactNode;
  if (跑着) {
    const 步 = 当前步(job?.value?.research ?? job?.value?.answer?.research);
    身 = (
      <div className="ent-rs-run" aria-live="polite">
        <div className="ent-rs-step">{`第 ${步.第} / ${阶段表.length} 步 · ${步.名}`}</div>
        <AiWait className="ent-rs-wait" 在做={`背调 ${本次公司 || 客户公司 || customerName}`} 起={job!.startedAt} 慢于秒={90} 附注="可以先离开这页" />
        <div className="ent-rs-acts">
          <Button size="small" type="link" onClick={() => set抽屉("过程")}>看过程</Button>
          <Button size="small" type="link" onClick={() => cancelStream(键)}>停下</Button>
        </div>
      </div>
    );
  } else if (别人在跑) {
    身 = (
      <div className="ent-rs-run">
        <div className="ent-rs-step">{数据!.在跑!.我 ? "你在另一个页面正在背调这位客户" : `${数据!.在跑!.谁}正在背调这位客户`}</div>
        <div className="ent-rs-meta">{dayjs(数据!.在跑!.at).format("HH:mm")} 开始，跑完这里自动显示结果</div>
      </div>
    );
  } else if (上次) {
    const s = 上次.状态;
    const 真 = s.真实性;
    const 分 = s.评分?.分;
    身 = (
      <div className="ent-rs-sum">
        <div className="ent-rs-tags">
          {真 ? (
            <span className={`rs-light rs-light-${真.总灯}`} title={真.总字}>
              <span className="rs-dot" aria-hidden />
              真实性{灯名[真.总灯]}
            </span>
          ) : (
            <span className="rs-light">真实性没核成</span>
          )}
          <span className="ent-rs-score" title={s.评分?.信息不足 ? "信息不足，仅供参考" : "和我们的相关性"}>
            相关性 <b>{分 == null ? "—" : 分}</b>
            {分 != null && <span className="ent-rs-of"> / 100</span>}
          </span>
          {上次.不完整 && <span className="rs-pill rs-pill-part">材料不全</span>}
        </div>
        {另按 && <div className="ent-rs-as" title={另按}>按「{另按}」背调</div>}
        <dl className="ent-rs-fields">
          {五项.map((f) => {
            const v = s.fields[f.key]?.value;
            return (
              <div key={f.key} className="ent-rs-field">
                <dt>{f.label}</dt>
                <dd className="ent-rs-v" title={v || undefined}>{v || <span className="muted">没查到</span>}</dd>
              </div>
            );
          })}
        </dl>
        <div className="ent-rs-meta">
          {dayjs(上次.at).format("YYYY-MM-DD HH:mm")} · {上次.谁}发起
        </div>
        <div className="ent-rs-acts">
          {!视图中 && 能发起 && (
            <Button size="small" disabled={!能点} onClick={(e) => void 开框(true, 客户公司 || 上次.公司 || "", e.currentTarget)}>重新背调</Button>
          )}
          <Button size="small" type="primary" ghost onClick={() => set抽屉("报告")}>看完整报告</Button>
        </div>
      </div>
    );
  } else if (收起的) {
    身 = (
      <div className="ent-rs-empty">
        <div className="ent-rs-note">{收起的.收起}</div>
        <div className="ent-rs-meta">{dayjs(收起的.at).format("YYYY-MM-DD HH:mm")} · {收起的.谁}发起</div>
      </div>
    );
  } else {
    身 = (
      <div className="ent-rs-empty">
        <div className="ent-rs-note">
          {能发起 ? `上网查这位${b.customer}的基本面、真实性、相关性和风险，几分钟出一份报告，存在这里。` : "还没有背调记录"}
        </div>
        {!视图中 && 能发起 && (
          <Button size="small" type="primary" disabled={!能点} onClick={(e) => void 开框(false, 客户公司, e.currentTarget)}>开始背调</Button>
        )}
      </div>
    );
  }

  return (
    <Card className="rec-mod ent-rs-card" title="客户背调" aria-label="客户背调">
      {出错 && !跑着 && (
        <div className="ent-rs-err" role="alert">
          <span>{出错}</span>
          <Button size="small" type="link" onClick={() => clearJob(键)}>知道了</Button>
        </div>
      )}
      {身}
      <Modal
        open={框 !== null}
        rootClassName={焦.类}
        focusable={{ focusTriggerAfterClose: 焦.可还 }}
        title={框?.重新 ? "重新背调这位客户" : "开始背调"}
        okText={框?.重新 ? "重新背调" : "开始背调"}
        cancelText="取消"
        onOk={() => void 确定()}
        onCancel={关框}
        confirmLoading={提交中}
        okButtonProps={{ disabled: 用完 }}
        cancelButtonProps={{ disabled: 提交中 }}
        maskClosable={!提交中}
        keyboard={!提交中}
        forceRender={水合了}
        // 关了焦点回到点开它的那个按钮（「开始背调」/「重新背调」/ 抽屉里的）
        afterClose={() => {
          const 回 = 回位.current;
          回位.current = null;
          if (焦.可还 && 回 && document.contains(回)) 回.focus();
        }}
      >
        <Form form={form} layout="vertical" requiredMark onFinish={() => void 确定()}>
          <p className="ent-rs-note">
            背调需要公司名，按它上网查。
            {客户公司 ? `改了只用于这一次，不改${b.customer}资料。` : `会同时写进这位${b.customer}的「${b.fields.school}」。`}
          </p>
          <Form.Item name="公司" label="公司名称" rules={[{ required: true, whitespace: true, message: "填上公司名称" }, { max: 120, message: "最多 120 个字" }]}>
            <Input autoFocus maxLength={120} placeholder={档案?.website ? `比如官网 ${档案.website} 那家的全称` : "公司全称"} />
          </Form.Item>
          <p className="ent-rs-note" role="note">
            {用完
              ? "今天的背调次数用完了（每人每天 10 次，客户页和首页合计），明天再来"
              : `会占今天 1 次背调额度${框?.还剩 != null ? `（今天还剩 ${框.还剩} 次）` : ""}${框?.重新 ? "，跑完替换卡上的结果，以前的背调还留着" : ""}。`}
          </p>
        </Form>
      </Modal>
      <SideDrawer
        open={抽屉 !== null}
        onClose={() => set抽屉(null)}
        rootClassName="ent-rs-drawer"
        title={(() => { const t = `客户背调 · ${(抽屉 === "报告" ? 上次?.公司 : 本次公司) || 客户公司 || customerName}`; return <span className="ent-rs-dtitle" title={t}>{t}</span>; })()}
        宽={560} 模块
        destroyOnHidden
      >
        {抽屉 === "报告" && 上次 ? (
          <>
            {另按 && (() => { const t = `按「${另按}」背调（${b.customer}资料上是「${客户公司 || "空"}」）`; return <p className="ent-rs-as" title={t}>{t}</p>; })()}
            <ResearchCard
              s={上次.状态}
              running={false}
              actions={
                <div className="rs-actions">
                  <button type="button" className="rs-btn" onClick={() => void 拷(报告文本(上次.状态), "报告已复制")}>复制报告</button>
                </div>
              }
            />
          </>
        ) : 抽屉 === "过程" && job ? (
          <ResearchRun
            jobKey={键}
            company={本次公司 || 客户公司 || customerName}
            customer={{ id: customerId, name: customerName }}
            任务去={`/customers/${customerId}`}
            onCancel={() => set抽屉(null)}
            on重新背调={能发起 ? () => void 开框(true, 本次公司 || 客户公司, document.activeElement as HTMLElement | null) : undefined}
          />
        ) : null}
      </SideDrawer>
    </Card>
  );
}
