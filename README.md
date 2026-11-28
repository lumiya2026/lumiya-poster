# lumiya-poster

kantsuna(かんつな) 카드뉴스를 인스타그램에 하루 3번 자동 게시하는 저장소.
원본 소스·데이터(03_KDK)와 **분리**되어 있다 — 여기 올라오는 건 완성된 광고
이미지·캡션뿐이다. 전체 배경은 03_KDK 저장소의 `docs/cardnews-rules.md` 참조.

## 이 저장소를 왜 public 으로 두는가

인스타그램 Graph API는 이미지를 올릴 때 **공개적으로 접근 가능한 URL**을 요구한다
(Meta 서버가 그 주소로 직접 이미지를 가져간다). 이 저장소를 public 으로 두면
`raw.githubusercontent.com/.../queue/.../01.png` 링크가 바로 공개 URL이 되어,
별도의 이미지 호스팅 서비스 없이 그대로 쓸 수 있다.

private 로 두고 싶을 수도 있지만, 어차피 이 이미지들은 **몇 시간 안에 인스타그램에
공개로 올라갈 것들**이라 저장소가 public 이어서 생기는 추가 노출은 없다. 코드
(`post.ts` 등)에는 시크릿이 전혀 없다 — 토큰은 전부 GitHub Secrets 에 있다.

## 처음 설정할 때 (사람이 직접 해야 하는 것)

### 1. 인스타그램 쪽

1. 인스타그램 계정을 **프로페셔널(비즈니스 또는 크리에이터)** 계정으로 전환한다
   (앱 설정 → 계정 전환).
2. 페이스북 페이지를 하나 만들고, 그 인스타그램 계정과 연결한다.

### 2. Meta 개발자 앱

1. https://developers.facebook.com 에서 앱을 하나 만든다(유형: 비즈니스).
2. "Instagram Graph API" 제품을 추가한다.
3. 본인 인스타그램 계정을 그 앱의 **테스터**로 등록한다 — 본인 계정에만 쓸
   거면 이 단계로 충분하고, Meta 의 앱 심사(App Review)는 **필요 없다**.
