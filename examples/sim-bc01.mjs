// 本例中的病历和标注均为虚构。文件清单固定来源编号，编译时逐条校对原文。
export const simulationId = 'sim-bc01';
export const simulationFiles = [
  '2024-07-22_右乳穿刺病理及免疫组化.html',
  '2024-07-29_治疗前评估记录.html',
  '2025-01-02_新辅助化疗小结.html',
  '2025-01-10_乳腺 MRI 疗效复评.html',
  '2025-01-23_保乳手术记录.html',
  '2025-01-30_新辅助治疗后手术病理.html',
  '2025-02-21_术后辅助治疗门诊.html',
];

function extractFacts(reports) {
  const facts = [];
  function fact(source, type, verbatim, text, status = 'confirmed') {
    const report = reports[source - 1];
    const id = 'F' + String(facts.length + 1).padStart(3, '0');
    if (!report?.html.includes(verbatim)) throw Error('模拟病例 ' + id + ' 无法匹配原文');
    // 文书里的结果状态与标注者的校验进度分开，示例不代替医生点击确认。
    facts.push({ id, type, text, status, action: 'pending', reportId: report.id,
      src: report.title, reportSection: 0, verbatim, report_usage: 'explicit' });
  }
  fact(1, '病理', '右乳浸润性癌（非特殊型），组织学 3 级。', '右乳穿刺为浸润性癌（非特殊型），组织学 3 级。');
  fact(1, '分子/IHC', 'ER 85% 强阳性，PR 10% 阳性，HER2 1+，Ki-67 约 45%。', '穿刺标本 ER 85% 强阳性，PR 10% 阳性，HER2 1+，Ki-67 约 45%。');
  fact(1, '分子/IHC', '替代分型为 Luminal B 型（HER2 阴性）。', '穿刺报告给出的免疫组化替代分型为 Luminal B 型（HER2 阴性）。');
  fact(2, '人口学', '女性，47 岁。化疗前月经规律，未行卵巢手术。', '治疗前 47 岁女性，月经规律，无卵巢手术史。');
  fact(2, '影像', 'MRI 最大径 36 mm。查体及超声未发现可疑腋窝淋巴结，分期检查未见远处转移。', '治疗前右乳病灶 36 mm，未发现可疑腋窝淋巴结或远处转移。');
  fact(2, '评估', '治疗前临床分期 cT2N0M0，解剖分期 ⅡA 期。', '治疗前记录为 cT2N0M0，解剖分期 ⅡA 期。');
  fact(3, '治疗', '2024-08-06 至 10-08 完成 AC 4 周期。每周期第 1 天静脉给予多柔比星 60 mg/m²、环磷酰胺 600 mg/m²，每 21 天一周期。', '2024 年 8–10 月完成 4 周期 AC，每 21 天一次，多柔比星 60 mg/m² 联合环磷酰胺 600 mg/m²。');
  fact(3, '治疗', '2024-10-29 至 12-31 序贯多西他赛 4 周期，每周期第 1 天静脉给予 75 mg/m²，每 21 天一周期。', '2024 年 10–12 月序贯多西他赛 75 mg/m²，每 21 天一次，共 4 周期。');
  fact(3, '症状', '多西他赛第 3 周期后出现双侧指尖麻木，未诉疼痛。', '多西他赛第 3 周期后出现双侧指尖麻木，无疼痛。');
  fact(4, '影像', '右乳靶病灶最大径由 36 mm 缩小至 16 mm，未见新病灶。', '化疗后 MRI 示右乳靶病灶由 36 mm 缩小至 16 mm，无新病灶。');
  fact(4, '评估', '按 RECIST 1.1 评价为部分缓解（PR）。', '2025-01-10 MRI 报告评价为部分缓解（PR）。');
  fact(5, '手术', '行右乳保乳切除术及右侧前哨淋巴结活检，术中在瘤床留置银夹。', '2025-01-23 行右乳保乳切除及前哨淋巴结活检，瘤床留置银夹。');
  fact(6, '病理', '瘤床内残余浸润性癌灶最大径 12 mm，可见治疗反应，未达到病理完全缓解。', '术后病理见残余浸润癌 12 mm，未达到病理完全缓解。');
  fact(6, '病理', '各切缘阴性，右腋前哨淋巴结 0/4 枚见转移。未见脉管癌栓。', '切缘阴性，右腋 4 枚前哨淋巴结均未见转移，无脉管癌栓。');
  fact(6, '病理', '新辅助治疗后病理分期为 ypT1cN0(sn)。本标本未评估远处转移。', '术后病理分期 ypT1cN0(sn)，本次标本未评估 M。');
  fact(7, '体能状态', '右乳切口已愈合，右上肢可举过头顶，ECOG 0 分。尚未开始术后放疗或内分泌治疗。', '术后切口已愈合，右上肢可上举，ECOG 0 分，尚未开始放疗或内分泌治疗。');
  fact(7, '症状', '双侧指尖仍有轻度麻木，无疼痛，扣纽扣和持筷不受影响。未做专门的周围神经查体。', '术后仍有轻度双侧指尖麻木，无痛，不影响扣纽扣和持筷，未做专项神经查体。');
  fact(7, '既往史', '自 2024 年 9 月起未再行经，既往未使用卵巢功能抑制药物。', '化疗期间自 2024 年 9 月起停经，既往未使用卵巢功能抑制药物。');
  fact(7, '实验室', '今日已采血检查雌二醇（E2）和促卵泡激素（FSH），报告待回。', '2025-02-21 已采血查 E2 和 FSH，结果待回。', 'pending_result');
  fact(7, '评估', '尚未完成双能 X 线骨密度检查。外院记录未载脆性骨折史，本次未就此追问。', '尚未做骨密度检查，脆性骨折史也未核实。', 'not_done');
  return facts;
}

