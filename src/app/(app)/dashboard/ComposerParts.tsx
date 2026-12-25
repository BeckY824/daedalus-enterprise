"use client";
/**
 * 输入框四周那几样：框里左下角的工具键、框上方那一条、发送 / 打断键、框底下的提示和建议问题。
 * 只管画，状态全在 Composer。
 */
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dropdown, Tooltip } from "antd";
import { ArrowUpOutlined, LoadingOutlined, SnippetsOutlined, GlobalOutlined, MailOutlined, TeamOutlined, EditOutlined, ClockCircleOutlined, MessageOutlined } from "@ant-design/icons";
import Shortcut from "@/components/Shortcut";
import AskFiles, { type 附件 } from "@/components/AskFiles";
import { AiRemaining } from "@/components/AiCost";
import { WhyOff } from "@/components/SchemeC";
import ResearchModeLine from "@/components/research/ResearchModeLine";
import { 邮件摘要 } from "@/components/research/MailPaste";
import type { 背调价目 } from "@/lib/research/actions";
import type { 邮件信号 } from "@/lib/research/verify/mail";
import type { Suggestion } from "./HomeChat";
import type { Turn } from "@/lib/home-thread";
/** Composer.tsx 顶着行数上限，这两样从这里转一手 */
export { useViewAs } from "@/components/ViewAsContext";
export { 视图外部话 } from "@/lib/enterprise/view-as-words";

export function ComposerTools({ 宽, 摆背调键, 背调模式, on切背调, files, setFiles, 在跑, 邮件, on开邮件, 摆粘贴键, on粘贴, on预载, 附件字, 摆附件键 = true }: {
  宽: boolean;
  /** 附件键上带的字（企业版项目模式叫「附件」，宽屏也带字，和背调、查重并排）；不给 = 只有图标 */
  附件字?: string;
  /** 摆不摆选文本附件的键（企业版项目模式手机上换成拍照的「附件」，这颗就不摆） */
  摆附件键?: boolean;
  /** 这台机器摆不摆背调（自部署 / 企业版网页不摆） */
  摆背调键: boolean;
  背调模式: boolean;
  on切背调: () => void;
  files: 附件[];
  setFiles: (f: 附件[]) => void;
  在跑: boolean;
  邮件: 邮件信号 | null;
  on开邮件: () => void;
  摆粘贴键: boolean;
  on粘贴: () => void;
  /** 指到「粘一段聊天」上就先把导入抽屉的代码拿过来，点下去不用等 */
  on预载: () => void;
}) {
  return (
    <>
      {/* 背调模式开关：和普通问答并列切换，选中有明显的状态（.cli-tool-on） */}
      {摆背调键 && (
        <button
          type="button"
          className={`cli-tool${宽 ? " cli-tool-t" : ""}${背调模式 ? " cli-tool-on" : ""}`}
          aria-pressed={背调模式}
          aria-label="背调"
          onClick={on切背调}
          title={背调模式 ? "退出背调，回到普通问答" : "背调模式：输入公司名或一句需求，直接上网背调"}
        >
          <GlobalOutlined />
          {宽 && <span>背调</span>}
        </button>
      )}
      {!背调模式 && 摆附件键 && <AskFiles files={files} onChange={setFiles} disabled={在跑} 字={宽 ? 附件字 : undefined} />}
      {背调模式 && (
        <button
          type="button"
          className={`cli-tool${宽 ? " cli-tool-t" : ""}${邮件 ? " cli-tool-on" : ""}`}
          onClick={on开邮件}
          title="把询盘邮件的原文（带邮件头）粘进来：查发件 IP、SPF / DKIM / DMARC、回复地址换没换。只在这台电脑上解析"
          aria-label="粘贴询盘邮件"
        >
          <MailOutlined />
          {宽 && <span>粘贴询盘邮件</span>}
        </button>
      )}
      {/*
        主线入口。和加文件并排——都是「把外面的东西弄进来」，不是「问一句」。
        **窄模式（右侧面板）只留图标**：380 宽那一条里还要塞模型选单和发送键，
        带字的话三样挤在一起，而那一屏本来就是「在别的页面上顺手问一句」，
        粘一段名单是首页的事。
      */}
      {/* 空库的欢迎态上那张「开始」卡已经有一颗「粘一段聊天」，这里不再摆第二颗（审查 D11） */}
      {摆粘贴键 && (
        <button
          type="button"
          className={`cli-tool${宽 ? " cli-tool-t" : ""}`}
          onClick={on粘贴}
          onPointerEnter={on预载}
          onFocus={on预载}
          disabled={在跑}
          title="把一段聊天记录粘进来，切成客户记录"
        >
          <SnippetsOutlined />
          {宽 && <span>粘一段聊天</span>}
        </button>
      )}
    </>
  );
}

