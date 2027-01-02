import { ContentPage, CompareCallToAction, NonMedicalNotice, PageLink } from '@/components/content/ContentPage';
import { JsonLd } from '@/components/content/JsonLd';
import { IngredientSearchList } from '@/components/content/IngredientSearchList';
import { ingredientGroups, labelNames } from '@/lib/ingredient-pages';
import type { ListedGroup } from '@/lib/ingredient-search';
import { pageMetadata } from '@/lib/page-metadata';
import { ingredientSetJsonLd } from '@/lib/structured-data';

const groups = ingredientGroups();
const all = groups.flatMap((g) => g.ingredients);
/** 検索の部品（ブラウザ）に渡す項目。表示と検索に使うものだけ（説明・出典は渡さない） */
const listed: ListedGroup[] = groups.map(({ category, heading, ingredients }) => ({
  category,
  heading,
  ingredients: ingredients.map((i) => ({ id: i.id, nameJa: i.nameJa, nameEn: i.nameEn, riskLevel: i.riskLevel, aliases: labelNames(i) })),
}));

export const metadata = pageMetadata({
  title: '化粧品成分図鑑',
  description: `化粧品の全成分表示で見かける${all.length}の成分について、肌への刺激の目安、敏感肌の注意点、成分表示での名前、出典をまとめています。医療上の診断ではありません。`,
  path: '/ingredients',
});

export default function IngredientsPage() {
  return (
    <ContentPage
      title="化粧品成分図鑑"
      crumbs={[
        { name: 'トップ', path: '/' },
        { name: '成分図鑑', path: '/ingredients' },
      ]}
    >
      <JsonLd data={ingredientSetJsonLd(all)} />
      <div className="mt-4 space-y-4 text-[0.9375rem] leading-relaxed">
        <p>
          化粧品の全成分表示で見かける{all.length}の成分を、種類ごとにまとめました。成分名を押すと、刺激の目安、敏感肌の注意点、成分表示での名前、出典を確認できます。目安の決め方は「
          <PageLink href="/about">コスメ探偵について</PageLink>」をご覧ください。
        </p>
        <NonMedicalNotice />
      </div>
      <IngredientSearchList groups={listed} />
      <div className="mt-10">
        <CompareCallToAction />
      </div>
    </ContentPage>
  );
}
