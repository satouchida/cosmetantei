/**
 * 成分名の対訳（日本の表示名称・英語の INCI 名・韓国の表示名称）。同じ成分を、ラベルの言語が違っても同じ成分として扱うために使う。
 *
 * 1行が1成分：「日本語 ; 英語 ; 韓国語」。同じ言語の別の書き方は「|」で区切る。
 * - 日本語の先頭の名前で評価を決める（成分DB → ルール）。ここには刺激の評価を書かない（評価の出典は ingredients-db.ts だけ）
 * - 英語の先頭の名前（INCI 名）が、言語によらない ID になる
 * - 韓国語の新旧のつづり（다이/디・글라이콜/글리콜 等）は、照合のときにそろえる（foldHangulSpelling）ので両方は書かない
 * - 広く使われる基剤と、成分DBの成分だけを、一般的な知識から1つずつ書いている。日本化粧品工業会の成分表示名称リストは
 *   写さない（サイトポリシーにより無断の複製・加工ができない。label-parser.ts と同じ）
 * - 同じ名前を2つの行に書かない（テスト 347 で確かめる）
 */
export const INGREDIENT_CANON = `
水|精製水 ; Water|Aqua|Eau|Water/Aqua|Aqua/Water|Water/Aqua/Eau|Aqua/Water/Eau|Purified Water|Deionized Water ; 정제수|물|증류수|탈이온수|이온교환수
グリセリン|濃グリセリン ; Glycerin|Glycerine|Glycerol ; 글리세린|농글리세린
BG|1,3-ブチレングリコール|ブチレングリコール ; Butylene Glycol|1,3-Butylene Glycol|1,3-Butanediol ; 부틸렌글라이콜|1,3-부틸렌글라이콜
DPG|ジプロピレングリコール ; Dipropylene Glycol ; 다이프로필렌글라이콜
PG|プロピレングリコール ; Propylene Glycol ; 프로필렌글라이콜
ペンチレングリコール|1,2-ペンタンジオール ; Pentylene Glycol|1,2-Pentanediol ; 펜틸렌글라이콜|1,2-펜탄다이올
1,2-ヘキサンジオール ; 1,2-Hexanediol ; 1,2-헥산다이올|헥산다이올
プロパンジオール|1,3-プロパンジオール ; Propanediol|1,3-Propanediol ; 프로판다이올|1,3-프로판다이올
ジグリセリン ; Diglycerin ; 다이글리세린
イソペンチルジオール ; Isopentyldiol ; 아이소펜틸다이올
カプリリルグリコール ; Caprylyl Glycol|1,2-Octanediol ; 카프릴릴글라이콜|1,2-옥탄다이올
エチルヘキシルグリセリン ; Ethylhexylglycerin ; 에틸헥실글리세린
香料 ; Fragrance|Parfum|Fragrance (Parfum)|Parfum (Fragrance)|Parfum/Fragrance|Fragrance/Parfum|Perfume ; 향료|착향제|퍼퓸
リモネン ; Limonene|D-Limonene ; 리모넨
リナロール ; Linalool ; 리날룰|리날로올
シトラール ; Citral ; 시트랄
ゲラニオール ; Geraniol ; 제라니올
シトロネロール ; Citronellol ; 시트로넬올|시트로넬롤
クマリン ; Coumarin ; 쿠마린
オイゲノール ; Eugenol ; 유제놀
ファルネソール ; Farnesol ; 파네솔
ヘキシルシンナマル ; Hexyl Cinnamal ; 헥실신남알
安息香酸ベンジル ; Benzyl Benzoate ; 벤질벤조에이트
サリチル酸ベンジル ; Benzyl Salicylate ; 벤질살리실레이트
ケイヒ酸ベンジル ; Benzyl Cinnamate ; 벤질신나메이트
シンナマル ; Cinnamal ; 신남알
ケイヒアルコール ; Cinnamyl Alcohol ; 신나밀알코올
アミルシンナマル ; Amyl Cinnamal ; 아밀신남알
アニスアルコール ; Anise Alcohol ; 아니스알코올
ヒドロキシシトロネラール ; Hydroxycitronellal ; 하이드록시시트로넬알
イソメチルイオノン|α-イソメチルイオノン ; Alpha-Isomethyl Ionone|Isomethyl Ionone ; 알파-아이소메틸아이오논|아이소메틸아이오논
ラベンダー油 ; Lavandula Angustifolia (Lavender) Oil|Lavandula Angustifolia Oil|Lavender Oil ; 라벤더오일|라벤더꽃오일
ティーツリー葉油 ; Melaleuca Alternifolia (Tea Tree) Leaf Oil|Melaleuca Alternifolia Leaf Oil|Tea Tree Oil|Tea Tree Leaf Oil ; 티트리잎오일|티트리오일
オレンジ果皮油 ; Citrus Aurantium Dulcis (Orange) Peel Oil|Citrus Aurantium Dulcis Peel Oil|Orange Peel Oil ; 오렌지껍질오일|오렌지오일
レモン果皮油 ; Citrus Limon (Lemon) Peel Oil|Citrus Limon Peel Oil|Lemon Peel Oil|Citrus Medica Limonum (Lemon) Peel Oil|Citrus Medica Limonum Peel Oil ; 레몬껍질오일|레몬오일
ベルガモット果皮油 ; Citrus Aurantium Bergamia (Bergamot) Peel Oil|Citrus Aurantium Bergamia Peel Oil|Bergamot Peel Oil ; 베르가모트껍질오일|베르가모트오일|베르가못오일
ベルガモット果実油 ; Citrus Aurantium Bergamia (Bergamot) Fruit Oil|Citrus Aurantium Bergamia Fruit Oil|Bergamot Fruit Oil ; 베르가모트열매오일
マンダリンオレンジ果皮油 ; Citrus Nobilis (Mandarin Orange) Peel Oil|Citrus Nobilis Peel Oil|Mandarin Orange Peel Oil ; 만다린오렌지껍질오일
ビターオレンジ果皮油 ; Citrus Aurantium Amara (Bitter Orange) Peel Oil|Citrus Aurantium Amara Peel Oil|Bitter Orange Peel Oil ; 비터오렌지껍질오일
グレープフルーツ果皮油 ; Citrus Paradisi (Grapefruit) Peel Oil|Citrus Grandis (Grapefruit) Peel Oil|Grapefruit Peel Oil ; 자몽껍질오일|자몽오일
ローズマリー葉油 ; Rosmarinus Officinalis (Rosemary) Leaf Oil|Rosmarinus Officinalis Leaf Oil|Rosemary Leaf Oil ; 로즈마리잎오일|로즈마리오일
ユーカリ葉油 ; Eucalyptus Globulus Leaf Oil ; 유칼립투스잎오일|유칼립투스오일
ペパーミント油|セイヨウハッカ油 ; Mentha Piperita (Peppermint) Oil|Mentha Piperita Oil|Peppermint Oil ; 페퍼민트오일|페퍼민트잎오일
ニオイテンジクアオイ油 ; Pelargonium Graveolens Oil|Pelargonium Graveolens Flower Oil ; 제라늄꽃오일|제라늄오일
レモン果汁 ; Citrus Limon (Lemon) Juice|Citrus Limon Juice|Lemon Juice ; 레몬즙|레몬열매즙
エタノール|無水エタノール ; Alcohol|Ethanol|Ethyl Alcohol ; 에탄올|알코올|무수에탄올
変性アルコール ; Alcohol Denat.|Alcohol Denat|Denatured Alcohol ; 변성알코올|변성에탄올
イソプロパノール ; Isopropyl Alcohol|Isopropanol ; 아이소프로필알코올|아이소프로판올
ラウリル硫酸Na ; Sodium Lauryl Sulfate ; 소듐라우릴설페이트
ラウレス硫酸Na ; Sodium Laureth Sulfate ; 소듐라우레스설페이트
ココ硫酸Na ; Sodium Coco-Sulfate ; 소듐코코설페이트
オレフィン(C14-16)スルホン酸Na ; Sodium C14-16 Olefin Sulfonate ; 소듐C14-16올레핀설포네이트
メチルイソチアゾリノン ; Methylisothiazolinone ; 메틸아이소티아졸리논
メチルクロロイソチアゾリノン ; Methylchloroisothiazolinone ; 메틸클로로아이소티아졸리논
フェノキシエタノール ; Phenoxyethanol ; 페녹시에탄올
ベンジルアルコール ; Benzyl Alcohol ; 벤질알코올
メチルパラベン ; Methylparaben ; 메틸파라벤
エチルパラベン ; Ethylparaben ; 에틸파라벤
プロピルパラベン ; Propylparaben ; 프로필파라벤
ブチルパラベン ; Butylparaben ; 부틸파라벤
クロルフェネシン ; Chlorphenesin ; 클로페네신
安息香酸Na ; Sodium Benzoate ; 소듐벤조에이트
ソルビン酸K ; Potassium Sorbate ; 포타슘소르베이트
デヒドロ酢酸Na ; Sodium Dehydroacetate ; 소듐디하이드로아세테이트
ヒドロキシアセトフェノン ; Hydroxyacetophenone ; 하이드록시아세토페논
カプリルヒドロキサム酸 ; Caprylhydroxamic Acid ; 카프릴하이드록사믹애씨드
ベンザルコニウムクロリド ; Benzalkonium Chloride ; 벤잘코늄클로라이드
ブチルカルバミン酸ヨウ化プロピニル ; Iodopropynyl Butylcarbamate ; 아이오도프로피닐부틸카바메이트
ポリアミノプロピルビグアニド ; Polyaminopropyl Biguanide ; 폴리아미노프로필바이구아나이드
セトリモニウムクロリド ; Cetrimonium Chloride ; 세트리모늄클로라이드
レチノール ; Retinol ; 레티놀
サリチル酸 ; Salicylic Acid ; 살리실릭애씨드|살리실산
グリコール酸 ; Glycolic Acid ; 글라이콜릭애씨드
乳酸 ; Lactic Acid ; 락틱애씨드|젖산
リンゴ酸 ; Malic Acid ; 말릭애씨드
マンデル酸 ; Mandelic Acid ; 만델릭애씨드
グルコノラクトン ; Gluconolactone ; 글루코노락톤
アスコルビン酸 ; Ascorbic Acid|L-Ascorbic Acid ; 아스코빅애씨드|아스코르빅애씨드|아스코르브산
3-O-エチルアスコルビン酸 ; 3-O-Ethyl Ascorbic Acid|Ethyl Ascorbic Acid ; 3-O-에틸아스코빅애씨드|에틸아스코빌에터
アスコルビルグルコシド ; Ascorbyl Glucoside ; 아스코빌글루코사이드
オキシベンゾン-3 ; Benzophenone-3|Oxybenzone ; 벤조페논-3|옥시벤존
オクトクリレン ; Octocrylene ; 옥토크릴렌
メトキシケイヒ酸エチルヘキシル ; Ethylhexyl Methoxycinnamate|Octinoxate ; 에틸헥실메톡시신나메이트
ジエチルアミノヒドロキシベンゾイル安息香酸ヘキシル ; Diethylamino Hydroxybenzoyl Hexyl Benzoate ; 다이에틸아미노하이드록시벤조일헥실벤조에이트
ビスエチルヘキシルオキシフェノールメトキシフェニルトリアジン ; Bis-Ethylhexyloxyphenol Methoxyphenyl Triazine|Bemotrizinol ; 비스-에틸헥실옥시페놀메톡시페닐트리아진
エチルヘキシルトリアゾン ; Ethylhexyl Triazone ; 에틸헥실트리아존
サリチル酸エチルヘキシル ; Ethylhexyl Salicylate|Octisalate ; 에틸헥실살리실레이트
t-ブチルメトキシジベンゾイルメタン ; Butyl Methoxydibenzoylmethane|Avobenzone ; 부틸메톡시다이벤조일메탄
ポリシリコーン-15 ; Polysilicone-15 ; 폴리실리콘-15
ドロメトリゾールトリシロキサン ; Drometrizole Trisiloxane ; 드로메트리졸트라이실록산
酸化チタン ; Titanium Dioxide ; 티타늄다이옥사이드|이산화티탄
酸化亜鉛 ; Zinc Oxide ; 징크옥사이드|산화아연
セラミドNP ; Ceramide NP ; 세라마이드엔피|세라마이드NP
グリチルリチン酸2K ; Dipotassium Glycyrrhizate ; 다이포타슘글리시리제이트
グリチルレチン酸ステアリル ; Stearyl Glycyrrhetinate ; 스테아릴글리시레티네이트
アラントイン ; Allantoin ; 알란토인
ツボクサエキス ; Centella Asiatica Extract ; 병풀추출물|센텔라아시아티카추출물
マデカッソシド ; Madecassoside ; 마데카소사이드
パンテノール ; Panthenol|D-Panthenol|Dexpanthenol ; 판테놀|덱스판테놀
ナイアシンアミド ; Niacinamide|Nicotinamide ; 나이아신아마이드|니코틴아마이드
ヒアルロン酸Na ; Sodium Hyaluronate ; 소듐하이알루로네이트|히알루론산나트륨
加水分解ヒアルロン酸 ; Hydrolyzed Hyaluronic Acid ; 하이드롤라이즈드하이알루로닉애씨드
スクワラン ; Squalane ; 스쿠알란|스쿠알레인
PCA-Na ; Sodium PCA ; 소듐피씨에이
ミネラルオイル ; Mineral Oil|Paraffinum Liquidum ; 미네랄오일
ワセリン ; Petrolatum ; 페트롤라툼|바셀린
加水分解コムギタンパク ; Hydrolyzed Wheat Protein ; 하이드롤라이즈드밀단백질|가수분해밀단백질
ヒノキチオール ; Hinokitiol ; 히노키티올
メントール ; Menthol|L-Menthol ; 멘톨
アルブチン ; Arbutin ; 알부틴
α-アルブチン ; Alpha-Arbutin ; 알파-알부틴
トウガラシ果実エキス ; Capsicum Annuum Fruit Extract|Capsicum Frutescens Fruit Extract ; 고추추출물|고추열매추출물
ビサボロール ; Bisabolol|Alpha-Bisabolol ; 비사보롤
エクトイン ; Ectoine|Ectoin ; 엑토인
ジメチコン ; Dimethicone ; 다이메티콘|디메치콘
シクロペンタシロキサン ; Cyclopentasiloxane ; 사이클로펜타실록세인|사이클로펜타실록산
シクロヘキサシロキサン ; Cyclohexasiloxane ; 사이클로헥사실록세인|사이클로헥사실록산
フェニルトリメチコン ; Phenyl Trimethicone ; 페닐트라이메티콘
カプリリルメチコン ; Caprylyl Methicone ; 카프릴릴메티콘
(ジメチコン/ビニルジメチコン)クロスポリマー ; Dimethicone/Vinyl Dimethicone Crosspolymer ; 다이메티콘/비닐다이메티콘크로스폴리머
ジメチコノール ; Dimethiconol ; 다이메티콘올
水添ポリイソブテン ; Hydrogenated Polyisobutene ; 하이드로제네이티드폴리아이소부텐
水添ポリデセン ; Hydrogenated Polydecene ; 하이드로제네이티드폴리데센
イソドデカン ; Isododecane ; 아이소도데케인|아이소도데칸
イソヘキサデカン ; Isohexadecane ; 아이소헥사데케인|아이소헥사데칸
トリ(カプリル酸/カプリン酸)グリセリル ; Caprylic/Capric Triglyceride ; 카프릴릭/카프릭트라이글리세라이드
トリエチルヘキサノイン ; Triethylhexanoin ; 트라이에틸헥사노인
エチルヘキサン酸セチル ; Cetyl Ethylhexanoate ; 세틸에틸헥사노에이트
イソノナン酸イソノニル ; Isononyl Isononanoate ; 아이소노닐아이소노나노에이트
パルミチン酸エチルヘキシル ; Ethylhexyl Palmitate ; 에틸헥실팔미테이트
ミリスチン酸イソプロピル ; Isopropyl Myristate ; 아이소프로필미리스테이트
ステアリン酸グリセリル ; Glyceryl Stearate ; 글리세릴스테아레이트
ステアリン酸ソルビタン ; Sorbitan Stearate ; 솔비탄스테아레이트|소르비탄스테아레이트
オリーブ脂肪酸セテアリル ; Cetearyl Olivate ; 세테아릴올리베이트
オリーブ脂肪酸ソルビタン ; Sorbitan Olivate ; 솔비탄올리베이트|소르비탄올리베이트
イソステアリン酸ソルビタン ; Sorbitan Isostearate ; 솔비탄아이소스테아레이트|소르비탄아이소스테아레이트
ステアリン酸 ; Stearic Acid ; 스테아릭애씨드
パルミチン酸 ; Palmitic Acid ; 팔미틱애씨드
ミリスチン酸 ; Myristic Acid ; 미리스틱애씨드
ラウリン酸 ; Lauric Acid ; 라우릭애씨드
セテアリルアルコール ; Cetearyl Alcohol ; 세테아릴알코올
セタノール|セチルアルコール ; Cetyl Alcohol ; 세틸알코올|세탄올
ステアリルアルコール ; Stearyl Alcohol ; 스테아릴알코올
ベヘニルアルコール ; Behenyl Alcohol ; 베헤닐알코올
オクチルドデカノール ; Octyldodecanol ; 옥틸도데칸올
ポリソルベート20 ; Polysorbate 20 ; 폴리솔베이트20
ポリソルベート60 ; Polysorbate 60 ; 폴리솔베이트60
ポリソルベート80 ; Polysorbate 80 ; 폴리솔베이트80
PEG-40水添ヒマシ油 ; PEG-40 Hydrogenated Castor Oil ; PEG-40하이드로제네이티드캐스터오일
PEG-60水添ヒマシ油 ; PEG-60 Hydrogenated Castor Oil ; PEG-60하이드로제네이티드캐스터오일
ステアリン酸PEG-100 ; PEG-100 Stearate ; PEG-100스테아레이트
ミツロウ ; Beeswax|Cera Alba|Beeswax (Cera Alba) ; 비즈왁스|밀랍
マイクロクリスタリンワックス ; Microcrystalline Wax|Cera Microcristallina ; 마이크로크리스탈린왁스
シア脂|シアバター ; Butyrospermum Parkii (Shea) Butter|Butyrospermum Parkii Butter|Shea Butter|Butyrospermum Parkii Seed Butter ; 시어버터
ホホバ種子油 ; Simmondsia Chinensis (Jojoba) Seed Oil|Simmondsia Chinensis Seed Oil|Jojoba Oil|Jojoba Seed Oil ; 호호바씨오일|호호바오일
オリーブ果実油|オリーブ油 ; Olea Europaea (Olive) Fruit Oil|Olea Europaea Fruit Oil|Olive Oil|Olive Fruit Oil ; 올리브오일|올리브열매오일
ヒマワリ種子油 ; Helianthus Annuus (Sunflower) Seed Oil|Helianthus Annuus Seed Oil|Sunflower Seed Oil ; 해바라기씨오일|해바라기오일
ヒマワリ種子油不けん化物 ; Helianthus Annuus (Sunflower) Seed Oil Unsaponifiables|Helianthus Annuus Seed Oil Unsaponifiables|Sunflower Seed Oil Unsaponifiables ; 해바라기씨오일불검화물
アーモンド油|スイートアーモンド油 ; Prunus Amygdalus Dulcis (Sweet Almond) Oil|Prunus Amygdalus Dulcis Oil|Sweet Almond Oil ; 스위트아몬드오일
アルガニアスピノサ核油 ; Argania Spinosa Kernel Oil|Argan Oil ; 아르가니아커넬오일|아르간커넬오일|아르간트리커넬오일
マカデミア種子油 ; Macadamia Ternifolia Seed Oil|Macadamia Integrifolia Seed Oil|Macadamia Seed Oil ; 마카다미아씨오일
ヤシ油 ; Cocos Nucifera (Coconut) Oil|Cocos Nucifera Oil|Coconut Oil ; 코코넛오일|코코넛야자오일
ダイズ油 ; Glycine Soja (Soybean) Oil|Glycine Soja Oil|Soybean Oil ; 대두유|콩오일|대두오일
ヒマシ油 ; Ricinus Communis (Castor) Seed Oil|Ricinus Communis Seed Oil|Castor Oil ; 피마자씨오일|피마자유
カルボマー ; Carbomer ; 카보머
キサンタンガム ; Xanthan Gum ; 잔탄검
(アクリレーツ/アクリル酸アルキル(C10-30))クロスポリマー ; Acrylates/C10-30 Alkyl Acrylate Crosspolymer ; 아크릴레이트/C10-30알킬아크릴레이트크로스폴리머
ヒドロキシエチルセルロース ; Hydroxyethylcellulose ; 하이드록시에틸셀룰로오스
セルロースガム ; Cellulose Gum ; 셀룰로오스검
ポリクオタニウム-51 ; Polyquaternium-51 ; 폴리쿼터늄-51
水酸化Na ; Sodium Hydroxide ; 소듐하이드록사이드|수산화나트륨
水酸化K ; Potassium Hydroxide ; 포타슘하이드록사이드|수산화칼륨
TEA|トリエタノールアミン ; Triethanolamine ; 트라이에탄올아민
トロメタミン ; Tromethamine ; 트로메타민
アルギニン ; Arginine|L-Arginine ; 알지닌|아르기닌
クエン酸 ; Citric Acid ; 시트릭애씨드|구연산
クエン酸Na ; Sodium Citrate|Trisodium Citrate ; 소듐시트레이트
EDTA-2Na ; Disodium EDTA ; 다이소듐이디티에이
EDTA-4Na ; Tetrasodium EDTA ; 테트라소듐이디티에이
フィチン酸 ; Phytic Acid ; 피틱애씨드
トコフェロール ; Tocopherol ; 토코페롤
酢酸トコフェロール ; Tocopheryl Acetate ; 토코페릴아세테이트
BHT ; BHT|Butylated Hydroxytoluene ; 비에이치티|부틸레이티드하이드록시톨루엔
ベタイン ; Betaine ; 베타인
トレハロース ; Trehalose ; 트레할로스|트레할로오스
ソルビトール ; Sorbitol ; 솔비톨|소르비톨
尿素 ; Urea ; 우레아|요소
グリシン ; Glycine ; 글라이신
セリン ; Serine ; 세린
アラニン ; Alanine ; 알라닌
プロリン ; Proline ; 프롤린
乳酸Na ; Sodium Lactate ; 소듐락테이트
加水分解コラーゲン ; Hydrolyzed Collagen ; 하이드롤라이즈드콜라겐|가수분해콜라겐
コレステロール ; Cholesterol ; 콜레스테롤
水添レシチン ; Hydrogenated Lecithin ; 하이드로제네이티드레시틴
シリカ ; Silica ; 실리카
マイカ ; Mica ; 마이카
タルク ; Talc ; 탤크|탈크
カオリン ; Kaolin ; 카올린
アルミナ ; Alumina ; 알루미나
塩化Na|塩化ナトリウム ; Sodium Chloride ; 소듐클로라이드|염화나트륨
硫酸Mg|硫酸マグネシウム ; Magnesium Sulfate ; 마그네슘설페이트
コカミドプロピルベタイン ; Cocamidopropyl Betaine ; 코카미도프로필베타인
ココイルグルタミン酸Na ; Sodium Cocoyl Glutamate ; 소듐코코일글루타메이트
ココイルイセチオン酸Na ; Sodium Cocoyl Isethionate ; 소듐코코일이세티오네이트
デシルグルコシド ; Decyl Glucoside ; 데실글루코사이드
ラウリルグルコシド ; Lauryl Glucoside ; 라우릴글루코사이드
チャ葉エキス ; Camellia Sinensis Leaf Extract ; 녹차추출물|녹차잎추출물
アロエベラ葉エキス ; Aloe Barbadensis Leaf Extract ; 알로에베라잎추출물
ローズマリー葉エキス ; Rosmarinus Officinalis (Rosemary) Leaf Extract|Rosmarinus Officinalis Leaf Extract ; 로즈마리잎추출물
カンゾウ根エキス ; Glycyrrhiza Glabra (Licorice) Root Extract|Glycyrrhiza Glabra Root Extract ; 감초추출물|감초뿌리추출물
ハマメリス水 ; Hamamelis Virginiana (Witch Hazel) Water|Hamamelis Virginiana Water ; 하마멜리스수|위치하젤수
`;