export function ComposerTop({ 客户, 背调模式, 邮件, on去掉邮件, 提示粘贴, on切, on不切, 没这个命令, q, cmdMatches, cmdIdx, on选命令, 浮 = false, 向下 = false, on指命令 }: {
  客户: string;
  背调模式: boolean;
  邮件: 邮件信号 | null;
  on去掉邮件: () => void;
  提示粘贴: { 文本: string; 行数: number } | null;
  on切: (文本: string) => void;
  on不切: () => void;
  没这个命令: boolean;
  q: string;
  cmdMatches: { cmd: string; hint: string }[];
  cmdIdx: number;
  on选命令: (cmd: string) => void;
  /**
   * 设计语言 H-A（11-21，H-新4）：命令表做成从输入框上沿向上浮出的浮层，不占高度——首页驾驶舱是上下居中的，
   * 命令表撑高问答卡会让整块（连右边指标卡）跟着往上跳。只有首页外框里给 true；别处照旧接在框上
   */
  浮?: boolean;
  /** 欢迎态：命令表从输入框下沿往下长，不盖上面的问候语和快捷提问（K1-5） */
  向下?: boolean;
  /** 鼠标指到哪一行就把选中挪到哪一行（H-新3：键盘选中和鼠标悬停只亮一行）。不给 = 照旧悬停各亮各的 */
  on指命令?: (i: number) => void;
}) {
  if (背调模式 && 邮件)
    return (
      /* 带上了一封询盘邮件：这一轮背调会把它认出的几样一起核。点「去掉」就不带 */
      <div className="cli-paste">
        <MailOutlined />
        <span className="cli-paste-t" title={邮件摘要(邮件)}>
          带上询盘邮件：{邮件摘要(邮件)}
        </span>
        <button type="button" className="cli-paste-n" onClick={on去掉邮件}>
          去掉
        </button>
      </div>
    );
  if (提示粘贴)
    return (
      /*
        粘进来的像是一段聊天。**只提示，不自动跑**——这是 2026-09 拍板的那条
        「AI 不自动跑」：一次切分要花一次 AI 次数，得他点。
        右边那个「当成问题问」是给误判留的门，点一次就不再纠缠。
      */
      <div className="cli-paste">
        <SnippetsOutlined />
        <span className="cli-paste-t">
          粘进来 {提示粘贴.行数} 行，像是一段记录——要切成{客户}吗？
        </span>
        <button type="button" className="cli-paste-y" onClick={() => on切(提示粘贴.文本)}>
          切成{客户}
        </button>
        <button type="button" className="cli-paste-n" onClick={on不切}>
          当成问题问
        </button>
      </div>
    );
  /* 浮层：外面一层 0 高的锚贴着输入框上沿，命令表从锚往上长（globals.css .cli-cmds-float） */
  const 包 = (x: ReactNode) => (浮 ? <div className={向下 ? "cli-cmds-float cli-cmds-down" : "cli-cmds-float"}>{x}</div> : x);
  if (没这个命令)
    return 包(
      <div className="cli-cmds">
        <div className="cli-cmd">
          <span className="cli-cmd-k">{q.trim()}</span>
          <span className="cli-cmd-h">没有这个命令。删掉「/」直接问，或者 Esc 清空</span>
        </div>
      </div>
    );
  if (cmdMatches.length > 0)
    return 包(
      <div className={`cli-cmds${on指命令 ? " cli-cmds-one" : ""}`}>
        {cmdMatches.map((c, i) => (
          <div
            key={c.cmd}
            className={`cli-cmd${i === cmdIdx ? " cli-cmd-on" : ""}`}
            onMouseDown={() => on选命令(c.cmd)}
            onMouseEnter={on指命令 ? () => on指命令(i) : undefined}
          >
            <span className="cli-cmd-k">{c.cmd}</span>
            <span className="cli-cmd-h">{c.hint}</span>
          </div>
        ))}
      </div>
    );
  return null;
}

