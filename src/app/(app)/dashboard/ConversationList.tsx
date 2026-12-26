"use client";

import { dayjs, fmtMonthDay } from "@/lib/utils";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Drawer, Dropdown } from "antd";
import { PlusOutlined, MoreOutlined, RightOutlined, DownOutlined } from "@/components/icons";
import { 新起一屏, 收起新对话, useNewChat, 当前对话, 首页屏, useThread, useConversationId, useJustClaimed, 清刚认领 } from "@/lib/home-thread";
import { 占位标题, 聚焦问话框 } from "./home-look";
import { 对话分组 } from "./chat-groups";
import { 重命名对话, type 对话概要 } from "./threads";
import { useDeleteChat } from "./use-delete-chat";
import InlineConfirm from "@/components/InlineConfirm";
import WidthHandle, { 对话列表把手 } from "@/components/WidthHandle";
import PaneToggle from "@/components/PaneToggle";
import { useMiddlePane, usePaneShortcut } from "@/lib/middle-pane";
import { 设抽屉, useNarrow } from "@/lib/roster";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图AI对话话 } from "@/lib/enterprise/view-as-words";
import { 真回车 } from "@/lib/enter-key";

/**
 * 首页中栏：问过的对话。
 *
 * 在这之前首页那串问答只活在内存里，刷新即清，也开不出第二个——
 * 想把「这个月的回款」和「张三这条线怎么接」分开谈，只能两件事串在同一屏里。
 *
 * **只有自己看得见**（列表由服务端按 ownerId 查，见 threads.ts）。
 * 按最后一次提问倒序，分成今天 / 本周 / 更早三组（北京日历日，「更早」默认收起，选中的在里面就自动展开）：找一条老对话时，
 * 人记得的是「前几天问过」，不是它叫什么名字。
 *
 * 不做的：搜索、置顶的界面、拖进项目。列表短的时候它们都是噪音，
 * 等一屏装不下再说（表结构里 pinnedAt / projectId 已经留好了）。
 */