const csco = (location, level) => ({
  type: 'guideline', name: 'CSCO 乳腺癌诊疗指南（2024 年版，英文版）', location, ...(level && { level }),
});
const nice = location => ({ type: 'guideline', name: 'NICE NG101 早期和局部晚期乳腺癌诊断与管理', location });
const ovarianEvidence = () => ({
  type: 'research', name: '化疗后闭经与卵巢功能评估（2013）', location: '月经史与激素水平的比较，PMID 23688389',
});

function clinicalJudgments() {
  return [
    {
      id: 'J001', fixed: true, category: '目前诊断', certainty: '明确',
      text: '右乳癌新辅助化疗及保乳术后，切缘阴性，前哨淋巴结未见转移。',
      facts: ['F001', 'F002', 'F003', 'F005', 'F006', 'F012', 'F013', 'F014', 'F015'],
      reason: '穿刺病理明确类型和受体状态。治疗前按影像和查体记录临床分期，术后按残余灶及前哨淋巴结另记 yp 分期。手术标本没有远处转移的病理结论。',
      basis: { type: 'standard', name: 'AJCC 癌症分期手册（第 8 版）乳腺癌章节', location: 'NCI PDQ 表 2–5、8 · 临床和病理 TNM、解剖分期及治疗后分期说明' },
      gaps: [],
      clinicalByCancer: {
        乳腺癌: {
          stage: [
            { type: 'cTNM', t: 'T2', n: 'N0', m: 'M0', group: 'ⅡA期' },
            { type: 'ypTNM', t: 'T1c', n: 'N0(sn)', m: '待确认', group: '待确认' },
          ],
          subtype: [{ site: '原发灶', molecular: 'Luminal B 型（HER2 阴性）', pathology: '浸润性癌（非特殊型）' }],
          included: { stage: true, subtype: true },
          annotated: { stage: [['type', 't', 'n', 'm', 'group'], ['type', 't', 'n']], subtype: [['site', 'molecular', 'pathology']] },
        },
      },
    },
    {
      id: 'J002', fixed: true, category: '前序治疗', certainty: '明确',
      text: '2024 年 8–12 月完成新辅助 AC 4 周期（多柔比星 60 mg/m²、环磷酰胺 600 mg/m²）序贯多西他赛 75 mg/m² 4 周期，均每 21 天一周期。MRI 评估部分缓解。2025-01-23 行右乳保乳切除和前哨淋巴结活检，病理仍见残余浸润癌。',
      facts: ['F007', 'F008', 'F010', 'F011', 'F012', 'F013'],
      reason: '化疗小结记录了两段用药的剂量和周期，MRI、手术记录及病理报告分别记录了影像疗效、术式和术后结果。',
      gaps: [],
    },
    {
      id: 'J003', fixed: true, category: '下一治疗阶段', certainty: '明确',
      text: '进入术后辅助治疗阶段。安排放疗评估，同时核实卵巢功能和骨健康状况，确定内分泌方案。',
      facts: ['F002', 'F005', 'F012', 'F014', 'F016', 'F019', 'F020'],
      reason: '已完成保乳手术，切缘阴性，切口愈合。受体阳性支持讨论辅助内分泌治疗，具体选择仍取决于后续评估。',
      basis: csco('表 10 · 新辅助治疗后保乳术，cN0、ypN0'),
      additionalBases: [{ basis: csco('表 8、9 · 绝经后与绝经前的辅助内分泌治疗') }], gaps: [],
    },
    {
      id: 'J004', category: '疗效评估', certainty: '明确',
      text: '新辅助化疗后影像部分缓解，术后未达到病理完全缓解。',
      facts: ['F005', 'F010', 'F011', 'F013'],
      reason: '唯一靶病灶由 36 mm 缩至 16 mm，无新病灶，影像报告判为 PR。术后病理另见 12 mm 残余浸润灶。',
      basis: { type: 'standard', name: '实体瘤疗效评价标准（RECIST 1.1，2009）', location: '靶病灶疗效评价 · 部分缓解，DOI 10.1016/j.ejca.2008.10.026' }, gaps: [],
    },
    {
      id: 'J005', category: '耐受性评估', certainty: '倾向',
      text: '双侧指尖麻木倾向与既往多西他赛治疗相关。',
      facts: ['F008', 'F009', 'F017'],
      reason: '症状从多西他赛治疗期间开始，至本次门诊仍存在。缺少专项查体，其他原因尚未排除。',
      basis: { type: 'guideline', name: 'ASCO 成人癌症患者化疗相关周围神经病变指南更新（2020）', location: '化疗结束后持续的周围神经症状，DOI 10.1200/JCO.20.01399' },
      gaps: [{ id: 'J005-G1', item: '缺少神经查体和其他病因线索。', accept: '核对感觉分布、活动能力和既往病史，必要时请神经科评估。' }],
    },
    {
      id: 'J006', category: '治疗决策', certainty: '暂无法判断',
      text: '本次门诊暂无法判断是否已永久绝经。',
      facts: ['F004', 'F018', 'F019'],
      reason: '化疗前月经规律，化疗中开始停经。卵巢功能可能恢复，本次激素结果尚未回报。',
      basis: ovarianEvidence(),
      gaps: [{ id: 'J006-G1', item: '尚缺卵巢功能的连续评估。', accept: '结合月经史和动态激素结果，待专科确认后再选用相应方案。' }],
    },
  ];
}

