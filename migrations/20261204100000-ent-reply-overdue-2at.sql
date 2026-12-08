-- 12-04 E-843 首条有效统一超时：EntReplyOverdue 加第二次提醒（60 分钟那次）实际发出的时刻，可空。说明见 prisma/schema.prisma 的 overdue2At。
ALTER TABLE "EntReplyOverdue" ADD COLUMN "overdue2At" DATETIME;
