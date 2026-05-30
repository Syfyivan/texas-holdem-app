# Texas Hold'em Multiplayer

一个多人德州扑克 Web MVP，默认只支持娱乐筹码，不包含真钱、充值、提现吗或支付链路。

## 技术栈

- `apps/web`: React + Vite + Socket.IO Client
- `apps/mobile`: Expo + React Native + Socket.IO Client
- `apps/server`: Node.js + Express + Socket.IO
- `packages/game-engine`: 德州扑克牌局状态机、下注轮、摊牌和边池结算
- `packages/shared`: 前后端共享类型、房间协议和扑克牌模型

## 本地启动 Web

```bash
pnpm install
pnpm dev
```

默认地址：

- Web: http://localhost:5173
- Server: http://localhost:4000

## 本地启动手机 App

```bash
pnpm install
pnpm dev:mobile
```

然后用 Expo Go 扫描终端里的二维码，或按 `i` / `a` 打开 iOS Simulator / Android Emulator。

真机调试时，手机里的 Server URL 不要用 `localhost`，改成电脑的局域网地址，例如：

```text
http://192.168.1.10:4000
```

也可以在启动前指定默认服务地址：

```bash
EXPO_PUBLIC_SERVER_URL=http://192.168.1.10:4000 pnpm --filter @holdem/mobile dev
```

## 验证

```bash
pnpm typecheck
pnpm test
pnpm build
```

## MVP 已包含

- 创建/加入房间
- 2-6 人实时牌桌
- Web 与手机端共用同一套实时协议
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
