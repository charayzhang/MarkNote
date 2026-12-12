# 简记 · 待办与路线图

当前版本：**1.5.0**（2026-12-12 发布，仅安装版）

这份清单用来记录还没做完的事和已知问题，避免隔一段时间忘了。做完一项就划掉，发版时顺手更新。

## 下一步优先做

- [ ] **验证 GitHub Actions 构建**：在仓库 Actions 里手动跑一次 `build` 工作流，确认 Windows / macOS / Linux 三端都能出包；确认 tag 推送时能自动挂 Release
- [ ] **macOS 实机验证**：窗口红绿灯位置、`open-file` 双击打开、菜单栏结构、快捷键（Cmd 替换 Ctrl）是否正常
- [ ] **Linux 实机验证**：AppImage / deb 安装启动、文件关联、深色标题栏
- [ ] **macOS 签名与公证**：未签名时用户需要右键打开；后续考虑 Apple Developer 账号（$99/年）
- [ ] **大文档输入优化**：瓶颈在 Vditor IR 全量重渲染。3 万字内 70–100ms/键可接受，6 万字起 400–500ms/键。可尝试源码模式切换（需销毁重建编辑器）或分段渲染，属于较大改动，先评估
- [ ] **发布自动化收尾**：发版后自动 purge jsDelivr 缓存（`https://purge.jsdelivr.net/gh/charayzhang/MarkNote@latest/package.json`），否则「检查更新」可能读到旧版本号
- [ ] **移除内置「莫兰迪花园」主题**（2026-12-12 决定不再使用，原因是来源仓库无 LICENSE 文件）：从 `renderer/builtin-themes` 删除主题与字体资源，调整默认主题列表；同步更新 README、THIRD-PARTY-NOTICES、主题面板文案；如需要，再用自制主题填补位置

## 体验细节（不急）

- [ ] 查找框支持正则与全词匹配
- [ ] 主题面板、查找框的键盘焦点梳理（Esc 关闭、Tab 顺序）
- [ ] 状态栏字数统计在超大文档下的刷新频率（已加 150ms 防抖，可再观察）
- [ ] 安装包体积约 127 MB，可评估裁剪 Electron 语言包 / 无用资源
- [ ] 英文界面？目前只有中文 UI

## 已知限制

- 程序未做代码签名，Windows SmartScreen 会提示；macOS 未公证
- 单实例运行：已有窗口时再双击会退出并把旧窗口带到前面
- 大文档（>8 万字）输入明显变慢，加载时会提示
- 「莫兰迪花园」主题来源仓库 README 写着 MIT，但仓库里**没有 LICENSE 文件**，GitHub API 显示的 license 为 null。已决定在后续版本中移除该内置主题（见上）
- 仅发布安装版；便携版 / zip 的构建配置还在，但不再上传

## 发版流程

1. 改 `package.json` 版本号，更新 `CHANGELOG.md`
2. 本地打包（输出到工作区外，避免文件锁）：
   ```bash
   npx electron-builder --win --publish never --config.directories.output="C:/Users/Charay/AppData/Local/Temp/jianji-build"
   ```
   把 `简记-安装版-x.y.z.exe` 复制回 `release-out/`
3. 提交并打 tag：`git tag vX.Y.Z && git push origin main --tags`（推送会触发 GitHub Actions 三端构建）
4. 用 GitHub API 建 Release 并上传安装包（资源名用 ASCII，例如 `jianji-x.y.z-setup.exe`；中文名经 uploads 接口会变成乱码）
5. 发版后 purge jsDelivr 缓存：浏览器打开
   `https://purge.jsdelivr.net/gh/charayzhang/MarkNote@latest/package.json`
6. 清理本地旧包，只留当前版本

## 计划中

- [ ] 面向其他公司的软件介绍页（ruirui.work 下），含功能介绍、截图、下载入口
- [ ] 自愿捐赠入口（爱发电 / 赞赏码），定位为「支持开发」，不是慈善募捐
