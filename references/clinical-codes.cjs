// 模型提示、构建校验和浏览器只使用这一套固定值。缺失与病历明确记载的 TX、NX、MX 分开。
const clinicalCodes = (() => {
  const pending = '待确认';
  const choices = (...values) => [pending, ...values];
  const type = choices('cTNM', 'pTNM', 'ycTNM', 'ypTNM', 'rTNM', 'rcTNM', 'rpTNM', 'TNM');
  const commonGroups = ['0期','Ⅰ期','ⅠA期','ⅠB期','Ⅱ期','ⅡA期','ⅡB期','Ⅲ期','ⅢA期','ⅢB期','ⅢC期','Ⅳ期'];
  const standard = {
    type,
    t: choices('TX','T0','Tis','T1','T1a','T1b','T2','T3','T4','T4a','T4b'),
    n: choices('NX','N0','N1','N2','N3'),
    m: choices('M0','M1','MX'),
    group: choices(...commonGroups),
  };
  // 本次以乳腺癌为主。其他癌种切换各自的常用固定选项，不沿用乳腺癌分子分型。
  const staging = {
    '乳腺癌': {
      ...standard,
      t: choices('TX','T0','Tis','Tis(DCIS)','Tis(Paget)','T1','T1mi','T1a','T1b','T1c','T2','T3','T4','T4a','T4b','T4c','T4d'),
      n: choices('NX','N0','N0(sn)','N0(i−)','N0(i+)','N0(mol−)','N0(mol+)','N1','N1mi','N1mi(sn)','N1a','N1a(sn)','N1b','N1c','N2','N2a','N2b','N3','N3a','N3b','N3c'),
      m: choices('M0','cM0(i+)','M1','MX'),
    },
    '胃癌': { ...standard, n: choices('NX','N0','N1','N2','N3','N3a','N3b') },
    '肺癌': {
      ...standard,
      t: choices('TX','T0','Tis','T1','T1mi','T1a','T1b','T1c','T2','T2a','T2b','T3','T4'),
      n: choices('NX','N0','N1','N2','N2a','N2b','N3'),
      m: choices('M0','M1','M1a','M1b','M1c','M1c1','M1c2','MX'),
      group: choices(...commonGroups,'ⅠA1期','ⅠA2期','ⅠA3期','ⅣA期','ⅣB期'),
    },
    '肝癌': {
      ...standard, t: choices('TX','T0','T1','T1a','T1b','T2','T3','T4'), n: choices('NX','N0','N1'),
      group: choices('Ⅰ期','ⅠA期','ⅠB期','Ⅱ期','Ⅲ期','ⅢA期','ⅢB期','Ⅳ期','ⅣA期','ⅣB期'),
    },
    '宫颈癌': {
      ...standard,
      t: choices('TX','T0','T1','T1a','T1a1','T1a2','T1b','T1b1','T1b2','T1b3','T2','T2a','T2a1','T2a2','T2b','T3','T3a','T3b','T4'),
      n: choices('NX','N0','N1','N2'),
      group: choices('Ⅰ期','ⅠA期','ⅠA1期','ⅠA2期','ⅠB期','ⅠB1期','ⅠB2期','ⅠB3期','Ⅱ期','ⅡA期','ⅡA1期','ⅡA2期','ⅡB期','Ⅲ期','ⅢA期','ⅢB期','ⅢC期','ⅢC1期','ⅢC2期','Ⅳ期','ⅣA期','ⅣB期'),
    },
  };
  const molecular = {
    '乳腺癌': choices('Luminal A 型','Luminal B 型（HER2 阴性）','Luminal B 型（HER2 阳性）','HER2 过表达型','三阴性','其他'),
    '胃癌': choices('EBV 阳性型','微卫星不稳定型','基因组稳定型','染色体不稳定型','其他'),
    '肺癌': choices('EGFR 突变型','ALK 融合型','ROS1 融合型','KRAS 突变型','BRAF 突变型','RET 融合型','MET 异常型','其他'),
    '肝癌': choices('增殖型','非增殖型','其他'),
    '宫颈癌': choices('HPV 相关型','HPV 非相关型','其他'),
  };
  const pathology = {
    '乳腺癌': choices('浸润性癌（非特殊型）','浸润性小叶癌','导管原位癌','小叶原位癌','导管原位癌伴微浸润','黏液癌','小管癌','乳头状癌','化生性癌','浸润性癌（未特指）','转移性癌','其他'),
    '胃癌': choices('腺癌','管状腺癌','乳头状腺癌','黏液腺癌','低黏附性癌','印戒细胞癌','混合型腺癌','神经内分泌癌','其他'),
    '肺癌': choices('腺癌','鳞状细胞癌','小细胞癌','大细胞癌','腺鳞癌','非小细胞癌（未特指）','其他'),
    '肝癌': choices('肝细胞癌','肝内胆管癌','混合型肝细胞癌-胆管癌','其他'),
    '宫颈癌': choices('鳞状细胞癌','腺癌','腺鳞癌','小细胞神经内分泌癌','其他'),
  };
  function options(cancer) {
    if (!Object.hasOwn(staging, cancer)) throw new Error('请选择支持的癌种');
    return {
      stage: staging[cancer],
      subtype: { site: choices('原发灶','转移灶','复发灶'), molecular: molecular[cancer], pathology: pathology[cancer] },
    };
  }
  const blank = part => part === 'stage' ?
    { type: pending, t: pending, n: pending, m: pending, group: pending } :
    { site: pending, molecular: pending, pathology: pending };
  function validRows(rows, fields) {
    return Array.isArray(rows) && rows.length > 0 && rows.every(row =>
      row && typeof row === 'object' && Object.keys(row).length === Object.keys(fields).length &&
      Object.entries(fields).every(([key, values]) => Object.hasOwn(row, key) && values.includes(row[key])));
  }
  // 构建和页面加载使用同一份来源与结构化选项校验。
  function validDraft(draft, cancer, facts) {
    if (!Object.hasOwn(staging, cancer) || !draft || Object.keys(draft).sort().join(',') !== 'stage,subtype') return false;
    const ids = new Set(facts.map(f => f.id));
    const fields = options(cancer);
    return Object.keys(fields).every(key => {
      const part = draft[key];
      return part && Object.keys(part).sort().join(',') === 'factIds,rows' && validRows(part.rows, fields[key]) &&
        Array.isArray(part.factIds) && part.factIds.every(id => ids.has(id)) &&
        new Set(part.factIds).size === part.factIds.length &&
        (part.factIds.length > 0 || part.rows.every(row => Object.values(row).every(v => v === pending)));
    });
  }
  // 展示和原有字符串导出都从字段生成，不能用期别反推 TNM，也不把空的 M 补成 M0。
  function format(part, rows) {
    return rows.map(row => {
      if (part === 'subtype') {
        const prefix = row.site !== pending && (rows.length > 1 || row.site !== '原发灶') ? row.site + ' · ' : '';
        return prefix + '分子分型 ' + row.molecular + '，病理类型 ' + row.pathology;
      }
      const { type, t, n, m, group } = row;
      const prefix = type === pending ? '' : type.replace(/TNM$/, '');
      const code = [t, n, m].filter(v => v !== pending).join('');
      const value = code ? (t !== pending ? prefix : '') + code : '';
      return [t === pending && type !== pending ? type : '', value, group === pending ? '' : group].filter(Boolean).join(' ') || pending;
    }).join(' / ');
  }
  return { pending, options, blank, validRows, validDraft, format };
})();

if (typeof module !== 'undefined') module.exports = clinicalCodes;
