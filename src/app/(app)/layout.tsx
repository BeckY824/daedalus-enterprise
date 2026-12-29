// 客户三态的小标（列表状态列、看板色点、公海号码不全、交接看板超期行）：放在应用壳上引，组件里引会让 *.ui.test 的 esbuild 打包失败
import "./tri-state-ui.css";
import { redirect, unstable_rethrow } from "next/navigation";
import { 读项目收藏 } from "@/lib/favorites";
import { 客户总数 } from "@/lib/pool-db";
import { headers } from "next/headers";
import { getCurrentUser, 岗位登录人 } from "@/lib/auth";
import { 能看发货待办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import PostShell from "./shipping/PostShell";
import { 能用开票列表 } from "@/lib/project/invoice-list";
import { 教练台入口of } from "@/lib/enterprise/coach-desk-config";
import { 能力矩阵入口of } from "@/lib/enterprise/skill-score-db";
import AppShell from "@/components/AppShell";
import { 数角标 } from "@/lib/reminders-db";
import { getBusiness } from "@/lib/business";
import { BusinessProvider } from "@/lib/business-client";
import { 开票叫财务Provider } from "@/components/BackToList";
import { businessTimeZone } from "@/lib/business-clock";
import { 本地模式, 归属对不上, 读 as 读云端凭据 } from "@/lib/desktop/cloud";
import { multiTenant } from "@/lib/tenant/context";
import { 企业版 } from "@/lib/enterprise/switch";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 手机底栏开关 } from "@/lib/enterprise/mobile-tabs";
import ProfileSuggestLazy from "@/components/ProfileSuggestLazy";
import { 标题产品名 } from "@/lib/enterprise/brand";
import { 读演示名单 } from "@/lib/enterprise/demo-switch";
import { 页面停用清理 } from "@/lib/enterprise/recording/rec-keep-old";
import { 演示登录 } from "@/app/login/demo-actions";
import { 全局搜索, 最近客户 } from "./global-search";
import { 读视图名单, 有切换视图, 视图身份说明 } from "@/lib/enterprise/view-as-menu";
import { 当前视图 } from "@/lib/enterprise/view-as";
import { 开始视图, 退出视图 } from "./view-as-actions";
import { accessibleWorkspacesFor } from "@/lib/tenant/workspace-access";
import { llmEnabled, listModelOptions } from "@/lib/llm";
import { 读AI计次, 不计次 } from "@/lib/ai-meter";
import { AiMeterProvider } from "@/components/AiCost";
import { ReceiveOffProvider } from "@/components/ReceiveOffNotice";
import { 原因手写Provider } from "@/components/ReasonWriteGate";
import { 原因填写开着, 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 自建会被拦, 自建提前话 } from "@/lib/enterprise/receive-create-ui";
import { 记下分机留存起 } from "@/lib/phone-dedupe";
import { ShortcutProvider } from "@/components/Shortcut";
import { 背调有入口 } from "@/lib/research/channel";
import { 能首页背调 } from "@/lib/research/ent-store";
import { 客户背调开着 } from "@/lib/research/ent-switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 条线的线 } from "@/lib/enterprise/line-viewer";
import { 条线范围Provider } from "@/lib/line-scope-client";
import { 自动分配关Provider } from "@/lib/auto-assign-client";
import { 能导入Provider } from "@/lib/can-import-client";
import { 能导入 } from "@/lib/enterprise/import-perm";
import { 自动分配能用 } from "@/lib/enterprise/auto-assign-on";
import { 列表默认列Provider } from "@/lib/list-cols-client";
import { 我的列表默认列 } from "@/lib/enterprise/list-cols";
import { UserPrefProvider } from "@/lib/user-pref-client";
import { 读账号偏好 } from "@/lib/user-pref-db";
import { 存我的偏好, 改我的常用筛选 } from "./pref-actions";
import { 能进话术库 } from "@/lib/enterprise/script-roles";
import { 能进待确认 } from "@/lib/enterprise/recording-star";
import { 在职成员名 } from "@/lib/enterprise/member-names";
import { QuickNurtureProvider } from "@/components/QuickNurture";
import { 一键建培育项目, 能一键建培育 } from "./customers/[id]/project-actions";
import { ResearchEntryProvider } from "@/components/research/ResearchEntry";
import TruncTip from "@/components/TruncTip";
import { 槽位 } from "@/components/SlotSkeleton";
import { 读预热设置 } from "@/lib/nav-prewarm";
import UpdateBanner from "@/components/UpdateBanner";
import PageFreshness from "@/components/PageFreshness";
import NoticeSeenListener from "@/components/NoticeSeenListener";
import { RecPanelHost } from "@/components/CoachRecorder/panel-host";
import ErrorReporter from "@/components/ErrorReporter";
import GuideCard from "@/components/guide/GuideCard";
import ReceiveNotice from "@/components/guide/ReceiveNotice";
import { 要弹接收提示 } from "@/lib/enterprise/receive-notice";
import { 读引导事实, 读引导状态 } from "@/lib/enterprise/guide";
import { 引导身份of } from "@/lib/enterprise/guide-who";
import { 遥测开着 } from "@/lib/telemetry/store";
import { 本次构建号 } from "@/lib/build-id";
import { PageOpenCount } from "@/components/UseCount";

