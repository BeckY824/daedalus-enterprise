/**
 * instrumentation.ts 启动时做的事，只给 Node 运行时（T-1723）：这里引的模块用到 node:fs 等，写在 instrumentation.ts 里会被按 Edge
 * 再打一遍包、警告反复印。只由 instrumentation.ts 在 NEXT_RUNTIME === "nodejs" 时动态引入。
 *
 * Next.js 服务启动时调一次。企业版开着时起两个钟：飞书 / 钉钉增量同步（见 enterprise-import/sync.ts）、
 * 每天 00:05 的超时回收（见 lib/flows/nightly.ts；起钟时等下面的老数据活做完马上跑一遍，补服务停着时漏的提醒和回收）；再排着做四件只做一次的老数据活：清掉企业版用不到的商机 / 合同老数据（enterprise/legacy-cleanup.ts）、
 * 老线索转线索阶段的项目（enterprise/lead-to-project.ts）、预计成交日期回填（project/expected-deal.ts）、客户级别 D 改 C（enterprise/customer-v2-db.ts）、卡点 11-01 改版的老数据（project/blocker-migrate.ts）；
 * 最后补联系人主客户的挂靠行（同一文件，每次启动都跑、只补没有的）。录音点评的转写钟（lib/enterprise/recording/rec-jobs.ts，每 5 秒）也在这里起。
 * 桌面端、团队版服务器不设 CRM_ENTERPRISE，这里什么都不做，也不加载这些代码。
 * 另：CRM_REQ_LOG=1 时先开慢请求日志（lib/request-log.ts）；企业版常开运行记录（慢请求、服务端出错落盘，lib/telemetry/）。
 * 多进程部署（11-16）：上面的钟和老数据活只在 CRM_JOBS 开着、并且占到「jobs」跨进程锁的那个进程跑（lib/jobs.ts）；样式落盘和慢请求日志每个进程都开。
 */
export async function register() {
  // 登录认人要问的两个判断「加载即登记」给 lib/auth-hooks（T-1921）：放最前、不接错——没接上谁都登录不了，启动就该报出来
  await import("./flows-boot/auth-hooks");
  // antd 样式外链落盘（11-15，lib/antd-css-disk.ts）：哪个版本都装，重启 / 部署后旧页面引用的样式照样取得到
  (await import("./lib/antd-css-disk")).装样式落盘();
  // X³ 写库用的页面动作「加载即登记」给 lib/agent/page-acts（T-1798）：不看企业版开关；本身不加载页面代码，用到时才引
  try {
    await import("@/actions/page-acts-enroll");
  } catch (e) {
    console.error("[X³ 页面动作] 启动时没接上", e);
  }
  // 调模型底层的切换视图拦截、余额提醒「加载即登记」给 lib/ai-call-hooks（T-1798）：不看企业版开关；没接上时对话请求一律不发
  try {
    await import("./flows-boot/ai-call-hooks");
  } catch (e) {
    console.error("[AI 调用口] 启动时没接上", e);
  }
  // 慢请求日志（CRM_REQ_LOG=1 才开，见 lib/request-log.ts）：不看企业版开关，开着就记
  if (process.env.CRM_REQ_LOG === "1") await (await import("./lib/request-log")).开请求日志();
  // 事件循环堵塞记录（T-0747，lib/loop-delay.ts）：每个进程都开；慢查询、慢事务那两种行在 lib/prisma 建客户端时挂（lib/slow-log.ts）
  (await import("./lib/loop-delay")).起堵塞监视();
  // 企业版运行记录（28-⑤，lib/telemetry/server.ts）：超过 500 ms 的请求按路由落盘，每个进程都开；不是企业版、CRM_TELEMETRY=0 不开
  const 企业部署 = (await import("./lib/house-rules")).有规矩("部署");
  if (企业部署 && process.env.CRM_TELEMETRY !== "0") await (await import("./lib/telemetry/server")).开慢请求记录();
  if (!企业部署) return;
  // 装机清单里写错的名字当没写，这里说一句，不拦启动
  const { 读没装 } = await import("./lib/packs-off");
  const { 不认得 } = 读没装(process.env.CRM_PACKS_OFF);
  if (不认得.length) console.error(`装机清单里有不认得的包：${不认得.join("、")}`);
  const { 不认得: 停里不认得 } = 读没装(process.env.CRM_PACKS_PAUSED);
  if (停里不认得.length) console.error(`停用清单里有不认得的包：${停里不认得.join("、")}`);
  // 能力注册表的授权读取（P2）：读授权文件 + 验签，按 mtime 缓存；没有授权文件（c2 现状）= 缺失 = 新增 key 仍关。同步注入，失败不挡启动
  try {
    await (await import("./lib/capability-license")).接上能力授权();
  } catch (e) {
    console.error("[能力] 启动时接授权读取失败，新增能力保持关闭", e);
  }
  // 能力开关（Setting enterprise.cap.*）每个进程启动先载一遍进缓存；失败不挡启动（读不到 = 不干预，3 秒后再试）
  try {
    await import("./lib/capability"); // 加载即把「新功能开着」注册给 new-feature-gate（permissions.ts 经它读开关）；没加载 = 全关
    await (await import("./lib/capability-store")).载入能力开关();
  } catch {
    // import 或载入失败都不挡启动
  }
  // 手填原因的归类器：加载即注册给 biz-core/reason-enroll.ts 的 请归原因。失败不挡启动（没登记上的由每分钟那一遍补）
  try {
    await import("./lib/enterprise/reason-class-run");
  } catch (e) {
    console.error("[原因归类] 启动时没登记上归类器，先靠每分钟那一遍补", e);
  }
  // 通知链接「加载即登记」（T-1798）：项目模块经 biz-core 的登记口调它；失败不挡启动，用到时打日志
  try {
    await import("./lib/enterprise/notice-open");
  } catch (e) {
    console.error("[通知链接] 启动时没接上", e);
  }
  // 重复沟通「加载即登记」（T-1798）：项目模块经 biz-core 的登记口调它；失败不挡启动，用到时打日志
  try {
    await import("./lib/enterprise/meaningless-dup");
  } catch (e) {
    console.error("[重复沟通] 启动时没接上", e);
  }
  // 沟通附件读法「加载即登记」（T-1909）：历史待补、放回小标经 biz-core 的登记口读附件；失败不挡启动，用到时打日志、按没附件判
  try {
    await import("./lib/enterprise/tri-state-attach");
  } catch (e) {
    console.error("[沟通附件] 启动时没接上", e);
  }
  // 渠道筛选选项「加载即登记」（T-1798）：项目列表经 biz-core 的登记口调它；失败不挡启动，下拉先空着
  try {
    await import("./lib/enterprise/channel-options");
  } catch (e) {
    console.error("[渠道筛选] 启动时没接上", e);
  }
  // 认附件父记录「加载即登记」（T-1798）：lib 和功能包经 biz-core 的登记口调它；失败不挡启动，没接上时一律不给看
  try {
    await import("./app/api/attachments/access");
  } catch (e) {
    console.error("[附件权限] 启动时没接上", e);
  }
  // 超时回收「加载即登记」给 timeout-sweep-port（统一公海页和 X³ 经它先收再列，T-1798）；失败不挡启动，用到时打日志
  try {
    await import("./lib/flows/timeout-reclaim");
  } catch (e) {
    console.error("[超时回收] 启动时没接上", e);
  }
  // 系统分配动作「加载即登记」（T-1798）：夜扫和每分钟那一遍经 biz-core/assign-enroll.ts 调，要在起钟之前；失败不挡启动，用到时抛错
  try {
    await import("@/actions/lead-assign-actions");
    await import("./app/(app)/customers/pool-actions");
  } catch (e) {
    console.error("[分配动作] 启动时没接上", e);
  }
  // 待认领两个沟通起点 + 导入回填两个起点（共四个键）存在 Setting（12-05 起不写死在代码里）：待认领条件 是同步取用的 where，每个进程启动先把设置读进来（读设置时会顺手换上，见 lib/settings.ts）
  // 读失败再重试一次（只一次、不循环），仍失败才记日志：读不到期间待认领项目不算待认领、计入持有 / 在跟，可能有人超持有上限、卡着项目计入回复超时起算
  const 预读起点 = async () => {
    const { 待认领起点们key } = await import("@/lib/pending-claim-start");
    await (await import("./lib/settings")).设置原值们(待认领起点们key);
  };
  try {
    await 预读起点();
  } catch {
    try {
      await 预读起点();
    } catch (e) {
      console.error("[待认领] 启动时读起点设置失败（已重试一次），之后第一次读设置时再换上；期间待认领项目不算待认领、计入持有 / 在跟", e);
    }
  }
  // 多进程（11-16）：钟和老数据活只许一个进程跑。CRM_JOBS=0 的不跑；开着的先占「jobs」跨进程锁，占不到也不跑（lib/jobs.ts）
  const { 起后台任务 } = await import("./lib/jobs");
  await 起后台任务(跑后台任务);
}

