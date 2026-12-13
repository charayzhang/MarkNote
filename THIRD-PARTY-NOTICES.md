# 第三方组件与素材说明

简记自身代码以仓库根目录的 [LICENSE](LICENSE) 发布。以下是随仓库或安装包分发的第三方内容及其授权情况。

## 运行时依赖

| 组件 | 用途 | 许可 |
| --- | --- | --- |
| [Electron](https://www.electronjs.org/) | 桌面应用框架 | MIT |
| [Vditor](https://github.com/Vanessa219/vditor) | Markdown 编辑器内核 | MIT |

`renderer/vditor/` 中的文件由 `scripts/vendor-vditor.js` 从 npm 依赖复制而来，不纳入版本管理。

## 内置主题「花鸟」

- 主题样式为简记自制，配色取色自威廉·莫里斯（William Morris）的《草莓小偷》（Strawberry Thief）。莫里斯原作已进入公有领域，且本主题只借鉴配色，不包含原画、纹样或字体文件。
- 主题使用系统自带的衬线字体与等宽字体（`Noto Serif SC`、`Source Han Serif SC`、`Songti SC`、`SimSun`、`JetBrains Mono`、`Consolas` 等），不随安装包分发任何字体文件。

## 用户导入的主题

用户通过「导入主题」功能添加的 Typora 主题与字体仅保存在本机 `%APPDATA%\简记\themes`，不随仓库分发，版权归各自作者所有。