function assessments() {
  return [
    {
      id: 'M001', item: '化疗后卵巢功能与绝经状态',
      insufficiency: '化疗后停经，E2 和 FSH 结果待回，单凭停经时间不能确认永久绝经。',
      decisionImpact: '结合月经史和必要的动态复查，决定是否需抑制卵巢功能，以及能否单用芳香化酶抑制剂。',
      basis: ovarianEvidence(),
    },
    {
      id: 'M002', item: '基线骨密度（DXA）',
      insufficiency: '本次尚未完成检查，缺少可比较的基线值。',
      decisionImpact: '与骨折史一并评估骨丢失风险，决定是否需要进一步干预和复查。',
      basis: nice('骨健康 · 接受芳香化酶抑制剂或卵巢功能抑制治疗前的骨密度评估'),
    },
    {
      id: 'M003', item: '既往低创伤性骨折史',
      insufficiency: '外院未记录，本次未询问，不能据此判为无骨折史。',
      decisionImpact: '补问骨折部位、受伤经过及时间，结合骨密度判断骨折风险。',
    },
  ];
}

const equal = (field, value) => ({ field, op: '等于', value, neg: false });

// 方案卡存放通用属性和依据，评估结果只写在所属分支。
function plan(id, text, type, subtype, basis, evidence, baseline, monitor, details = {}) {
  return {
    id, text, scenario: type === '观察与随访' ? '观察随访' : '术后辅助', plan_type: type, subtypes: [subtype],
    type_confirmed: true, details: { [type]: details }, drugs: [],
    facts: [], basedOn: [], basis, evidence, intent: '', tier: '', reasoning: '', contra: '',
    safetyCases: { plan: { baseline, monitor } }, safetyRules: [], safetyNotes: [],
  };
}

