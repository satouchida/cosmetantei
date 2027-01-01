import { ChatContainer } from '@/components/chat/ChatContainer';
import { JsonLd } from '@/components/content/JsonLd';
import { HomeOverview } from '@/components/home/HomeOverview';
import { performDifferentialAnalysis } from '@/lib/analyzer/differential-analysis';
import { HOME_FAQ } from '@/lib/home-faq';
import { SAMPLE_BAD, SAMPLE_USABLE } from '@/lib/sample-routine';
import { faqJsonLd, webApplicationJsonLd } from '@/lib/structured-data';

const APP_DESCRIPTION =
  '肌荒れしたコスメと問題なく使えているコスメの全成分を比べて、刺激の原因になりうる成分の候補を示す無料のWebツールです。医療上の診断ではありません。';

export default function HomePage() {
  // 「💡 サンプル（例）で比較を試す」の結果はここで作って渡す（押したときに通信しない・費用がかからない。
  // 比較の処理はサーバーの部品を読み込むので、ブラウザには入れない）
  return (
    <>
      <JsonLd data={webApplicationJsonLd(APP_DESCRIPTION)} />
      <JsonLd data={faqJsonLd(HOME_FAQ)} />
      <ChatContainer
        sampleResult={performDifferentialAnalysis([...SAMPLE_BAD], [...SAMPLE_USABLE])}
        overview={<HomeOverview />}
      />
    </>
  );
}
