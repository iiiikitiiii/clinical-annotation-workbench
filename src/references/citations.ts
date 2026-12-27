import type { Basis, Reference } from '../types';

// 手动引用的实际版本只用于核对出处，不改变当前的预置目录。只匹配资料类型和全名，
// 避免把病例输入拼成外部链接，或把旧版条款指向同系列新版指南。
const citations: Reference[] = [
  {
    type: 'guideline', name: 'ASCO 早期乳腺癌辅助治疗生物标志物指南更新（2022）',
    url: 'https://pubmed.ncbi.nlm.nih.gov/35439025/',
  },
  {
    type: 'guideline', name: 'NICE NG101 早期和局部晚期乳腺癌诊断与管理',
    url: 'https://www.nice.org.uk/guidance/ng101/chapter/Recommendations',
  },
  {
    type: 'guideline', name: 'CSCO 乳腺癌诊疗指南（2024 年版，英文版）',
    url: 'https://tbcr.amegroups.org/article/view/88697/html',
  },
  {
    type: 'guideline', name: 'ASCO/CAP 乳腺癌雌激素和孕激素受体检测指南更新（2020）',
    url: 'https://www.cap.org/cap-guidelines/estrogen-and-progesterone-receptor-testing-in-breast-cancer-guideline-update/',
  },
  {
    type: 'guideline', name: 'CAP/NSH 外科病理蜡块和切片统一标识指南（2015）',
    url: 'https://pubmed.ncbi.nlm.nih.gov/25897820/',
  },
  {
    type: 'consensus', name: 'ASCO 抗肿瘤治疗前乙肝筛查和管理临床意见更新（2020）',
    url: 'https://ascopubs.org/doi/full/10.1200/JCO.20.01757',
  },
  {
    type: 'research', name: 'AJR 专家组综述《肿瘤患者肺结节的管理》（2021）',
    url: 'https://pubmed.ncbi.nlm.nih.gov/33355489/',
  },
  {
    type: 'other', name: '美国国家癌症研究所《乳腺癌治疗 PDQ》专业版',
    url: 'https://www.cancer.gov/types/breast/hp/breast-treatment-pdq',
  },
  {
    type: 'other', name: '德曲妥珠单抗 ENHERTU 美国 FDA 说明书（2025 年 1 月）',
    url: 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2025/761139s032s035lbl.pdf',
  },
  {
    type: 'other', name: '曲妥珠单抗 Herceptin 150 mg 英国药品特性概要（SmPC）',
    url: 'https://www.medicines.org.uk/emc/product/3856/smpc',
  },
  {
    type: 'guideline', name: 'ASCO 成人癌症患者化疗相关周围神经病变指南更新（2020）',
    url: 'https://doi.org/10.1200/JCO.20.01399',
  },
  {
    type: 'research', name: '化疗后闭经与卵巢功能评估（2013）',
    url: 'https://pubmed.ncbi.nlm.nih.gov/23688389/',
  },
];

export function citedReference(basis: Basis, preset: Reference[]) {
  const matches = (item: Reference) => item.type === basis.type && item.name === basis.name;
  return preset.find(matches) ?? citations.find(matches);
}
