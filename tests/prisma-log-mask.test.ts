/**
 * 数据库报错不把值打进日志（T-0831，lib/prisma-log-mask.ts）：名字、号码都是编的。
 * 既看抛出来的错整个打出来（console.error(e) 的样子），也看 Prisma 自己打的 prisma:error 行
 */
import { inspect } from "node:util";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Prisma, PrismaClient } from "@/generated/prisma";
import { defaultClient, prisma } from "@/lib/prisma";
import { 抹报错值, 抹错误, 日志档, 藏值 } from "@/lib/prisma-log-mask";
import { 动作出错日志行 } from "@/lib/action-error";

const 假名 = "测试假名甲";
const 英文假名 = "Acme O'Test Ltd";
const 假号 = "13900000000";
const 键 = `t0831-${假名}-${假号}`;

let 打了: string[] = [];
beforeEach(async () => {
  await prisma.setting.deleteMany({ where: { key: 键 } });
  打了 = [];
  vi.spyOn(console, "error").mockImplementation((...a) => void 打了.push(a.map((x) => (typeof x === "string" ? x : inspect(x))).join(" ")));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await prisma.setting.deleteMany({ where: { key: 键 } });
});

/** 跑出错来，回错误本身和它所有能进日志的样子（含 Prisma 自己打的那行） */
async function 出错(做: () => Promise<unknown>) {
  const e = await 做().then(() => null, (x: unknown) => x as Error & { code?: string; meta?: Record<string, unknown> });
  if (!e) throw new Error("应该出错却没有");
  await new Promise((r) => setImmediate(r)); // Prisma 的日志事件
  return { e, 全: [inspect(e, { depth: 6 }), String(e), e.stack, JSON.stringify(e), ...打了].join("\n") };
}
const 没有值 = (s: string) => {
  for (const x of [假名, 假号, 英文假名, "Acme", "Test Ltd", "假值"]) expect(s).not.toContain(x);
};
const 坏建客户 = (c: { customer: { create: (x: never) => Promise<unknown> } }) => c.customer.create({ data: { name: 假名, phone: 假号, bogus: "假值" } } as never);

describe("走 lib/prisma 的真报错", () => {
  it("校验错误：没有值，看得出模型、动作、缺哪个字段、给了哪些字段；类型不变", async () => {
    const { e, 全 } = await 出错(() => 坏建客户(prisma as never));
    没有值(全);
    expect(e).toBeInstanceOf(Prisma.PrismaClientValidationError);
    expect(e.message).toContain("customer.create()");
    expect(e.message).toContain("Fields in error: data.salesOwner");
    expect(e.message).toMatch(/Fields given: .*data\.name, data\.phone/);
    expect(打了.some((x) => x.startsWith("prisma:error") && x.includes("customer.create()"))).toBe(true);
    expect(e.stack).toMatch(/\n\s+at /);
  });

  it("值的类型不对：指得出嵌在里面的那个字段", async () => {
    const { e, 全 } = await 出错(() => prisma.customer.findMany({ where: { name: { contains: 8800 }, id: 假名 } as never }));
    没有值(全);
    expect(全).not.toContain("8800");
    expect(e.message).toContain("Fields in error: where.name.contains");
    expect(e.message).toContain("Expected String");
  });

  it("唯一约束：没有值，code、meta 原样，有模型和字段；事务里、裸客户端上一样", async () => {
    const 建 = (c: Pick<typeof prisma, "setting">) => c.setting.create({ data: { key: 键, value: 假号 } });
    await 建(prisma);
    for (const 做 of [() => 建(prisma), () => prisma.$transaction(async (tx) => 建(tx as never)), () => 建(defaultClient)]) {
      打了 = [];
      const { e, 全 } = await 出错(做);
      没有值(全);
      expect(e).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect(e.code).toBe("P2002");
      expect(e.meta).toEqual({ modelName: "Setting", target: ["key"] });
      expect(e.message).toContain("Unique constraint failed on the fields: (`key`)");
      expect(打了.join()).toContain("setting.create()");
    }
  });

  it("原生 SQL：撞唯一键、没这张表照旧认得出；拼进去的值不带出来", async () => {
    await prisma.setting.create({ data: { key: 键, value: "1" } });
    const 撞 = await 出错(() => prisma.$executeRaw`INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES (${键}, ${假号}, 0)`);
    没有值(撞.全);
    expect(撞.e.code).toBe("P2010");
    expect(撞.e.message).toContain("UNIQUE constraint failed: Setting.key");
    expect(撞.e.meta).toEqual({ code: "1555", message: "UNIQUE constraint failed: Setting.key" });
    const 没表 = await 出错(() => prisma.$queryRawUnsafe('SELECT * FROM "NoSuchT"'));
    expect(没表.e.message).toContain("no such table: NoSuchT");
    for (const sql of [`SELECT ${假名}`, `SELECT 1 FROM "Setting" WHERE 1 ${假号} 2`, `SELECT json_extract('{}', '${假名}${假号}')`, `SELECT "Acme`]) 没有值((await 出错(() => prisma.$queryRawUnsafe(sql))).全);
  });

  it("找不到记录：P2025 原样", async () => {
    const { e, 全 } = await 出错(() => prisma.setting.update({ where: { key: 键 }, data: { value: 假号 } }));
    没有值(全);
    expect(e.code).toBe("P2025");
    expect(e.message).toContain("setting.update()");
  });
});

