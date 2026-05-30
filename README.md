# Texas Hold'em Multiplayer

一个多人德州扑克 Web MVP，默认只支持娱乐筹码，不包含真钱、充值、提现吗或支付链路。

## 技术栈

- `apps/web`: React + Vite + Socket.IO Client
- `apps/server`: Node.js + Express + Socket.IO
- `packages/game-engine`: 德州扑克牌局状态机、下注轮、摊牌和边池结算
- `packages/shared`: 前后端共享类型、房间协议和扑克牌模型

## 本地启动

```bash
pnpm install
pnpm dev
```

默认地址：

- Web: http://localhost:5173
- Server: http://localhost:4000

## 验证

```bash
pnpm typecheck
pnpm test
pnpm build
```

## MVP 已包含

- 创建/加入房间
- 2-6 人实时牌桌
- 准备开局、庄位、小盲/大盲
- Fold / Check / Call / Bet / Raise
- 翻牌、转牌、河牌、摊牌
- 基础边池结算
- 个性化桌面快照：玩家只能看到自己的手牌，摊牌后公开未弃牌玩家牌面

## 后续建议

- 增加账号体系、断线重连和房间恢复
- 将内存房间迁移到 Redis + Postgres
- 增加操作倒计时、自动弃牌、房主设置和观战位
- 增加完整审计日志和反作弊校验
- 引入端到端测试覆盖多人同步

