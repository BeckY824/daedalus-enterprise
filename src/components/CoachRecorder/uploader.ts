/**
 * 录音点评 · 边录边传的片队列（11-22，录音点评 PR3，方案 §4.6）：一片一片按顺序 PUT /api/coach-rec/<id>/chunk/<段>/<片>。
 *
 * - 录音编号可以晚到（按下就开录，开始接口在路上）：编号没到之前片先攒着
 * - 一片失败按 2 / 5 / 15 秒退着重试，一直重试到传上去（片攒在内存里）；服务器明说不行的（4xx，除了 408 / 429）停下、报错；暂存的片一律留着（T-0871：格式不收、超大小也不许静默丢），等录的人接着传、另存或自己点丢掉
 * - 上行速度：按最近几片算（字节 / 秒）；攒着没传的超过 慢线秒 的录音量、或者速度跟不上录音的码率 = 慢，界面提示「网络较慢」
 *   （PR4 审查：上行太慢给前端提示）
 * 只在浏览器里用；网络用 fetch（测试里换成假的）
 */
import { 登记忙 } from "@/lib/swap-guard";
import { 划掉存不下, 取记号代, 记存不下, 清存不下记号, type 片存储 } from "./chunk-store";

export type 队列状态 = {
  /** 还没传上去的字节 */
  待传字节: number;
  /** 最近的上行速度（字节 / 秒）；还没传过 = null */
  速度: number | null;
  /** 网络跟不上：攒的太多或者速度低于录音码率 */
  慢: boolean;
  /** 正在重试（上一片没传上去） */
  重试中: boolean;
  /** 服务器明说不行（没权限、开关关了……）：停了 */
  错: string | null;
  /** 上面那次「明说不行」的状态码（没有 = null）：403 / 404 / 409 时片还留在本机，草稿条那一行要留着 */
  错码?: number | null;
  /** 上面那次「明说不行」是不是本应用自己说的（JSON 带 error）；网关自己的 400 / 413 不是：本应用明说的再传也不会收，界面叫人另存；别的叫人接着传 */
  错本应用?: boolean;
  /** 调用方叫停了（取消、放弃） */
  停了: boolean;
  /** 登录过期（401）：队列暂停、片不丢，重新登录（回到前台）后接着传 */
  待登录: boolean;
  /** 已经传上服务器的片数（给「服务端已收到字节就不 drop」用） */
  已传片: number;
};

export type 片队列 = {
  /** 录音编号到了（开始 / 接着录接口回来） */
  给编号: (id: string) => void;
  /** 原：接着传时带上这片原来的项目和存入时刻，重新写进暂存时不冲掉（到期清理按原存入时刻算） */
  放: (段: number, 片: number, 数据: Blob, 原?: { 项目?: string; 存入于?: number }) => void;
  /** 等全部传上去：传完 true；超时（还在重试）false；出错 false */
  等传完: (最多毫秒: number) => Promise<boolean>;
  /** 不传了（取消、放弃）：没传的扔掉 */
  停: (保留暂存?: boolean) => void;
  /** 被拒停下后把这一段从头到尾都存进本机（含已经传上去、本机删掉的开头几片：缺了开头单独放不了），标成待另存；都存下了 = true */
  留整段: (段: number, 片们: readonly Blob[]) => Promise<boolean>;
  /** 清掉这条录音在本机的暂存（录的人自己不要了才用） */
  清暂存: () => void;
  状态: () => 队列状态;
};

const 退避 = [2_000, 5_000, 15_000];
/** 登录过期（401）暂停后隔多久自己再试一次 */
const 待登录重试毫秒 = 30_000;
const 等 = (毫秒: number) => new Promise((r) => setTimeout(r, 毫秒));

/**
 * 每秒字节：录音大约的码率（网页录 24kbps ≈ 3KB/秒；飞书安卓 wav 约 32KB/秒），用来判慢。
 * 慢线秒：攒着没传的超过这么多秒的录音 = 慢
 */