async function 跑后台任务() {
  const { 启动定时 } = await import("./lib/enterprise-import/sync");
  启动定时();
  const { 启动夜扫 } = await import("@/lib/flows/nightly");
  // 几件只做一次的老数据活排着跑、不同时开事务：SQLite 只有一个写锁，3000 条老商机的清理会占住它，
  // 同时开的转项目等不到锁就失败、要等下次重启（10-29 3 倍数据压测里撞上：清理期间别的写也全超时）
  const { 清理一次 } = await import("./lib/enterprise/legacy-cleanup");
  const { 转项目一次 } = await import("@/lib/flows/lead-to-project");
  const { 回填一次 } = await import("./lib/project/expected-deal");
  const { 级别D改C一次, 联系人挂靠回填一次 } = await import("./lib/enterprise/customer-v2-db");
  const { 卡点改版一次 } = await import("./lib/project/blocker-migrate");
  const { 导入标记回填一次, 导入标记回填二一次 } = await import("./lib/project/import-history-db");
  // 一件做完再开下一件；每件自己接住错误（下次启动再试），前一件失败不挡后一件
  const 老数据活 = (async () => {
    for (const 做 of [清理一次, 转项目一次, 回填一次, 级别D改C一次, 卡点改版一次, 联系人挂靠回填一次, 导入标记回填一次, 导入标记回填二一次]) await 做().catch(() => null);
  })();
  // 钟照常每分钟一遍；起钟那遍补跑等老数据活做完（最多等一分钟），不和它们抢写锁
  启动夜扫(60_000, 老数据活);
  // 录音点评的转写钟（11-22 PR4，lib/enterprise/recording/rec-jobs.ts）：每 5 秒看一眼转写中的录音，开关关着什么都不做；
  // 重启后接着轮询已经交上的、接着交排队的
  const { 启动转写钟 } = await import("./lib/enterprise/recording/rec-jobs");
  启动转写钟();
  // AI 点数计量的超时退回（P2-L1g）：只在放了计量授权的进程里挂，没有授权文件（c2 现状）这里什么都不做
  const { 启动超时退回钟 } = await import("@/lib/biz-core/credit-meter");
  启动超时退回钟();
}
