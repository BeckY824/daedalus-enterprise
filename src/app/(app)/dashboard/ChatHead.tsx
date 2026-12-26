"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Dropdown, Tooltip } from "antd";
import { ArrowLeftOutlined, CloseOutlined, EllipsisOutlined, FormOutlined } from "@/components/icons";
import PaneToggle from "@/components/PaneToggle";
import { useMiddlePane } from "@/lib/middle-pane";
import { 新起一屏, 首页屏 } from "@/lib/home-thread";
import { 聚焦问话框 } from "./home-look";
import { 重命名对话 } from "./threads";
import { useDeleteChat } from "./use-delete-chat";
import InlineConfirm from "@/components/InlineConfirm";
import TodoChip from "./TodoChip";
import { 真回车 } from "@/lib/enter-key";

/**
 * 首页对话框的头（设计语言 HC-1，用户 11-22 选 C1-A / C3-A / C13-A；只首页驾驶舱问过之后）。
 *
 *   左：对话列表收起（或窗口太窄、手机）时一颗「显示对话列表」——和中栏页头那颗同一个（PaneToggle），手机上开左抽屉
 *   标题：这段对话叫什么，点了就地改名（回车存、Esc 不改、点外面存，走现有 重命名对话）；还没落库（没 id）时不能改
 *   右：「待办 N」（顶部待办提示行问过之后收到这里，点开右侧抽屉，TodoChip）· 列表不在时的「新建对话」· ⋯（重命名 / 删除这段对话）· 关闭 ×（回到首页初始态，F-074）
 *   手机：最左多一颗「返回」（同关闭）；键盘 Esc 同关闭——输入框有字、正在回答（Esc 是打断）、有浮层 / 菜单开着时不触发
 *
 * 切换视图（P-全局-01）时不给改名、删除：屏上这段是自己的，但列表那边是空的，改了删了人找不到对应。
 */
