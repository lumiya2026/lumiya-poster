import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { publishReel } from './graph-api.js';

let accessToken = required('IG_ACCESS_TOKEN');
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

async function graph<T>(path: string, query: Record<string, string>, action = '계정 조회'): Promise<T> {
  const url = new URL(`https://graph.facebook.com/v21.0/${path}`);
  url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json() as T & { error?: { code?: number; error_subcode?: number } };
  if (!response.ok || data.error) {
    const code = data.error?.code;
    throw Object.assign(new Error(
      `Meta ${action} 실패 (${response.status}, ${code ?? '-'} / ${data.error?.error_subcode ?? '-'})`,
    ), { code });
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

function isTarget(account: Account | undefined): account is Account {
  return !!account && account.username?.toLowerCase() === 'kantsuna.lumiya' && /^\d+$/.test(account.id);
}

async function ifSupported<T>(operation: () => Promise<T>): Promise<T | undefined> {
  try {
    return await operation();
  } catch (error) {
    if (![100, 2500].includes((error as { code?: number }).code ?? 0)) throw error;
    console.log(error instanceof Error ? error.message : 'Meta 계정 조회 방식 미지원');
    return undefined;
  }
}

async function resolveAccount(): Promise<string> {
  const configured = process.env.IG_USER_ID?.trim() ?? '';
  if (/^\d+$/.test(configured)) {
    const account = await ifSupported(() => graph<Account>(configured, { fields: 'id,username' }, '지정 계정 조회'));
    if (isTarget(account)) return account.id;
  }

  const connected = await ifSupported(() => graph<{ connected_instagram_account?: Account }>('me', {
    fields: 'connected_instagram_account{id,username}',
  }, '페이지 토큰의 연결 계정 조회'));
  if (isTarget(connected?.connected_instagram_account)) {
    console.log('페이지 토큰에 연결된 @kantsuna.lumiya 계정을 확인했습니다.');
    return connected.connected_instagram_account.id;
  }

  // 사용자 토큰이라면 대상 Facebook 페이지 항목 안에서 게시용 페이지 토큰을 가져온다.
  const pages = await ifSupported(() => graph<{ data: { access_token?: string; instagram_business_account?: Account }[] }>(
    'me/accounts', { fields: 'access_token,instagram_business_account{id,username}', limit: '100' },
    '사용자 토큰의 페이지 목록 조회',
  ));
  const page = pages?.data.find((entry) => entry.access_token && isTarget(entry.instagram_business_account));
  if (page?.access_token && isTarget(page.instagram_business_account)) {
    accessToken = page.access_token;
    console.log('사용자 토큰에서 @kantsuna.lumiya에 연결된 페이지를 확인했습니다.');
    return page.instagram_business_account.id;
  }
  throw new Error('현재 시크릿으로 @kantsuna.lumiya 계정 ID를 확인하지 못했습니다.');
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
