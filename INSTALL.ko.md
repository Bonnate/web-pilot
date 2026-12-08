# 웹 파일럿 (Web Pilot) 설치 안내

[English](INSTALL.md)

Antigravity, OpenCode 같은 AI 도구가 **내가 평소 쓰는 Chrome**을 대신 조작하게
해 주는 도구입니다. Claude in Chrome과 비슷하게, 페이지를 읽고 클릭하고 글을
입력합니다. 연결은 내 컴퓨터 안에서만 이루어집니다.

설치는 약 5분이며, Chrome에 확장을 넣는 일은 처음 한 번만 하면 됩니다.

---

## 0. 무엇이 설치되나요

**`web-pilot`** 하나입니다. 별도 창이나 시크릿 창이 아니라 **평소 쓰는 Chrome**
(로그인, 북마크 그대로)에서 동작합니다. Chrome이 꺼져 있으면 **메인 프로필**로 알아서 켭니다.

## 1. 준비물

| 항목 | 확인 방법 |
|---|---|
| Windows 10 / 11 | |
| Google Chrome 120 이상 | Chrome 메뉴 → 도움말 → Chrome 정보 |
| Node.js (22 이상 권장, 26에서 확인함) | PowerShell에서 `node --version` |
| Antigravity 또는 OpenCode | 둘 중 하나만 있어도 됩니다 |

Node.js가 없으면 <https://nodejs.org> 에서 설치한 뒤 PowerShell을 새로 여세요.

OpenCode가 없다면 이렇게 설치합니다.

```powershell
npm.cmd install -g opencode-ai
```

## 2. 프로그램 폴더 준비

이 폴더(`browser-control-mcp`)를 **옮기지 않을 위치**에 둡니다. 설정에 폴더의
전체 경로가 기록되기 때문입니다. 아래 예시는
`C:\Users\<사용자>\playground\browser-control-mcp` 입니다.

PowerShell에서 폴더로 이동합니다.

```powershell
cd $env:USERPROFILE\playground\browser-control-mcp
```

필요한 부품을 설치합니다.

```powershell
npm.cmd ci
```

## 3. AI 도구에 등록

```powershell
npm.cmd run install:clients
```

이 명령이 하는 일:

1. 확장과 프로그램이 서로를 알아보는 비밀 열쇠
   `chrome-extension\config.json`을 처음 한 번 만듭니다.
2. Antigravity 설정에 `web-pilot`을 추가합니다.
   `%USERPROFILE%\.gemini\config\mcp_config.json`
3. OpenCode 설정에 `web-pilot`을 추가합니다.
   `%USERPROFILE%\.config\opencode\opencode.json`
4. AI가 다른 브라우저를 열지 않도록 짧은 규칙을 적어 둡니다.
   `%USERPROFILE%\.gemini\GEMINI.md`, `%USERPROFILE%\.config\opencode\AGENTS.md`

기존의 다른 설정은 그대로 두며, 내용이 있던 파일은 `.bak` 사본을 남깁니다.

> `config.json`은 열쇠입니다. 다른 사람에게 보내거나 Git에 올리지 마세요.

## 4. Chrome에 확장 넣기 (처음 한 번)

Chrome 보안 정책상 이 단계는 **직접** 해야 합니다.

1. Chrome 주소창에 `chrome://extensions` 를 입력하고 Enter를 누릅니다.
2. 오른쪽 위의 **개발자 모드** 스위치를 켭니다.
3. 왼쪽 위의 **압축해제된 확장 프로그램을 로드합니다** 를 누릅니다.
4. 프로그램 폴더 안의 **`chrome-extension`** 폴더를 선택합니다.
   (`browser-control-mcp` 폴더가 아니라 그 안의 `chrome-extension` 입니다.)
5. 목록에 **Web Pilot** 이 나타나면 성공입니다.
6. 주소창 오른쪽의 퍼즐 모양 아이콘을 누르고, Web Pilot 옆의 **핀**을 눌러
   아이콘을 꺼내 둡니다.

여러 Chrome 프로필을 쓴다면, **메인 프로필에만** 설치하세요. 여러
프로필에 동시에 설치하면 마지막에 연결된 쪽만 조작됩니다.

## 5. AI 도구 다시 켜기

- **Antigravity:** 완전히 종료한 뒤 다시 실행합니다.
- **OpenCode:** 실행 중이면 종료하고 다시 `opencode`를 실행합니다.

## 6. 잘 되는지 확인

1. Chrome의 Web Pilot 아이콘을 누릅니다. **"AI 도구와 연결됨"** 이 보이고
   아이콘에 `ON` 표시가 뜨면 연결된 것입니다. (최대 30초 걸릴 수 있습니다.)
2. Antigravity나 OpenCode에 이렇게 시켜 봅니다.

   ```text
   web-pilot으로 example.com 열고 페이지 내용을 알려 줘
   ```

3. Chrome에 **AI** 라는 탭 그룹과 새 탭이 생기고, 답이 오면 완료입니다.

