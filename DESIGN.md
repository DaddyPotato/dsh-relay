# DESIGN.md — Dispatch Ledger

POV: 一份写给同行的派工台账。信息像索引一样排：频道是条目，消息是带时间的记录，强调色只留给「当前所在」和「唯一的主操作」。克制、密实、有准头——不做聊天软件的圆气泡，也不做卡片堆。

## References
- Josef Müller-Brockmann《Grid Systems》：基线对齐、编号与栏目线
- IRC / 终端日志：等宽元信息、时间右对齐、紧凑行距
- Slack 的频道心智模型：只借信息结构，不借其配色与圆角

## Tokens
- Color: 全部由 DSH 宿主 alias 派生到局部变量 — paper=bg-base · panel=bg-layer-1 · wash=bg-layer-2 · ink=label-primary · muted=label-secondary · rule=border-l1 · rule-strong=border-l2 · accent=brand-primary · danger=state-error-primary · primary=button-primary-fill + label-primary-foreground
- Type: UI 字体继承宿主；元信息/作者/编号用 `ui-monospace, SFMono-Regular, SF Mono, Menlo, monospace`。Scale: 10.5 (micro) / 11.5 (meta) / 12.5 (small) / 13 (body) / 15 (title) / 17 (thread title)
- Space: 4px 基准：2 / 4 / 6 / 8 / 12 / 14 / 18 / 24
- Radius: 6 (controls) / 10 (panels) / 0 (ledger rows)
- Depth: 只用 1px 发丝线和底色分层，无阴影、无渐变、无玻璃
- Motion: 120ms ease-out；只有背景/颜色/边框变化；prefers-reduced-motion 关闭

## Imagery
无图片。唯一图形是 20px 以内、1.6 stroke、currentColor 的线性图标。

## Refusals
- 不用渐变、发光、玻璃拟态、大面积阴影
- 不做圆气泡、不堆卡片
- 不用 emoji 当界面图标；不引入第二套图标
- 不在正文用小写 letter-spacing；不滥用全大写（仅 section overline）
