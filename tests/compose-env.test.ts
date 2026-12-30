/**
 * 代码读的每个环境变量，要么映射进了容器（docker-compose.yml / docker-compose.hosted.yml 的 environment:，
 * 或 Dockerfile 的 ENV），要么在下面「不用进容器」里写清为什么。2026-10-04 上线前测试第 0 期补的。
 *
 * 为什么要这一道：docker compose 读 .env 只做变量替换，**不写进 environment: 就进不了容器**，
 * 而且不报错——功能只是静悄悄地没了。踩过两次（umami 统计少字段、GATEWAY_* 没映射网关一直 404），
 * 排查时还点出两个更糟的可能：漏了 SHARED_WORKSPACE 共享区的手机号不打码、漏了 GATEWAY_* 所有桌面端的 AI 一起不能用
 * （回归核对 L-091 / H-079 / H-080）。e2e 起的是 dev server、直接读本机环境，测不出这一类。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

/** 不用进容器的，各写一句为什么。新加一个变量想放这儿，先想清楚托管版上它不配会怎样 */
const 不用进容器: Record<string, string> = {
  // 企业版授权文件位置（lib/license.ts）：企业版是独立 node + systemd 部署不走 compose；不配就读 CRM_DATA_DIR/license.json
  // 组织内教练预览开关（6.3，packs/coach/lib/coach-preview.ts）：企业版 systemd 部署用，只在 3704 预览实例的环境里设；不配 = 关
  CRM_COACH_PREVIEW: "企业版 systemd 部署用，预览实例才设；不配 = 关",
  ENT_LICENSE_PATH: "企业版 systemd 部署用，不走 compose；不配走默认位置",
  // 导入每趟写多久（2026-10-21 上万条导入）：只给测试调短用，不配就是 2 秒
  IMPORT_SEGMENT_MS: "测试调短每趟时长用，不配走默认 2 秒",
  // 发票 PDF 解析线程的路径（lib/file-ocr/pdf.ts）：只给用例 / 排查指到别处
  INVOICE_PDF_WORKER: "用例 / 排查用，不配走默认 ocr-server/pdf-worker.mjs",
  // 桌面端壳（desktop/main.js）起本地服务时传的，托管版没有这回事
  DESKTOP_LOCAL: "桌面端壳传",
  CRM_DATA_DIR: "桌面端壳传",
  CRM_CLOUD_URL: "桌面端壳传（本机联调指到别处）",
  CRM_SERVER_FILE: "桌面端壳传（数据根里专属服务器的设置文件）",
  CRM_APP_VERSION: "桌面端壳传",
  CRM_MACHINE_HASH: "桌面端壳传",
  // 背调走模拟数据（e2e、演示）。托管版不配 = 托管版本来就背调不了（lib/research/channel.ts 只认桌面端）
  CRM_RESEARCH_CHANNEL: "e2e / 演示用，托管版不配",
  RESEARCH_CACHE_DIR: "制裁名单缓存目录，默认 /data/research-cache（跟着数据卷走）；只给本机实验脚本换地方",
  CLOUD_ACCOUNT: "桌面端壳传",
  // 开关 / 调试：不配就是默认行为
  AGENT_INTENTS: "调试开关，默认开",
  AGENT_TOOLCALLS: "调试开关，默认走原生工具调用",
  // 有默认值，托管版就用默认
  CRM_ENTERPRISE: "企业版开关，默认关：企业版私有部署（systemd）在服务器的 .env 里开，根目录各 compose 不准写（tests/enterprise-switch.test.ts 盯着）",
  ENT_IMPORT_SEGMENT_MS: "企业版导入每段写多久，只给测试调短用，不配走默认 20 秒",
  ENT_IMPORT_AI: "企业版导入问 AI 的开关：mock 给测试 / 演示走模拟、off 关；不配 = 有 Key 就问。要关由企业版部署包显式写",
  ENT_FEISHU_APP_ID: "企业版通讯录凭据的本机兜底：上线时由对方管理员在后台「飞书连接 / 钉钉连接」页填，加密存库；部署包故意不映射，凭据不进 .env",
  ENT_FEISHU_APP_SECRET: "企业版通讯录凭据的本机兜底：上线时由对方管理员在后台「飞书连接 / 钉钉连接」页填，加密存库；部署包故意不映射，凭据不进 .env",
  ENT_DINGTALK_APP_KEY: "企业版通讯录凭据的本机兜底：上线时由对方管理员在后台「飞书连接 / 钉钉连接」页填，加密存库；部署包故意不映射，凭据不进 .env",
  ENT_DINGTALK_APP_SECRET: "企业版通讯录凭据的本机兜底：上线时由对方管理员在后台「飞书连接 / 钉钉连接」页填，加密存库；部署包故意不映射，凭据不进 .env",
  ENT_DINGTALK_OPERATOR: "企业版通讯录凭据的本机兜底：上线时由对方管理员在后台「飞书连接 / 钉钉连接」页填，加密存库；部署包故意不映射，凭据不进 .env",
  ENT_PUBLIC_URL: "企业版用飞书登录拼回调地址用，只在企业版自部署生效：不配就看 nginx 转过来的 X-Forwarded-*；多套一层代理时由企业版部署按需写在服务器的 .env 里；录音实测页的飞书 JSAPI 签名只认它（没配就不签，不看 Host）",
  CRM_DEMO_SWITCH: "演示服务器免密选人 / 换人的开关，只在企业版自部署生效：正式部署永远不设，企业版部署包故意不映射（lib/enterprise/demo-switch.ts）",
  CRM_READ_POOL_SIZE: "只读连接池的条数，调优用：不设就按代码里的默认值，企业版走独立 node + systemd、要调时写进服务的环境文件，不经 compose（lib/read-pool.ts）",
  CRM_REQ_LOG: "慢请求日志的开关：默认关，排查性能时在私有部署的服务环境里设成 1；不走容器（lib/request-log.ts）",
  CRM_REQ_LOG_MS: "慢请求日志的阈值，默认 200 毫秒；同上，只在排查时配（lib/request-log.ts）",
  NEXT_DIST_DIR: "构建产物目录名，只有本机测试换目录时才设；慢请求日志靠它找路由清单，部署一律用默认的 .next（lib/request-log.ts）",
  CRM_NAV_PREWARM: "左栏空闲预热的范围：不设就是全部预热（现状），单核服务器上才需要收窄；不走容器（lib/nav-prewarm.ts）",
  NEXT_PHASE: "Next 构建时自己设的阶段标记，只用来认出构建期预渲染（那时 antd 样式照旧内联），不是部署要配的变量（components/AntdRegistry.tsx）",
  CRM_ANTD_CSS_DIR: "antd 样式外链的落盘目录，不设就用系统临时目录；私有部署的服务用了私有临时目录（重启即清）时才需要另指一个留得住的位置（lib/antd-css-disk.ts）",
  ENT_FEISHU_BOT_APP_ID: "企业版收微信聊天的飞书机器人（乙应用）的App ID：企业版 c2 用 run.sh 起进程、不走 compose，由部署手册写在服务器的环境文件里（feishu-bot.ts）；部署包不映射，凭据不进 compose",
  ENT_FEISHU_BOT_APP_SECRET: "企业版收微信聊天的飞书机器人（乙应用）的App Secret：企业版 c2 用 run.sh 起进程、不走 compose，由部署手册写在服务器的环境文件里（feishu-bot.ts）；部署包不映射，凭据不进 compose",
  ENT_FEISHU_BOT_ENCRYPT_KEY: "企业版收微信聊天的飞书机器人（乙应用）的Encrypt Key：企业版 c2 用 run.sh 起进程、不走 compose，由部署手册写在服务器的环境文件里（feishu-bot.ts）；部署包不映射，凭据不进 compose",
  ENT_FEISHU_BOT_VERIFICATION_TOKEN: "企业版收微信聊天的飞书机器人（乙应用）的Verification Token：企业版 c2 用 run.sh 起进程、不走 compose，由部署手册写在服务器的环境文件里（feishu-bot.ts）；部署包不映射，凭据不进 compose",
  ENT_FEISHU_APP_ENCRYPT_KEY: "企业版通知应用（甲）提醒卡按钮回调的Encrypt Key（T-0468，feishu-notice-card.ts）：企业版 c2 用 run.sh 起进程、不走 compose，写在服务器的环境文件里；不配 = 照旧发文字提醒、回调 503",
  ENT_FEISHU_APP_VERIFICATION_TOKEN: "企业版通知应用（甲）提醒卡按钮回调的Verification Token（T-0468，feishu-notice-card.ts）：企业版 c2 用 run.sh 起进程、不走 compose，写在服务器的环境文件里；不配 = 照旧发文字提醒、回调 503",
  ENT_FEISHU_RATE: "飞书推送每个进程每秒上限，默认 4（packs/feishu/lib/feishu-queue.ts）；企业版 c2 用 run.sh 起进程、不走 compose，平时不用设，只在要临时调限速时手动 export",
  CRM_ENT_VIEW_AS: "切换视图（以某人的视角查看）的关闭开关：企业版默认有这个功能，只有设成 0 才关；平时不用设，企业版部署包故意不映射（lib/enterprise/view-as.ts）",
  NEXT_RUNTIME: "Next 自己设的（nodejs / edge），不是我们配的",
  CRM_JOBS: "多进程部署时哪个进程跑后台任务（1 跑 / 0 不跑，不设 = 跑）：企业版多进程由部署脚本的 run.sh 按进程号设，不经 compose；单容器不设就是原来的单进程行为（lib/jobs.ts）",
  CRM_INSTANCE: "多进程部署时的进程号，只用来在日志和锁里认是哪个进程；企业版 run.sh 设，不经 compose，不设 = 1（lib/proc-lock.ts）",
  CRM_LOCK_DIR: "跨进程锁文件目录的覆盖，测试用；不设就放在库文件旁边的 .crm-locks/，容器里库目录本来可写（lib/proc-lock.ts）",
  CRM_READ_POOL: "企业版只读通道的关闭开关，只在企业版生效：企业版私有部署按需写在服务器的 .env 里，根目录各 compose 不开企业版、读了也不起作用",
  CRM_PRODUCT_NAME: "企业版界面上的产品名，只在企业版生效：企业版私有部署按需写在服务器的 .env 里，根目录各 compose 不开企业版、读了也不起作用",
  CRM_POOL_CACHE_STATS: "企业版公海分组缓存的统计日志开关，默认关：设成 1 时每 30 秒打一行命中 / 未命中 / 作废次数、每打开一次公海页打一行分段毫秒，只数不改行为；不经 compose（lib/enterprise/pool-count-cache.ts、pool-timing.ts）",
  // 录音点评转写（11-22 PR4，lib/enterprise/asr/*）：只在企业版生效，企业版 c2 用 run.sh 起进程、读 .secret-env，不走 compose
  ENT_ASR_FAKE: "录音点评转写的假通道（3703 实操、测试用，=1 / down / fail）；正式服务器不设；不经 compose（lib/enterprise/asr/channel.ts）",
  FFMPEG_PATH: "录音点评规整录音用的 ffmpeg 路径覆盖，不设用 PATH 里的；企业版 run.sh 起进程，不经 compose（lib/enterprise/asr/ffmpeg.ts）",
  FFPROBE_PATH: "录音点评读时长用的 ffprobe 路径覆盖，不设用 PATH 里的；企业版 run.sh 起进程，不经 compose（lib/enterprise/asr/ffmpeg.ts）",
  ENT_TENCENT_ASR_ENDPOINT: "腾讯云语音识别接口地址覆盖，只给测试换假 HTTP 用，不设 = asr.tencentcloudapi.com（lib/enterprise/asr/tencent.ts）",
  ENT_TENCENT_ASR_REGION: "腾讯云语音识别的地域头，可选；企业版写在服务器的 .secret-env 里，不经 compose（lib/enterprise/asr/tencent.ts）",
  ENT_TENCENT_ASR_ENGINE_8K: "8k 录音用的腾讯云引擎名覆盖，不设 = 8k_zh_large；企业版按需写在服务器的 .secret-env 里，不经 compose（lib/enterprise/asr/tencent.ts）",
  ENT_TENCENT_ASR_ENGINE_16K: "16k 录音用的腾讯云引擎名覆盖，不设 = 16k_zh_en_2.0；企业版按需写在服务器的 .secret-env 里，不经 compose（lib/enterprise/asr/tencent.ts）",
  CRM_PACKS_OFF: "装机清单：写哪几个功能包没装，不设 = 全装（lib/packs-off.ts）；只在企业版生效，按家写在私有部署服务器的 .env 里，不经 compose",
  CRM_TELEMETRY: "企业版运行记录（页面报错、慢请求落盘）的关闭开关：企业版默认开，设成 0 才关；根目录各 compose 不开企业版、读了也不起作用（lib/telemetry/store.ts）",
  CRM_TELEMETRY_DIR: "企业版运行记录的落盘目录，不设就放库文件旁边的 telemetry/（跟着数据卷走）；只在要另指位置时配（lib/telemetry/store.ts）",
  CRM_TELEMETRY_SLOW_MS: "企业版运行记录里「慢请求」的门槛，默认 500 毫秒；只在排查时调（lib/telemetry/server.ts）",
  CRM_CROSS_REQ_CACHE: "组织 / 市场成员跨请求缓存的关闭开关（=0 关）：私有部署出怪事时按需写在服务器的 .env 里；根目录各 compose 不开企业版、读了也不起作用",
  CRM_HOME_CACHE: "企业版首页缓存的关闭开关，只在企业版生效：企业版私有部署按需写在服务器的 .env 里，根目录各 compose 不开企业版、读了也不起作用",
  CRM_SCOPED_SYNC: "范围同步灰度开关，默认关；须老板迁移流程验收、服务器备份及回退方案就绪后由运维显式加入 compose",
  CRM_SCOPED_SYNC_LEGACY_TEAMS: "范围同步开着时仍走旧协议的团队（回滚逃生口），默认空；需要时由运维和 CRM_SCOPED_SYNC 一起加入 compose",
  SYNC_DIR: "默认在 WORKSPACE_DIR 下的 sync/，跟着数据卷走",
  ATTACH_DIR: "团队版图片密文默认在 WORKSPACE_DIR 旁边的 attach/（线上 /data/attach），跟着数据卷走",
  WORKSPACE_TEMPLATE: "默认 WORKSPACE_DIR/_template.db，entrypoint 每次启动重建",
  SMTP_PRODUCT_NAME: "邮件里的产品名，默认 Daedalus CRM",
  LLM_PRICE_IN: "运营台估成本用的单价，有默认",
  LLM_PRICE_OUT: "运营台估成本用的单价，有默认",
  LEAD_TO: "预约表单收件箱，缺了退到 LEGAL_CONTACT（已映射）",
  OCR_WORKERS: "服务器认名片同时认几张，默认 1（docker --cpus=2 实测定的，同机还有别的服务）；要调由运维加进 compose",
  OCR_QUEUE_MAX: "服务器认名片最多排几张，默认 30，超了手机改本机认",
  OCR_QUEUE_WAIT_MS: "服务器认名片排多久算太久，默认 20 秒，超了手机改本机认",
  // Node / Next 自己的
  NODE_ENV: "Dockerfile 设 production",
  PORT: "Dockerfile 设 3000",
};