it("生产格式、扩展出来的客户端、数组式事务：一样没有值；动作出错日志行也没有", async () => {
  const c = 藏值(new PrismaClient({ errorFormat: "minimal", log: 日志档() }));
  try {
    const x = c.$extends({ query: { $allModels: { async $allOperations({ args, query }) { return query(args); } } } });
    await c.setting.create({ data: { key: 键, value: "1" } });
    for (const y of [c, x as unknown as PrismaClient]) {
      const 校验 = await 出错(() => 坏建客户(y as never));
      没有值(校验.全);
      expect(校验.e.message).toContain("Invalid `prisma.customer.create()` invocation:");
      expect(校验.e.message).toContain("Fields in error: data.salesOwner");
      const 行 = 动作出错日志行(校验.e, { path: "/customers", method: "POST", headers: {} }, { routeType: "action", routePath: "/customers" })!;
      没有值(行);
      expect(行).toContain("路由=/customers");
      const 批 = await 出错(() => y.$transaction([y.setting.create({ data: { key: 键, value: 假号 } })]));
      没有值(批.全);
      expect(批.e.code).toBe("P2002");
      // 没发到引擎就拦下的（时间不合法）不打 prisma:error，抛出来的照样抹
      没有值((await 出错(() => y.customer.findMany({ where: { name: 假名, createdAt: { gt: new Date(Number.NaN) } } }))).全);
    }
  } finally {
    await c.$disconnect();
  }
});

describe("抹报错值", () => {
  const 头 = "\nInvalid `prisma.project.update()` invocation:\n\n\n";
  it("引号里的值、装不下的数、夹引号的名字都不留；字段名、类型名留着", () => {
    const s = 抹报错值(`${头}Inconsistent column data: Could not convert value "${英文假名}\n\n${假名}" of the field \`dueAt\` to type \`DateTime\`.`);
    没有值(s);
    expect(s).toContain("`dueAt` to type `DateTime`");
    const n = 抹报错值(`${头}{\n  data: {\n    amount: 8800123\n            ~~~~~~~\n  }\n}\n\nUnable to fit integer value '8800123' into an INT4 for field \`amount\``);
    expect(n).not.toContain("8800");
    expect(n).toContain("Fields in error: data.amount");
    expect(抹报错值(`${头}The provided value 880 is out of range`)).not.toContain("880");
  });
  it("键名是数据的也不留；字符串里夹 ~~~ 不会冒充出错位置", () => {
    const s = 抹报错值(`${头}{\n  data: {\n    ${假名}: true,\n    "${假号}": 1,\n    note: "a\\n~~~\\n${假名}"\n  }\n}\n\nUnknown argument \`${假名}\`. Available options are marked with ?.`);
    没有值(s);
    expect(s).not.toContain("Fields in error");
    expect(s).toContain("data.note");
  });
  it("引擎原样抛的 SQLite 错、锁库、事务超时：排查要的数字和原话留着", () => {
    const 锁 = 抹报错值(`${头}Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(SqliteError { extended_code: 5, message: Some("database is locked") }), transient: false })`);
    expect(锁).toContain("extended_code: 5, message: database is locked");
    expect(抹报错值("Transaction API error: Transaction already closed: timeout was 5000 ms, however 5123 ms passed")).toContain("5123 ms");
  });
});

it("不是 Prisma 抛的错一个字不动（给人看的中文提示）", () => {
  const e = new Error(`客户「${假名}」已在公海`);
  抹错误(e);
  expect(e.message).toBe(`客户「${假名}」已在公海`);
});

it("开发环境留全文：不套，日志照旧直接打", () => {
  vi.stubEnv("NODE_ENV", "development");
  try {
    expect(日志档()).toEqual(["error", "warn"]);
    const 假 = { _request: async () => 1 };
    const 原 = 假._request;
    expect(藏值(假)._request).toBe(原);
  } finally {
    vi.unstubAllEnvs();
  }
});
