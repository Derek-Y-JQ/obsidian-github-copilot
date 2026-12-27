# Obsidian GitHub Copilot（自用维护版）

在 Obsidian 里使用 GitHub Copilot 的行内补全和聊天。本仓库 fork 自
[Pierrad/obsidian-github-copilot](https://github.com/Pierrad/obsidian-github-copilot)，
2.0.0 起重写了补全、设置和聊天。

## 要求

- 桌面版 Obsidian 1.13 或更高版本（针对 1.16 开发）
- 有 Copilot 权限的 GitHub 账号
- Windows、macOS 或 Linux，x64 或 arm64；不需要安装 Node.js

## 安装

1. 备份并清空笔记库中的 `.obsidian/plugins/github-copilot/`，保留 `data.json` 和 `conversations.json` 可以沿用设置和聊天记录。
2. 把 `main.js`、`manifest.json`、`styles.css` 放进该文件夹。文件夹名必须是 `github-copilot`。
3. 重启 Obsidian，在“第三方插件”中启用。

首次使用会从 npm 下载两个官方组件，校验后放在用户文件夹中（不在笔记库内）：

| 组件 | 用途 | 位置 |
| --- | --- | --- |
| `@github/copilot-language-server` | 行内补全 | Windows：`%LOCALAPPDATA%\obsidian-github-copilot` |
| `@microsoft/copilot-sdk` 运行时 | 聊天 | macOS：`~/Library/Application Support/obsidian-github-copilot`；Linux：`~/.local/share/obsidian-github-copilot` |

两个组件的登录相互独立，所以补全和聊天各需登录一次。

## 使用

- **补全**：停止输入片刻后出现建议。`Tab` 接受，`Esc` 取消，`Ctrl/Cmd+Shift+.` 接受下一个词（中文按词切分）。按键可在设置中修改。
- **聊天**：在右侧边栏打开。输入 `[[` 引用笔记，或用按钮引用当前笔记、选中内容。回答可以插入光标处或存为新笔记，消息可以重新生成或编辑后重发。
- 聊天中的模型没有任何工具，不能读取或修改笔记库，只能看到你发送和引用的内容。
- 回答中的图片显示为链接，DataviewJS 等会被其他插件执行的代码块只显示为文本。

## 开发

```bash
npm ci
npm run dev        # 监听并构建 main.js
npm test
npm run lint
npm run build      # 类型检查并生成压缩后的 main.js
```

升级组件时修改 `src/runtime/packages.ts` 中的版本号和校验值，聊天组件的版本要与 `package.json` 中的 SDK 一致。