export default function ConversationList({ rows }: { rows: 对话概要[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const 删 = useDeleteChat();
  /** 正在问「删掉这条对话？」的那一行；没删掉时原因写在行下面 */
  const [待删, set待删] = useState<string | null>(null);
  const [删错, set删错] = useState<string | null>(null);
  /** 改名没改成：原因写在改名框里，框不关（g.save，不弹顶部提示） */
  const [改名错, set改名错] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  /** 正在改名的那条。null = 没有 */
  const [改名, set改名] = useState<{ id: string; title: string } | null>(null);

  /* 点了「新建对话」（这里或框头那颗）：地址还没换过来，老对话也先不算选中 */
  const 新建中 = useNewChat(首页屏);
  const 选中 = 新建中 ? "" : (sp.get("c") ?? 当前对话(首页屏) ?? "");
  /*
    home.threads：点了「新建对话」或这一屏问了第一句、还没落库，列表顶上先占一行（标题 = 第一句截断，和落库同一截法）；
    答完落库、router.refresh 带回真行、对话 id 认领上，占位自己让位
  */
  const 屏 = useThread(首页屏);
  const 屏对话 = useConversationId(首页屏);
  const 刚认领 = useJustClaimed(首页屏);
  /*
    答完落库、认领上 id、地址 replace 成 ?c= 到 router.refresh 带回真行之间有 1–3 秒：这段列表里还没有它的真行，
    占位不能先让位（旧内容留到新内容就绪）；真行一到（rows 里有这个 id）占位自己消失
  */
  const 等真行 = !!刚认领 && 刚认领 === 屏对话 && !rows.some((r) => r.id === 刚认领);
  // 真行到了就把「刚认领」清掉，一次性：之后 rows 里再没有这条（别的标签删了）也不让占位重新冒出
  useEffect(() => {
    if (刚认领 && rows.some((r) => r.id === 刚认领)) 清刚认领(首页屏);
  }, [刚认领, rows]);
  // 兜底：认领上 id 后 10 秒 rows 里仍没有它（refresh 失败等），自动清掉「刚认领」，占位别一直占着
  useEffect(() => {
    if (!等真行) return;
    const t = setTimeout(() => 清刚认领(首页屏), 10_000);
    return () => clearTimeout(t);
  }, [等真行, 刚认领]);
  const 占位 = 等真行
    ? 占位标题({ 第一句: 屏[0]?.question, 对话id: null, 刚新建: 新建中, 看着老对话: false })
    : 占位标题({ 第一句: 屏[0]?.question, 对话id: 屏对话, 刚新建: 新建中, 看着老对话: !新建中 && !!sp.get("c") });
  // 收起 / 太窄时成抽屉（lib/middle-pane.ts）。抽屉里点了一条就关上：打开它就是为了换一条
  const 中栏 = useMiddlePane("chat");
  usePaneShortcut(中栏.切换);
  const 关抽屉 = () => 设抽屉("chat", false);
  /** 抽屉里点的新建：关完抽屉再聚一次焦 */
  const 待聚焦 = useRef(false);

  function 新建() {
    待聚焦.current = !中栏.露着;
    关抽屉();
    新起一屏(首页屏, true);
    router.push("/dashboard");
    聚焦问话框();
  }

  function 打开(id: string) {
    关抽屉();
    收起新对话(首页屏);
    if (id === 选中) return;
    router.push(`/dashboard?c=${id}`);
  }

  async function 存名字() {
    if (!改名) return;
    const r = await 重命名对话(改名.id, 改名.title);
    if (!r.ok) return void set改名错("改不了这条对话");
    set改名错(null);
    set改名(null);
    startTransition(() => router.refresh());
  }

  const 组 = 对话分组(rows, new Date());
  /* 「更早」默认收起；选中的那条在里面就自动展开。手动点开 / 收起只对当前选中的那条有效，换了选中又回到自动 */
  const [手动, set手动] = useState<{ 于: string; 开: boolean } | null>(null);
  const 更早含选中 = 组.some(([名, 条目]) => 名 === "更早" && 条目.some((c) => c.id === 选中));
  const 更早开 = 手动 && 手动.于 === 选中 ? 手动.开 : 更早含选中;
  /* 设计语言 HC-1（用户 11-22 选 C1）起同名的行尾带上次问的时间；12-07 首页定稿：每一行都带，悬停 / 选中让位给「⋯」 */
  /*
    设计语言 HC-4（C13-A）：手机首页对话栏左边那颗开的是这只左抽屉——82% 宽、行 44 高、⋯ 常显（触屏没有悬停）。
    电脑上中栏收起 / 太窄时那只抽屉照旧 280
  */
  const 手机抽屉 = useNarrow("(max-width: 767px)");
  /** 切换视图：服务端已回空（threads.ts），这里说一句为什么是空的 */
  const 视图中 = useViewAs();

  const 内容 = (
    <>
      <div className="pane-h">
        <span className="pane-t">
          对话
          {rows.length > 0 && <span className="pane-n">{rows.length}</span>}
        </span>
        <PaneToggle 栏="chat" 位置="中栏" />
      </div>

      <div className="pane-rows">
        {/* 一整行，图标带着字。页头上一颗光秃秃的加号没人认得出它是「新建对话」 */}
        <button type="button" className="chat-new" onClick={新建}>
          <PlusOutlined />
          新建对话
        </button>
        {视图中 ? (
          <div className="pane-empty">{视图AI对话话}</div>
        ) : rows.length === 0 && !占位 ? (
          <div className="pane-empty">还没有问过什么。在右边问一句，这里就会留下一条。</div>
        ) : (
          <>
          {占位 && (
            <div className="chat-row on chat-row-new" aria-current="true">
              <span className="chat-row-b">{占位}</span>
            </div>
          )}
          {组.map(([名, 条目]) =>
            条目.length === 0 ? null : (
              <section key={名} className="chat-g">
                {名 === "更早" ? (
                  <button type="button" className="chat-g-h chat-g-h-b" aria-expanded={更早开} onClick={() => set手动({ 于: 选中, 开: !更早开 })}>
                    {名} {条目.length}
                    {更早开 ? <DownOutlined /> : <RightOutlined />}
                  </button>
                ) : (
                  <div className="chat-g-h">{名} {条目.length}</div>
                )}
                {(名 !== "更早" || 更早开) && 条目.map((c) => (
                  <div key={c.id} className={`chat-row${c.id === 选中 ? " on" : ""}`}>
                    {待删 === c.id ? (
                      <InlineConfirm
                        问="连同问答一起删，找不回"
                        是="删掉"
                        接焦点
                        开
                        set开={(开) => {
                          if (开) return;
                          // 焦点在问句里（点取消、按 Esc）：收起后还给这一行的「⋯」
                          const 行 = document.activeElement?.closest(".inlc-ask") ? document.activeElement.closest(".chat-row") : null;
                          set待删(null);
                          set删错(null);
                          if (行) requestAnimationFrame(() => 行.querySelector<HTMLElement>(".chat-row-m")?.focus());
                        }}
                        做={async () => {
                          const r = await 删(c.id);
                          set删错(r.ok ? null : r.error!);
                          return r;
                        }}
                      >
                        {null}
                      </InlineConfirm>
                    ) : 改名?.id === c.id ? (
                      <input
                        className="chat-row-edit"
                        autoFocus
                        maxLength={60}
                        aria-label="重命名对话"
                        value={改名.title}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => set改名((v) => (v ? { ...v, title: e.target.value } : v))}
                        onKeyDown={(e) => {
                          if (真回车(e)) void 存名字();
                          // preventDefault：框头的 Esc 监听认它。名字删空了再按，不能把右边对话一起关掉
                          else if (e.key === "Escape") { e.preventDefault(); set改名(null); set改名错(null); }
                        }}
                        onBlur={() => { set改名(null); set改名错(null); }}
                      />
                    ) : (
                      <>
                        <button type="button" className="chat-row-b" data-tip-side="right" onClick={() => 打开(c.id)}>
                          {/* 每行：标题 + 右侧极淡日期；悬停 / 选中 / 菜单开着时日期淡出、让位给「⋯」（12-07 首页定稿） */}
                          <span className="chat-row-n">{c.title}</span>
                          <span className="chat-row-tm">{短时间(c.lastAskedAt)}</span>
                        </button>
                        <Dropdown
                          trigger={["click"]}
                          classNames={{ root: "chat-row-menu" }}
                          menu={{
                            items: [
                              { key: "rename", label: "重命名" },
                              { type: "divider" },
                              { key: "delete", label: "删掉", danger: true },
                            ],
                            onClick: ({ key }) => {
                              if (key === "rename") set改名({ id: c.id, title: c.title });
                              else { set删错(null); set待删(c.id); }
                            },
                          }}
                        >
                          <button type="button" className="chat-row-m" aria-label={`${c.title} 的操作`}>
                            <MoreOutlined />
                          </button>
                        </Dropdown>
                      </>
                    )}
                    {改名?.id === c.id && 改名错 && <span className="home-rename-err" role="alert">{改名错}</span>}
                    {待删 === c.id && 删错 && <span className="home-rename-err" role="alert">{删错}</span>}
                  </div>
                ))}
              </section>
            ),
          )}
          </>
        )}
      </div>

    </>
  );

  if (!中栏.露着) {
    return (
      <Drawer
        placement="left"
        open={中栏.抽屉开着}
        onClose={关抽屉}
        afterOpenChange={(开) => {
          if (开 || !待聚焦.current) return;
          待聚焦.current = false;
          聚焦问话框();
        }}
        closable={false}
        styles={{ wrapper: { width: 手机抽屉 ? "82%" : 280 }, body: { padding: 0, display: "flex", flexDirection: "column" } }}
        rootClassName={`pane-drawer pane-drawer-chat${手机抽屉 ? " pane-drawer-phone" : ""}`}
      >
        {内容}
      </Drawer>
    );
  }

  return (
    <aside className="pane pane-chat">
      {/* 和左栏同一条能拖的缝：这一列装的是一句句问过的话，多长不是我们定的。往窄拖过头就顺势收起（像访达 / Notion） */}
      <WidthHandle 规格={对话列表把手} on拖过头={中栏.收起} />
      {内容}
    </aside>
  );
}

/** 列表里出现不止一次的标题 */
export function 重名(rows: { title: string }[]): Set<string> {
  const 数 = new Map<string, number>();
  for (const r of rows) 数.set(r.title, (数.get(r.title) ?? 0) + 1);
  return new Set([...数].filter(([, n]) => n > 1).map(([t]) => t));
}

/** 同名对话行尾那个时间：今天、昨天写钟点（组名已经说了哪天），更早写月-日 */
export function 短时间(at: string): string {
  const d = dayjs(at);
  return d.isAfter(dayjs().subtract(1, "day").startOf("day")) ? d.format("HH:mm") : fmtMonthDay(at);
}