/**
 * 排队的问题（设计语言 HC-3，用户 11-22 选 C9-A）：从对话流挪到输入框上方一枚小签
 * 「排队 N 条：下一条 取消」。取消的是排在最前、下一个要发的那条（原来每条排队的下面各一个「取消」，动作不变、挪位置）；
 * 全部几条悬停看。390 一行省略，「取消」不换行。
 */
export function QueueChip({ 排队, on取消 }: { 排队: Turn[]; on取消: (id: string) => void }) {
  if (!排队.length) return null;
  const 下一条 = 排队[0];
  return (
    <div className="cli-queue" role="status">
      <div className="cli-queue-c">
        <span className="cli-queue-t" title={排队.map((t, i) => `${i + 1}. ${t.question}`).join("\n")}>
          排队 {排队.length} 条：{下一条.question}
        </span>
        <button type="button" className="cli-link cli-queue-x" onClick={() => on取消(下一条.id)} aria-label={`取消排队的「${下一条.question}」`}>
          取消
        </button>
      </div>
    </div>
  );
}

/** 等价目：背调价目还没取回来，按了先排队（钮转圈），回来再发；已排队：真按过发送、排上队了（读屏才说「取回后自动发」） */
export function SendKey({ 在跑, onStop, canSend, on发, 等价目 = false, 已排队 = false, 灰因 }: { 在跑: boolean; onStop: () => void; canSend: boolean; /** 发送键为什么灰（在跑时不看） */ 灰因?: string | null | false; on发: (排队: boolean) => void; 等价目?: boolean; 已排队?: boolean }) {
  if (在跑)
    return (
      <Tooltip title="打断（Esc）">
        <button type="button" className="cli-send cli-stop" onClick={onStop} aria-label="打断">
          <span className="cli-stop-sq" />
        </button>
      </Tooltip>
    );
  return (
    <WhyOff why={!canSend && 灰因} placement="topRight"><Dropdown
      trigger={["hover"]}
      placement="topRight"
      menu={{
        items: [
          { key: "send", label: <MenuRow label="发送" keys="↵" /> },
          { key: "queue", label: <MenuRow label="排队，等上一问答完再发" keys="⌘↵" /> },
        ],
        onClick: ({ key }) => on发(key === "queue"),
      }}
    >
      <button type="button" className={等价目 ? "cli-send cli-send-wait" : "cli-send"} onClick={() => on发(false)} disabled={!canSend} aria-label={等价目 ? (已排队 ? "发送（背调价目取回中，取回后自动发）" : "发送（背调价目取回中）") : "发送"} {...(等价目 ? { "aria-busy": true } : {})}>
        {等价目 ? <LoadingOutlined spin /> : <ArrowUpOutlined />}
      </button>
    </Dropdown></WhyOff>
  );
}

/** 快捷问前面的细线图标（方案 C）：按问法认，认不出的用对话图标 */
function 问图标(t: string) {
  if (/跟谁|联系|跟进|今天/.test(t)) return <TeamOutlined />;
  if (/记/.test(t)) return <EditOutlined />;
  if (/公海|回收|天内/.test(t)) return <ClockCircleOutlined />;
  return <MessageOutlined />;
}

