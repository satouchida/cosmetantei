import React from 'react';
import { ingredientPath } from '@/lib/ingredient-path';
import { textLink } from '../ui/design';

/** 成分図鑑のページへのリンク。新しいタブで開く（同じタブで移ると、保存していない会話と結果が消えるため） */
export const IngredientProfileLink: React.FC<{ id: string; name: string }> = ({ id, name }) => (
  <a
    href={ingredientPath(id)}
    target="_blank"
    rel="noopener noreferrer"
    className={`inline-flex min-h-11 items-center text-sm ${textLink}`}
  >
    成分図鑑で出典を見る<span className="sr-only">（{name}、新しいタブで開く）</span>
  </a>
);
