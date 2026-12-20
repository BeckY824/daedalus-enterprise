/**
 * 5.3 入站采集表 InboundCommunicationIngest + 通道枚举 + 幂等写入（迁移 20261205160000-inbound-communication-ingest）。
 * 钉住：
 *   - 两条安装路径一致（schema.prisma ↔ 迁移 SQL 的列、非空、默认值、主键、索引完全一致）
 *   - 迁移跑两遍幂等不抛，存量行不丢
 *   - 通道枚举（阶段二：飞书 / 网页语音 / 手机语音；阶段三占位：个人微信 / WhatsApp / 录音卡）与处理状态枚举完整
 *   - 同一 externalMessageId 重复写入（顺序与并发撞唯一键）只落一行，关联客户 / 项目可空也可填
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import {
  阶段二入站通道们,
  占位入站通道们,
  入站通道们,
  入站通道名,
  入站状态们,
  入站状态名,
  是入站通道,
  是已接入入站通道,
  是入站状态,
  落入站消息,
} from "@/lib/enterprise/inbound-ingest";

const 加列迁移们 = ["20261208100002-inbound-followup-id.sql", "20261208100001-inbound-draft-json.sql"].map((f) => path.resolve(__dirname, "../migrations", f));
// 只加索引的迁移（幂等：重跑不抛），要在加列之后跑
const 索引迁移们 = ["20261220010000-inbound-followup-idx.sql"].map((f) => path.resolve(__dirname, "../migrations", f));
const 迁移文件 = path.resolve(__dirname, "../migrations/20261205160000-inbound-communication-ingest.sql");
const 表名 = "InboundCommunicationIngest";

type 列 = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };
const 归一列 = (rows: 列[]) =>
  rows
    .map((r) => ({
      name: r.name,
      type: r.type,
      notnull: Number(r.notnull),
      dflt: r.dflt_value === null ? null : String(r.dflt_value).replace(/^["']|["']$/g, ""),
      pk: Number(r.pk),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

afterAll(() => prisma.$disconnect());

describe("通道枚举与处理状态枚举", () => {
  it("阶段二启用飞书、网页语音、手机语音；其余个人微信、WhatsApp、录音卡为占位", () => {
    expect(阶段二入站通道们).toEqual(["feishu", "web_voice", "mobile_voice"]);
    expect(占位入站通道们).toEqual(["wechat", "whatsapp", "oem_card"]);
    expect(入站通道们).toEqual(["feishu", "web_voice", "mobile_voice", "wechat", "whatsapp", "oem_card"]);
    for (const c of 入站通道们) {
      expect(是入站通道(c)).toBe(true);
      expect(入站通道名[c].length).toBeGreaterThan(0);
    }
    expect(是已接入入站通道("feishu")).toBe(true);
    expect(是已接入入站通道("web_voice")).toBe(true);
    expect(是已接入入站通道("mobile_voice")).toBe(true);
    expect(是已接入入站通道("wechat")).toBe(false);
    expect(是入站通道("unknown")).toBe(false);
  });

  it("处理状态包含待处理、处理中、待确认草稿、已确认写入、已丢弃、处理失败", () => {
    expect(入站状态们).toEqual(["pending", "processing", "draft", "confirmed", "discarded", "failed", "seen"]);
    for (const s of 入站状态们) {
      expect(是入站状态(s)).toBe(true);
      expect(入站状态名[s].length).toBeGreaterThan(0);
    }
    expect(是入站状态("other")).toBe(false);
  });
});

describe("两条安装路径一致（schema.prisma ↔ 迁移 SQL）", () => {
  it("列名、类型、非空、默认值、主键、索引与 schema.prisma 完全一致，且重跑两遍不丢数据", async () => {
    const 新装 = {
      列: 归一列(await prisma.$queryRawUnsafe<列[]>(`PRAGMA table_info("${表名}")`)),
      索引: (await prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA index_list("${表名}")`))
        .map((x) => x.name)
        .filter((n) => !n.startsWith("sqlite_autoindex"))
        .sort(),
    };
    expect(新装.列.length).toBeGreaterThan(0);
    expect(新装.索引).toContain("InboundCommunicationIngest_externalMessageId_key");

    const 目录 = mkdtempSync(path.join(os.tmpdir(), "inbound-ingest-mig-"));
    const db = new DatabaseSync(path.join(目录, "mig.db"));
    try {
      const sql = readFileSync(迁移文件, "utf8");
      // 加列迁移：第一遍加上；第二遍抛 duplicate column name 是预期（所有 runner 把它当跳过，见 migrations/README.md 第 4 条）
      const 加列们 = 加列迁移们.map((f) => readFileSync(f, "utf8"));
      expect(() => db.exec(sql)).not.toThrow();
      for (const c of 加列们) expect(() => db.exec(c)).not.toThrow();
      const 索引们 = 索引迁移们.map((f) => readFileSync(f, "utf8"));
      for (const c of 索引们) expect(() => db.exec(c)).not.toThrow();
      db.prepare(
        `INSERT INTO "${表名}" ("id","channel","externalMessageId","senderExternalId","rawContent","updatedAt") VALUES (?,?,?,?,?,?)`,
      ).run("ing-1", "feishu", "ev-1", "ou-1", '{"text":"hi"}', new Date().toISOString());
      // 第二遍重跑幂等，已有记录原样保留
      expect(() => db.exec(sql)).not.toThrow();
      for (const c of 加列们) expect(() => db.exec(c)).toThrow(/duplicate column name/);
      for (const c of 索引们) expect(() => db.exec(c)).not.toThrow();
      expect((db.prepare(`SELECT count(*) AS n FROM "${表名}"`).get() as { n: number }).n).toBe(1);

      const 升级 = {
        列: 归一列(db.prepare(`PRAGMA table_info("${表名}")`).all() as 列[]),
        索引: (db.prepare(`PRAGMA index_list("${表名}")`).all() as { name: string }[])
          .map((x) => x.name)
          .filter((n) => !n.startsWith("sqlite_autoindex"))
          .sort(),
      };
      expect(升级).toEqual(新装);
    } finally {
      db.close();
      rmSync(目录, { recursive: true, force: true });
    }
  });
});

describe("落入站消息（幂等与唯一键兜底）", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("写一条入站记录：默认 pending、关联客户与项目可空；也可带附件引用和客户/项目 ID", async () => {
    const 时刻 = new Date();
    const 首 = await 落入站消息({
      channel: "feishu",
      externalMessageId: "ev_msg_001",
      senderExternalId: "ou_sales_01",
      rawContent: '{"text":"客户反馈周五看样"}',
      receivedAt: 时刻,
    });
    expect(首.新建).toBe(true);
    expect(首.记录).toMatchObject({
      channel: "feishu",
      externalMessageId: "ev_msg_001",
      senderExternalId: "ou_sales_01",
      rawContent: '{"text":"客户反馈周五看样"}',
      attachmentRef: null,
      receivedAt: 时刻,
      status: "pending",
      customerId: null,
      projectId: null,
    });

    const 语 = await 落入站消息({
      channel: "mobile_voice",
      externalMessageId: "mv_002",
      senderExternalId: "u_sales_02",
      rawContent: "",
      attachmentRef: JSON.stringify([{ attachmentId: "att_1", mime: "audio/mp4" }]),
      customerId: "cust_1",
      projectId: "proj_1",
    });
    expect(语.新建).toBe(true);
    expect(语.记录.customerId).toBe("cust_1");
    expect(语.记录.projectId).toBe("proj_1");
    expect(语.记录.attachmentRef).toContain("att_1");
  });

  it("同一 externalMessageId 顺序重复与并发竞争：均只落一行，唯一键兜底不抛错", async () => {
    const 一 = await 落入站消息({
      channel: "feishu",
      externalMessageId: "ev_dup_01",
      senderExternalId: "ou_1",
      rawContent: "第一次",
    });
    const 二 = await 落入站消息({
      channel: "feishu",
      externalMessageId: "ev_dup_01",
      senderExternalId: "ou_1",
      rawContent: "第二次重试",
    });
    expect(一.新建).toBe(true);
    expect(二.新建).toBe(false);
    expect(二.记录.id).toBe(一.记录.id);
    expect(二.记录.rawContent).toBe("第一次");

    // 底层唯一索引真在挡：直接 create 同 externalMessageId 必抛 P2002
    await expect(
      prisma.inboundCommunicationIngest.create({
        data: {
          channel: "feishu",
          externalMessageId: "ev_dup_01",
          senderExternalId: "ou_1",
          rawContent: "绕过直插",
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    // 并发同时到达：至少一个命中唯一键兜底，结果仍是同 1 行
    const 并发 = await Promise.all([
      落入站消息({ channel: "web_voice", externalMessageId: "wv_race_01", senderExternalId: "u_1", rawContent: "A" }),
      落入站消息({ channel: "web_voice", externalMessageId: "wv_race_01", senderExternalId: "u_1", rawContent: "B" }),
    ]);
    expect(并发.filter((x) => x.新建)).toHaveLength(1);
    expect(并发[0].记录.id).toBe(并发[1].记录.id);
    expect(await prisma.inboundCommunicationIngest.count({ where: { externalMessageId: "wv_race_01" } })).toBe(1);
  });
});
