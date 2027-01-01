import { ContentPage, CompareCallToAction, NonMedicalNotice, PageLink } from '@/components/content/ContentPage';
import { ContactEmail } from '@/components/legal/ContactEmail';
import { ExternalLink } from '@/components/legal/LegalPage';
import { KNOWN_INGREDIENTS } from '@/lib/data/ingredients-db';
import { riskBadge, riskOf } from '@/components/ui/design';
import { pageMetadata } from '@/lib/page-metadata';
import type { IngredientRiskLevel } from '@/lib/types';

export const metadata = pageMetadata({
  title: 'コスメ探偵について（成分の比べ方と出典）',
  description:
    'コスメ探偵（CosmeTantei）が化粧品の全成分を比べて原因候補を示す方法、成分の説明の出典、更新の方針、できないことをまとめています。医療上の診断ではありません。',
  path: '/about',
});

/** 成分の説明でよく使う、公的機関・業界団体・専門機関（個別の出典は成分のページに出す） */
const SOURCES: { name: string; use: string; url: string }[] = [
  {
    name: 'EU 化粧品規則（Regulation (EC) No 1223/2009）',
    use: '配合の禁止・上限、表示が必要な香料アレルゲン',
    url: 'https://eur-lex.europa.eu/eli/reg/2009/1223/oj',
  },
  {
    name: 'SCCS（EUの消費者安全科学委員会）',
    use: '防腐剤などの成分ごとの意見書',
    url: 'https://health.ec.europa.eu/scientific-committees/scientific-committee-consumer-safety-sccs_en',
  },
  {
    name: '厚生労働省「化粧品基準」',
    use: '日本での配合の禁止・上限',
    url: 'https://www.mhlw.go.jp/content/000491511.pdf',
  },
  { name: '日本化粧品工業会（JCIA）', use: '全成分表示の書き方、医薬部外品の成分名', url: 'https://www.jcia.org/' },
  { name: 'CIR（Cosmetic Ingredient Review）', use: '化粧品成分の評価報告', url: 'https://www.cir-safety.org/' },
  {
    name: 'ACDS（米国接触皮膚炎学会）',
    use: '「Allergen of the Year」など、接触アレルギーの情報',
    url: 'https://www.contactderm.org/',
  },
];

/** 成分のページに出す目安の意味（src/lib/types の IngredientRiskLevel。「未評価」は図鑑には無い） */
const RISK_MEANINGS: [IngredientRiskLevel, string][] = [
  ['high_irritant', '刺激やアレルギーの報告が多い、または規制で注意が求められている成分'],
  ['moderate_irritant', '敏感肌では乾燥や刺激を感じやすい成分'],
  ['active_caution', '濃度や使い方、ほかの成分との併用によって刺激になりうる成分'],
  ['low_caution', '人によって刺激を感じることがある、または一部でアレルギーの報告がある成分'],
  ['safe', '刺激の報告が少ない成分（刺激が起きないという意味ではありません）'],
];

export default function AboutPage() {
  return (
    <ContentPage
      title="コスメ探偵について"
      crumbs={[
        { name: 'トップ', path: '/' },
        { name: 'コスメ探偵について', path: '/about' },
      ]}
    >
      <div className="mt-4 space-y-4 text-[0.9375rem] leading-relaxed [&_h2]:mt-10 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-ink [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_li_a]:text-primary [&_li_a]:underline">
        <p>
          コスメ探偵（CosmeTantei）は、肌荒れ・ヒリつき・赤みが出た化粧品と、問題なく使えている化粧品の全成分を比べて、刺激の原因になりうる成分の候補を示す無料のWebツールです。
        </p>
        <NonMedicalNotice />

        <h2>成分の比べ方</h2>
        <ol>
          <li>「肌荒れしたコスメ」と「使えるコスメ」を、商品名・バーコード・成分表示の入力で登録します。</li>
          <li>それぞれの全成分表示を読み取り、「BG」と「1,3-ブチレングリコール」のような書き方の違いをそろえます。</li>
          <li>肌荒れしたコスメに入っていて、使えるコスメには入っていない成分を取り出します。</li>
          <li>取り出した成分を、刺激やアレルギーの報告をもとにした目安の順に並べ、候補として示します。</li>
        </ol>
        <p>
          使えるコスメにも入っている成分は候補から外れるので、使えるコスメの登録が増えるほど候補を絞り込みやすくなります。ただし、配合量、体調、使い方、ほかの製品との組み合わせでも肌の反応は変わるため、候補は原因を確定するものではありません。
        </p>

        <h2>成分の説明と出典</h2>
        <p>
          <PageLink href="/ingredients">成分図鑑</PageLink>の{KNOWN_INGREDIENTS.length}
          の成分は、次のような公開情報や論文と照合して説明を書いています。成分ごとの出典と照合した日は、それぞれの成分のページに載せています。
        </p>
        <ul>
          {SOURCES.map(({ name, use, url }) => (
            <li key={url}>
              <ExternalLink href={url}>
                {name}
                <span className="sr-only">（新しいタブで開く）</span>
              </ExternalLink>
              ：{use}
            </li>
          ))}
        </ul>
        <p>
          トップ画面で成分を調べたときは、AIが解説を書くことがあります（図鑑にある成分を「AIでさらに詳しく調べる」で調べたときを含みます）。AIの解説には誤りが含まれる場合があり、成分図鑑には載せていません。
        </p>

        <h2>刺激の目安</h2>
        <p>出典の内容をもとに、成分を次の5つに分けています。配合量や製品全体の刺激を示すものではありません。</p>
        <ul className="!list-none !pl-0">
          {RISK_MEANINGS.map(([level, meaning]) => (
            <li key={level} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={riskBadge(level)}>{riskOf(level).label}</span>
              <span>{meaning}</span>
            </li>
          ))}
        </ul>

        <h2>更新の方針</h2>
        <p>
          規制の改正や新しい評価を確認したとき、または誤りの指摘を受けて確かめたときに、出典と照合し直して説明と日付を更新します。お店や外部データベースから取得した商品の成分一覧をもとにしたページは作りません。
        </p>

        <h2>書き方の決まり</h2>
        <ul>
          <li>成分は「候補」として示し、原因を言い切りません。</li>
          <li>どの成分や製品についても、安全性や効果を保証しません。</li>
          <li>成分の働きは、化粧品の効能の範囲の言葉で説明します。</li>
          <li>症状があるときの手当ての方法は示さず、使用の中止と皮膚科専門医への相談をお伝えします。</li>
        </ul>

        <h2>広告について</h2>
        <p>
          このページと成分図鑑には、販売ページへの広告リンクを置いていません。トップ画面の結果に出す販売ページへのリンクには「PR」と表示しています。詳しくは
          <PageLink href="/terms">利用規約</PageLink>をご覧ください。
        </p>

        <h2>運営者</h2>
        <p>
          コスメ探偵 運営事務局が運営しています。医療機関ではなく、診察や治療についての相談は受け付けていません。誤りのご指摘やお問い合わせは、メールでご連絡ください：
          <ContactEmail />
        </p>
        <p>
          入力した情報の扱いは<PageLink href="/privacy">プライバシーポリシー</PageLink>に記載しています。
        </p>
      </div>
      <div className="mt-10">
        <CompareCallToAction />
      </div>
    </ContentPage>
  );
}
