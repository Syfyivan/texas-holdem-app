# 多人德州扑克 App 技术方案

## 产品边界

本项目初版定位为线上娱乐牌桌，筹码仅用于游戏积分，不接入真钱、充值、提现吗支付。后续如果进入真实货币或监管场景，需要重新设计合规、风控、KYC、牌照、资金审计和地域限制。

## 架构

```mermaid
flowchart LR
  Browser["React Web Client"] <-->|Socket.IO events| Realtime["Node Socket.IO Server"]
  Realtime --> Engine["Game Engine"]
  Realtime --> Rooms["In-memory Room Registry"]
  Browser --> Shared["Shared TS Protocol"]
  Realtime --> Shared
  Engine --> Shared
  Engine --> Solver["pokersolver"]
```

## 模块拆分

- `packages/shared`: 卡牌模型、牌桌快照、客户端/服务端事件协议。
- `packages/game-engine`: 纯 TypeScript 牌局状态机，负责洗牌、发牌、盲注、下注轮、边池、结算。
- `apps/server`: Socket.IO 房间服务，负责连接、加入/离开房间、广播个性化快照。
- `apps/web`: React 牌桌 UI，负责房间入口、玩家座位、公共牌、操作区和行动日志。
- `apps/mobile`: Expo / React Native 手机端，复用 `@holdem/shared` 协议和 Socket.IO 服务。

## 实时协议

客户端事件：

- `room:create`: 创建房间并入座。
- `room:join`: 加入已有房间。
- `room:leave`: 离开当前房间。
- `player:ready`: 切换准备状态。
- `player:action`: 提交 Fold / Check / Call / Bet / Raise。

服务端事件：

- `table:update`: 针对每个玩家的个性化牌桌快照。
- `room:error`: 房间或操作错误。

## 状态机

牌局阶段：

1. `lobby`: 等待玩家准备。
2. `preflop`: 发两张手牌并下盲注。
3. `flop`: 发三张公共牌。
4. `turn`: 发第四张公共牌。
5. `river`: 发第五张公共牌。
6. `showdown`: 结算并展示赢家。

下注轮完成条件：

- 未弃牌且未 all-in 的玩家都已行动。
- 这些玩家的本轮下注额都等于当前最高下注额。
- 如果只剩一名未弃牌玩家，立即赢得底池。
- 如果所有剩余玩家 all-in，直接补齐公共牌并摊牌。

## 数据持久化演进

初版使用内存房间，便于快速验证体验。生产化建议：

- Redis: 房间状态、连接映射、短期操作锁。
- Postgres: 用户、牌局摘要、操作日志、筹码账本。
- 对局事件流: 追加式记录每个 action，便于回放、争议处理和审计。

## 部署建议

- Web: Vercel、Netlify 或静态资源 CDN。
- Server: Fly.io、Render、Railway 或自建容器。
- Mobile: Expo Go 用于开发预览，正式分发建议使用 EAS Build 生成 iOS / Android 包。
- WebSocket 横向扩容: Socket.IO Redis Adapter。
- 灰度发布: 按房间分配服务实例，避免对局中途迁移状态。

## 手机端方案

手机端采用 Expo 托管工作流，原因：

- 复用 React / TypeScript 技术栈，同时输出 iOS 和 Android。
- Expo 官方支持 pnpm workspace monorepo，适合当前 `apps/*` 与 `packages/*` 结构。
- 初期无需维护 `ios/`、`android/` 原生目录，正式发版前再通过 EAS Build 生成产物。

真机开发注意事项：

- 手机访问电脑服务端时不能使用 `localhost`，需要在 App 入口填电脑局域网地址。
- WebSocket 服务端仍是唯一权威状态源，手机端只提交操作意图。
- 后续如果加入推送、登录和支付类能力，应优先使用 Expo config plugins / EAS 方案管理原生配置。

## 安全与公平性

- 服务端是唯一权威状态源，客户端只提交意图。
- 服务端按玩家生成个性化快照，未摊牌前不下发他人手牌。
- 后续应增加操作签名、请求频控、服务端日志和可验证洗牌方案。