export default async function AppLayout({
  children,
  pane,
  modal,
}: {
  children: React.ReactNode;
  /** 中栏。并行路由槽位 @pane/[[...slug]]，它是 page，每次导航都重算——
      别搬回这个 layout 里：layout 在客户端导航时不重新渲染，学员中栏就是这么消失的 */
  pane: React.ReactNode;
  /** 浮层。并行路由槽位 @modal，12-07 起设置不再拦截，槽位恒为 default.tsx 的 null（留着登记口） */
  modal: React.ReactNode;
}) {
  // JWT 有效但用户已被删除/停用时走这里：必须先清 Cookie 再回登录页，
  // 否则 proxy.ts 会把 /login 弹回 /dashboard 形成死循环。
  const user = await getCurrentUser();
  if (!user) {
    // 岗位账号（T-1056）：不出左栏、搜索、AI、铃铛，也不查它们的数；地址打到别的页时那一页自己跳回发货待办
    const 岗 = await 岗位登录人();
    if (岗) return <PostShell 名={岗.name}>{children}</PostShell>;
    redirect("/api/auth/logout");
  }
  /**
   * 桌面端本地模式：身份是云端账号，业务会话只是它的影子。影子还在、本体没了
   * （令牌被吊销后壳清了文件，而 cookie 还有几天寿命）就不给进——否则人会带着
   * 一个失效的账号用上半天，只有 AI 在背后 401。
   */
  if (本地模式() && !读云端凭据()) redirect("/api/auth/logout?reason=revoked");
  /**
   * 换了账号登录，但数据目录还是上一个账号那份（壳还没换完、或者压根没接到那一声）。
   * **这时进来看到的会是上一个账号的客户**——2026-09-20 报的就是这个。
   * 宁可把人挡在门口：壳换完目录、本地服务重起之后，这里自然就放行了。
   */
  if (归属对不上()) redirect("/api/auth/logout?reason=switched");
  /*
    要跟的数：我名下逾期 + 今天到期、还没做的计划和待办。左栏「跟进」上的红数字、手机顶栏的日历、
    桌面端 Dock 上的数都是这一个（lib/reminders-db.ts）。layout 在客户端导航时不重算，
    但完成、改期、新建之后各处都会 router.refresh()——那时它跟着变。中栏要的数据在 @pane 槽位里各自查。

    **壳不等这几个数**（11-26 客户页提速第三段）：原来整页打开（硬刷新、飞书里直开）要等 layout 把它们数完才吐壳和骨架。
    现在只起查询、把 Promise 传给壳，壳和骨架先出，数到了在流里填进那一小块（components/LateCount.tsx）。
    只要几个数：在库里数（数角标，口径同 算提醒），企业版铃铛上的未读通知数一起数（以别人视图看时不摆），一句 SQL。
    数不出来（库锁着之类）只少一个角标，不把整页拖成错误页：记一笔，按 0 摆
  */
  const 带通知 = 企业版() && !user.视图由;
  /* Next 自己的控制流（动态渲染退出、重定向等）先原样抛回去，不当成「数不出来」吞掉（next/navigation unstable_rethrow） */
  const 角标 = 数角标(user.id, 带通知).catch((e: unknown) => {
    unstable_rethrow(e);
    console.error("[layout] 数角标没成，这一页角标按 0：", e instanceof Error ? e.message : e);
    return { 逾期: 0, 今天: 0, 通知未读: 带通知 ? 0 : undefined };
  });
  const 要跟 = 角标.then((r) => ({ 逾期: r.逾期, 今天: r.今天 }));
  /*
    左栏「客户」右边的灰数（lib/pool-db.ts 客户总数）。企业版左栏不摆这个数（AppShell 10-30），也就不数：
    客户页要的页签数在客户页自己数（同一次渲染 cache() 只数一遍，谁先叫谁数）。别的版本照旧数、同样不等
  */
  const 是企业版 = 企业版();
  const 客户数 = 是企业版
    ? undefined
    : 客户总数().catch((e: unknown) => {
        unstable_rethrow(e);
        console.error("[layout] 客户总数没数成，左栏灰数按 0：", e instanceof Error ? e.message : e);
        return 0;
      });

  // 财务和系统管理员左栏多一项「开票」（E-593）；别人没有这一项，地址直开也回首页
  const 有开票入口 = 是企业版 && !user.视图由 && (await 能用开票列表(user)) && (财务板块开着() ? ("财务" as const) : true);
  const 有发货待办 = 是企业版 && 财务板块开着() && 能看发货待办(user, await 权限组织());
  const 留旧录音 = 是企业版 && (await 页面停用清理());
  const 有教练台入口 = await 教练台入口of(user);
  const 有能力矩阵入口 = await 能力矩阵入口of(user);
  // 话术库（6.3）：功能开关开着才有左栏入口；关着时页面本身也是 404
  // 能进话术库的人，或只因勾了录音确认角色而要去「待确认」的人（左栏入口直达待确认，页面只给待确认）
  const 有话术库入口 = 是企业版 && 新功能开着(能力表.话术库) && ((await 能进话术库(user, await 权限组织())) || (await 能进待确认(user, await 权限组织())));
  const 业务 = getBusiness();
  const 有AIP = llmEnabled();
  /*
    剩下这些决定壳长什么样（菜单、账号菜单里的名单、项目收藏），照旧等，但一起起、不再一样等完再起下一样：
    记下分机留存起、业务术语、UA、AI 面板要的模型清单和计次、项目收藏、切换视图、演示名单、工作区
  */
  const [, business, ua, 有AI, models, 项目收藏, 视图, AI计次, 演示名单, workspaces, 成员名, 偏好] = await Promise.all([
    // 升级后第一次进来：记下「号码从这一刻起留着分机」，查重据此只拿主号认这之前的老记录（lib/phone-dedupe）。只写一次
    记下分机留存起(),
    // 业务术语（学员/客户、院校/年级/专业…）：全站客户端组件从这里拿
    业务,
    headers().then((h) => h.get("user-agent") ?? ""),
    /*
      全局 AI 面板（AiDock）要的两样。放在 layout 里取：它哪一页都在，
      而 layout 在客户端导航时不重新渲染——模型清单和额度都不需要每次换页重取，
      额度变了下次整页加载会对上。真正每次导航要重算的东西在 @pane 槽位里，别搬进来。
    */
    有AIP,
    listModelOptions(),
    // 左栏下半截：收藏的项目（11-02）：只有项目模式才有项目可收
    业务.then((b) => (b.projectMode === true ? 读项目收藏(user) : [])),
    /*
      切换视图（M-权限-08）：总管理员账号菜单里的名单；正在看别人时顶上一条「正在以 X 的视图查看 · 退出」。
      票还在、但 getCurrentUser 不认了（真身不再是总管理员、被看的人停用了）：这时服务端照样只读，条上写「已失效」让他退出
    */
    有切换视图()
      ? Promise.all([读视图名单(user), user.视图由 ? Promise.resolve(null) : 当前视图(), user.视图由 ? 视图身份说明(user.id) : Promise.resolve(null)])
      : Promise.resolve([null, null, null] as const),
    /*
      这个人点 AI 按钮花不花次数、还剩几次（lib/ai-meter.ts）：全站的「1 次」角标和输入框下那行字都认它。
      这里**不去云端问余额**（桌面端要联网，断网时会把整页拖住），数由浏览器随后问 /api/ai/meter。
    */
    有AIP.then((有) => (有 ? 读AI计次({ 问余额: false }) : 不计次)),
    读演示名单(),
    user.accountId ? accessibleWorkspacesFor(user.accountId) : Promise.resolve([]),
    // AI 面板把地址栏的负责人 id 说成人名用；只企业版查
    有AIP.then((有) => (有 ? 在职成员名() : {})),
    // 列显示、哪些筛选摆外面跟账号走（T-0289）：一条查询，随页面带下去首屏不闪；切换视图时 user 就是被看的人。读不出来按 null = 照旧用本机那份
    是企业版
      ? 读账号偏好(user.id).catch((e: unknown) => {
          unstable_rethrow(e);
          console.error("[layout] 界面偏好没读成，这一页用本机那份：", e instanceof Error ? e.message : e);
          return null;
        })
      : null,
  ]);
  const [视图名单, 视图票在, 视图身份] = 视图;
  const 正在视图 = user.视图由 ? { 名: user.name, 身份: 视图身份 ?? (await 视图身份说明(user.id)) } : 视图票在 ? { 名: null } : null;
  /**
   * 跑在桌面端里：Electron 的 UA 带 "Electron/"。本地模式和连服务器两种都识别得到，
   * 壳据此把红黄绿钮的位置留出来。只影响布局，不影响任何权限。
   */
  const desktop = /Electron\//.test(ua);
  const workspace = workspaces.find(w => w.id === user.workspaceId);
  // 场景引导（7.1）：开关开着 && 这个账号没有「已看过」标记才查；会话里已带 guideSeen，老账号 / 已看过 / 开关关 = 一次查询都不加
  const 引导 = 带通知 && !user.视图由 ? await 读引导状态(user.id, user.guideSeen) : null;
  const 引导props = 引导?.弹
    ? await (async () => {
        const 身份 = await 引导身份of(user.id).catch((e: unknown) => {
          unstable_rethrow(e);
          return null;
        });
        // 读不出身份就不弹引导（不拖垮整页）
        if (!身份) return null;
        return { 身份, 已跳过: [...引导.已跳过], 事实: await 读引导事实(user, 身份, 有AI) };
      })()
    : null;
  // 新成员首次登录提示「周末、节假日也接收」已打开（E-1240）：只给记过「待提示」且能接收线索的人；先查待提示格（读设置缓存），没格就不再查别的
  const 弹接收提示 = 带通知 && !user.视图由 && (await 要弹接收提示(user.id).catch(() => false));
  // 网页版不再有试用期：只有一个长期运行的共享工作区，横条整条去掉了（2026-09-16）。
  // 到期只读那套机制还在 computeWritable 里，共享工作区靠 paidUntil 设在很远来绕过它——
  // 机制留着是因为运营台还要用它停用工作区，不是因为网页版还在计时。

  const 企项目 = 是企业版 && business.projectMode === true;
  // 页头只读徽章「当前范围：某业务线」（T-0275）：业务角色是条线总管理、又挂了业务线的人才有；用上面本来就读的组织，不加查询
  const 条线名 = await 权限组织().then((org) => (org ? 条线的线(org, user.id) : null));
  // 管理员设的列表默认显示列（1214A）：走设置缓存，没人设过 = {}（不读组织、不加查询）；读不出来按没设（列表照旧）
  const 列表默认列 = await 我的列表默认列(user.id).catch((e: unknown) => {
    unstable_rethrow(e);
    return {} as Record<string, string[]>;
  });
  return (
    <ShortcutProvider mac={/Macintosh|Mac OS|iPhone|iPad/.test(ua)}>
    <BusinessProvider value={business} timeZone={businessTimeZone()}>
      {/* 反馈：托管版和桌面端有我们这个云可发，自部署的开源版没有，按钮改去 GitHub issues；企业版不放反馈键 */}
      <AiMeterProvider 初值={AI计次}>
      <原因手写Provider 门槛={是企业版 && 原因填写开着() ? await 读原因门槛() : null}>
      <ReceiveOffProvider 关着={await 自建会被拦(user.id)} 我={user.id} 话={await 自建提前话(user.id)}>
      <ResearchEntryProvider value={背调有入口(process.env, 有AI) && (!企业版() || (await 客户背调开着() && 能首页背调(user, await 权限组织())))}>
      {/* 记沟通时客户没有在推项目：「建一个培育项目」的两个动作（T-0763） */}
      <QuickNurtureProvider value={企项目 ? { 能建: 能一键建培育, 建: 一键建培育项目 } : null}>
      <条线范围Provider value={条线名}>
      <能导入Provider value={await 能导入(user)}>
      <自动分配关Provider value={企业版() && !自动分配能用()}>
      <列表默认列Provider value={列表默认列}>
      <UserPrefProvider value={偏好 && { 人: user.id, 视图中: !!正在视图, 值: 偏好, 存: 存我的偏好, 改常用: 改我的常用筛选 }}>
      <AppShell
        user={user}
        workspace={workspace ? { name: workspace.name } : undefined}
        要跟={要跟}
        desktop={desktop}
        反馈去向={是企业版 ? "none" : multiTenant() ? "cloud" : "github"}
        // 企业版只用项目一条线：左栏和 ⌘K 没有商机，线索叫「新线索」（lib/enterprise/project-only.ts）
        企业版项目={是企业版 && business.projectMode === true}
        企业版={是企业版}
        留旧录音={留旧录音}
        有开票入口={有开票入口}
        有发货待办={有发货待办}
        有教练台入口={有教练台入口}
        有能力矩阵入口={有能力矩阵入口}
        有话术库入口={有话术库入口}
        手机底栏={新功能开着(手机底栏开关)}
        // 企业版站内通知（11-01）：铃铛上的未读数，之后铃铛自己每分钟问一次（lib/enterprise/notify.ts）；以别人视图看时不摆（undefined）。和要跟的数同一句 SQL、同样不等
        通知未读={带通知 ? 角标.then((r) => r.通知未读 ?? 0) : undefined}
        产品名={标题产品名() ?? undefined}
        pane={pane}
        ai={有AI ? { models } : null}
        成员名={成员名}
        项目收藏={项目收藏}
        演示名单={演示名单}
        演示换人={演示登录}
        // ⌘K 顺带搜客户、项目、联系人（U-项目-04）：只在企业版项目模式给，范围按角色走（global-search.ts）
        全局搜索={企项目 ? 全局搜索 : undefined}
        最近客户={企项目 ? 最近客户 : undefined}
        视图名单={视图名单}
        视图换人={开始视图}
        视图退出={退出视图}
        正在视图={正在视图}
        计数={客户数 === undefined ? undefined : { "/customers": 客户数 }}
        // 左栏空闲预热哪几页：部署时 CRM_NAV_PREWARM 定，运行时读，改了重启即生效（lib/nav-prewarm.ts）
        预热={读预热设置()}
      >
        <开票叫财务Provider value={有开票入口 === "财务"}>{children}</开票叫财务Provider>
      </AppShell>
      </UserPrefProvider>
      </列表默认列Provider>
      </自动分配关Provider>
      </能导入Provider>
      </条线范围Provider>
      {/* 浮层槽位：首屏骨架在这里什么都不画（components/SlotSkeleton.tsx） */}
      <槽位 名="modal">{modal}</槽位>
      <TruncTip />
      {引导props && <GuideCard {...引导props} />}
      {弹接收提示 && <ReceiveNotice />}
      {/* 沟通保存后的「补画像」建议卡（D2）：项目详情、客户页记沟通都发信号，这里接、浮在右下；只企业版只用项目时挂 */}
      {企业版() && business.projectMode === true && <ProfileSuggestLazy />}
      {/* 发过版了、这一页还是老的：顶上提示刷新（lib/stale-deploy.ts）。编号是这一次渲染时的，客户端只认第一次拿到的 */}
      <UpdateBanner 载入时={本次构建号()} />
      {/* 先出缓存、后台更新（PR-D）：切到客户 / 项目详情时问「变了没」，变了才后台刷新；客户列表走 60 秒兜底 */}
      <PageFreshness />
      {带通知 && <NoticeSeenListener />}
      {/* 录音面板挂在壳上（T-0905）：项目进公海、换项目，页面上那颗钮没了，没另存的录音还在 */}
      {企业版() && <RecPanelHost 人={user.id} />}
      {/* 整页「打开」功能计数（15b-2）：企业版、非切换视图才记 */}
      {企业版() && !user.视图由 && <PageOpenCount 人={user.id} />}
      {/* 企业版运行记录（28-⑤）：浏览器里没人接住的错报给服务器，每天出摘要（lib/telemetry/、scripts/telemetry-daily.mjs） */}
      {遥测开着() && <ErrorReporter />}
      </QuickNurtureProvider>
      </ResearchEntryProvider>
      </ReceiveOffProvider>
      </原因手写Provider>
      </AiMeterProvider>
    </BusinessProvider>
    </ShortcutProvider>
  );
}
