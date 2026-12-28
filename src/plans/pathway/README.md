# 乳腺癌方案标注 V10.3

运行 `npm run demo` 生成 `output/虚拟病例标注练习.html`。病例 sim-bc01 使用本目录的预填路径，sim-bc02 和 sim-bc03 从空路径开始。模拟数据仅供练习。需要保留编辑结果时，请在切换病例或刷新前导出 JSON。

- `Pathway.tsx` 将工作台的临床结论、待补充事项、事实和草稿传给独立文档。离线演示内嵌编辑器，内网由同源的 `assets/pathway.js` 加载。部署时需一起更新静态资源和站点文件清单。
- `breast.ts` 提供练习预填和快捷模板。已有旧版方案、阶段或问题处置的非模拟病例继续使用原编辑器，暂不自动迁移。其他癌种保持原流程。
- `editor.js` 维护父子节点、分支、方案关系、优先级和结果依据。择一时，同一项目可有多个方案及多个首选。共同采用时，方案归属不同项目。紧急程度 P0 和首选互相独立。
- 共享草稿的 `annotations.treatment103` 同时保留编辑现场和导出结构。整例 JSON 的 `treatment_path` 是完整路径，节点用 `id` 和 `parent` 连接。具体方案、观察随访、其他处置的依据在 `decision_basis`。管理类干预使用 `clinical_problem_refs`。明确无需处理的分支带有 `branch_result=continue`。
- `src/engine/pathway103.js` 将结果映射到工作台的 `plans` 和阶段索引。通过 `plans[].node_id` 对应原节点。复杂分支、同步、跳转及共同采用以完整树为准，避免把同阶段不同分支误读成同时适用。Rubric 输入沿用原有事实过滤规则。

回归检查依次运行 `npm run build:app`、`npm run demo`、`npm test` 和 `npm run test:e2e -- pathway103`。这些检查无需真实病例。