function endocrine(id, drug, combination, baseline, monitor) {
  const basis = combination
    ? csco('表 9 · 绝经前、淋巴结阴性伴高风险因素，等级对应卵巢功能抑制联合他莫昔芬', 'Ⅰ级推荐')
    : csco('表 8 · 绝经后、淋巴结阴性，芳香化酶抑制剂类', 'Ⅰ级推荐');
  const card = plan(id, drug + (combination ? '（联合用药）' : '（单药备选）'), '药物治疗', '内分泌治疗',
    basis, '1A',
    '核实受体、卵巢功能、骨健康及既往用药。', '复查用药依从性、耐受性和卵巢功能变化。');
  card.drugs.push({ safetyKey: 'drug-1', 药物名称: drug, 给药途径: drug === '戈舍瑞林' ? '皮下注射' : '口服' });
  card.safetyCases['drug-1'] = { baseline, monitor };
  return card;
}

function planCards() {
  const breastRT = () => csco('表 10 · 新辅助治疗后保乳术，cN0、ypN0，全乳照射可加瘤床补量', 'Ⅰ级推荐');
  return [
    plan('P001', '右乳全乳照射', '放射治疗', '外照射', breastRT(), '2A',
      '核对手术病理、切缘、患侧活动度和切口愈合情况。', '随访局部皮肤反应、疼痛及上肢活动。',
      { 放疗部位及靶区: '右侧全乳', 治疗时序: '保乳术后' }),
    plan('P002', '瘤床序贯加量', '放射治疗', '外照射', breastRT(), '2A',
      '核实瘤床位置、既往照射范围及累积剂量。', '复查局部皮肤反应，记录晚期纤维化及乳房外观变化。',
      { 放疗部位及靶区: '右乳原瘤床', 治疗时序: '全乳照射后序贯' }),
    endocrine('P003', '戈舍瑞林', true, '排除妊娠，确认是否需要抑制卵巢功能。', '关注潮热及月经恢复，必要时复查雌二醇。'),
    endocrine('P004', '他莫昔芬', true, '询问血栓病史和异常阴道出血，核对合并用药。', '关注血栓相关症状及异常阴道出血。'),
    endocrine('P005', '来曲唑', false, '单药使用前确认绝经，核对骨密度资料。', '留意关节痛和骨量变化。'),
    endocrine('P006', '阿那曲唑', false, '单药使用前确认绝经，评估骨折风险。', '了解关节症状、骨量变化及对日常活动的影响。'),
    plan('P007', '保乳术后随访', '观察与随访', '术后随访',
      nice('随访 · 乳腺影像和个体随访计划'), '',
      '核对手术范围、既往影像及仍存在的不适。', '随访乳腺局部变化、手部感觉和内分泌治疗耐受性。',
      { 随访项目: '双乳乳腺 X 线检查，门诊复查症状和治疗耐受性', 随访频率: '乳腺 X 线每年一次，症状按需提前复诊',
        持续时间: '年度影像随访 5 年后重新评估', 异常结果处理: '有新发肿块、异常影像或症状进展时提前评估。' }),
  ];
}

