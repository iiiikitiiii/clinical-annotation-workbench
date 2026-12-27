// 模板只提供通用安全核对项。患者的决策条件由治疗阶段的分支维护。
// 安全要点是供医生核对的检查项，不设患者检查结果、停药阈值或个体剂量。
{
  const sources = {
    surgery: 'https://www.cancer.gov/types/breast/treatment/surgery',
    nodes: 'https://www.cancer.gov/about-cancer/diagnosis-staging/staging/sentinel-node-biopsy-fact-sheet',
    rebuild: 'https://www.cancer.gov/types/breast/treatment/surgery/breast-reconstruction',
    endocrine: 'https://www.cancer.gov/types/breast/treatment/hormone-therapy',
    rt: 'https://www.cancer.gov/types/breast/treatment/radiation',
    chemo: 'https://www.eviq.org.au/medical-oncology/breast/neoadjuvant-adjuvant/24-breast-adjuvant-tc-docetaxel-and-cyclophospham',
    taxane: 'https://www.eviq.org.au/medical-oncology/breast/neoadjuvant-adjuvant/153-breast-adjuvant-paclitaxel-weekly-and-trastuzu',
    oxali: 'https://www.eviq.org.au/clinical-resources/side-effect-and-toxicity-management/neurological-and-sensory/1743-anti-cancer-drug-induced-peripheral-neuropath',
    thp: 'https://www.eviq.org.au/medical-oncology/breast/metastatic/1596-breast-metastatic-docetaxel-pertuzumab-and-t',
    ec: 'https://www.eviq.org.au/medical-oncology/breast/neoadjuvant-adjuvant/3913-breast-adjuvant-ec-d-epirubicin-and-cyclopho',
    tchp: 'https://www.eviq.org.au/getmedia/e90421d2-c87e-48b5-b18b-a58e4eb966a4/ID-3736-Breast-neoadjuvant-TCHP-DOCEtaxel-cARBOplatin-trastuzumab-and-pERTUZumab-protocol-and-PI.pdf.aspx#page=7',
    immune: 'https://www.eviq.org.au/clinical-resources/side-effect-and-toxicity-management/immunological/3549-immunotherapy-blood-test-monitoring-recommend',
    tdm: 'https://www.eviq.org.au/medical-oncology/breast/neoadjuvant-adjuvant/3813-breast-adjuvant-trastuzumab-emtansine',
    tdxd: 'https://www.eviq.org.au/medical-oncology/breast/metastatic/4150-breast-metastatic-trastuzumab-deruxtecan',
    ribo: 'https://www.eviq.org.au/medical-oncology/breast/metastatic/3379-breast-metastatic-ribociclib',
    abema: 'https://www.ema.europa.eu/en/documents/product-information/verzenios-epar-product-information_en.pdf#page=4',
    cap: 'https://www.eviq.org.au/medical-oncology/breast/metastatic/37-breast-metastatic-capecitabine-weight-based-do',
    sg: 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2024/761115s058lbl.pdf#page=6',
    otherRT: 'https://www.cancer.gov/about-cancer/treatment/types/radiation-therapy/side-effects',
    platinum: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=508496cb-3441-46b3-a4fe-e0d440e6adc6',
    s1: 'https://www.ema.europa.eu/en/documents/product-information/teysuno-epar-product-information_en.pdf',
    egfr: 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2026/208065s035s036lbl.pdf#page=6',
    lenva: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=f4bedd21-efde-44c6-9d9c-b48b78d7ed1e',
    tace: 'https://www.radiologyinfo.org/en/info/chemoembol',
    vegf: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=0a562b4e-67ce-4bab-852c-d9ee71e55fb8',
  };
  function safety(ref, baseline, monitor) {
    return { ref: sources[ref], baseline, monitor };
  }
  const breast = CANCER_CFG['乳腺癌'].templates;
  // 仅适用于本批模板所选剂型，按 eviQ 对应方案和药品资料核对。
  // 不对手工新增的同名药物推断给药途径，不据此填入个人剂量。
  const breastRoutes = {
    '表柔比星': '静脉给药', '多柔比星': '静脉给药', '环磷酰胺': '静脉输注',
    '多西他赛': '静脉输注', '紫杉醇': '静脉输注', '卡铂': '静脉输注',
    '曲妥珠单抗': '静脉输注', '帕妥珠单抗': '静脉输注', '帕博利珠单抗': '静脉输注',
    '恩美曲妥珠单抗': '静脉输注', '德曲妥珠单抗': '静脉输注', '戈沙妥珠单抗': '静脉输注',
    '他莫昔芬': '口服', '来曲唑': '口服', '依西美坦': '口服', '瑞波西利': '口服',
    '阿贝西利': '口服', '卡培他滨': '口服', '氟维司群': '肌内注射', '戈舍瑞林': '皮下植入',
  };
  const surgery = safety('surgery', '核对病灶范围、切除部位和手术风险', '切口愈合、感染、积液和疼痛');
  const axilla = safety('nodes', '核对腋窝评估、既往手术和上肢情况', '切口、肩关节活动及上肢淋巴水肿');
  const radiation = safety('rt', '核对术式、既往照射范围及心肺受量', '皮肤反应、疲劳及呼吸道症状');
  const anthracycline = safety('ec', '血常规、肝肾功能、心功能及既往蒽环类暴露', '血细胞计数、感染征象、心脏症状及周围神经症状');
  const her2 = safety('tchp', '心功能、血常规和肝肾功能', '左室射血分数、输注反应、腹泻和血细胞计数');
  const ai = safety('endocrine', '绝经状态、骨健康和骨折风险', '骨密度变化、关节症状及潮热');
  function breastTemplate(name, checks) {
    const tpl = breast.find(t => t.name === name);
    if (!tpl || tpl.checks || !checks.ref) throw new Error('乳腺癌模板定义不一致 ' + name);
    for (const drug of tpl.drugs || []) {
      drug['给药途径'] ??= breastRoutes[drug['药物名称']];
      if (!drug['给药途径']) throw new Error('乳腺癌模板需核对给药途径 ' + name);
    }
    tpl.checks = checks;
  }
  breastTemplate('保乳术', surgery);
  breastTemplate('保乳术＋前哨淋巴结活检', axilla);
  breastTemplate('单纯乳房切除术', surgery);
  breastTemplate('全乳切除术＋前哨淋巴结活检', axilla);
  breastTemplate('乳腺癌改良根治术', axilla);
  breastTemplate('前哨淋巴结活检（SLNB）', axilla);
  breastTemplate('腋窝淋巴结清扫术（ALND）', axilla);
  breastTemplate('保留乳头乳晕的乳房切除术＋即刻重建',
    safety('rebuild', '核对乳头乳晕受累情况、重建方式和放疗计划', '皮瓣血供、切口愈合和感染'));

  breastTemplate('EC→T 新辅助化疗', anthracycline);
  breastTemplate('TCbHP（TCHP）新辅助治疗', her2);
  breastTemplate('帕博利珠单抗＋PCb→AC 化疗',
    safety('immune', '血常规、肝肾功能、甲状腺功能及免疫相关病史', '血细胞计数、甲状腺功能及免疫相关不良反应'));
  breastTemplate('AC→T 辅助化疗', anthracycline);
  breastTemplate('TC 辅助化疗',
    safety('chemo', '血常规、肝肾功能及既往过敏史', '粒细胞计数、感染征象、周围神经症状及水肿'));
  breastTemplate('内分泌治疗（AI）', ai);
  breastTemplate('他莫昔芬辅助内分泌治疗',
    safety('endocrine', '血栓病史和妇科病史', '异常阴道出血、血栓相关症状及潮热'));
  breastTemplate('卵巢功能抑制＋依西美坦', ai);
  breastTemplate('TH 辅助治疗',
    safety('taxane', '心功能、血常规、肝功能及既往神经症状', '心功能、血细胞计数、输注反应和周围神经症状'));
  breastTemplate('T-DM1 术后强化治疗',
    safety('tdm', '血小板计数、肝功能和心功能', '血小板、肝功能、出血征象和心功能'));
  for (const name of ['术后辅助放疗', '保乳术后全乳放疗']) {
    breastTemplate(name, radiation);
  }
  breastTemplate('全乳切除术后胸壁放疗', radiation);
  breastTemplate('来曲唑＋瑞波西利',
    safety('ribo', '血常规、肝功能、心电图及电解质', '中性粒细胞计数、肝功能和 QT 间期'));
  breastTemplate('氟维司群＋阿贝西利',
    safety('abema', '血常规、肝功能、排便情况及血栓病史', '腹泻、血细胞计数、肝功能和血栓相关症状'));
  breastTemplate('THP 双靶联合化疗', { ...her2, ref: sources.thp });
  breastTemplate('德曲妥珠单抗（T-DXd）',
    safety('tdxd', '既往肺部病史、呼吸症状、心功能及血常规', '新发咳嗽、呼吸困难、发热及间质性肺病相关表现'));
  breastTemplate('卡培他滨单药化疗',
    safety('cap', '肾功能、血常规及既往氟嘧啶类耐受情况', '手足综合征、腹泻、黏膜反应及血细胞计数'));
  breastTemplate('戈沙妥珠单抗（SG）',
    safety('sg', '血常规、排便情况和既往治疗史', '中性粒细胞减少、发热、腹泻及输注反应'));

  // 其余癌种保留原卡片的证据值，未提供可定位的指南条款时不代填出处。
  const oxali = safety('oxali', '血常规、肝肾功能及周围神经症状', '血细胞计数、恶心、腹泻及感觉异常');
  const platinum = safety('platinum', '肾功能、血常规和电解质', '肾功能、电解质、血细胞计数及消化道反应');
  const immune = safety('immune', '血常规、肝肾功能、甲状腺功能及免疫相关病史', '血细胞计数、甲状腺功能、肠道及呼吸道症状');
  const pelvic = safety('otherRT', '既往盆腔照射及肠道、泌尿系统情况', '肠道反应、排尿症状、皮肤反应和疲劳');
  function profile(cancer, name, checks) {
    const tpl = CANCER_CFG[cancer].templates.find(t => t.name === name);
    if (!tpl || tpl.checks || !checks.ref) throw new Error('方案模板定义不一致 ' + cancer + name);
    tpl.checks = checks;
  }
  profile('胃癌', 'XELOX 辅助化疗', oxali);
  profile('胃癌', 'SOX 辅助化疗', { ...oxali, baseline: '体表面积与剂量、' + oxali.baseline });
  profile('胃癌', '替吉奥单药', safety('s1', '体表面积与剂量、血常规、肾功能及既往氟嘧啶类耐受情况', '血细胞计数、腹泻和口腔黏膜反应'));
  profile('胃癌', '术后辅助放疗', safety('otherRT', '既往照射范围及消化道情况', '恶心、呕吐、腹泻和疲劳'));
  profile('肺癌', 'EGFR-TKI 一线', safety('egfr', '肺部情况、心电图及合并用药', '呼吸道症状、心脏症状及 QT 间期'));
  profile('肺癌', '含铂双药化疗', platinum);
  profile('肺癌', '免疫联合化疗', immune);
  profile('肺癌', '术后辅助放疗', safety('otherRT', '既往胸部照射及心肺情况', '咳嗽、气短、吞咽不适和皮肤反应'));
  profile('肝癌', '仑伐替尼靶向', safety('lenva', '实际体重与剂量、血压、尿蛋白、肝肾功能', '血压、尿蛋白、肝功能和腹泻'));
  profile('肝癌', '免疫联合靶向', safety('vegf', '出血风险、血压、尿蛋白及免疫相关病史', '出血征象、血压、尿蛋白及免疫相关不良反应'));
  profile('肝癌', 'TACE 介入', safety('tace', '肝肾功能、凝血功能和对比剂过敏史', '疼痛、发热、恶心及肝功能变化'));
  profile('肝癌', '术后辅助放疗', safety('otherRT', '既往照射、肝功能及照射范围', '消化道反应、疲劳和肝功能变化'));
  profile('宫颈癌', '同步放化疗', safety('platinum', '肾功能、电解质、血常规及既往盆腔照射', '肾功能、血细胞计数、肠道及泌尿系统反应'));
  profile('宫颈癌', '新辅助化疗', safety('oxali', '血常规、肾功能和周围神经症状', '血细胞计数、感觉异常和消化道反应'));
  profile('宫颈癌', '免疫联合化疗（复发/转移）', immune);
  profile('宫颈癌', '术后辅助放疗', pelvic);
}