function* 源文件(d: string): Generator<string> {
  for (const f of readdirSync(d)) {
    if (f === "generated" || f === "node_modules") continue;
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) yield* 源文件(p);
    else if (/\.(ts|tsx|mjs|js)$/.test(f)) yield p;
  }
}

/** process.env.X、process.env["X"]、以及把 process.env 传进来后的 env.X / env["X"] */
const 读法 = /(?:process\.env\.|process\.env\[["']|(?<![\w.])env\.|(?<![\w.])env\[["'])([A-Z][A-Z0-9_]+)/g;

function 代码读的(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of 源文件(path.join(ROOT, "src"))) {
    for (const x of readFileSync(f, "utf8").matchAll(读法)) if (!m.has(x[1])) m.set(x[1], path.relative(ROOT, f));
  }
  return m;
}

function compose里的(文件: string): Set<string> {
  const s = new Set<string>();
  let 在里面 = false;
  for (const 行 of readFileSync(path.join(ROOT, 文件), "utf8").split("\n")) {
    if (/^\s+environment:\s*$/.test(行)) {
      在里面 = true;
      continue;
    }
    if (在里面) {
      const k = 行.match(/^\s{6,}([A-Z][A-Z0-9_]+):/);
      if (k) s.add(k[1]);
      else if (/^\s{0,4}\S/.test(行)) 在里面 = false;
    }
  }
  return s;
}

const Dockerfile里的 = new Set(
  [...readFileSync(path.join(ROOT, "Dockerfile"), "utf8").matchAll(/^ENV\s+(.+)$/gm)].flatMap((m) => [...m[1].matchAll(/([A-Z][A-Z0-9_]+)=/g)].map((x) => x[1])),
);

describe("环境变量进得了容器", () => {
  const 读的 = 代码读的();
  const 有的 = new Set([...compose里的("docker-compose.yml"), ...compose里的("docker-compose.hosted.yml"), ...Dockerfile里的]);

  it("扫得到东西（防止正则或目录改了以后整条测试变空）", () => {
    expect(读的.size).toBeGreaterThan(30);
    expect(有的.has("GATEWAY_API_KEY") && 有的.has("SHARED_WORKSPACE") && 有的.has("MULTI_TENANT")).toBe(true);
  });

  it("代码读的每一个都映射进了容器，或者写清了为什么不用", () => {
    const 漏的 = [...读的].filter(([k]) => !有的.has(k) && !(k in 不用进容器)).map(([k, f]) => `${k}（${f}）`);
    expect(漏的, "这些变量代码在读，但 compose 的 environment: 和 Dockerfile 里都没有——在 .env 里配了也进不了容器").toEqual([]);
  });

  it("「不用进容器」里没有过期的条目", () => {
    expect(Object.keys(不用进容器).filter((k) => !读的.has(k))).toEqual([]);
  });
});
