# 存量库的增量迁移

全新安装不走这里：容器首次启动时用构建期生成的 `schema.sql` 一次性建全表。
这个目录管的是**已经有数据的库**——加了新表之后，让线上那份库也补上。

## 规则

1. 文件按 `NNN-简短说明.sql` 命名，按文件名顺序执行；2026-12 起新迁移用 14 位时间戳 `YYYYMMDDHHMMSS-简短说明.sql`（如 `20261203000000-project-history-hide-at.sql`），数字上比所有三位序号大，排在它们之后，同样按文件名顺序
2. **每条语句都必须幂等**：`CREATE TABLE IF NOT EXISTS`、
   `CREATE INDEX IF NOT EXISTS`。容器每次启动都会把整个目录重跑一遍，
   不记录「执行到哪了」——少一套状态就少一处会对不上的地方
3. 因此**只能加东西，不能改也不能删**：加表、加索引、加列。
   改列类型、改约束、删任何东西都不行——真要改表结构，走 `REBUILD_DB=1`（会先备份）。
   **唯一的例外**是 `066-drop-trade-tables.sql`（2026-10-29）：外贸订单 / 供应商整套 7 张表
   企业版不再用，用 `DROP TABLE IF EXISTS` 删掉，先子表后父表。每次启动 016 / 017 / 023 会先把它们
   建回空表、066 再删，重跑不抛。只许这 7 张、只许这种写法，名单钉在
   `tests/migration-allowed-drops.ts`，两份迁移守卫测试都按它放行——别往里加别的表。
   **第二个例外**是 `107-ent-blocker-title.sql`（2026-11-01）：重建 EntBlocker（建新表 → 拷数据 →
   删旧表 → 改名 → 补索引），把老库 followUpId 的 NOT NULL + 级联改成可空 + 置空（沟通删了卡点留着）。
   第一句是不带 IF NOT EXISTS 的记号索引，全新安装 / 已重建过都抛 already exists、整个文件跳过；
   记号放在事务外面（放进 BEGIN 里抛错会留下没结束的事务）。整份文件一句一句钉在
   `tests/migration-allowed-drops.ts` 的 许可重建的语句，老库升级另有一条测试（tests/migrations.test.ts「107 老库重建」）
   **第三个例外**是 `141-search-trigram.sql`（2026-11-14）：客户搜索的三字索引（FTS5 trigram 表 + 源表上的触发器）。
   它只是索引，要按源表回填、删掉对不上的行，所以许可 INSERT / DELETE，**但只许写 CustomerSearch、CustomerExtraSearch 这两张索引表**，
   不许 UPDATE、DROP；回填按 rowid 分段、补过的段第二遍只查不写。规则钉在 `tests/migration-allowed-drops.ts` 的 许可搜索索引
   **第四个例外**是 `20261203200000-phone-key-dot.sql`（2026-12-03）：见 `tests/migration-allowed-drops.ts` 里对应的许可，只许它钉死的那一句写法。
   **第五个例外**是 `20261205120000-ent-handover-holiday-since.sql`（2026-12-05）：12-05 起代码里不写死日期，原先写死的起日以现值补进 Setting。只许 `INSERT OR IGNORE INTO "Setting"`（只补不覆盖），键名单钉在 `tests/migration-allowed-drops.ts` 的 许可写设置的键
   **第六个例外**是 `20261205130000-ent-pending-claim-since.sql`（2026-12-05）：同第五个，待认领起点补进 Setting，同样只许 `INSERT OR IGNORE INTO "Setting"`，键名单同上
   **第七个例外**是 `20261205140000-ent-src-date-bombs-3.sql`（2026-12-05）：同第五个，挂靠取消上线日、导入回填两个起点补进 Setting，同样只许 `INSERT OR IGNORE INTO "Setting"`，键名单同上
   **只拦不写的触发器**不算例外：`CREATE TRIGGER IF NOT EXISTS … BEFORE … BEGIN SELECT RAISE(ABORT, …); END;`，
   体里只有这一句，写法钉在 `tests/migration-allowed-drops.ts` 的 拦写触发器。要跟着改别的行的，改成读的时候判
4. `ALTER TABLE ... ADD COLUMN` 是第 2 条的唯一例外，因为 SQLite 没有
   `ADD COLUMN IF NOT EXISTS`：第二次执行必然抛 `duplicate column name`。
   所有 runner 都把这一句（和 `already exists`）当预期跳过：
   `docker-entrypoint.sh` 四处、`scripts/build-template.mjs`。
   **加列的迁移单独一个文件、只放 ADD COLUMN**（配套的 `CREATE INDEX IF NOT EXISTS`
   可以同文件）：一旦和别的语句混在一起，那一句抛出来就把同文件后面的全跳过了。
   例子见 `006-ai-conversation-scope.sql`
5. 加了新表或新列记得同步改 `prisma/schema.prisma`，否则全新安装那条路径会缺表缺列

## 为什么不用 prisma migrate

`prisma migrate deploy` 需要在运行镜像里带上 Prisma CLI，而它的依赖树很难裁干净
（Dockerfile 里为此专门绕开了）。这张表的需求只是「加一张只增不改的表」，
用 Node 内置的 `node:sqlite` 执行几条幂等 SQL 就够，不值得为此把镜像撑大。