function treatment() {
  const use = (tier, facts, reasoning, adjustment) => ({ intent: '辅助', tier, facts, reasoning, adjustment });
  const result = (outcome_id, condition, planUses) => ({
    outcome_id, condition, groups: [[equal('M001', condition)]], plan_ids: Object.keys(planUses), planUses,
  });
  const ai = () => use('1A', ['F002', 'F014', 'F018', 'F019'], '仅在确认绝经后讨论单用芳香化酶抑制剂。', '结合骨健康、耐受性和患者意愿在两种药物中选一种。');
  const stages = [
    {
      id: 'PT001-S1', name: '保乳术后放疗', status: '当前', parallelStart: true, basedOn: ['J001', 'J003', 'J004'],
      decisionMode: '方案明确', plans: ['P001', 'P002'],
      planUses: {
        P001: use('2A', ['F005', 'F012', 'F014', 'F016'], '初诊和术后淋巴结均阴性，已行保乳术，切口已愈合。', '请放疗科核对体位及照射计划。'),
        P002: use('2A', ['F001', 'F004', 'F012', 'F013'], '结合年龄、组织学分级及残余灶，本例拟在全乳照射后加量。', '依据术中银夹和影像定位瘤床，补量纳入同一放疗计划。'),
      },
    },
    {
      id: 'PT001-S2', name: '辅助内分泌治疗', status: '当前', parallelStart: true, basedOn: ['J001', 'J003', 'J006'],
      decisionMode: '条件分支', plans: [],
      missingLinks: [{ missing_id: 'M001', seq: 2, assessment: true, branches: [
        result('B1', '确认卵巢功能仍在或已恢复', {
          P003: use('1A', ['F001', 'F002', 'F004', 'F005'], '绝经前且有高分级等风险因素时考虑卵巢功能抑制。', '与他莫昔芬联合，推荐等级针对这一组合。'),
          P004: use('1A', ['F001', 'F002', 'F014'], '受体阳性、淋巴结阴性，伴组织学 3 级。', '本分支联合卵巢功能抑制，先核对血栓风险。'),
        }),
        result('B2', '经动态评估确认已永久绝经', { P005: ai(), P006: ai() }),
      ] }],
    },
    {
      id: 'PT001-S3', name: '骨健康干预评估', status: '当前', parallelStart: true, basedOn: ['J003'],
      decisionMode: '方向未定', plans: [],
      missingLinks: ['M002', 'M003'].map(missing_id => ({ missing_id, seq: 0, assessment: true, branches: [] })),
    },
    {
      id: 'PT001-S4', name: '术后随访与耐受性复评', status: '后续', scenario: '观察随访', basedOn: ['J003', 'J005'],
      decisionMode: '方案明确', plans: ['P007'],
      planUses: { P007: { facts: ['F012', 'F017'], reasoning: '在常规保乳术后随访中继续记录指尖麻木变化。',
        adjustment: '近期先复查手部感觉和精细动作，症状加重时提前就诊。' } },
    },
  ];
  const id = 'PT001';
  const ref = task => ({ pid: id, sid: task.id });
  const path = {
    id, name: '术后辅助与随访', scenario: '术后辅助', stages,
    stageLinks: [{ from: 'PT001-S1', to: 'PT001-S4', type: '序贯', timing: '放疗后进入常规随访，内分泌治疗期间持续复评。' }],
    relations: [
      { id: 'RL001', type: 'sequential', stage_id: 'PT001-S1', plan_ids: ['P001', 'P002'], param: '全乳照射结束后加量' },
      { id: 'RL002', type: 'concurrent', stage_id: 'PT001-S2', missing_id: 'M001', outcome_id: 'B1', plan_ids: ['P003', 'P004'], param: '联合使用' },
      { id: 'RL003', type: 'alternative', stage_id: 'PT001-S2', missing_id: 'M001', outcome_id: 'B2', plan_ids: ['P005', 'P006'], param: '二选一' },
    ],
  };
  return {
    paths: [path],
    treatmentStages: stages.map((stage, i) => ({
      id: 'PH' + (i + 1), name: '', tasks: [ref(stage)], order: i < 3 ? 1 : 2,
    })),
  };
}

export function simulationSeed(reports) {
  return {
    id: simulationId, visitDate: '2025-02-21', machineReport: '', facts: extractFacts(reports),
    annotations: {
      cancer: '乳腺癌', scenario: '术后辅助', judgments: clinicalJudgments(), missingInformation: assessments(),
      existingIssues: [{
        id: 'C001', problem: '多西他赛治疗后持续双侧指尖麻木，目前无痛，手部精细动作保留。',
        action: '本次补做感觉和运动查体，询问其他可能病因，并提醒接触热源时注意保护手指。',
        management: '近期复诊记录麻木范围、疼痛和活动能力。如范围扩大、出现无力或影响日常活动，提前就诊并评估转神经科。',
        planIds: ['P007'],
      }],
      plans: planCards(), ...treatment(),
      pathway: { scenario: '', status: '', gates: [], stages: [], stageLinks: [], network: { entry: '', seq: 0, nodes: [], safety: [] } },
      negativeRubrics: [], checklist: [],
    },
  };
}
