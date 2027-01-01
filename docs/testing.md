# 验证与接入

Node 24 与 npm。仓库已附带 bundle.js 和第三方许可，回归无需安装依赖。独立运行 `npm run regression`。基线位于 tests/regression/baseline.json，报告写入 .regression/report.json。核对 PASS、零缺失、零新增、零重复和零失败。审查断言变化后才手动维护基线。运行 `npm pack --offline --ignore-scripts --json` 核对实际包。

重新构建时，提供 esbuild 0.27.2 和含 @deepseek-ai/dsh-typert-protocol 0.4.0-rc.2、zod 4.6.6 的依赖目录。命令为 `node build.mjs <esbuild模块绝对路径> <node_modules绝对路径>`。运行期服务由 DSH 提供。可选执行 `node tests/browser.mjs <esbuild模块绝对路径> <Chrome可执行文件>`，在 .scratch 独立配置中使用合成图片与模拟响应，验证实际 Canvas、IndexedDB、300 px 侧栏和八语切换。该项独立于常规回归。

## 主控隔离验收

在隔离 Web 或桌面端启用本包，检查 photo_desk。不同会话应各有独立视图。按下面示例操作，每次写入都替换为最新 view，照片 id 取自 photos，组标识取自 group。

```json
{"op":"open"}
{"op":"read"}
{"op":"compare","left":"A","right":"B","view":"V"}
{"op":"swap","view":"V"}
{"op":"zoom","zoom":2,"x":0.4,"y":0.6,"view":"V"}
{"op":"retake","id":"C","reference":"A","view":"V"}
{"op":"recommend","id":"C","view":"V"}
{"op":"select","id":"A","view":"V"}
{"op":"note","id":"A","text":"用户在对话中明确提供的原话","view":"V"}
{"op":"save","view":"V"}
{"op":"new","view":"V"}
{"op":"reopen","group":"G","view":"V"}
{"op":"withdraw","id":"A","view":"V"}
{"op":"remove","id":"C","view":"V"}
{"op":"delete","view":"V"}
{"op":"close","view":"V"}
```

有未保存修改时，只有用户明确同意放弃才可在 new、reopen、close 传入布尔值 `discard: true`。未提交输入先在侧栏处理。

只用合成图。先导入红蓝绿三图，确认此时模型没有收到图片。在支持 image 且活动的会话中点核对模型，检查提供方和模型。只勾选前两张，填写「比较颜色并推荐蓝色」，点击单次发送。核实出站只有两张、顺序正确、没有第三图和旧会话内容、没有可调用工具。响应应为 JSON，例如 `{"pick":2,"reason":"第二张是蓝色"}`。检查推荐须先采纳，且本人选择不变。普通聊天追问应无前述图像。重新核对 A 后切到 B 再提交，B 收到零份旧图。再测取消、迟到响应与错误无自动重发。宿主附件库会保留副本。记录宿主版本、适配器、调用次数、设备、语言、主题、宽度、观察结果与未覆盖项，避免记录原始请求或凭据。