export function 建片队列(opt: { 每秒字节: number; 变了?: (s: 队列状态) => void; 慢线秒?: number; 取?: typeof fetch;
  /** 本机暂存（IndexedDB）：每片先存、传成功再删；不给 / 用不了 = 只在内存里攒（老样子） */
  存储?: 片存储 | null;
  /** 暂存的键里带账号；没有账号就不暂存（不能让换账号的人看到别人的片） */
  账号?: string;
  /** 这条录音挂在哪个项目、现在几点（毫秒，可注入）：每片暂存时一起记，草稿条按项目清、按时刻判过期 */
  项目?: string; 钟?: () => number;
  /** 暂存写不进去（配额满、隐私模式）时叫一次：面板提示「这台设备存不下暂存」 */
  存不下?: () => void;
  /** 这次录音的幂等号（1213A 第六轮）：每片 PUT 带 x-rec-token，服务端对不上就 409（别的入口 / 别的标签页 / 旧请求写不进来） */
  令牌?: string;
  /** 这批片以前被拒过（草稿条接着传）：重新写进暂存时标记不冲掉 */
  待另存?: boolean }): 片队列 {
  const 取 = opt.取 ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const 存储 = opt.账号 ? (opt.存储 ?? null) : null;
  const 钟 = opt.钟 ?? (() => Date.now());
  let 待另存 = !!opt.待另存;
  let 留了整段 = false;
  const 暂存 = (x: { 段: number; 片: number; 数据: Blob; 原?: { 项目?: string; 存入于?: number }; 已传?: boolean }) => {
    if (!存储 || !id) return;
    const 录音 = id;
    const 代 = 取记号代(opt.账号!, 录音); // 这次写入发起时的记号代：写失败回来时中间被清过就不再记
    void 存储.存({ 账号: opt.账号!, 录音, 段: x.段, 片: x.片, 项目: x.原?.项目 ?? opt.项目, 存入于: x.原?.存入于 ?? 钟(), ...(待另存 ? { 待另存 } : {}) }, x.数据).then(() => {
      // 写入比上传慢：片已经传上服务器、划掉记号并删过暂存之后才写成功 → 再删一次，别让这片留在本机（草稿条会白报「没传完」）
      // 迟到再删前比一下记号代：这期间被清过（丢段 / 取消 / 保存）= 号变了，这一次的迟到删除不再动手（同键的新片可能是后来那一次录音写的）
      if (x.已传 && !留了整段 && 存储 && 取记号代(opt.账号!, 录音) === 代) void 存储.删({ 账号: opt.账号!, 录音, 段: x.段, 片: x.片 }).catch(() => {});
    }, () => {
      if (x.已传) return; // 片已经传上服务器、划掉记号之后才迟到的写入失败：片不丢，不记「存不下」、不叫提示（误报）
      记存不下(opt.账号!, 录音, x.段, x.片, undefined, 代); // 这片没存上：页面再被杀就只能靠这个记号提醒「最后一小段没存上」
      try { opt.存不下?.(); } catch { /* 提示失败不影响传 */ }
    });
  };
  const 删存 = (x: { 段: number; 片: number }) => { if (存储 && id) { 划掉存不下(opt.账号!, id, x.段, x.片); void 存储.删({ 账号: opt.账号!, 录音: id, 段: x.段, 片: x.片 }).catch(() => {}); } };
  // 清暂存时「存不下」记号一起清（取消、丢段、丢掉、清理都走这里）：片都不要了，记号留着只会让下次续传白报「最后一小段没存上」
  const 清存 = () => { if (存储 && id) { 清存不下记号(opt.账号!, id); void 存储.清录音(opt.账号!, id).catch(() => {}); } };
  const 慢线 = opt.每秒字节 * (opt.慢线秒 ?? 20);
  let id: string | null = null;
  let 停了 = false;
  let 在跑 = false;
  let 错: string | null = null;
  let 错码: number | null = null;
  let 错本应用 = false;
  let 重试中 = false;
  let 待登录 = false;
  let 已传片 = 0;
  let 醒: (() => void) | null = null;
  const 排: { 段: number; 片: number; 数据: Blob; 原?: { 项目?: string; 存入于?: number }; 已传?: boolean }[] = [];
  const 样本: { 字节: number; 毫秒: number }[] = [];
  const 等着的: (() => void)[] = [];

  const 速度 = (): number | null => {
    const 字节 = 样本.reduce((a, x) => a + x.字节, 0);
    const 毫秒 = 样本.reduce((a, x) => a + x.毫秒, 0);
    return 毫秒 > 0 ? (字节 / 毫秒) * 1000 : null;
  };
  const 状态 = (): 队列状态 => {
    const 待传字节 = 排.reduce((a, x) => a + x.数据.size, 0);
    const v = 速度();
    // 停了、被服务器拒了（错）就不再算慢：剩下的片不会再传，「网络较慢」那句跟着收掉（11-22 实操：补段被拒后那句一直挂着）
    const 慢 = !错 && !停了 && (待传字节 > 慢线 || (v !== null && v < opt.每秒字节 * 1.2 && 待传字节 > opt.每秒字节 * 5));
    return { 待传字节, 速度: v, 慢, 重试中, 错, 错码, 错本应用, 停了, 待登录, 已传片 };
  };
  // 队列里还有没传上去的片（含重试间隔里没有请求在路上的时候）算忙，不能静默换版；传完 / 停了 / 服务器拒了就放
  let 放忙: (() => void) | null = null;
  const 对忙 = () => {
    const 该忙 = 排.length > 0 && !停了 && !错;
    if (该忙 && !放忙) 放忙 = 登记忙("录音上传");
    else if (!该忙 && 放忙) { 放忙(); 放忙 = null; }
  };
  const 报 = () => { 对忙(); opt.变了?.(状态()); };
  const 叫醒 = () => { while (等着的.length) 等着的.shift()!(); };

  const 跑 = async () => {
    if (在跑 || 停了 || !id) return;
    在跑 = true;
    try {
      while (排.length && !停了 && !错) {
        const x = 排[0];
        let 次 = 0;
        for (;;) {
          if (停了) return;
          const 起 = performance.now();
          const r = await 取(`/api/coach-rec/${id}/chunk/${x.段}/${x.片}`, { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/octet-stream", ...(opt.令牌 ? { "x-rec-token": opt.令牌 } : {}) }, body: x.数据 }).catch(() => null);
          if (r?.ok) {
            已传片 += 1;
            x.已传 = true; // 先标上：本机写入还没回来时，它迟到的失败 / 成功要认得出「这片已经在服务端」
            删存(x);
            if (待登录) { 待登录 = false; 报(); }
            样本.push({ 字节: x.数据.size, 毫秒: Math.max(1, performance.now() - 起) });
            while (样本.length > 5) 样本.shift();
            break;
          }
          // 401 登录过期：不丢片、不报「服务器不行」，暂停等重新登录（回到前台马上试，否则隔 30 秒自己试）
          if (r?.status === 401) {
            待登录 = true;
            重试中 = false;
            报();
            const 有页面 = typeof document !== "undefined";
            if (有页面) { document.addEventListener("visibilitychange", 回前台); window.addEventListener("focus", 回前台); }
            await new Promise<void>((done) => { const t = setTimeout(done, 待登录重试毫秒); 醒 = () => { clearTimeout(t); done(); }; });
            醒 = null;
            if (有页面) { document.removeEventListener("visibilitychange", 回前台); window.removeEventListener("focus", 回前台); }
            continue;
          }
          if (r && r.status !== 408 && r.status !== 429 && r.status < 500) {
            const 体 = (await r.json().catch(() => null)) as { error?: unknown } | null;
            // 只有「本应用自己的 JSON 回答、带 error」才算服务器明说不行；网关自己的 400 / 413（HTML、空体、没有 error）不是。两种都停下报错、都不清本机的片（T-0871）
            const 本应用 = typeof 体?.error === "string";
            错 = 本应用 ? (体!.error as string) : "没传上去";
            错码 = r.status;
            错本应用 = 本应用;
            重试中 = false;
            待另存 = true;
            for (const y of 排) 暂存(y); // 重写一遍带上标记：这条若在别处已经结束，自动清理也不许清掉它们（T-0871）
            报();
            return;
          }
          重试中 = true;
          报();
          const 秒 = r?.status === 429 ? Number(r.headers.get("retry-after") ?? 3) || 3 : 0;
          // 退避等待：手机切后台回来 / 网络恢复（online）马上试，不干等计时
          const 有页 = typeof document !== "undefined" && typeof window !== "undefined";
          if (有页) { document.addEventListener("visibilitychange", 回前台); window.addEventListener("online", 回前台); }
          await new Promise<void>((done) => { const t = setTimeout(done, 秒 ? 秒 * 1000 : 退避[Math.min(次, 退避.length - 1)]); 醒 = () => { clearTimeout(t); done(); }; });
          醒 = null;
          if (有页) { document.removeEventListener("visibilitychange", 回前台); window.removeEventListener("online", 回前台); }
          次 += 1;
        }
        排.shift();
        重试中 = false;
        报();
      }
    } finally {
      在跑 = false;
      叫醒();
    }
  };

  const 回前台 = () => { if (typeof document === "undefined" || document.visibilityState === "visible") 醒?.(); };

  return {
    给编号(x) { id = x; for (const y of 排) 暂存(y); void 跑(); },
    放(段, 片, 数据, 原) {
      if (停了 || 数据.size === 0) return;
      const y = { 段, 片, 数据, ...(原 ? { 原 } : {}) };
      排.push(y);
      暂存(y);
      报();
      void 跑();
    },
    async 等传完(最多毫秒) {
      const 止 = Date.now() + 最多毫秒;
      while (!停了 && !错 && (排.length || 在跑)) {
        if (Date.now() >= 止) return false;
        await Promise.race([new Promise<void>((r) => 等着的.push(r)), 等(Math.min(1_000, Math.max(1, 止 - Date.now())))]);
        void 跑();
      }
      return !错 && !停了;
    },
    停(保留暂存) { if (!保留暂存) 清存(); 停了 = true; 待登录 = false; 重试中 = false; 排.length = 0; 醒?.(); 叫醒(); 报(); },
    async 留整段(段, 片们) {
      待另存 = true;
      留了整段 = true;
      if (!存储 || !id) return false;
      try {
        for (const [片, 数据] of 片们.entries()) await 存储.存({ 账号: opt.账号!, 录音: id, 段, 片, 项目: opt.项目, 存入于: 钟(), 待另存 }, 数据);
        return true;
      } catch {
        return false;
      }
    },
    清暂存: 清存,
    状态,
  };
}

/** 「网络较慢」那一句：攒着多少秒没传、按现在的速度大概还要多久 */
export function 慢话(s: 队列状态, 每秒字节: number): string | null {
  if (s.待登录) return "登录已过期，请在新标签页重新登录，这页别关，登录后会接着传，已录的不会丢";
  if (!s.慢 && !s.重试中) return null;
  // 待传字节里已含正在重试的那片；不足 1 秒的零头向上取 1 秒（以前四舍五入成「约 0 秒」）；真是 0 字节就不写秒数
  const 攒秒 = s.待传字节 > 0 ? Math.max(1, Math.ceil(s.待传字节 / Math.max(1, 每秒字节))) : 0;
  const 还有 = 攒秒 > 0 ? `还有约 ${攒秒} 秒的录音没传上去，` : "还有录音没传上去，";
  if (s.重试中) return `网络断了，${还有}联网后自动补传，先别关页面`;
  const 还要 = s.速度 ? Math.ceil(s.待传字节 / s.速度) : null;
  return `网络较慢：${攒秒 > 0 ? `还有约 ${攒秒} 秒的录音没传上去` : "还有录音没传上去"}${还要 !== null && 还要 >= 5 ? `（大约还要 ${还要 >= 60 ? `${Math.ceil(还要 / 60)} 分钟` : `${还要} 秒`}）` : ""}，先别关页面`;
}

/** 传文件（PR2 的传录音文件框）按速度估还要多久：超过 3 分钟提示连 Wi-Fi（PR4 审查：上行太慢给前端提示） */
export function 传文件慢话(剩字节: number, 速度: number | null): string | null {
  if (!速度 || 剩字节 <= 0) return null;
  const 秒 = 剩字节 / 速度;
  if (秒 < 180) return null;
  const 速 = 速度 >= 1024 * 1024 ? `${(速度 / 1024 / 1024).toFixed(1)}MB/秒` : `${Math.max(1, Math.round(速度 / 1024))}KB/秒`;
  return `网络较慢（约 ${速}），传完大约还要 ${Math.ceil(秒 / 60)} 分钟，建议连 Wi-Fi；可以先去忙，别关这个页面`;
}

/**
 * 要收尾丢掉这一段时（飞书录出错、开录抛错）：服务端已经收到这一条的片（只看本次已传上去的片数；前面已拼好的段不算）就不能 drop——
 * 第一段 drop 会把已传的片连文件一起删；改走「保存已传的」（finish，同草稿条）。这次一片都没传上去：没有可保存的，才 drop（补段 drop 只退回待提交，前面的段留着）。
 */
export function 丢段怎么办(已传片: number): "finish" | "drop" {
  return 已传片 > 0 ? "finish" : "drop";
}

/** 服务器明说「再传也不会收」（格式、大小、片本身不对）；403 / 404 / 409 是这会儿不让传，网关自己的拒收、断网都不算 */
export function 再传没用(s: Pick<队列状态, "错" | "错码" | "错本应用">): boolean {
  return !!s.错 && !!s.错本应用 && s.错码 !== 403 && s.错码 !== 404 && s.错码 !== 409;
}
