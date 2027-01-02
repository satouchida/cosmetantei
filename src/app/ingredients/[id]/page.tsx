import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ContentPage, CompareCallToAction, NonMedicalNotice, PageLink } from '@/components/content/ContentPage';
import { JsonLd } from '@/components/content/JsonLd';
import { ExternalLink } from '@/components/legal/LegalPage';
import { badge, riskBadge, riskOf } from '@/components/ui/design';
import {
  categoryHeading,
  ingredientById,
  ingredientDescription,
  ingredientGroups,
  ingredientPath,
  labelNames,
} from '@/lib/ingredient-pages';
import { pageMetadata } from '@/lib/page-metadata';
import { formatLegalDate } from '@/lib/site';
import { ingredientJsonLd } from '@/lib/structured-data';

/** 成分DBの成分だけ、ビルドのときに静的なページにする。ほかの id は 404（要求のたびに描かない） */
export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return ingredientGroups().flatMap((g) => g.ingredients.map(({ id }) => ({ id })));
}

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ingredient = ingredientById((await params).id);
  if (!ingredient) notFound();
  return pageMetadata({
    title: `${ingredient.nameJa}とは？肌への刺激の目安と表示名`,
    description: ingredientDescription(ingredient),
    path: ingredientPath(ingredient.id),
  });
}

export default async function IngredientPage({ params }: Props) {
  const ingredient = ingredientById((await params).id);
  if (!ingredient) notFound();
  const names = labelNames(ingredient);
  const related = (ingredientGroups().find((g) => g.category === ingredient.category)?.ingredients ?? []).filter(
    (i) => i.id !== ingredient.id
  );

  return (
    <ContentPage
      title={ingredient.nameJa}
      crumbs={[
        { name: 'トップ', path: '/' },
        { name: '成分図鑑', path: '/ingredients' },
        { name: ingredient.nameJa, path: ingredientPath(ingredient.id) },
      ]}
    >
      <JsonLd data={ingredientJsonLd(ingredient)} />
      <p lang="en" className="mt-1 text-sm text-ink-muted">
        {ingredient.nameEn}
      </p>
      <p className="mt-3 flex flex-wrap gap-2">
        <span className={riskBadge(ingredient.riskLevel)}>
          <span className="sr-only">刺激の目安：</span>
          {riskOf(ingredient.riskLevel).label}
        </span>
        <span className={badge('neutral')}>
          <span className="sr-only">種類：</span>
          {categoryHeading(ingredient.category)}
        </span>
      </p>

      <div className="mt-6 space-y-8 text-[0.9375rem] leading-relaxed [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-ink [&_h2+*]:mt-2">
        <section>
          <h2>どんな成分？</h2>
          <p>{ingredient.reasonJa}</p>
        </section>
        <section>
          <h2>敏感肌の方へ</h2>
          <p>{ingredient.sensitiveSkinAdviceJa}</p>
        </section>
        {names.length > 0 && (
          <section>
            <h2>成分表示での名前</h2>
            <p>全成分表示では、次の名前で書かれていることがあります。</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {names.map((name) => (
                <li key={name} className="rounded-lg border border-sand-200 bg-white px-2.5 py-1 text-sm [overflow-wrap:anywhere]">
                  {name}
                </li>
              ))}
            </ul>
          </section>
        )}
        <NonMedicalNotice />
        <CompareCallToAction ingredientName={ingredient.nameJa} />
        <section>
          <h2>出典</h2>
          <ul className="list-none text-sm [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:py-1.5 [&_a]:text-primary [&_a]:underline [&_a]:[overflow-wrap:anywhere]">
            {ingredient.sources?.map(({ title, url }) => (
              <li key={url}>
                <ExternalLink href={url}>
                  {title}
                  <span className="sr-only">（新しいタブで開く）</span>
                </ExternalLink>
              </li>
            ))}
          </ul>
          {ingredient.reviewedAt && (
            <p className="mt-3 text-sm text-ink-muted">
              出典と照合した日：<time dateTime={ingredient.reviewedAt}>{formatLegalDate(ingredient.reviewedAt)}</time>
            </p>
          )}
        </section>
        {related.length > 0 && (
          <section>
            <h2>同じ種類の成分（{categoryHeading(ingredient.category)}）</h2>
            <ul className="flex flex-wrap gap-x-4">
              {related.map((i) => (
                <li key={i.id}>
                  <PageLink href={ingredientPath(i.id)} standalone>{i.nameJa}</PageLink>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </ContentPage>
  );
}
