// 构建校验和浏览器共用场景与路径的对应关系。阶段是供医生编辑的提纲，不预设方案或完成状态。
const breastPathTemplates = [
  { scenario: '术后辅助', name: '术后辅助治疗', stages: ['手术', '辅助化疗/内分泌', '辅助放疗', '随访'] },
  { scenario: '术前新辅助', name: '新辅助治疗', stages: ['术前新辅助', '手术', '术后辅助', '随访'] },
  { scenario: '复发/转移', name: '复发/转移线序治疗', stages: ['一线治疗', '二线治疗', '三线及后线', '最佳支持'] },
  { scenario: '手术治疗', name: '手术评估与决策', stages: ['术前评估', '手术意愿与决策', '后续安排'] },
  { scenario: '维持治疗', name: '维持治疗', stages: ['维持治疗评估', '维持治疗', '疗效复评'] },
  { scenario: '观察随访', name: '观察随访', stages: ['随访计划', '随访复评', '后续安排'] },
  { scenario: '初诊评估', name: '初诊评估与治疗决策', stages: ['病理与分期核对', '初始治疗决策', '后续评估'] },
];

if (typeof module !== 'undefined') module.exports = breastPathTemplates;
