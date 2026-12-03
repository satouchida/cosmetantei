import { KnownIngredient, ReferenceLink } from '../types';

/**
 * 既知成分の辞書。リスク度と説明文は出典（sources）と照合済み。
 * 項目を直すときは出典を確かめて sources と reviewedAt を更新する（手順: docs/plans/ingredient-db-audit.md）
 */

const REVIEWED = '2026-10-12';
/** お店の商品の成分表示に多い成分を足した日（紫外線吸収剤・散乱剤 等。docs/plans/alternative-recommendations.md） */
const REVIEWED_2026_10_18 = '2026-10-18';
/** 香料の別名にカタカナの「フレグランス」「パルファム」を足した日 */
const REVIEWED_2026_11_19 = '2026-11-19';
/** 2026-12-03：よく使う保湿剤の評価（docs/plans/small-data-fixes.md「Step 1」） */
const REVIEWED_2026_12_03 = '2026-12-03';

const UV_ABSORBER_ADVICE =
  '肌が敏感な時期は刺激を感じることがあります。日焼け止めで赤みやかゆみが出たことがある場合は、紫外線吸収剤を使わない「ノンケミカル」の製品と比べてみてください。';
const UV_SCATTERER_ADVICE =
  '紫外線吸収剤を使わない「ノンケミカル」の日焼け止めに使われる成分で、刺激になりにくい成分です。';

