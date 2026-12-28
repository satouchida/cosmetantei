'use client';

import React, { useState } from 'react';
import { LiveRegion } from '@/components/ui/LiveRegion';
import { Finding, FINDING_LABELS_JA } from '@/lib/ingredient-finding';

interface Reply {
  on?: boolean;
  checked?: number;
  findings?: Finding[];
  error?: string;
}

/** 成分の見直しで Gemini が挙げた指摘の一覧（src/app/api/owner/ingredient-audit/route.ts）。運営者だけが見る */
export const IngredientFindings: React.FC = () => {
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/owner/ingredient-audit');
      const data = (await res.json().catch(() => null)) as Reply | null;
      setReply(res.ok && data?.findings ? data : { error: data?.error ?? `読み込めませんでした（${res.status}）。` });
    } catch {
      setReply({ error: '読み込めませんでした。通信を確かめて、もう一度お試しください。' });
    } finally {
      setBusy(false);
    }
  };

  const findings = reply?.findings ?? [];
  return (
    <section className="mt-10 border-t border-sand-200 pt-6">
      <h2 className="text-lg font-bold">成分の見直し</h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-muted">
        保存した製品の成分の評価と説明を、Gemini が毎日少しずつ確かめ、合わないところを挙げます。Gemini も間違えるので、サイトの評価は自動では変わりません。
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void load()}
        className="mt-3 min-h-11 px-4 rounded-lg border border-sand-200 bg-white font-semibold disabled:opacity-50"
      >
        指摘を見る
      </button>
      <LiveRegion mode="polite" as="p" className="mt-3 text-sm">
        {reply && !reply.error
          ? `${reply.on ? '' : '今は止まっています（INGREDIENT_AUDIT_PER_DAY が 0）。'}確かめた成分名：${reply.checked ?? 0}、確かめる指摘：${findings.length}件`
          : null}
      </LiveRegion>
      <LiveRegion mode="assertive" as="p" className="text-sm text-red-700">
        {reply?.error ?? null}
      </LiveRegion>
      <ul className="mt-3 space-y-3">
        {findings.map((f) => (
          <li key={`${f.kind}:${f.name}`} className="rounded-lg border border-sand-200 bg-white p-3 text-sm leading-relaxed">
            <p className="font-semibold">{f.name}</p>
            <p>{FINDING_LABELS_JA[f.kind]}</p>
            <p className="text-ink-muted">{f.detailJa}</p>
            {/* 「このままでよい」と決めるとき、src/lib/data/ingredient-decisions.json に書く値 */}
            <p className="mt-1 text-xs text-ink-muted">
              記録用：{f.kind} {f.label}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
};
