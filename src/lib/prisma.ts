import { PrismaClient } from "@/generated/prisma";
import { 加上限定, 只读错误 } from "./team-scope";
import { 停着的 } from "./packs-off";
import { 停用挡 } from "./packs-paused";
import { 有规矩 } from "@/lib/house-rules";
import { 单连接, 等锁秒 } from "./sqlite-url";
import { 日志档, 藏值 } from "./prisma-log-mask";
import { 读通道, 读通道开着, 读方法, 取SQL, 只读SQL, 只读查询, 关读通道, 登记主连接 } from "./read-pool";
import { 计时 } from "./slow-log";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pragmasApplied: boolean | undefined;
};

/**
 * 停付费的包不许写（lib/packs-paused.ts）。和切换视图只读一样拦在 $extends、抛同一类错；但套在最底下这一层：
 * 限定层包着它，直接拿 defaultClient 写的（教练录音等）也过得着，事务里的 tx 同样带着。启动时没有停用的包就不套。
 * 裸 SQL 认不出写哪张表、嵌套写只看外层模型名，这两种不拦
 */
function 套停用拦(c: PrismaClient): PrismaClient {
  if (!停着的().size) return c;
  return c.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const 话 = 停用挡(model, operation);
          if (话) throw new 只读错误(话);
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

/**
 * 默认库，全程用它。
 */
const defaultClient =
  globalForPrisma.prisma ??
  套停用拦(计时(藏值(new PrismaClient({
    // 只开 1 个连接：多个连接在 Linux 上会让交互式事务和别的写库互相卡死（见 lib/sqlite-url）
    datasourceUrl: 单连接(process.env.DATABASE_URL),
    // 报错不带值（客户名、号码、金额）：lib/prisma-log-mask
    log: 日志档(),
  })), "主", 1));

/**
 * SQLite 默认是 delete 日志模式：写入时独占整个库，读操作被阻塞；
 * 且 busy_timeout 为 0，碰到锁立即抛错而不等待。
 * 多人同时使用时，一方保存的瞬间另一方就可能拿到 "database is locked"。
 *
 * WAL 模式让读写互不阻塞，busy_timeout 再给一个重试窗口兜底。
 * journal_mode 写入库文件本身、只需设置一次；busy_timeout 是连接级的，
 * 每个新连接都要设，因此放在这里随客户端初始化执行。
 */
if (!globalForPrisma.pragmasApplied) {
  globalForPrisma.pragmasApplied = true;
  void (async () => {
    try {
      // 这几条 PRAGMA 都会返回结果行，必须用 queryRaw；
      // executeRaw 在 SQLite 下遇到返回值会直接报错
      await defaultClient.$queryRawUnsafe("PRAGMA journal_mode = WAL");
      // 和连接串里的 socket_timeout（lib/sqlite-url 等锁秒）一致：这里写小了会把写连接又压回去
      await defaultClient.$queryRawUnsafe(`PRAGMA busy_timeout = ${等锁秒 * 1000}`);
      await defaultClient.$queryRawUnsafe("PRAGMA synchronous = NORMAL");
    } catch (e) {
      console.error("设置 SQLite pragma 失败：", e);
    }
  })();
}

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = defaultClient;
// 企业版范围在只读通道上算时认它（read-pool 读通道不限定）：限定钩子拿到的 db 是它，才换成同一个库的只读连接
登记主连接(defaultClient);

/**
 * 团队版业务员只看自己的（lib/team-scope.ts）：读、改、删都加一句 where。桌面端本地模式生效；
 * 企业版（CRM_ENTERPRISE=1）的「按组织架构看客户」也走这一层。别处 限定的我() 直接回 null，这一层等于不存在。
 * 和 defaultClient 共用连接
 */
const scopedClient = 加上限定(defaultClient);

/** 企业版开了只读通道时每个模型的那一层：查、数走只读通道，别的（写）原样走主连接 */
const 分流的模型 = new Map<string, unknown>();

function 分流(prop: string, c: PrismaClient): unknown {
  if (prop === "$queryRaw" || prop === "$queryRawUnsafe") {
    return (...args: unknown[]) => {
      const sql = 取SQL(prop, args);
      const r = sql !== null && 只读SQL(sql) ? 读通道() : null;
      const 用 = (r ?? c) as unknown as Record<string, (...a: unknown[]) => unknown>;
      return 用[prop](...args);
    };
  }
  if (prop === "$transaction") {
    return (...args: unknown[]) => {
      // 数组式事务的每一句都得是主连接上建的；只读通道的查询混进来，Prisma 会把它放到事务外面跑——直接拦
      if (Array.isArray(args[0]) && args[0].some((p) => p && typeof p === "object" && 只读查询.has(p))) {
        throw new Error("数组式 $transaction 里不能放只读通道的查询：事务里的查询请用 tx 或交互式事务");
      }
      return (c.$transaction as (...a: unknown[]) => unknown).apply(c, args);
    };
  }
  if (prop === "$disconnect") return async () => { await 关读通道(); await c.$disconnect(); };
  const v = Reflect.get(c, prop, c);
  if (prop.startsWith("$") || prop.startsWith("_") || !v || typeof v !== "object") {
    return typeof v === "function" ? v.bind(c) : v;
  }
  if (!分流的模型.has(prop)) {
    分流的模型.set(prop, new Proxy(v as Record<string, unknown>, {
      get(d, m) {
        const f = Reflect.get(d, m, d);
        if (typeof f !== "function") return f;
        if (typeof m !== "string" || !读方法.has(m)) return f.bind(d);
        return (...args: unknown[]) => {
          // 每次现取：开关刚关掉就回主连接
          const r = 读通道() as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>> | null;
          return r ? r[prop][m](...args) : (f as (...a: unknown[]) => unknown).apply(d, args);
        };
      },
    }));
  }
  return 分流的模型.get(prop);
}

export const prisma: PrismaClient = new Proxy(defaultClient, {
  get(target, prop) {
    if (typeof prop !== "string") return Reflect.get(target, prop, target);

    // 桌面端团队版的业务员限定、企业版按组织看客户在 scopedClient 里
    const c = 有规矩("部署") ? scopedClient : target;
    // 企业版的只读通道（lib/read-pool.ts）：查询分到另外 4 个连接，写入 / 事务照旧在这一个上。关着时下面一行不走
    if (c === scopedClient && 读通道开着()) return 分流(prop, c);
    const v = Reflect.get(c, prop, c);
    return typeof v === "function" ? v.bind(c) : v;
  },
});

/** 明确要默认库时用它（单租户的脚本、种子数据） */
export { defaultClient };