const REF = {
  euCosmetics: {
    title: 'Regulation (EC) No 1223/2009 on cosmetic products (Annexes II–VI)',
    url: 'https://eur-lex.europa.eu/eli/reg/2009/1223/oj',
  },
  euFragranceAllergens2023: {
    title: 'Commission Regulation (EU) 2023/1545: labelling of fragrance allergens',
    url: 'https://eur-lex.europa.eu/eli/reg/2023/1545/oj',
  },
  euMiLeaveOnBan: {
    title: 'Commission Regulation (EU) 2016/1198: methylisothiazolinone banned in leave-on products',
    url: 'https://eur-lex.europa.eu/eli/reg/2016/1198/oj',
  },
  euMiRinseOff: {
    title: 'Commission Regulation (EU) 2017/1224: methylisothiazolinone limited to 0.0015% in rinse-off products',
    url: 'https://eur-lex.europa.eu/eli/reg/2017/1224/oj',
  },
  euParabens2014: {
    title: 'Commission Regulation (EU) No 358/2014: parabens',
    url: 'https://eur-lex.europa.eu/eli/reg/2014/358/oj',
  },
  euUvFilters2022: {
    title: 'Commission Regulation (EU) 2022/1176: Benzophenone-3 and Octocrylene',
    url: 'https://eur-lex.europa.eu/eli/reg/2022/1176/oj',
  },
  euVitaminA2024: {
    title: 'Commission Regulation (EU) 2024/996: vitamin A (0.05% RE body lotion, 0.3% RE other products)',
    url: 'https://eur-lex.europa.eu/eli/reg/2024/996/oj',
  },
  jpCosmeticStandard: {
    title: '化粧品基準（平成12年厚生省告示第331号）別表第3・第4',
    url: 'https://www.mhlw.go.jp/content/000491511.pdf',
  },
  jciaCosmeticLabelling: {
    title: '日本化粧品工業連合会「化粧品の全成分表示の記載方法に関する自主基準」(2018年7月31日) 5. 成分の記載順序',
    url: 'https://www.jcia.org/user/common/download/business/guideline/ingredientlabelling/20180731_IngredientLabelling_Standard-3.pdf',
  },
  jciaQuasiDrugLabelling: {
    title: '日本化粧品工業連合会「医薬部外品の成分表示に係る日本化粧品工業連合会の基本方針」(2006年3月10日) 7.・8.',
    url: 'https://www.jcia.org/user/common/download/business/guideline/ingredientlabelling/20060310_IngredientLabelling_Standard-2.pdf',
  },
  jciaQuasiDrugNames: {
    title: '日本化粧品工業連合会「医薬部外品の成分表示名称リスト」(平成20年3月25日版)',
    url: 'https://www.jcia.org/user/common/download/business/ingredients/qdlnl.pdf',
  },
  acdsAllergenOfTheYear: {
    title: 'American Contact Dermatitis Society, Allergen of the Year (list)',
    url: 'https://en.wikipedia.org/wiki/Allergen_of_the_Year',
  },
  oxidizedTerpenes: {
    title: 'Bråred Christensson et al. Oxidized limonene and oxidized linalool: concomitant contact allergy. Contact Dermatitis 2016',
    url: 'https://doi.org/10.1111/cod.12545',
  },
  oxidizedLavender: {
    title: 'Hagvall & Bråred Christensson. Patch testing with main sensitizers does not detect all cases of contact allergy to oxidized lavender oil. Acta Derm Venereol 2016',
    url: 'https://medicaljournals.se/acta/content/html/10.2340/00015555-2319',
  },
  sccsTeaTree2025: {
    title: 'SCCS Final Opinion on Tea Tree Oil (2025)',
    url: 'https://health.ec.europa.eu/latest-updates/sccs-final-opinion-tea-tree-oil-2025-11-14_en',
  },
  ethanolSkin: {
    title: 'Lachenmeier. Safety evaluation of topical applications of ethanol on the skin and inside the oral cavity. J Occup Med Toxicol 2008',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2596158/',
  },
  alcoholsCompared: {
    title: 'Cartner et al. Effect of different alcohols on stratum corneum kallikrein 5 and phospholipase A2 … and skin irritation. Int J Cosmet Sci 2017',
    url: 'https://pubmed.ncbi.nlm.nih.gov/27578266/',
  },
  detergentIrritancy: {
    title: 'Profile of irritant patch testing with detergents: sodium lauryl sulfate, sodium laureth sulfate and alkyl polyglucoside. Contact Dermatitis 2003',
    url: 'https://pubmed.ncbi.nlm.nih.gov/12641575/',
  },
  sccsPhenoxyethanol: {
    title: 'SCCS Opinion on Phenoxyethanol (SCCS/1575/16): safe as a preservative up to 1.0%',
    url: 'https://health.ec.europa.eu/publications/phenoxyethanol_en',
  },
  benzylAlcohol2026: {
    title: 'Le & Wu. Benzyl Alcohol: Allergen of the Year 2026. Dermatitis 2026',
    url: 'https://doi.org/10.1177/17103568251386038',
  },
  cirPropyleneGlycol: {
    title: 'CIR. Safety assessment of propylene glycol, tripropylene glycol, and PPGs as used in cosmetics. Int J Toxicol 2012',
    url: 'https://pubmed.ncbi.nlm.nih.gov/23064775/',
  },
  fdaAha: {
    title: 'U.S. FDA. Alpha Hydroxy Acids (cosmetics)',
    url: 'https://www.fda.gov/cosmetics/cosmetic-ingredients/alpha-hydroxy-acids',
  },
  vitaminCAbsorption: {
    title: 'Pinnell et al. Topical L-ascorbic acid: percutaneous absorption studies. Dermatol Surg 2001',
    url: 'https://doi.org/10.1046/j.1524-4725.2001.00264.x',
  },
  octocryleneReview: {
    title: 'de Groot & Roberts. Contact and photocontact allergy to octocrylene: a review. Contact Dermatitis 2014',
    url: 'https://pubmed.ncbi.nlm.nih.gov/24628344/',
  },
  cirAlkaneDiols: {
    title: 'CIR. Safety assessment of alkane diols as used in cosmetics. Int J Toxicol 2024',
    url: 'https://journals.sagepub.com/doi/10.1177/10915818231224234',
  },
  cirPca: {
    title: 'CIR. Final report on the safety assessment of PCA (2-pyrrolidone-5-carboxylic acid) and sodium PCA. Int J Toxicol 1999',
    url: 'https://journals.sagepub.com/doi/10.1177/109158189901800206',
  },
  cirCeramides: {
    title: 'CIR. Safety assessment of ceramides as used in cosmetics. Int J Toxicol 2020',
    url: 'https://pubmed.ncbi.nlm.nih.gov/33203269/',
  },
  cirGlycyrrhizates: {
    title: 'CIR. Final report on the safety assessment of glycyrrhetinic acid, glycyrrhizic acid and their salts. Int J Toxicol 2007',
    url: 'https://pubmed.ncbi.nlm.nih.gov/17613133/',
  },
  cirAllantoin: {
    title: 'CIR. Final report of the safety assessment of allantoin and its related complexes. Int J Toxicol 2010',
    url: 'https://pubmed.ncbi.nlm.nih.gov/20448269/',
  },
  centellaReview: {
    title: 'Bylka et al. Centella asiatica in dermatology: an overview. Phytother Res 2014',
    url: 'https://pubmed.ncbi.nlm.nih.gov/24399761',
  },
  cirPanthenol: {
    title: 'CIR. Safety assessment of panthenol, pantothenic acid, and derivatives as used in cosmetics. Int J Toxicol 2022',
    url: 'https://pubmed.ncbi.nlm.nih.gov/36177798/',
  },
  cirNiacinamide: {
    title: 'CIR. Final report of the safety assessment of niacinamide and niacin. Int J Toxicol 2005',
    url: 'https://pubmed.ncbi.nlm.nih.gov/16596767/',
  },
  nicotinamideVsNiacin: {
    title: 'Nicotinamide: an update and review of safety & differences from niacin. Skin Therapy Lett 2020',
    url: 'https://pubmed.ncbi.nlm.nih.gov/33196157',
  },
  cirHyaluronates: {
    title: 'CIR. Final report of the safety assessment of hyaluronic acid, potassium hyaluronate, and sodium hyaluronate. Int J Toxicol 2009',
    url: 'https://pubmed.ncbi.nlm.nih.gov/19636067',
  },
  squaleneReview: {
    title: 'Huang et al. Biological and pharmacological activities of squalene and related compounds: potential uses in cosmetic dermatology. Molecules 2009',
    url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6253993/',
  },
  mineralOilsReview2019: {
    title: 'Chuberre et al. Mineral oils and waxes in cosmetics: an overview mainly based on the current European regulations and the safety profile of these compounds. J Eur Acad Dermatol Venereol 2019',
    url: 'https://pubmed.ncbi.nlm.nih.gov/31588613/',
  },
  glycerolReview: {
    title: 'Fluhr et al. Glycerol and the skin: holistic approach to its origin and functions. Br J Dermatol 2008',
    url: 'https://pubmed.ncbi.nlm.nih.gov/18510666/',
  },
  butyleneGlycolAllergy: {
    title: 'Allergic contact dermatitis due to butylene glycol in cosmetics. Contact Dermatitis 2020',
    url: 'https://pubmed.ncbi.nlm.nih.gov/32342510/',
  },
  mhlwWheatSoapRecall: {
    title: '厚生労働省「『茶のしずく石鹸』の自主回収について」（加水分解コムギ末を含む石けんと全身性アレルギー）',
    url: 'https://www.mhlw.go.jp/bunya/iyakuhin/cyanoshizuku/',
  },
  mhlwWheatNotice2010: {
    title: '厚生労働省 平成22年10月15日 薬食安発1015第2号・薬食審査発1015第13号「加水分解コムギ末を含有する医薬部外品・化粧品の使用上の注意事項等について」',
    url: 'https://www.mhlw.go.jp/bunya/iyakuhin/cyanoshizuku/dl/05.pdf',
  },
  mhlwWheatLabelling2011: {
    title: '厚生労働省 平成23年9月9日 薬食審査発0909第1号・薬食安発0909第1号「小麦由来成分を配合する医薬部外品及び化粧品への成分表示について」',
    url: 'https://www.mhlw.go.jp/bunya/iyakuhin/cyanoshizuku/dl/01.pdf',
  },
  mhlwRhododenol2013: {
    title: '厚生労働省医薬食品局安全対策課「美白美容液による白斑問題への対応について」（平成25年11月12日、消費者委員会 資料4）',
    url: 'https://www.cao.go.jp/consumer/iinkai/2013/135/doc/135_131112_shiryou4_.pdf',
  },
  jdaRhododenol: {
    title: '日本皮膚科学会「ロドデノール含有化粧品について（ロドデノール誘発性脱色素斑）」',
    url: 'https://www.dermatol.or.jp/medical/guideline/4745/',
  },
  jdaRhododenolFaq: {
    title: '日本皮膚科学会 ロドデノール含有化粧品の安全性に関する特別委員会「患者さんの質問にお答えします」（2015年8月7日改訂）',
    url: 'https://www.dermatol.or.jp/uploads/uploads/files/news/J20150807_1.pdf',
  },
  jpTarDyeOrdinance: {
    title: '医薬品等に使用することができるタール色素を定める省令（昭和41年厚生省令第30号）第3条・別表',
    url: 'https://laws.e-gov.go.jp/law/341M50000100030',
  },
  colourIndexGroups: {
    title: 'Colour Index (SDC / AATCC): CICN Groups & Sub-groups',
    url: 'https://v1.colour-index.com/cicn-groups-sub-groups',
  },
  sugaiTarDyes1977: {
    title: 'Sugai T, et al. Pigmented cosmetic dermatitis and coal tar dyes. Contact Dermatitis 1977;3(5):249-56',
    url: 'https://pubmed.ncbi.nlm.nih.gov/589997/',
  },
  kozukaLakeRed1979: {
    title: 'Kozuka T, et al. Brilliant Lake Red R as a cause of pigmented contact dermatitis. Contact Dermatitis 1979;5(5):297-304',
    url: 'https://pubmed.ncbi.nlm.nih.gov/509931/',
  },
  kozukaAzoDyes1980: {
    title: 'Kozuka T, et al. Pigmented contact dermatitis from azo dyes. I. Cross-sensitivity in humans. Contact Dermatitis 1980;6(5):330-6',
    url: 'https://pubmed.ncbi.nlm.nih.gov/7418389/',
  },
  jciaTarColorSummaryJa: {
    title: '日本化粧品工業会「タール色素に関わる自主基準リスト」(2024年3月19日)',
    url: 'https://www.jcia.org/user/common/download/business/guideline/tarcolor/20240319_TarColor_Summary_ja.pdf',
  },
  jciaTarColorSummaryEn: {
    title: 'Japan Cosmetic Industry Association: The List of JCIA Standards for Tar Colors (March 19, 2024)',
    url: 'https://www.jcia.org/user/common/download/business/guideline/tarcolor/20240319_TarColor_Summary_en.pdf',
  },
  cfrDcYellow11: {
    title: '21 CFR 74.1711 D&C Yellow No. 11 (identity: 2-(2-quinolyl)-1,3-indandione)',
    url: 'https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-74/subpart-B/section-74.1711',
  },
  bjorknerYellow11_1983: {
    title: 'Björkner B, Niklasson B. Contact allergic reaction to D & C Yellow No. 11 and Quinoline Yellow. Contact Dermatitis 1983;9(4):263-8',
    url: 'https://pubmed.ncbi.nlm.nih.gov/6684529/',
  },
  komamuraQuinophthalone1989: {
    title: 'Komamura H, et al. Allergic contact sensitivity to quinophthalone. Contact Dermatitis 1989;20(3):177-81',
    url: 'https://pubmed.ncbi.nlm.nih.gov/2524349/',
  },
  sassevilleYellow11_2009: {
    title: 'Sasseville D, Joncas V. Allergic contact cheilitis from D & C Yellow 11. Contact Dermatitis 2009;60(5):294-5',
    url: 'https://pubmed.ncbi.nlm.nih.gov/19397626/',
  },
} satisfies Record<string, ReferenceLink>;

