/** 成分図鑑の成分のページ。ブラウザの部品からも使うので、成分DBを読み込む ingredient-pages.ts（server-only）と分ける */
export const ingredientPath = (id: string): string => `/ingredients/${id}`;
