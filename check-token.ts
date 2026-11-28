function need(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} 시크릿을 등록하세요.`);
  return value;
}

async function main() {
  const appId = need('META_APP_ID');
  const appSecret = need('META_APP_SECRET');
  const token = need('IG_ACCESS_TOKEN');
  const url = new URL('https://graph.facebook.com/v21.0/debug_token');
  url.searchParams.set('input_token', token);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${appId}|${appSecret}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Meta 토큰 검사 요청 실패 (HTTP ${response.status}). 앱 시크릿과 토큰 발급 앱을 확인하세요.`);
  const { data } = await response.json() as {
    data?: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number };
  };
  if (data?.is_valid !== true) throw new Error('Meta 토큰이 유효하지 않습니다. README에 따라 IG_ACCESS_TOKEN을 교체하세요.');

  const now = Date.now();
  const warningWindow = 14 * 24 * 60 * 60 * 1000;
  for (const [label, expiry] of [
    ['토큰', data.expires_at],
    ['데이터 접근 권한', data.data_access_expires_at],
  ] as const) {
    if (typeof expiry !== 'number' || expiry <= 0) continue;
    const expiresAt = expiry * 1000;
    if (expiresAt - now <= warningWindow) {
      throw new Error(`${label} 만료 시각 ${new Date(expiresAt).toISOString()}. README에 따라 IG_ACCESS_TOKEN을 교체하세요.`);
    }
  }
  console.log('Meta 토큰이 유효하며 14일 이내로 보고된 만료일이 없습니다.');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Meta 토큰 검사 실패';
  console.error(`::error title=Meta 게시 토큰 점검::${message}`);
  process.exitCode = 1;
});