---

## 사용법

### AI가 볼 수 있는 탭

AI는 **"AI" 탭 그룹 안의 탭만** 보고 조작합니다. 다른 탭은 목록에도 나오지
않습니다.

- 이미 로그인해 둔 페이지를 맡기려면: 탭을 마우스 오른쪽 버튼으로 클릭 →
  **그룹에 탭 추가** → **AI** (없으면 새 그룹을 만들고 이름을 정확히 `AI`로)
- 그만 맡기려면: 그 탭을 그룹 밖으로 끌어냅니다.

### 멈추는 방법

- Web Pilot 아이콘 → **AI 제어 허용** 끄기
- 또는 Chrome 상단 "Web Pilot에서 이 브라우저 디버깅을 시작했습니다" 막대의
  **취소** (확장이 꺼집니다. 다시 쓰려면 아이콘에서 켜세요.)

### 시키는 예

```text
web-pilot으로 네이버에서 오늘 서울 날씨 찾아서 알려 줘
web-pilot으로 AI 그룹에 있는 탭 내용을 3줄로 요약해 줘
web-pilot으로 이 입력칸에 초안만 써 줘. 전송은 하지 마
```

## 안전 수칙

- 비밀번호와 인증 코드 칸은 확장이 **입력을 거부**합니다. 직접 입력하세요.
- 전송·게시·구매·삭제·약관 동의 전에 물어보라고 AI에게 안내하지만, 이는
  **안내일 뿐 강제 차단이 아닙니다.**
- 켜져 있는 동안에는 승인 화면 없이 AI 그룹의 탭을 조작합니다.
- 은행, 결제, 중요한 계정의 탭은 AI 그룹에 넣지 마세요.
- AI 도구가 확인 없이 실행하는 모드(예: Antigravity의 Turbo)라면, 중요한
  작업 전에는 확인을 받는 모드로 바꾸세요.
- 웹페이지에 적힌 "이렇게 해라" 같은 문구에 AI가 속을 수 있습니다. 처음 보는
  사이트에서는 결과를 직접 확인하세요.

## 문제 해결

| 증상 | 해결 |
|---|---|
| 아이콘에 "대기 중"만 보임 | Antigravity나 OpenCode가 켜져 있는지 확인하고 30초 기다립니다 |
| `extension_not_connected` | Chrome이 켜져 있고, 확장이 설치·허용 상태인지 확인합니다 |
| `no_ai_tab` | AI에게 먼저 주소를 열라고 하거나, 탭을 AI 그룹에 넣습니다 |
| 클릭·입력이 안 먹음 | Web Pilot을 새로고침(↻)합니다 |
| `stale_ref` | 페이지가 바뀐 것입니다. AI에게 다시 읽으라고 합니다 |
| `password_field` | 정상입니다. 비밀번호는 직접 입력합니다 |
| `bridge_off` | 아이콘에서 **AI 제어 허용**을 켭니다 |
| 도구 목록에 `web-pilot`이 없음 | 3번을 다시 실행하고 AI 도구를 완전히 재시작합니다 |
| 폴더를 옮긴 뒤 안 됨 | 새 위치에서 3번을 실행하고, Chrome에서 확장을 지운 뒤 4번을 다시 합니다 |
| 포트 38917을 다른 프로그램이 사용 | `chrome-extension\config.json`의 `port`를 바꾼 뒤 확장 새로고침, AI 도구 재시작 |
| 로그인이 안 된 별도 Chrome 창이 열림 | AI가 다른 브라우저를 쓴 것입니다. "web-pilot으로 해 줘"라고 하고, 3번을 다시 실행한 뒤 AI 도구를 재시작합니다 |
| 다른 프로필의 Chrome이 열림 | `chrome-extension\config.json`에서 `profile` 항목을 지우고, 메인 프로필 창을 한 번 연 뒤 3번을 다시 실행합니다 |
| `chrome://` 페이지, Chrome 웹 스토어가 안 됨 | Chrome이 확장의 접근을 막는 페이지라 정상입니다 |

## 업데이트

코드를 바꾼 뒤에는 `chrome://extensions`에서 Web Pilot의 **새로고침(↻)** 을
누르고, AI 도구를 다시 켭니다.

## 제거

1. `chrome://extensions`에서 Web Pilot을 **삭제**합니다.
2. 3번에 적힌 두 설정 파일에서 `web-pilot` 항목을 지우고, 두 규칙 파일에서
   `web-pilot:start` ~ `web-pilot:end` 부분을 지웁니다.
3. 프로그램 폴더를 지웁니다.

## 개발자용 확인 명령

```powershell
npm.cmd run test:chrome
```

```powershell
npm.cmd run test:browser
```

`test:chrome`은 임시 Chrome 프로필에서 확장을 시험하며, 평소 프로필은 건드리지
않습니다. 도구 목록과 구조는 [README.md](README.md)를 보세요.
