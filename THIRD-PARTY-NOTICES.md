# 第三方组件与素材说明

简记自身代码以仓库根目录的 [LICENSE](LICENSE) 发布。以下是随仓库或安装包分发的第三方内容及其授权情况。

## 运行时依赖

| 组件 | 用途 | 许可 |
| --- | --- | --- |
| [Electron](https://www.electronjs.org/) | 桌面应用框架 | MIT |
| [Vditor](https://github.com/Vanessa219/vditor) | Markdown 编辑器内核 | MIT |

`renderer/vditor/` 中的文件由 `scripts/vendor-vditor.js` 从 npm 依赖复制而来，不纳入版本管理。

## 内置主题「莫兰迪花园」

- 主题样式与配套资源来自 [Kitsunee-CN / MorandiGarden](https://github.com/Kitsunee-CN/MorandiGarden)，版权归原作者所有；该仓库未声明开源许可证，此处仅按作者发布的样式原样使用并注明出处。
- 如需在其它项目中使用该主题，请先联系原作者获得授权。

## 主题附带的字体

| 字体 | 用途 | 许可 |
| --- | --- | --- |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | 等宽字体 | SIL Open Font License 1.1，全文见 `renderer/builtin-themes/morandi/morandigarden/OFL.txt` |
| [阿里巴巴普惠体 3.0](https://fonts.alibabagroup.com/) | 中文正文字体 | 阿里妈妈发布的免费商用字体，遵循其官方授权条款 |

## 用户导入的主题

用户通过「导入主题」功能添加的 Typora 主题与字体仅保存在本机 `%APPDATA%\简记\themes`，不随仓库分发，版权归各自作者所有。
