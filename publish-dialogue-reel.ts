import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { publishReel } from './graph-api.js';

const accessToken = required('IG_ACCESS_TOKEN');
const episode = required('DIALOGUE_EPISODE');
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(episode)) throw new Error('에피소드 폴더 이름을 확인하세요.');

const directory = join('dialogue-reels', episode);
const videoPath = join(directory, 'reel.mp4');
const caption = readFileSync(join(directory, 'caption.txt'), 'utf8').trim();
const coverPath = join(directory, 'cover.jpg');
const coverUrl = `https://raw.githubusercontent.com/${required('GITHUB_REPOSITORY')}/${required('GITHUB_SHA')}/dialogue-reels/${episode}/cover.jpg`;
if (!caption || statSync(videoPath).size === 0 || statSync(coverPath).size === 0) {
  throw new Error('비어 있는 게시 요소가 있습니다.');
}

function required(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} 값이 없습니다.`);
  return value;
}

async function graph<T>(path: string, query: Record<string, string>): Promise<T> {
  const url = new URL(`https://graph.facebook.com/v21.0/${path}`);
  url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json() as T & { error?: { code?: number; error_subcode?: number } };
  if (!response.ok || data.error) {
    throw new Error(`Meta 조회 실패 (${response.status}, ${data.error?.code ?? '-'} / ${data.error?.error_subcode ?? '-'})`);
  }
  return data;
}

interface Media {
  id: string;
  caption?: string;
  permalink?: string;
  media_product_type?: string;
}

function record(media: Media, alreadyPublished: boolean): void {
  const result = { episode, mediaId: media.id, permalink: media.permalink ?? null, alreadyPublished };
  writeFileSync('dialogue-publication.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && media.permalink) appendFileSync(summary, `[Instagram 릴스](${media.permalink})\n`);
}

interface Account {
  id: string;
  username: string;
}

async function resolveAccount(): Promise<string> {
  const configured = process.env.IG_USER_ID?.trim() ?? '';
  const account = /^\d+$/.test(configured)
    ? await graph<Account>(configured, { fields: 'id,username' })
    : (await graph<{ instagram_business_account?: Account }>('me', {
      fields: 'instagram_business_account{id,username}',
    })).instagram_business_account;
  if (!account || account.username?.toLowerCase() !== 'kantsuna.lumiya' || !/^\d+$/.test(account.id)) {
    throw new Error('게시 대상 계정이 @kantsuna.lumiya가 아닙니다.');
  }
  if (account.id !== configured) {
    console.log('IG_USER_ID 형식이 달라 토큰에 연결된 @kantsuna.lumiya 계정 ID를 확인해 사용합니다.');
  }
  return account.id;
}

const igUserId = await resolveAccount();
// 다시 실행해야 할 때도 같은 대본의 릴스가 이미 공개됐으면 그 주소를 돌려준다.
const recent = await graph<{ data: Media[] }>(`${igUserId}/media`, {
  fields: 'id,caption,permalink,media_product_type',
  limit: '50',
});
const existing = recent.data.find((media) =>
  media.media_product_type === 'REELS' && media.caption?.trim() === caption
);
if (existing) {
  record(existing, true);
} else {
  const id = await publishReel({ igUserId, accessToken, videoPath, caption, coverUrl });
  record({ id }, false);
  // 게시 자체는 이미 끝났으므로 주소 조회에 실패해도 같은 영상으로 다시 게시하지 않는다.
  try {
    const media = await graph<Media>(id, { fields: 'id,permalink,media_product_type' });
    record(media, false);
  } catch (error) {
    console.warn(error instanceof Error ? error.message : '릴스 주소를 가져오지 못했습니다.');
  }
}