/** 小麦由来の成分の表示（成分カードの出典）。厚生労働省の2011年の通知と、茶のしずく石鹸の回収のページ */
export const WHEAT_LABEL_REFERENCES: ReferenceLink[] = [REF.mhlwWheatLabelling2011, REF.mhlwWheatSoapRecall];

/**
 * 医薬部外品の成分表示の出典として画面に出すリンク。日本化粧品工業会のサイトポリシーでリンクは原則自由
 * （リンクしたことは工業会へ知らせる）。名称リストの内容は複製せず、リンクで示す
 */
export const QUASI_DRUG_LABEL_REFERENCES: ReferenceLink[] = [
  { title: '日本化粧品工業会「医薬部外品の成分表示名称リスト」', url: REF.jciaQuasiDrugNames.url },
  { title: '日本化粧品工業会「医薬部外品の成分表示に係る基本方針」', url: REF.jciaQuasiDrugLabelling.url },
];

/** 成分DBの項目。出典と照合日を必須にする */
type AuditedIngredient = KnownIngredient & Required<Pick<KnownIngredient, 'sources' | 'reviewedAt'>>;

export const KNOWN_INGREDIENTS: AuditedIngredient[] = [
  // ==========================================
  // 🔴 香料・香料アレルゲン・精油
  // ==========================================
  {
    id: 'fragrance',
    nameJa: '香料',
    nameEn: 'Fragrance / Parfum',
    // フレグランス・パルファム：輸入品やお店の説明で、EU の表示名 Parfum・Fragrance をカタカナにした書き方
    aliases: ['香料', 'parfum', 'fragrance', 'flavor', 'フレグランス', 'パルファム'],
    category: 'fragrance',
    riskLevel: 'high_irritant',
    reasonJa: '多数の香り成分の混合物で、化粧品による接触アレルギーの代表的な原因です。表示は「香料」の一語でも、中身の成分はわかりません。',
    sensitiveSkinAdviceJa: '香料でかぶれた経験がある場合は、「無香料」と表示された製品が選択肢になります。',
    sources: [REF.acdsAllergenOfTheYear, REF.euFragranceAllergens2023, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_11_19,
  },
  {
    id: 'limonene',
    nameJa: 'リモネン',
    nameEn: 'Limonene',
    aliases: ['リモネン', 'limonene', 'd-リモネン'],
    category: 'essential_oil',
    riskLevel: 'high_irritant',
    reasonJa: '柑橘系の香り成分。空気に触れて酸化するとヒドロペルオキシドができ、これが接触アレルギーの主な原因になります。',
    sensitiveSkinAdviceJa: 'EUで一定量以上の表示が義務付けられている香料アレルゲンの一つです（2023年の改正で表示対象は80種類以上に拡大）。',
    sources: [REF.euCosmetics, REF.euFragranceAllergens2023, REF.oxidizedTerpenes],
    reviewedAt: REVIEWED,
  },
  {
    id: 'linalool',
    nameJa: 'リナロール',
    nameEn: 'Linalool',
    aliases: ['リナロール', 'linalool'],
    category: 'essential_oil',
    riskLevel: 'high_irritant',
    reasonJa: 'ラベンダーや柑橘に多い香り成分。酸化したリナロールは接触アレルギーを起こしやすく、皮膚炎の患者のパッチテストで陽性率の高い香料成分です。',
    sensitiveSkinAdviceJa: 'EUで表示義務のある香料アレルゲンです。精油を使った「ナチュラル」な製品にもよく含まれます。',
    sources: [REF.euCosmetics, REF.oxidizedTerpenes],
    reviewedAt: REVIEWED,
  },
  {
    id: 'citral',
    nameJa: 'シトラール',
    nameEn: 'Citral',
    aliases: ['シトラール', 'citral'],
    category: 'essential_oil',
    riskLevel: 'high_irritant',
    reasonJa: 'レモングラス等の精油に含まれる香り成分で、皮膚刺激やアレルギーを起こすことがあります。',
    sensitiveSkinAdviceJa: 'EUで表示義務のある香料アレルゲンです。',
    sources: [REF.euCosmetics],
    reviewedAt: REVIEWED,
  },
  {
    id: 'geraniol',
    nameJa: 'ゲラニオール',
    nameEn: 'Geraniol',
    aliases: ['ゲラニオール', 'geraniol'],
    category: 'essential_oil',
    riskLevel: 'high_irritant',
    reasonJa: 'ローズやゼラニウムに含まれる香り成分で、EUで表示義務のある香料アレルゲンです。',
    sensitiveSkinAdviceJa: '香料でかぶれた経験がある場合は、全成分表示で確認できます。',
    sources: [REF.euCosmetics],
    reviewedAt: REVIEWED,
  },
  {
    id: 'lavender_oil',
    nameJa: 'ラベンダー油',
    nameEn: 'Lavandula Angustifolia (Lavender) Oil',
    aliases: ['ラベンダー油', 'ラベンダー精油', 'ラベンダーエキス', 'lavandula angustifolia oil', 'lavender oil'],
    category: 'essential_oil',
    riskLevel: 'moderate_irritant',
    reasonJa: '主成分のリナロールと酢酸リナリルは、空気で酸化すると接触アレルギーを起こしやすくなります。酸化したラベンダー油は、精油の中でもパッチテストの陽性率が高い部類です。',
    sensitiveSkinAdviceJa: 'EUでは2023年の改正で、表示義務のある香料アレルゲンに加わりました。',
    sources: [REF.euFragranceAllergens2023, REF.oxidizedLavender],
    reviewedAt: REVIEWED,
  },
  {
    id: 'tea_tree_oil',
    nameJa: 'ティーツリー葉油',
    nameEn: 'Melaleuca Alternifolia (Tea Tree) Leaf Oil',
    aliases: ['ティーツリー葉油', 'ティーツリーオイル', 'ティーツリー油', 'tea tree leaf oil', 'melaleuca alternifolia leaf oil'],
    category: 'essential_oil',
    riskLevel: 'moderate_irritant',
    reasonJa: '抗菌目的で配合される精油。EUの科学委員会（SCCS）は中程度の皮膚感作性があると評価しており、光・熱・空気で劣化すると感作性が高まります。',
    sensitiveSkinAdviceJa: 'SCCSは顔用クリームでの配合を0.1%までなら安全としています（2025年）。',
    sources: [REF.sccsTeaTree2025],
    reviewedAt: REVIEWED,
  },
  {
    id: 'citrus_oils',
    nameJa: '柑橘系果皮油（オレンジ・レモン・ベルガモット等）',
    nameEn: 'Citrus Peel Oils (Orange, Lemon, Bergamot, Grapefruit)',
    aliases: ['オレンジ果皮油', 'オレンジ油', 'レモン果皮油', 'レモン油', 'ベルガモット果実油', 'グレープフルーツ果皮油', 'citrus aurantium dulcis', 'citrus limon', 'citrus grandis'],
    category: 'essential_oil',
    riskLevel: 'high_irritant',
    reasonJa: 'リモネンやシトラールを多く含み、香料アレルギーの原因になります。ベルガモット油などフロクマリンを含むものは、日光に当たると炎症を起こす光毒性があります。',
    sensitiveSkinAdviceJa: 'EUでは2023年の改正で、オレンジ・レモン・ベルガモット油が表示義務のある香料アレルゲンに加わりました。日焼け止めではフロクマリンを1 mg/kg未満にする規制があります。',
    sources: [REF.euFragranceAllergens2023, REF.euCosmetics],
    reviewedAt: REVIEWED,
  },

  // ==========================================
  // 🟠 アルコール・界面活性剤・防腐剤
  // ==========================================
  {
    id: 'ethanol',
    nameJa: 'エタノール（エチルアルコール）',
    nameEn: 'Alcohol / Alcohol Denat. / Ethanol',
    aliases: ['エタノール', '無水エタノール', '変性アルコール', 'alcohol', 'alcohol denat', 'ethanol', 'sd alcohol 40'],
    category: 'drying_alcohol',
    riskLevel: 'moderate_irritant',
    reasonJa: '揮発するときに肌の水分を奪い、乾燥やしみる感じの原因になることがあります。皮膚刺激や接触皮膚炎の報告があり、肌荒れ中など傷んだ肌では刺激を感じやすくなります。',
    sensitiveSkinAdviceJa:
      '化粧品の全成分は配合量の多い順に書かれ（1%以下の成分と着色剤は順不同）、上位にあるほど多く入っています。医薬部外品の「その他の成分」は記載順を企業が決めるため、順番から量はわかりません。',
    sources: [REF.ethanolSkin, REF.jciaCosmeticLabelling, REF.jciaQuasiDrugLabelling],
    reviewedAt: REVIEWED,
  },
  {
    id: 'isopropanol',
    nameJa: 'イソプロパノール（IPA）',
    nameEn: 'Isopropyl Alcohol',
    aliases: ['イソプロパノール', 'イソプロピルアルコール', 'isopropyl alcohol'],
    category: 'drying_alcohol',
    riskLevel: 'moderate_irritant',
    reasonJa: '溶剤として使われるアルコール。繰り返し使う試験では、エタノールより皮膚の赤みやバリアへの影響が大きいと報告されています。',
    sensitiveSkinAdviceJa: '乾燥しやすい肌では、配合量の多い製品で刺激を感じることがあります。',
    sources: [REF.alcoholsCompared],
    reviewedAt: REVIEWED,
  },
  {
    id: 'sodium_lauryl_sulfate',
    nameJa: 'ラウリル硫酸Na（SLS）',
    nameEn: 'Sodium Lauryl Sulfate (SLS)',
    aliases: ['ラウリル硫酸na', 'ラウリル硫酸ナトリウム', 'sodium lauryl sulfate', 'sls'],
    category: 'sulfate',
    riskLevel: 'high_irritant',
    reasonJa: '洗浄力の強い陰イオン界面活性剤。皮膚刺激の試験で基準の刺激物質として使われるほど、角層のバリアを傷めやすい成分です。',
    sensitiveSkinAdviceJa: '洗い流す製品でも、肌荒れ中は刺激になることがあります。',
    sources: [REF.detergentIrritancy],
    reviewedAt: REVIEWED,
  },
  {
    id: 'sodium_laureth_sulfate',
    nameJa: 'ラウレス硫酸Na（SLES）',
    nameEn: 'Sodium Laureth Sulfate (SLES)',
    aliases: ['ラウレス硫酸na', 'ラウレス硫酸ナトリウム', 'ポリオキシエチレンラウリルエーテル硫酸ナトリウム', 'sodium laureth sulfate', 'sles'],
    category: 'sulfate',
    riskLevel: 'moderate_irritant',
    reasonJa: 'SLSより刺激は弱い洗浄成分ですが、敏感な肌では乾燥やつっぱりの原因になることがあります。',
    sensitiveSkinAdviceJa: '洗顔後に赤みやつっぱりが出る場合は、洗浄成分の違う製品と比べてみる手がかりになります。',
    sources: [REF.detergentIrritancy, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'methylisothiazolinone',
    nameJa: 'メチルイソチアゾリノン (MI/MIT)',
    nameEn: 'Methylisothiazolinone',
    aliases: ['メチルイソチアゾリノン', 'methylisothiazolinone', 'mit'],
    category: 'preservative',
    riskLevel: 'high_irritant',
    reasonJa: '接触アレルギーの増加が問題になった防腐剤。EUでは洗い流さない化粧品への配合が禁止され、洗い流す製品も0.0015%までに制限されています。',
    sensitiveSkinAdviceJa: '日本の化粧品基準では、洗い流す・洗い流さない製品とも0.01%まで配合できます。',
    sources: [REF.euMiLeaveOnBan, REF.euMiRinseOff, REF.jpCosmeticStandard, REF.acdsAllergenOfTheYear],
    reviewedAt: REVIEWED,
  },
  {
    id: 'methylchloroisothiazolinone',
    nameJa: 'メチルクロロイソチアゾリノン (MCI)',
    nameEn: 'Methylchloroisothiazolinone',
    aliases: ['メチルクロロイソチアゾリノン', 'methylchloroisothiazolinone', 'mci', 'kathon cg', 'メチルクロロイソチアゾリノン・メチルイソチアゾリノン液'],
    category: 'preservative',
    riskLevel: 'high_irritant',
    reasonJa: 'MIとの混合物として使われる、感作性の高い防腐剤です。',
    sensitiveSkinAdviceJa: '日本でもEUでも、洗い流す製品にだけ配合できます。',
    sources: [REF.euCosmetics, REF.jpCosmeticStandard, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'phenoxyethanol',
    nameJa: 'フェノキシエタノール',
    nameEn: 'Phenoxyethanol',
    aliases: ['フェノキシエタノール', 'phenoxyethanol'],
    category: 'preservative',
    riskLevel: 'low_caution',
    reasonJa: 'パラベンの代わりに広く使われる防腐剤。EUの科学委員会は1%までなら安全と評価しています。肌の状態によっては、塗った直後にピリピリ感じることがあります。',
    sensitiveSkinAdviceJa: '日本・EUとも配合上限は1%です。',
    sources: [REF.sccsPhenoxyethanol, REF.jpCosmeticStandard],
    reviewedAt: REVIEWED,
  },
  {
    id: 'benzyl_alcohol',
    nameJa: 'ベンジルアルコール',
    nameEn: 'Benzyl Alcohol',
    aliases: ['ベンジルアルコール', 'benzyl alcohol'],
    category: 'preservative',
    riskLevel: 'low_caution',
    reasonJa: '防腐剤・溶剤・香料として使われます。EUで表示義務のある香料アレルゲンの一つで、米国接触皮膚炎学会の2026年「今年のアレルゲン」に選ばれました。アレルギーの頻度は高くありません。',
    sensitiveSkinAdviceJa: '香料アレルギーの経験がある場合は、全成分表示で確認できます。',
    sources: [REF.euCosmetics, REF.benzylAlcohol2026],
    reviewedAt: REVIEWED,
  },
  {
    id: 'parabens',
    nameJa: 'パラベン類（メチルパラベン・エチルパラベン等）',
    nameEn: 'Parabens (Methylparaben, Ethylparaben, Propylparaben)',
    aliases: ['パラベン', 'メチルパラベン', 'エチルパラベン', 'プロピルパラベン', 'ブチルパラベン', 'methylparaben', 'propylparaben', 'パラオキシ安息香酸メチル', 'パラオキシ安息香酸エチル', 'パラオキシ安息香酸プロピル', 'パラオキシ安息香酸ブチル'],
    category: 'preservative',
    riskLevel: 'low_caution',
    reasonJa: '古くから使われる防腐剤。アレルギーはまれで、米国接触皮膚炎学会は2019年に「アレルギーの原因になりにくい成分」としてパラベンを取り上げました。',
    sensitiveSkinAdviceJa: '日本の化粧品基準では合計1%まで。EUでは一部のパラベン（イソプロピル・イソブチル等）が禁止されています。',
    sources: [REF.acdsAllergenOfTheYear, REF.jpCosmeticStandard, REF.euParabens2014, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'propylene_glycol',
    nameJa: 'PG（プロピレングリコール）',
    nameEn: 'Propylene Glycol (PG)',
    aliases: ['pg', 'プロピレングリコール', 'propylene glycol'],
    category: 'moisturizer',
    riskLevel: 'moderate_irritant',
    reasonJa: '保湿剤・溶剤。使用濃度でのアレルギーはまれですが、刺激が問題になることがあり、米国の安全性評価（CIR）も「刺激のない処方にすること」を条件に安全としています。米国接触皮膚炎学会の2018年「今年のアレルゲン」です。',
    sensitiveSkinAdviceJa: '肌荒れ中に塗ってしみる場合は、PGを含まない製品と比べる手がかりになります。',
    sources: [REF.cirPropyleneGlycol, REF.acdsAllergenOfTheYear],
    reviewedAt: REVIEWED,
  },

  // ==========================================
  // 🟣 アクティブ成分・ピーリング・紫外線吸収剤
  // ==========================================
  {
    id: 'retinol',
    nameJa: 'レチノール / 純粋ビタミンA',
    nameEn: 'Retinol / Retinal',
    aliases: ['レチノール', 'レチナール', 'パルミチン酸レチノール', 'retinol', 'retinal', 'retinyl palmitate', '酢酸レチノール', 'ビタミンA油'],
    category: 'potent_active',
    riskLevel: 'active_caution',
    reasonJa: '使い始めに皮むけ・赤み・乾燥・ヒリヒリ感（いわゆるA反応）が出やすい成分です。',
    sensitiveSkinAdviceJa: 'EUでは2024年から、ボディローションで0.05%、その他の製品で0.3%（レチノール換算）までに制限されています。',
    sources: [REF.euVitaminA2024, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'salicylic_acid',
    nameJa: 'サリチル酸（BHA）',
    nameEn: 'Salicylic Acid (BHA)',
    aliases: ['サリチル酸', 'salicylic acid'],
    category: 'potent_active',
    riskLevel: 'active_caution',
    reasonJa: '油になじみやすい角質をやわらげる成分。濃度や使用頻度が高いと、乾燥や刺激の原因になります。',
    sensitiveSkinAdviceJa: '日本の化粧品基準では0.2%まで。ニキビ用の医薬部外品などでは、これより多く配合されることがあります。',
    sources: [REF.jpCosmeticStandard],
    reviewedAt: REVIEWED,
  },
  {
    id: 'glycolic_acid',
    nameJa: 'グリコール酸（AHA）',
    nameEn: 'Glycolic Acid (AHA)',
    aliases: ['グリコール酸', 'glycolic acid', 'aha'],
    category: 'potent_active',
    riskLevel: 'active_caution',
    reasonJa: '角質をはがす作用のある酸。濃度が高く pH が低いほど刺激が強く、使用中と使用後しばらくは日焼けしやすくなります。',
    sensitiveSkinAdviceJa: '米国の安全性評価（CIR）は、濃度10%以下・pH 3.5以上で安全としています。米国FDAは使用中と使用後1週間の紫外線対策を勧めています。',
    sources: [REF.fdaAha],
    reviewedAt: REVIEWED,
  },
  {
    id: 'ascorbic_acid',
    nameJa: 'アスコルビン酸（ピュアビタミンC）',
    nameEn: 'Ascorbic Acid (L-Ascorbic Acid)',
    aliases: ['アスコルビン酸', 'l-アスコルビン酸', 'ascorbic acid', 'l-ascorbic acid', 'ビタミンc'],
    category: 'potent_active',
    riskLevel: 'active_caution',
    reasonJa: '角層まで届かせるには pH 3.5未満の酸性処方が必要なため、高濃度の製品では塗ったときにピリピリ感や赤みが出やすくなります。',
    sensitiveSkinAdviceJa: '刺激を感じる場合は、安定型のビタミンC誘導体（3-O-エチルアスコルビン酸、アスコルビルグルコシド等）を使った製品が選択肢になります。',
    sources: [REF.vitaminCAbsorption],
    reviewedAt: REVIEWED,
  },
  {
    // 日本の事例（docs/plans/japan-ingredient-data.md の Step 3）
    id: 'rhododenol',
    nameJa: 'ロドデノール（4-(4-ヒドロキシフェニル)-2-ブタノール）',
    nameEn: 'Rhododenol (4-(4-hydroxyphenyl)-2-butanol)',
    aliases: ['ロドデノール', '4-(4-ヒドロキシフェニル)-2-ブタノール', 'rhododenol', 'rhododendrol', '4-(4-hydroxyphenyl)-2-butanol'],
    category: 'potent_active',
    riskLevel: 'high_irritant',
    reasonJa:
      'カネボウ化粧品が開発した医薬部外品の美白有効成分です。配合した薬用化粧品で、塗った部位の肌の色が白く抜ける「脱色素斑」が相次ぎ、2013年7月4日にカネボウ化粧品・リサージ・エキップの54製品が自主回収されました。',
    sensitiveSkinAdviceJa:
      '回収の対象になった成分です。手元に残っている製品は使わないでください。日本皮膚科学会の全国三次調査（2014年12月〜2015年3月、通院中の964人）では約8割が軽快しましたが、完全に治った・ほぼなくなった人は17%で、変わらない人や悪化した人もいました。',
    sources: [REF.mhlwRhododenol2013, REF.jdaRhododenol, REF.jdaRhododenolFaq],
    reviewedAt: '2026-10-14',
  },
  {
    id: 'oxybenzone',
    nameJa: 'オキシベンゾン-3',
    nameEn: 'Benzophenone-3 / Oxybenzone',
    aliases: ['オキシベンゾン-3', 'オキシベンゾン', 'ベンゾフェノン-3', 'oxybenzone', 'benzophenone-3'],
    category: 'uv_filter',
    riskLevel: 'high_irritant',
    reasonJa: '紫外線吸収剤の中でも、接触アレルギーや光アレルギーの原因として知られる成分です（ベンゾフェノン類は米国接触皮膚炎学会の2014年「今年のアレルゲン」）。',
    sensitiveSkinAdviceJa: '日本の化粧品基準では洗い流さない製品で5%まで。EUでも2022年に配合上限が引き下げられました。',
    sources: [REF.acdsAllergenOfTheYear, REF.jpCosmeticStandard, REF.euUvFilters2022],
    reviewedAt: REVIEWED,
  },
  {
    id: 'octocrylene',
    nameJa: 'オクトクリレン',
    nameEn: 'Octocrylene',
    aliases: ['オクトクリレン', 'octocrylene'],
    category: 'uv_filter',
    riskLevel: 'moderate_irritant',
    reasonJa: '光に安定な紫外線吸収剤ですが、光アレルギーの報告があり、特に湿布薬などのケトプロフェンで光アレルギーを起こした人に多くみられます。',
    sensitiveSkinAdviceJa: '日焼け止めで赤みやブツブツが出た経験がある場合に、確認したい成分の一つです。',
    sources: [REF.octocryleneReview, REF.jpCosmeticStandard],
    reviewedAt: REVIEWED,
  },
  {
    id: 'ethylhexyl_methoxycinnamate',
    nameJa: 'メトキシケイヒ酸エチルヘキシル',
    nameEn: 'Ethylhexyl Methoxycinnamate (Octinoxate)',
    aliases: ['メトキシケイヒ酸エチルヘキシル', 'メトキシケイヒ酸オクチル', 'octinoxate', 'ethylhexyl methoxycinnamate', 'パラメトキシケイ皮酸2-エチルヘキシル', 'パラメトキシケイ皮酸エチルヘキシル', 'パラメトキシケイ皮酸オクチル'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: '広く使われるUV-B吸収剤。肌が敏感な時期は刺激を感じることがあります。',
    sensitiveSkinAdviceJa: '日本の化粧品基準では20%まで（粘膜に使う製品は8%）。',
    sources: [REF.jpCosmeticStandard, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },

  // 紫外線吸収剤・紫外線散乱剤（日本の化粧品基準の別表第4、EU の Annex VI に載るもの。配合上限は成分のカードが化粧品基準から出す）
  {
    id: 'diethylamino_hydroxybenzoyl_hexyl_benzoate',
    nameJa: 'ジエチルアミノヒドロキシベンゾイル安息香酸ヘキシル',
    nameEn: 'Diethylamino Hydroxybenzoyl Hexyl Benzoate',
    aliases: ['ジエチルアミノヒドロキシベンゾイル安息香酸ヘキシル', 'diethylamino hydroxybenzoyl hexyl benzoate'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVAを吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'bis_ethylhexyloxyphenol_methoxyphenyl_triazine',
    nameJa: 'ビスエチルヘキシルオキシフェノールメトキシフェニルトリアジン',
    nameEn: 'Bis-Ethylhexyloxyphenol Methoxyphenyl Triazine (Bemotrizinol)',
    aliases: ['ビスエチルヘキシルオキシフェノールメトキシフェニルトリアジン', 'bis-ethylhexyloxyphenol methoxyphenyl triazine', 'bemotrizinol'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVAとUVBの両方を吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'ethylhexyl_triazone',
    nameJa: 'エチルヘキシルトリアゾン',
    nameEn: 'Ethylhexyl Triazone',
    aliases: ['エチルヘキシルトリアゾン', 'ethylhexyl triazone'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVBを吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'ethylhexyl_salicylate',
    nameJa: 'サリチル酸エチルヘキシル',
    nameEn: 'Ethylhexyl Salicylate (Octisalate)',
    aliases: ['サリチル酸エチルヘキシル', 'サリチル酸オクチル', 'ethylhexyl salicylate', 'octisalate'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVBを吸収する紫外線吸収剤です（角質ケアのサリチル酸とは別の成分です）。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'avobenzone',
    nameJa: 't-ブチルメトキシジベンゾイルメタン',
    nameEn: 'Butyl Methoxydibenzoylmethane (Avobenzone)',
    aliases: ['t-ブチルメトキシジベンゾイルメタン', 'ブチルメトキシジベンゾイルメタン', 'butyl methoxydibenzoylmethane', 'avobenzone'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVAを吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'polysilicone_15',
    nameJa: 'ポリシリコーン-15',
    nameEn: 'Polysilicone-15',
    aliases: ['ポリシリコーン-15', 'ジメチコジエチルベンザルマロネート', 'polysilicone-15'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'シリコーンに紫外線吸収の働きを持たせた、UVBを吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'drometrizole_trisiloxane',
    nameJa: 'ドロメトリゾールトリシロキサン',
    nameEn: 'Drometrizole Trisiloxane',
    aliases: ['ドロメトリゾールトリシロキサン', 'drometrizole trisiloxane'],
    category: 'uv_filter',
    riskLevel: 'low_caution',
    reasonJa: 'UVAとUVBを吸収する紫外線吸収剤です。日本の化粧品基準（別表第4）とEUの規則（Annex VI）で、配合できる量が決められています。',
    sensitiveSkinAdviceJa: UV_ABSORBER_ADVICE,
    sources: [REF.jpCosmeticStandard, REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'titanium_dioxide',
    nameJa: '酸化チタン',
    nameEn: 'Titanium Dioxide',
    // 「微粒子酸化チタン」は医薬部外品の表示名（「Ti」の略号はチタンと読む。docs/plans/small-data-fixes.md「Step 1」）
    aliases: ['酸化チタン', '二酸化チタン', 'titanium dioxide', 'ci 77891', '微粒子酸化チタン'],
    category: 'uv_filter',
    riskLevel: 'safe',
    reasonJa: '紫外線を反射・散乱させて防ぐ無機の粉体（紫外線散乱剤）です。EUの規則（Annex VI）で紫外線防止剤として認められています。白い色を付ける顔料としても使われます。',
    sensitiveSkinAdviceJa: UV_SCATTERER_ADVICE,
    sources: [REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'zinc_oxide',
    nameJa: '酸化亜鉛',
    nameEn: 'Zinc Oxide',
    aliases: ['酸化亜鉛', 'zinc oxide', 'ci 77947'],
    category: 'uv_filter',
    riskLevel: 'safe',
    reasonJa: '紫外線を反射・散乱させて防ぐ無機の粉体（紫外線散乱剤）です。EUの規則（Annex VI）で紫外線防止剤として認められています。',
    sensitiveSkinAdviceJa: UV_SCATTERER_ADVICE,
    sources: [REF.euCosmetics],
    reviewedAt: REVIEWED_2026_10_18,
  },

  // ==========================================
  // 🟢 肌を整える・うるおいを保つ成分（化粧品の効能の範囲の言葉で書く。鎮静・修復・抗炎症は使わない）
  // ==========================================
  {
    id: 'ceramides',
    nameJa: 'ヒト型セラミド（NP, AP, EOP, NS）',
    nameEn: 'Human-Type Ceramides (NP, AP, EOP, NS)',
    aliases: ['セラミド', 'セラミドnp', 'セラミドap', 'セラミドeop', 'セラミドns', 'セラミド2', 'セラミド3', 'セラミド6ii', 'セラミド1', 'ceramide np', 'ceramide ap', 'ceramide eop'],
    category: 'barrier_support',
    riskLevel: 'safe',
    reasonJa: '角層の細胞間脂質の主成分と同じ構造の成分で、角層のうるおいを保ちます。米国の安全性評価（CIR）は化粧品での使用を安全としています。',
    sensitiveSkinAdviceJa: '乾燥しやすい肌の保湿成分としてよく使われます。',
    sources: [REF.cirCeramides],
    reviewedAt: REVIEWED,
  },
  {
    id: 'dipotassium_glycyrrhizate',
    nameJa: 'グリチルリチン酸ジカリウム（グリチルリチン酸2K）',
    nameEn: 'Dipotassium Glycyrrhizate',
    aliases: ['グリチルリチン酸2k', 'グリチルリチン酸ジカリウム', 'グリチルリチン酸二カリウム', 'dipotassium glycyrrhizate'],
    category: 'soothing',
    riskLevel: 'safe',
    reasonJa: '甘草の根に含まれる成分から作られる成分です。医薬部外品では肌荒れを防ぐ有効成分として承認されており、化粧品では肌をすこやかに保つ目的で配合されます。',
    sensitiveSkinAdviceJa: '肌荒れ防止をうたう医薬部外品の有効成分として広く使われています。',
    sources: [REF.cirGlycyrrhizates],
    reviewedAt: REVIEWED,
  },
  {
    id: 'stearyl_glycyrrhetinate',
    nameJa: 'グリチルレチン酸ステアリル',
    nameEn: 'Stearyl Glycyrrhetinate',
    aliases: ['グリチルレチン酸ステアリル', 'stearyl glycyrrhetinate'],
    category: 'soothing',
    riskLevel: 'safe',
    reasonJa: '甘草の根に含まれる成分から作られる成分です。医薬部外品では肌荒れを防ぐ有効成分として承認されており、化粧品では肌をすこやかに保つ目的で配合されます。米国の安全性評価（CIR）は、使われている濃度（最大1%）で刺激やアレルギーの原因にならないとし、化粧品での使用を安全としています。',
    sensitiveSkinAdviceJa: '肌荒れ防止をうたう医薬部外品の有効成分として使われます。',
    sources: [REF.cirGlycyrrhizates],
    reviewedAt: REVIEWED_2026_10_18,
  },
  {
    id: 'allantoin',
    nameJa: 'アラントイン',
    nameEn: 'Allantoin',
    aliases: ['アラントイン', 'allantoin'],
    category: 'soothing',
    riskLevel: 'safe',
    reasonJa: '肌荒れを防ぐ目的で配合される成分で、刺激の報告は少ない成分です。米国の安全性評価（CIR）は化粧品での使用を安全としています。',
    sensitiveSkinAdviceJa: '肌荒れ防止をうたう医薬部外品の有効成分として使われます。',
    sources: [REF.cirAllantoin],
    reviewedAt: REVIEWED,
  },
  {
    id: 'centella_asiatica',
    nameJa: 'ツボクサエキス / マデカッソシド (CICA)',
    nameEn: 'Centella Asiatica Extract / Madecassoside (CICA)',
    aliases: ['ツボクサエキス', 'ツボクサ葉エキス', 'マデカッソシド', 'アシアチコシド', 'マデカシン酸', 'アシアチン酸', 'センテラエキス', 'centella asiatica extract', 'madecassoside', 'asiaticoside', 'cica'],
    category: 'soothing',
    riskLevel: 'safe',
    reasonJa: 'ツボクサ由来の成分で、マデカッソシド等のトリテルペンを含みます。化粧品では肌を整える目的で配合されます。',
    sensitiveSkinAdviceJa: '肌荒れケアをうたう製品に配合されます。人での臨床データはまだ多くありません。',
    sources: [REF.centellaReview, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'panthenol',
    nameJa: 'パンテノール（プロビタミンB5）',
    nameEn: 'Panthenol (Pro-Vitamin B5)',
    aliases: ['パンテノール', 'デクスパンテノール', 'D-パントテニルアルコール', 'DL-パントテニルアルコール', 'panthenol', 'd-panthenol'],
    category: 'soothing',
    riskLevel: 'safe',
    reasonJa: '肌でパントテン酸（ビタミンB5）に変わる保湿成分です。米国の安全性評価（CIR）は化粧品での使用を安全としています。',
    sensitiveSkinAdviceJa: '乾燥や肌荒れ対策の製品によく配合されます。',
    sources: [REF.cirPanthenol, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'niacinamide',
    nameJa: 'ナイアシンアミド（ビタミンB3）',
    nameEn: 'Niacinamide (Vitamin B3)',
    aliases: ['ナイアシンアミド', 'ニコチン酸アミド', 'niacinamide', 'nicotinamide'],
    category: 'barrier_support',
    riskLevel: 'safe',
    reasonJa: 'ビタミンB3の一種で、肌を整える成分として配合されます。米国の安全性評価（CIR）は化粧品での使用を安全としています。',
    sensitiveSkinAdviceJa: 'ナイアシン（ニコチン酸）と違い、顔のほてり（フラッシング）は起こしにくい成分です。高濃度の製品で刺激を感じる人もいます。',
    sources: [REF.cirNiacinamide, REF.nicotinamideVsNiacin],
    reviewedAt: REVIEWED,
  },
  {
    id: 'hyaluronic_acid',
    nameJa: 'ヒアルロン酸Na / 加水分解ヒアルロン酸',
    nameEn: 'Sodium Hyaluronate / Hyaluronic Acid',
    aliases: ['ヒアルロン酸na', 'ヒアルロン酸ナトリウム', '加水分解ヒアルロン酸', 'アセチルヒアルロン酸na', 'ヒアルロン酸ヒドロキシプロピルトリモニウム', 'sodium hyaluronate', 'hyaluronic acid', 'hydrolyzed hyaluronic acid'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '水分を抱える力の大きい保湿成分です。米国の安全性評価（CIR）は化粧品での使用を安全とし、動物試験で感作性は認められていません。',
    sensitiveSkinAdviceJa: '基本的な保湿成分として幅広い製品に使われます。',
    sources: [REF.cirHyaluronates, REF.jciaQuasiDrugNames],
    reviewedAt: REVIEWED,
  },
  {
    id: 'squalane',
    nameJa: 'スクワラン',
    nameEn: 'Squalane',
    aliases: ['スクワラン', '植物性スクワラン', 'squalane'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '皮脂に含まれるスクワレンに水素を添加して、酸化しにくくしたオイルです。',
    sensitiveSkinAdviceJa: '酸化しにくいため、油分を補う成分として使われます。',
    sources: [REF.squaleneReview],
    reviewedAt: REVIEWED,
  },
  {
    id: 'glycerin',
    nameJa: 'グリセリン / 濃グリセリン',
    nameEn: 'Glycerin',
    aliases: ['グリセリン', '濃グリセリン', 'glycerin', 'glycerine', 'glycerol'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '代表的な水溶性の保湿剤。角層の水分を保ち、肌にうるおいを与えます。',
    sensitiveSkinAdviceJa: '乾燥肌向けの多くの製品の基本成分です。',
    sources: [REF.glycerolReview],
    reviewedAt: REVIEWED,
  },
  {
    id: 'butylene_glycol',
    nameJa: 'BG（1,3-ブチレングリコール）',
    nameEn: 'Butylene Glycol (BG)',
    aliases: ['bg', '1,3-ブチレングリコール', 'ブチレングリコール', 'butylene glycol'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '保湿剤・溶剤として広く使われる多価アルコール。刺激は少ない成分ですが、まれに接触アレルギーの報告があります。',
    sensitiveSkinAdviceJa: '多くの化粧品に含まれる基本成分です。',
    sources: [REF.butyleneGlycolAllergy],
    reviewedAt: REVIEWED,
  },
  {
    id: 'isopentyldiol',
    nameJa: 'イソペンチルジオール',
    nameEn: 'Isopentyldiol',
    aliases: ['イソペンチルジオール', 'isopentyldiol', 'イソプレングリコール', 'isoprene glycol'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '保湿剤・溶剤として使われる多価アルコール（ジオール）。米国の安全性評価（CIR）は、化粧品での今の使い方で安全としています。',
    sensitiveSkinAdviceJa: '化粧水・美容液によく使われる保湿成分です。',
    sources: [REF.cirAlkaneDiols],
    reviewedAt: REVIEWED_2026_12_03,
  },
  {
    id: 'sodium_pca',
    nameJa: 'PCA-Na（ピロリドンカルボン酸Na）',
    nameEn: 'Sodium PCA',
    aliases: ['pca-na', 'pcaソーダ', 'ピロリドンカルボン酸na', 'ピロリドンカルボン酸ナトリウム', 'sodium pca', 'pca', 'ピロリドンカルボン酸'],
    category: 'moisturizer',
    riskLevel: 'safe',
    reasonJa: '角層にもともとある保湿成分（天然保湿因子）のひとつ。米国の安全性評価（CIR）は化粧品での使用を安全としています。亜硝酸塩などニトロソ化を起こす成分と一緒には配合しないこととしています。',
    sensitiveSkinAdviceJa: '肌のうるおいを保つ成分として広く使われています。',
    sources: [REF.cirPca],
    reviewedAt: REVIEWED_2026_12_03,
  },
  {
    // 「鉱物油フリー」の頼みを読むための項目（docs/plans/mineral-oil-avoid-request.md）。評価はルールの「エモリエント油」と同じ。
    // イソパラフィン・水添ポリイソブテンなど名前で決まらない炭化水素は、ここに入れず AI が判定する（analyzer/mineral-oil.ts）
    id: 'mineral_oil',
    nameJa: '鉱物油（ミネラルオイル・ワセリン等）',
    nameEn: 'Mineral Oil (Paraffinum Liquidum, Petrolatum)',
    aliases: [
      '鉱物油',
      'ミネラルオイル',
      '流動パラフィン',
      'パラフィン',
      'ワセリン',
      '白色ワセリン',
      'ペトロラタム',
      'マイクロクリスタリンワックス',
      'セレシン',
      'オゾケライト',
      'mineral oil',
      'paraffinum liquidum',
      'petrolatum',
      'paraffin',
      'microcrystalline wax',
      'cera microcristallina',
      'ceresin',
      'ozokerite',
    ],
    category: 'barrier_support',
    riskLevel: 'safe',
    reasonJa: '石油を精製して得られる炭化水素の油・ロウです。肌の表面をおおって水分の蒸発を防ぎます。酸化しにくく、アレルギーの報告はまれです。',
    sensitiveSkinAdviceJa: 'EUでは、純度の基準を満たしたものだけが化粧品に使えます。「鉱物油フリー」の製品を選びたい場合は、全成分表示で確かめられます。',
    sources: [REF.mineralOilsReview2019],
    reviewedAt: '2026-11-24',
  },

  // ==========================================
  // 日本の事例（docs/plans/japan-ingredient-data.md の Step 3）
  // ==========================================
  {
    id: 'hydrolyzed_wheat',
    nameJa: '加水分解コムギ（加水分解コムギ末）',
    nameEn: 'Hydrolyzed Wheat Protein',
    aliases: ['加水分解コムギ', '加水分解コムギ末', '加水分解コムギタンパク', '加水分解小麦', '加水分解小麦タンパク', 'hydrolyzed wheat protein', 'hydrolyzed wheat gluten'],
    category: 'other',
    // 事例は加水分解コムギ末を配合した石けん。小麦タンパクの加水分解物すべての評価ではないため「軽度の注意」。
    // 小麦アレルギーの人への注意は、製品の注記（小麦由来の成分）で出す
    riskLevel: 'low_caution',
    reasonJa:
      '小麦のタンパク質を分解した成分です。加水分解コムギ末を配合した石けん（「茶のしずく石鹸」など）の使用後に、顔のかゆみが出たり、小麦を食べた後の運動でアナフィラキシーなどの全身性アレルギーを起こしたりする例が相次いで報告され、製品は自主回収されました。使用者が気づかないうちにこの成分に感作された可能性が否定できないとして、厚生労働省が2010年と2011年に通知を出しています。',
    sensitiveSkinAdviceJa:
      '小麦アレルギーがある方や、この成分を含む製品で顔のかゆみ・腫れが出たことがある方は避けてください。厚生労働省は2011年の通知で、小麦由来の成分に「小麦由来」などと表示するよう業界に求めています（成分名に「小麦」「コムギ」が入る場合は成分名だけでよいとされています）。',
    sources: [REF.mhlwWheatSoapRecall, REF.mhlwWheatNotice2010, REF.mhlwWheatLabelling2011],
    reviewedAt: '2026-10-14',
  },

  // ==========================================
  // 色素（2026-11-07。docs/plans/ingredient-db-audit.md の Additions）
  // 名前の形で照合する（src/lib/data/tar-dyes.ts。ingredient-match の findMatchingKnownIngredient）。
  // 個別の報告がある赤色219号・黄色204号は別の項目にして、総合判定に数える
  // ==========================================
  {
    id: 'brilliant_lake_red_r',
    nameJa: '赤色219号（ブリリアントレーキレッドR）',
    nameEn: 'Red No. 219 (Brilliant Lake Red R)',
    aliases: ['赤色219号', '赤219', 'ブリリアントレーキレッドR', 'Brilliant Lake Red R'],
    category: 'other',
    riskLevel: 'low_caution',
    reasonJa:
      '1970年代の日本で、化粧品による顔の色素沈着を伴う皮膚炎の主な原因と報告された色素です。患者53人の調査では、パッチテストで陽性になった割合がほかのタール色素より高く（38人中22人）、のちの研究で、当時市販されていたこの色素に不純物として混じっていたスダンIが強いアレルゲンで、精製した色素そのものの感作性は弱いと報告されています。日本化粧品工業会の自主基準（1988年）は、この色素に含まれる1-フェニルアゾ-2-ナフトール（スダンI）を5ppm以下に決めています。',
    sensitiveSkinAdviceJa:
      '色の付いた化粧品で肌が荒れたことや、顔に色素沈着が出たことがある場合は、全成分表示の「赤219」「赤色219号」を確かめてください。',
    sources: [REF.jpTarDyeOrdinance, REF.sugaiTarDyes1977, REF.kozukaLakeRed1979, REF.kozukaAzoDyes1980, REF.jciaTarColorSummaryJa],
    reviewedAt: '2026-11-07',
  },
  {
    id: 'quinoline_yellow_ss',
    nameJa: '黄色204号（キノリンイエローSS）',
    nameEn: 'Yellow No. 204 (Quinoline Yellow SS, D&C Yellow No. 11)',
    aliases: ['黄色204号', '黄204', 'キノリンイエローSS', 'Quinoline Yellow SS', 'D&C Yellow No. 11', 'D&C Yellow 11'],
    category: 'other',
    riskLevel: 'low_caution',
    reasonJa:
      '米国の D&C Yellow No. 11 と同じ色素（2-(2-キノリル)-1,3-インダンジオン）です。整髪料や唇の皮膚炎などで、この色素によるアレルギー性接触皮膚炎の症例が複数報告されており、ごく低い濃度で反応した例もあります。',
    sensitiveSkinAdviceJa:
      '色の付いた化粧品で肌が荒れたことがある場合は、全成分表示の「黄204」「黄色204号」を確かめてください。',
    sources: [REF.jpTarDyeOrdinance, REF.cfrDcYellow11, REF.bjorknerYellow11_1983, REF.komamuraQuinophthalone1989, REF.sassevilleYellow11_2009],
    reviewedAt: '2026-11-07',
  },
  {
    id: 'tar_dye',
    nameJa: 'タール色素（赤202・黄4 など）',
    nameEn: 'Japanese certified colors (tar dyes)',
    aliases: ['タール色素', '法定色素'],
    category: 'other',
    riskLevel: 'safe',
    reasonJa:
      '「赤色202号」「黄4」のような名前の色素は、厚生労働省の省令で化粧品に使えると決められた合成の色素（タール色素、83品目）です。400番台・500番台は、粘膜に使わない化粧品だけに使えます。1970年代に化粧品の色素で顔に色素沈着を伴う皮膚炎が報告され、患者のパッチテストでは、特に赤色219号が、ほかのタール色素より高い割合で陽性になりました（赤色219号は別の項目で説明しています）。',
    sensitiveSkinAdviceJa:
      '色の付いた化粧品で肌が荒れたことがある場合は、その製品の色素の名前（赤202、黄4 など）を控えておくと、次に避ける目安になります。',
    sources: [REF.jpTarDyeOrdinance, REF.sugaiTarDyes1977, REF.kozukaAzoDyes1980, REF.jciaTarColorSummaryEn],
    reviewedAt: '2026-11-07',
  },
  {
    id: 'synthetic_dye_ci',
    nameJa: '合成色素（CI番号の表示）',
    nameEn: 'Synthetic organic colorant (CI 10000–74999)',
    aliases: [],
    category: 'other',
    riskLevel: 'safe',
    reasonJa:
      'Colour Index の番号（CI）で書かれた色素のうち、10000〜74999 番台は合成の有機色素です（11000〜39999 番台がアゾ色素）。日本で化粧品に使えるタール色素のどれに当たるかは、この番号だけでは分かりません。色素は、刺激よりも、一部の色素と不純物によるアレルギー性の皮膚炎が報告されています。',
    sensitiveSkinAdviceJa:
      '色の付いた化粧品で肌が荒れたことがある場合は、その製品の CI 番号を控えておくと、次に避ける目安になります。',
    sources: [REF.colourIndexGroups, REF.jciaTarColorSummaryEn, REF.sugaiTarDyes1977, REF.kozukaAzoDyes1980],
    reviewedAt: '2026-11-07',
  },
];