export function ComposerFoot({ 摆建议, 示例槽, suggestions, suggIdx, 空, 在跑, 背调模式, 背调价, AI已用完, on问, 只留额度 = false }: {
  摆建议: boolean;
  /**
   * 设计语言 HC-3（C10-A，首页问过之后）：输入框下不放键盘提示、三条快捷问题；
   * 只留额度 / 背调价目那一句（要计次的人才有，企业版自部署一般不出）
   */
  只留额度?: boolean;
  /** 企业版驾驶舱有外框时（10-31）：示例不摆在框底下，画到欢迎语下面那一格（每条一行）；null = 那一格还没挂上。不给 = 照旧摆在框底下 */
  示例槽?: HTMLElement | null;
  suggestions: Suggestion[];
  suggIdx: number;
  空: boolean;
  在跑: boolean;
  背调模式: boolean;
  背调价: Awaited<ReturnType<typeof 背调价目>> | null;
  AI已用完: boolean;
  /** 从 = 点的那颗示例（home.hero 飞进输入框用）；底下那排建议不给 */
  on问: (x: Suggestion, 从?: HTMLElement) => void;
}) {
  /* 4–6 个能直接点的具体问题，就摆在输入框底下——人的视线落在框上。
     ↑↓ 在这里面走，回车发选中的那条。企业版驾驶舱（10-31）搬到欢迎语下面、每条一行，点了照旧只填进输入框 */
  /* 设计语言 HC-1（C5-A，原 H-新9）：「帮我记一条：…」读着像被截断——去掉末尾的「：…」，点了照旧填「帮我记一条：」 */
  const 叫 = (x: Suggestion) => x.label.replace(/[:：]\s*…$/, "");
  const 示例 = 摆建议 ? (
    <div className="cli-welcome-q">
      {suggestions.map((x, i) => (
        <button key={x.label} type="button" className={`cli-q${i === suggIdx ? " cli-q-on" : ""}`} onClick={(e) => on问(x, e.currentTarget)} disabled={AI已用完}>
          <span className="cli-q-ic" aria-hidden>{问图标(叫(x))}</span>
          {叫(x)}
        </button>
      ))}
    </div>
  ) : null;
  if (只留额度)
    return (
      <div className="cli-hints cli-hints-quota">{背调模式 ? <ResearchModeLine 价={背调价} /> : <AiRemaining />}</div>
    );
  return (
    <>
      {示例槽 === undefined ? 示例 : 示例槽 && 示例 ? createPortal(示例, 示例槽) : null}

      <div className="cli-hints">
        {/* 键盘提示：手机上不写（D38，触屏没有这几个键，globals.css .cli-hints-keys） */}
        <span className="cli-hints-keys">
          <kbd>Enter</kbd> 发送 · <kbd>Shift+Enter</kbd> 换行 · <kbd>/</kbd> 命令
          {在跑 && (
            <>
              {" · "}
              <kbd>Esc</kbd> 打断 · <kbd><Shortcut>⌘↵</Shortcut></kbd> 排队
            </>
          )}
        </span>
        {/* 免费次数常驻显示。等横条弹出来才知道，人已经在问第五句了。
            每一问、每个建议问题都花 1 次，在这儿说一次，不在每个胶囊上挂角标（components/AiCost.tsx） */}
        {背调模式 ? <ResearchModeLine 价={背调价} /> : <AiRemaining />}
        <span style={{ flex: 1 }} />
        {!空 && suggestions.slice(0, 3).map((x) => (
          <button key={x.label} type="button" className="cli-sugg" disabled={AI已用完} onClick={() => on问(x)}>
            {叫(x)}
          </button>
        ))}
      </div>
    </>
  );
}

function MenuRow({ label, keys }: { label: string; keys: string }) {
  return (
    <span className="cli-menu-row">
      <span>{label}</span>
      <kbd><Shortcut>{keys}</Shortcut></kbd>
    </span>
  );
}