export default function ChatHead({ 标题, 对话id, 能改, 待办, 待办数, 待办到期, 相关客户 }: {
  标题: string;
  /** 落库后的对话 id；还没落库 = null */
  对话id: string | null;
  /** false = 切换视图中：不出改名、删除 */
  能改: boolean;
  /** 顶部待办那几行（AwaitAssignTodo 等），原样递进来；它们各自没数据时画空，这里数真画出来几行 */
  待办?: ReactNode;
  /** 本人没做完的待办 + 计划几条（首页数好的） */
  待办数?: number;
  待办到期?: { 逾期: number; 今天: number };
  /** 本会话提到过的客户 id，抽屉点开时现认 */
  相关客户?: () => string[];
}) {
  const router = useRouter();
  const 中栏 = useMiddlePane("chat");
  const 删 = useDeleteChat();
  /** 问着「删掉这条对话？」的那段对话 id：占标题的位置，手机上其余的键先让开（20-home-final.css） */
  const [待删, set待删] = useState<string | null>(null);
  const [删错, set删错] = useState<string | null>(null);
  const 问删 = !!对话id && 待删 === 对话id;
  const 更多键 = useRef<HTMLButtonElement>(null);
  /** 收起删除问句；焦点在问句里（点取消、按 Esc）就还给「⋯」，自己到点收的不抢焦点 */
  const 不删了 = (还焦点 = !!document.activeElement?.closest(".inlc-ask")) => {
    set待删(null);
    set删错(null);
    if (还焦点) requestAnimationFrame(() => 更多键.current?.focus());
  };
  const [, startTransition] = useTransition();
  /** 改过的名字先在这儿记着：router.refresh 回来之前（或这段对话地址上还没 ?c=）标题不跳回去 */
  const [改后, set改后] = useState<{ id: string; 名: string } | null>(null);
  const [改着, set改着] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const 名 = 改后 && 改后.id === 对话id ? 改后.名 : 标题;
  const 可改 = 能改 && !!对话id;

  async function 存(v: string) {
    set改着(false);
    const t = v.trim();
    if (!对话id || !t || t === 名) return;
    set改后({ id: 对话id, 名: t });
    // 断网 / 服务端抛错（不是回 ok:false）：和没改成一样回退名字、出提示（3703 补点：原来没接住，框头一直挂着没存上的新名）
    const r = await 重命名对话(对话id, t).catch(() => ({ ok: false as const }));
    if (!r.ok) {
      set改后(null);
      set错("改不了这条对话");
      return;
    }
    set错(null);
    startTransition(() => router.refresh());
  }

  // 「改不了这条对话」不一直挂着：3 秒后自己收，鼠标移开也收（3704 实操 #410）
  useEffect(() => {
    if (!错) return;
    const t = setTimeout(() => set错(null), 3000);
    return () => clearTimeout(t);
  }, [错]);

  function 新建() {
    新起一屏(首页屏);
    router.push("/dashboard");
  }

  /** 「新建对话」键（返回、Esc 只是回首页，不占列表那一行） */
  function 开新的() {
    新起一屏(首页屏, true);
    router.push("/dashboard");
    聚焦问话框();
  }

  // Esc 关闭（F-074）：只在没人用它做别的事时才算
  useEffect(() => {
    const 键 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable='true']") && ((t as HTMLInputElement).value ?? t.textContent ?? "") !== "") return;
      if (t?.closest(".cli-head-in")) return;
      // 删除问句开着：Esc 只取消删除，不关对话（焦点在问句外时也一样）
      if (问删) {
        e.preventDefault();
        不删了(true);
        return;
      }
      // 输入框里有字（哪怕焦点不在它上面）、正在回答（Esc 是打断）、改名框 / 待办抽屉 / 弹窗 / 下拉菜单开着：都不关
      if ([...document.querySelectorAll<HTMLTextAreaElement>(".cli-composer textarea")].some((x) => x.value !== "")) return;
      if (document.querySelector(".cli-stop, .cli-head-in, .inlc-ask, .ant-modal-wrap:not([style*='display: none']), .ant-drawer-open, .ant-dropdown:not(.ant-dropdown-hidden), .ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-popover:not(.ant-popover-hidden)")) return;
      e.preventDefault();
      新建();
    };
    document.addEventListener("keydown", 键);
    return () => document.removeEventListener("keydown", 键);
  });

  return (
    <div className="cli-head">
      <button type="button" className="cli-head-ib cli-head-back" aria-label="返回首页" onClick={新建}>
        <ArrowLeftOutlined />
      </button>
      <PaneToggle 栏="chat" 位置="主区" className="cli-head-ib" />
      {问删 ? (
        <span className="cli-head-del">
          <InlineConfirm
            问="连同问答一起删，找不回"
            是="删掉"
            接焦点
            开
            set开={(开) => { if (!开) 不删了(); }}
            做={async () => {
              const r = await 删(对话id);
              set删错(r.ok ? null : r.error!);
              return r;
            }}
          >
            {null}
          </InlineConfirm>
          {删错 && <span className="home-rename-err" role="alert">{删错}</span>}
        </span>
      ) : 改着 ? (
        <RenameBox 初={名} on存={存} on不改={() => set改着(false)} />
      ) : (
        <Tooltip title={错 ?? (可改 ? "点一下改名" : undefined)} open={错 ? true : undefined} onOpenChange={(开) => { if (!开 && 错) set错(null); }} placement="bottomLeft" mouseEnterDelay={0.6}>
          <button
            type="button"
            className={`cli-head-t${可改 ? "" : " is-static"}`}
            onClick={() => 可改 && set改着(true)}
            aria-label={可改 ? `对话「${名}」，点一下改名` : undefined}
            aria-disabled={可改 ? undefined : true}
          >
            {名}
          </button>
        </Tooltip>
      )}
      <span className="cli-head-sp" />
      <TodoChip 待办数={待办数} 到期={待办到期} 相关客户={相关客户}>{待办}</TodoChip>
      {!中栏.露着 && (
        <Tooltip title="新建对话" placement="bottom">
          <button type="button" className="cli-head-ib" aria-label="新建对话" onClick={开新的}>
            <FormOutlined />
          </button>
        </Tooltip>
      )}
      {可改 && (
        <Dropdown
          trigger={["click"]}
          placement="bottomRight"
          classNames={{ root: "chat-row-menu" }}
          menu={{
            items: [
              { key: "rename", label: "重命名" },
              { type: "divider" },
              { key: "delete", label: "删除这段对话", danger: true },
            ],
            onClick: ({ key }) => {
              if (key === "rename") set改着(true);
              else { set删错(null); set待删(对话id); }
            },
          }}
        >
          <button ref={更多键} type="button" className="cli-head-ib" aria-label="这段对话的操作">
            <EllipsisOutlined />
          </button>
        </Dropdown>
      )}
      <Tooltip title="关闭对话（Esc）" placement="bottom">
        <button type="button" className="cli-head-ib cli-head-close" aria-label="关闭对话" onClick={新建}>
          <CloseOutlined />
        </button>
      </Tooltip>
    </div>
  );
}

function RenameBox({ 初, on存, on不改 }: { 初: string; on存: (v: string) => void; on不改: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  /** 回车存了以后输入框卸掉还会再触发一次 blur：只认第一次 */
  const 完 = useRef(false);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const 收 = (存: boolean) => {
    if (完.current) return;
    完.current = true;
    if (存) on存(ref.current?.value ?? "");
    else on不改();
  };
  return (
    <input
      ref={ref}
      className="cli-head-in"
      defaultValue={初}
      maxLength={60}
      aria-label="对话名字"
      placeholder="给这段对话起个名字"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (真回车(e)) {
          e.preventDefault();
          收(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          收(false);
        }
      }}
      onBlur={() => 收(true)}
    />
  );
}
