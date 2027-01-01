import Link from 'next/link';
import { ContentPage, CompareCallToAction, NonMedicalNotice, PageLink } from '@/components/content/ContentPage';
import { JsonLd } from '@/components/content/JsonLd';
import { riskBadge, riskOf } from '@/components/ui/design';
import { ingredientGroups, ingredientPath } from '@/lib/ingredient-pages';
import { pageMetadata } from '@/lib/page-metadata';
import { ingredientSetJsonLd } from '@/lib/structured-data';

const groups = ingredientGroups();
const all = groups.flatMap((g) => g.ingredients);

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
      {groups.map(({ category, heading, ingredients }) => (
        <section key={category} aria-labelledby={`category-${category}`} className="mt-8">
          <h2 id={`category-${category}`} className="text-lg font-bold text-ink">
            {heading}
          </h2>
          <ul className="mt-2 divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white">
            {ingredients.map((i) => (
              <li key={i.id}>
                <Link
                  href={ingredientPath(i.id)}
                  prefetch={false}
                  className="min-h-12 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-surface-container-low"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{i.nameJa}</span>
                    <span lang="en" className="block text-xs text-ink-muted">
                      {i.nameEn}
                    </span>
                  </span>
                  <span className={riskBadge(i.riskLevel)}>
                    <span className="sr-only">刺激の目安：</span>
                    {riskOf(i.riskLevel).label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="mt-10">
        <CompareCallToAction />
      </div>
    </ContentPage>
  );
}