4. [Graph API Explorer](https://developers.facebook.com/tools/explorer/)에서 기존 Meta 앱을
   선택하고 Facebook으로 다시 로그인한다. `pages_show_list`, `pages_read_engagement`,
   `instagram_basic`, `instagram_content_publish` 권한으로 사용자 토큰을 발급한다.
   [Access Token Debugger](https://developers.facebook.com/tools/debug/accesstoken/)의
   액세스 토큰 연장 기능이나 [Meta의 토큰 교환 절차](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)를 사용해 장기 사용자 토큰으로 교환한다.
5. Explorer에 장기 사용자 토큰을 넣고 `GET /me/accounts?fields=id,name,access_token,instagram_business_account`
   를 실행한다. 대상 인스타그램 계정에 연결된 페이지의 `access_token`이 장기 페이지 토큰이고,
   `instagram_business_account.id`가 **IG_USER_ID**다. 교체 시에는 기존 대상 계정인지 확인한다.

### 3. 이 저장소를 GitHub 에 올리기

```bash
cd lumiya-poster
git add -A
git commit -m "init"
# GitHub 에서 새 저장소(public)를 만든 뒤:
git remote add origin https://github.com/<본인계정>/lumiya-poster.git
git branch -M main
git push -u origin main
```

### 4. 저장소 Secrets 설정 (Settings → Secrets and variables → Actions)

| 이름 | 값 | 필수 |
|---|---|---|
| `IG_USER_ID` | 위에서 얻은 인스타그램 비즈니스 계정 id | 필수 |
| `IG_ACCESS_TOKEN` | 같은 Meta 앱에서 발급한 장기 페이지 액세스 토큰 | 필수 |
| `META_APP_ID` | 토큰을 발급한 Meta 앱의 App ID | 토큰 점검용 |
| `META_APP_SECRET` | 토큰을 발급한 Meta 앱의 App Secret | 토큰 점검용 |

### 토큰 만료 시 복구

카드뉴스와 릴스가 같은 `IG_ACCESS_TOKEN`을 사용한다. Meta가 `190/463`을 반환하면
2단계에 따라 새로 로그인하고 장기 페이지 토큰을 발급한다. 값을 [GitHub Actions 시크릿](https://github.com/lumiya2026/lumiya-poster/settings/secrets/actions)에 직접 입력한다.
두 게시 워크플로는 다음 예약 실행에서 새 토큰을 읽는다. 수동 실행은 큐의 다음 항목을 즉시 게시한다.

[Meta 게시 토큰 점검](https://github.com/lumiya2026/lumiya-poster/actions/workflows/check-token.yml)은
매일 유효성을 확인한다. Meta가 보고하는 토큰 또는 데이터 접근 권한의 만료일이 14일 이내면 작업을 실패 처리한다.
장기 페이지 토큰에는 고정 만료일이 없을 수 있으며, 권한 회수 등으로 무효화되면 다시 발급한다.

## 어떻게 돌아가는가

```
03_KDK (로컬)                          lumiya-poster (GitHub, public)
  generate.ts 실행                       queue/2026-09-24-slot1-chain/
    → 이미지+캡션 생성                        01.png … caption.txt
    → 여기 queue/ 에 복사 + git push  ───▶
                                        (스케줄) post.yml 이 3번 돈다
                                          → queue 의 가장 오래된 것 게시
                                          → 성공하면 posted/ 로 이동 + 커밋
```

큐가 마르면(= `queue/`가 비면) `post.yml`은 그냥 "큐가 비어 있다"고 로그만 남기고
넘어간다 — 03_KDK 에서 `generate.ts`를 다시 돌려 채워 넣어야 한다.

### 게시 시각 — 2026-11-12 부터 「20분마다 + 관문」

워크플로 둘 다 JST 07:00~22:59 에 20분마다 돌고, 올릴지는 `slot-gate.ts` 가 정한다: 오늘 지난 회차 중 가장 늦은 것이 비었으면 하나만 올린다.
회차: 카드뉴스 07:30·12:30·19:30, 릴스 10:30·13:30. 기록은 `cards-slots.json`·`reels-slots.json`. 수동 실행(Run workflow)은 관문 없이 바로 올린다.
릴스만 놓친 회차를 따라잡는다(2026-11-13 — 업로드 일시 오류로 10:30 이 밀리면 하루 한 편이 되던 것). 두 편 사이는 최소 2시간이고, 한 실행 안에서도 새 컨테이너로 세 번까지 다시 해 본다.
예전처럼 회차마다 cron 하나면 GitHub 가 그 회차를 건너뛰었을 때 글이 하루 밀렸다. 아래 「07:00」 등 옛 시각 설명은 이 절이 대신한다.
릴스 폴더에 `cover.jpg` 가 있으면 표지로 쓴다(`cover_url` — 이 저장소가 공개라 raw 주소).

### 릴스(영상) — 2026-10-18 추가, 별도 큐·별도 스케줄

카드뉴스와 같은 구조지만 폴더·워크플로가 전부 분리돼 있다(`reel-queue/`·
`posted-reels/`·`post-reel.yml`·`post-reel.ts`) — 하루 3번(카드뉴스) vs 하루
1번(**07:00 JST**, 카드뉴스 첫 슬롯 07:30 보다 30분 먼저 — 릴스가 그날 맨 먼저
나가고 카드뉴스가 뒤따른다)으로 주기·순서가 다르기 때문이다. 큐 폴더 하나에
`*.mp4` 하나 + `caption.txt`가 들어간다. 시크릿·토큰은 카드뉴스와 **동일**
(별도 설정 불필요) — `instagram_content_publish` 권한이 미디어
타입을 가리지 않는다.

## 로컬에서 테스트

```bash
npm install
IG_USER_ID=... IG_ACCESS_TOKEN=... REPO_FALLBACK=owner/lumiya-poster npm run post
```

실제 Meta API를 호출하므로 큐에 진짜로 올려도 되는 항목이 있을 때만 돌린다.
GitHub Actions 쪽은 저장소의 "Actions" 탭에서 `workflow_dispatch`로 수동 실행해
먼저 확인해보는 걸 추천한다(스케줄을 기다리지 않아도 됨).

## 게시 시각을 깨우는 Cloudflare cron(`tick/`, 2026-11-15)

GitHub 의 예약 실행(`schedule`)은 20분마다로 적어 둬도 실제로는 하루 2~3번만 떴다(11-12~15 실행 기록). 그래서
Cloudflare Worker `lumiya-poster-tick` 이 20분마다 `repository_dispatch`(tick) 신호를 보내 두 워크플로를 깨운다.
올릴지 말지는 그대로 `slot-gate.ts` 가 정한다. `schedule` 은 예비로 남아 있다.

- 비용: 하루 48회 요청 1건씩 — Durable Object·DB 를 쓰지 않아 무료 플랜 한도와 무관하다.
- 처음 한 번(사람): GitHub → Settings → Developer settings → Fine-grained tokens → 저장소 `lumiya-poster` 하나,
  권한 **Contents: Read and write** 만 → 값을 `../.env.cloudflare` 에 `POSTER_GITHUB_TOKEN=` 으로.
- 배포: `printf %s "$POSTER_GITHUB_TOKEN" | npx wrangler secret put GITHUB_TOKEN -c tick/wrangler.jsonc` → `npx wrangler deploy -c tick/wrangler.jsonc`
  (wrangler 는 형제 `../candle/node_modules` 것을 써도 된다).
