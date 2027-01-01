import type { MetadataRoute } from 'next';
import { ingredientGroups, ingredientPath, latestReviewDate } from '@/lib/ingredient-pages';
import { PRIVACY_REVISED, SITE_URL, TERMS_REVISED } from '@/lib/site';

/** 公開するすべてのページ。更新日は、実際の日付を持っているページだけに書く（成分は出典と照合した日、規約は改定日） */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE_URL}/about`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/ingredients`, lastModified: latestReviewDate(), changeFrequency: 'weekly', priority: 0.8 },
    ...ingredientGroups()
      .flatMap((g) => g.ingredients)
      .map(({ id, reviewedAt }) => ({
        url: `${SITE_URL}${ingredientPath(id)}`,
        lastModified: reviewedAt,
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      })),
    { url: `${SITE_URL}/terms`, lastModified: TERMS_REVISED.slice(0, 10), changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE_URL}/privacy`, lastModified: PRIVACY_REVISED.slice(0, 10), changeFrequency: 'yearly', priority: 0.3 },
  ];
}
