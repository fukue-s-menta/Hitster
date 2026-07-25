import type { ProviderId } from '../game/types';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  description: string;
  /** v1 で実際に再生できるか */
  available: boolean;
  /** 使えない理由（セットアップ画面に出す） */
  unavailableReason?: string;
  /** DJ画面に常時出す警告 */
  djWarning?: string;
}

/**
 * プロバイダ登録簿。
 *
 * v1 で動くのは preview と manual の2つ。残りは形だけ用意してあり、
 * アダプタを足せば有効になる（ロードマップ M5）。
 * Amazon Music は公開された Web 再生 API が存在しないため、そもそも項目を置かない。
 */
export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'preview',
    label: '30秒プレビュー',
    description:
      'パックに埋め込まれた30秒プレビュー音源を <audio> でそのまま再生します。認証もアカウントも不要で、いちばん確実です。',
    available: true,
  },
  {
    id: 'manual',
    label: '手動再生（DJが自分で流す）',
    description:
      'アプリは秒数だけを数えます。DJが自分の音楽アプリで曲を探して流してください。音源URLを持たないパックでも遊べます。',
    available: true,
    djWarning: 'DJ以外の人に曲名が見えないよう、音楽アプリの画面を伏せてください。',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    description:
      'IFrame Player API での再生。規約上プレイヤーは200×200px以上で表示する必要があり、上に何かを重ねて曲名を隠すことは禁止されています。',
    available: false,
    unavailableReason: 'アダプタ未実装（ロードマップ M5）。パック側の youtube ソースは既に格納できます。',
    djWarning:
      'プレイヤーに動画タイトルが表示されます。この画面を他の人に見せないでください。',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    description:
      'Web Playback SDK。再生には Premium が必要で、開発モードのアプリは利用者5人までに制限されます。またSpotifyの音源を他プロバイダの音源と同一画面に混ぜることは規約で禁止されています。',
    available: false,
    unavailableReason:
      'アダプタ未実装（ロードマップ M5）。実装しても Premium 必須・利用者5人までの制約が残るため、身内専用の追加オプション扱いです。',
  },
  {
    id: 'appleMusic',
    label: 'Apple Music',
    description:
      'MusicKit JS。Apple Developer Program（有料）で発行した Developer Token と、利用者側の Apple Music 契約が必要です。',
    available: false,
    unavailableReason: 'アダプタ未実装（ロードマップ M5）。Developer Token の配布方法も別途必要です。',
  },
];

export function providerInfo(id: ProviderId): ProviderInfo {
  const found = PROVIDERS.find((p) => p.id === id);
  if (!found) throw new Error(`unknown provider: ${id}`);
  return found;
}
