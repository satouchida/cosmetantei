import { ChatContainer } from '@/components/chat/ChatContainer';
import { performDifferentialAnalysis } from '@/lib/analyzer/differential-analysis';
import { SAMPLE_BAD, SAMPLE_USABLE } from '@/lib/sample-routine';

export default function HomePage() {
  // 「💡 サンプル（例）で比較を試す」の結果はここで作って渡す（押したときに通信しない・費用がかからない。
  // 比較の処理はサーバーの部品を読み込むので、ブラウザには入れない）
  return <ChatContainer sampleResult={performDifferentialAnalysis([...SAMPLE_BAD], [...SAMPLE_USABLE])} />;
}
