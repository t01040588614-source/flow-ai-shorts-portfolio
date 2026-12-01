# FlowShorts OS — AI 숏폼 메이커 (포트폴리오)

**글을 붙여넣으면 대본·장면·TTS·자막·렌더링까지 이어지는 AI 영상 편집 웹앱**

1인 개발 · 2026.08 ~ 진행 중 · 커밋 435개 · pytest 2,567개 / Vitest 684개 / Playwright E2E 68개 통과 · Ruff 오류 0

> 이 저장소는 **포트폴리오용 발췌본**입니다. 실제 서비스 코드는 비공개 저장소에 있고, 여기에는 설계가 잘 드러나는 대표 코드와 설명만 담았습니다. 발췌한 파일은 원래 경로를 그대로 두었지만(`code/` 아래) 이 저장소만으로는 실행되지 않습니다.

| 홈 | 타임라인 편집 | AI 채팅 편집 |
| --- | --- | --- |
| ![홈 화면](docs/images/home.png) | ![타임라인 편집 화면](docs/images/timeline.png) | ![AI 채팅 편집](docs/images/ai-chat.png) |

<sub>세 화면 모두 AI 키 없이(Mock 모드) 자동으로 찍었습니다 — [캡처 스크립트](code/frontend/e2e/capture/readme.capture.ts)</sub>

![시연: 주제 한 줄을 넣으면 숏폼이 완성되는 과정](screenshots/demo.gif)

<sub>운영과 같은 도커 환경에서 녹화했습니다(기다리는 구간은 3배 빠르게). AI 키 없이 도는 무료 경로의 결과이고, AI 그림을 켜면 아래 샘플처럼 나옵니다. [MP4로 보기](media/demo.mp4)</sub>

| 샘플 결과 1 | 샘플 결과 2 | 샘플 결과 3 |
|---|---|---|
| ![샘플 1](screenshots/sample-1.jpg) | ![샘플 2](screenshots/sample-2.jpg) | ![샘플 3](screenshots/sample-3.jpg) |

---

## 주요 기능

| 기능 | 하는 일 |
| --- | --- |
| **글·주제 → 쇼츠 자동 생성** | 글이나 주제 한 줄을 넣으면 대본 → StyleSheet → 나레이션(TTS)·장면 그림(동시 생성) → 자막·음악 → 9:16 영상까지 만듭니다. 글 붙여넣기는 플러그인(`text_shorts`)이 맡습니다. |
| **장면 일관성 (StyleSheet)** | 영상 한 편마다 색 팔레트·시각 모티프·글꼴 느낌·인물 묘사를 담은 `StyleSheet`를 먼저 만들고, 모든 장면 그림 요청에 같이 넣어 장면이 바뀌어도 인물과 색감이 유지되게 합니다. AI 호출이 실패하면 미리 정한 스타일로 대체합니다. |
| **AI Vision 장면 분석** | 영상에서 장면을 나누고 키프레임을 뽑아 Vision 모델(GPT·Gemini, 키가 없으면 규칙 기반)로 장면마다 라벨·객체·행동·감정·하이라이트 점수(0~100)를 붙입니다. 결과는 AI 채팅의 편집 판단에 쓰입니다. ([vision_schemas.py](code/backend/app/models/vision_schemas.py)) |
| **Command Engine (자연어 → 편집 명령)** | "초반 잘라줘", "자막 크게"를 편집 명령으로 바꿉니다. 명령 종류는 스키마에 정한 **30가지만 허용**(화이트리스트)하고 그 밖의 값은 검증 단계에서 거절합니다. 여러 단계 명령은 체인으로 묶고, 실행 취소·다시 실행이 됩니다. |
| **Learning Layer** | 사용자가 AI 제안을 승인하면 +5, 거절하면 −5(되돌림 −4, 재시도 +2, 건너뜀 −2)를 기록하고, 합계를 ±20 안에서 에이전트 작업 우선순위에 반영합니다. ([priority.py](code/backend/app/agent/learning/priority.py)) |
| **실시간 진행 표시** | 쇼츠 생성은 단계·퍼센트·메시지("장면 그림 생성 (3/10)")를 화면에 계속 보여주고, AI 에이전트 이벤트는 SSE(`text/event-stream`)로 흘려보냅니다. |
| **타임라인 편집 + 미리보기·내보내기** | 브라우저에서 클립·자막·음악을 편집하고 바로 미리보기합니다. 내보내기는 Node 렌더러가 같은 타임라인을 FFmpeg 필터로 바꿔 MP4를 만들고, **미리보기와 내보내기가 같은 결과인지 시험으로 확인**합니다(시간축·페이드·겹친 화면·자막). |
| **긴 영상 → 쇼츠 여러 편** | 10분~3시간 영상을 나눠 올리면 음성 인식 → 하이라이트 고르기 → 무음·군더더기 자르기 → 얼굴 따라가기 → 자막 입혀 여러 편 내보내기 |
| **편집 프로그램 연동·운영** | 프리미어·다빈치 리졸브용 FCPXML, SRT·VTT 자막 내보내기, 4개 언어(한·영·일·중) 화면, 요금제별 그림 화질, AI 비용 일일 한도 |

---

## 아키텍처

### 엔진 구성 (플러그인 + EventBus)

```mermaid
flowchart LR
    subgraph FE["프론트엔드 (React 19 · Vite)"]
        UI["만들기 · AI 채팅 · 타임라인 편집"]
        PV["미리보기"]
    end

    subgraph API["백엔드 (FastAPI)"]
        R["라우터<br/>shorts · ai · agent · render · longform"]
        subgraph CORE["코어 엔진"]
            PIPE["쇼츠 파이프라인<br/>대본 → StyleSheet → TTS ∥ 장면 그림 → 합성"]
            BRAIN["AI Brain<br/>GPT · Claude · Gemini · Rule"]
            VIS["Vision 엔진<br/>장면 분할 · 키프레임 · 의미 분석"]
            CMD["Command Engine<br/>허용된 명령 30가지"]
        end
        subgraph AGENT["에이전트 런타임"]
            SCH["Scheduler + task_executor"]
            BUS(("EventBus"))
            OBS["Observer"]
            LRN["Learning Layer<br/>승인 +5 / 거절 −5"]
        end
        subgraph PLUG["플러그인"]
            REG["Plugin Registry"]
            TS["text_shorts<br/>글 → 쇼츠 · 뉴스 → 쇼츠"]
            PEL["PluginEventLog"]
        end
        W["작업 서버 (worker)<br/>생성 · 렌더 · 긴 영상 큐"]
    end

    RND["Node 렌더러 + FFmpeg<br/>MP4 내보내기"]

    UI -->|REST| R
    UI -.->|SSE| BUS
    R --> PIPE
    R --> BRAIN
    BRAIN --> VIS
    BRAIN --> CMD
    CMD -->|편집 명령| UI
    R --> SCH
    SCH -->|TaskStarted · TaskFinished · Retry| BUS
    BUS --> OBS
    LRN -->|우선순위 보정| SCH
    UI -->|승인 · 거절 기록| LRN
    REG --> TS
    TS --> PIPE
    TS --> PEL
    PIPE --> W
    R --> W
    W --> RND
    PV -. 같은 결과인지 시험 .- RND
```

- **플러그인은 코어를 고치지 않고 기능을 더합니다.** 플러그인은 manifest와 워크플로 프리셋을 선언하고, 앱 시작·종료 때 `start`/`stop`을 받습니다. 플러그인 이벤트(`news.ready`처럼 `영역.이벤트` 이름)는 에이전트 EventBus와 분리해, 플러그인이 코어 이벤트 종류를 늘릴 수 없게 했습니다. ([plugins/base.py](code/backend/app/plugins/base.py), [plugins/events.py](code/backend/app/plugins/events.py))
- **EventBus 이벤트 종류는 고정입니다:** `TaskStarted`, `TaskFinished`, `Retry`, `Rollback`, `Learning`, `QualityUpdated`, `TaskCancelled`, `RuntimePaused`, `RuntimeResumed`.

### 배포 구성

```mermaid
flowchart LR
    U[브라우저 · PWA] -->|HTTPS| C[Caddy]
    C --> W[web · nginx<br/>React 빌드]
    W -->|/api| A[api · FastAPI]
    A -->|작업 대기열<br/>SQLite| K[worker<br/>긴 작업 전용]
    A --> D[(SQLite<br/>계정·작업·사용량)]
    K --> F[FFmpeg · Node 렌더러]
    K --> S[음성 인식<br/>OpenAI 또는 로컬]
    A --> O[OpenAI<br/>대본·그림·하이라이트]
    K --> V[(영상 볼륨)]
    A --> V
```

- **요청 처리(api)와 긴 작업(worker)을 나눴습니다.** 영상 합성이나 2시간짜리 음성 인식이 돌아도 화면 요청이 느려지지 않고, 죽은 worker의 작업은 다른 worker가 이어받습니다.
- **비싼 AI 호출 전에 막습니다.** 사용자별 하루 한도, 사이트 전체 하루 AI 비용 상한, IP별 시간당 한도를 호출 **전에** 확인합니다.

자세한 설명은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 설계에서 신경 쓴 점: API 키 없이도 전체 기능을 검증

AI 서비스 키가 없어도 모든 기능이 끝까지 동작하도록, AI가 들어가는 곳마다 대체 경로를 두었습니다.

| 영역 | 키가 없거나 호출이 실패하면 |
| --- | --- |
| AI Brain (채팅 편집) | 규칙 기반 공급자(`RuleBasedProvider`)가 같은 형식으로 답합니다. ([providers/factory.py](code/backend/app/ai/providers/factory.py)) |
| Vision 분석 | 규칙 기반 Vision(`RuleVisionProvider`)으로 바뀝니다. ([vision_provider/factory.py](code/backend/app/ai/vision/vision_provider/factory.py)) |
| 대본 · StyleSheet | 예시 대본과 미리 정한 스타일 프리셋으로 만듭니다. |
| 장면 그림 | 키가 없으면 디자인 카드, 크레딧이 떨어지면 올린 사진·디자인 카드로 대신 만들고 화면에 이유를 알립니다. |
| 음성 | 무료 음성(edge-tts)이 기본이고, 시험에서는 소리 길이만 맞춘 가짜 음성(`TTS_PROVIDER=fake`)을 씁니다. |

**E2E 시험은 OpenAI·Claude·Gemini 키를 모두 비운 상태로 실행합니다.** 그래서 외부 서비스 상태와 상관없이 같은 결과가 나오고, 비용 없이 반복해서 돌릴 수 있습니다. 위 화면 캡처 3장도 같은 방식으로 찍었습니다.

---

## 품질 · 테스트

2026-12-01 기준으로 직접 실행한 결과입니다.

| 검사 | 도구 | 결과 |
| --- | --- | --- |
| 백엔드 시험 | pytest | **2,567개 통과**, 2개 건너뜀 (실패 0) |
| 프론트 시험 | Vitest | **684개 통과** (파일 103개, 실패 0) |
| 화면 시험 | Playwright E2E | **68개 통과** (실패 0, AI 키 없이 실행) |
| 백엔드 코드 검사 | Ruff | **오류 0개** |

GitHub Actions CI가 리눅스에서 백엔드(ruff·pytest)·프론트엔드(oxlint·Vitest·빌드)·E2E를 자동으로 검사합니다([ci.yml](code/.github/workflows/ci.yml)). 실제 FFmpeg와 Chrome으로 미리보기와 내보내기 화면을 각각 그려 픽셀을 비교하는 시험도 있습니다.

규모: 백엔드 약 6.2만 줄(416개 파일), 프론트엔드 약 3.8만 줄(273개 파일), 시험 코드 약 4.2만 줄.

---

## 해결한 문제

전체 이야기는 [docs/PROBLEMS_SOLVED.md](docs/PROBLEMS_SOLVED.md)에 있습니다.

| 문제 | 원인 | 해결 |
|---|---|---|
| 같은 클립을 두 번 자르면 ID 중복 | 조각 ID를 `원래ID_cut2`처럼 한 가지 규칙으로만 만들어 두 번째 자를 때 이미 쓰인 이름과 겹침 | 쓰인 ID를 보고 빈 번호가 나올 때까지 올리고([autoEdit.ts](code/frontend/src/features/timeline/autoEdit.ts) `clipPieces`), 두 번 자르는 경우를 시험으로 고정([autoEdit.test.ts](code/frontend/src/features/timeline/autoEdit.test.ts)) |
| 에이전트 작업이 실행되지 않고 넘어감 | 스케줄러는 실행기가 있을 때만 실행하는데 런타임이 실행기를 연결하지 않음 | `task_executor.py`를 추가해 연결. 쇼츠 생성·렌더를 두 번 돌리지 않도록 기록·재시도만 맡김 ([task_executor.py](code/backend/app/agent/runtime/task_executor.py)) |
| 배포 뒤 사이트 전체가 502 | api 컨테이너만 다시 만들면 nginx가 옛 IP를 계속 씀 | Docker DNS(`resolver 127.0.0.11`)와 변수 `proxy_pass`로 10초마다 다시 찾게 함 |
| GitHub CI가 40번 연속 실패 | 실행 권한, venv 경로, `pytest` 모듈 경로, Windows 전용 시험, drawtext 없는 ffmpeg — 다섯 가지가 겹침 | 하나씩 재현해 고치고 리눅스에서 전부 통과 |
| AI 키가 없으면 13분 뒤에야 영어 오류 | 10분 영상 업로드·음성 인식이 끝난 뒤에야 키를 확인 | 업로드 **시작 전에** 한글로 막고, SDK의 키 없음 오류를 따로 분류 |
| 14일 보관 정리가 실제로 안 돎 | 관리자 버튼으로만 돌았고, 결과 파일 이름도 못 알아봄 | 1시간마다 도는 정리에 넣고, 진행 중인 작업은 건드리지 않게 상태별 규칙과 시험 8개 |
| 백업 복원이 zip 안의 무엇이든 덮어씀 | 경로만 확인하고 파일 종류는 보지 않음 | `.env`와 DB 파일만 꺼내도록 허용 목록으로 바꿈 |
| 토큰 재발급 경쟁 | 탭 여러 개가 동시에 재발급하면 한쪽이 로그아웃됨 | 브라우저 Web Locks로 순서를 맞추고, 서버는 재발급 토큰 재사용을 감지 |
| CI에서만 가끔 실패하는 계산 시험 | 검사 서버 CPU에 따라 float32 마지막 자리(약 6e-8)가 달라짐 | 비트 단위 비교 대신 인식 결과에 영향 없는 허용 오차로 |

---

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| 백엔드 | Python 3.12(도커·CI), FastAPI, Pydantic 2, SQLite, faster-whisper(음성 인식), edge-tts, OpenCV |
| 프론트엔드 | React 19, TypeScript 7, Vite 8, React Router |
| AI | OpenAI(대본·그림·Vision·음성), Anthropic Claude·Google Gemini(AI 채팅 공급자 선택), 규칙 기반 대체 |
| 영상 합성 | FFmpeg 필터 그래프(Node 렌더러) — drawtext·ASS 자막, 점프컷, 크롭·펀치인 |
| 시험·검사 | pytest, Vitest, Playwright, Ruff, oxlint, GitHub Actions |
| 인프라 | Docker Compose(api · worker · web/nginx · Caddy HTTPS), 배포 스크립트와 자동 되돌리기, `.env` 한 줄로 결제 없는 데모로 바꾸는 포트폴리오 모드 |

## 실행 방법 (원본 저장소 기준)

이 발췌본만으로는 실행되지 않습니다. 원본에서는 아래처럼 실행합니다.

```powershell
# 백엔드 (FastAPI, http://127.0.0.1:8800)
cd backend
.venv\Scripts\python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8800

# 프론트엔드 (Vite, http://127.0.0.1:5150)
cd frontend
npm run dev -- --host 127.0.0.1 --port 5150 --strictPort
```

AI 키를 넣지 않아도 대체 경로로 모든 화면을 써 볼 수 있습니다.

---

## 발췌한 코드

| 파일 | 보여 주는 것 |
|---|---|
| [`backend/app/plugins/base.py`](code/backend/app/plugins/base.py) · [`events.py`](code/backend/app/plugins/events.py) | 플러그인 계약(manifest·워크플로 프리셋·start/stop)과 코어와 분리된 플러그인 이벤트 로그 |
| [`backend/app/agent/learning/priority.py`](code/backend/app/agent/learning/priority.py) | Learning Layer — 승인·거절 기록으로 작업 우선순위 보정(±20 제한) |
| [`backend/app/agent/runtime/task_executor.py`](code/backend/app/agent/runtime/task_executor.py) | 에이전트 기본 실행기 — 같은 영상을 두 번 만들지 않게 기록·재시도만 |
| [`backend/app/ai/providers/factory.py`](code/backend/app/ai/providers/factory.py) · [`vision_provider/factory.py`](code/backend/app/ai/vision/vision_provider/factory.py) | AI·Vision 공급자 선택과 키가 없을 때 규칙 기반 대체 |
| [`backend/app/models/vision_schemas.py`](code/backend/app/models/vision_schemas.py) | 장면 분석 결과 형식(라벨·객체·감정·하이라이트 점수) |
| [`frontend/src/features/timeline/autoEdit.ts`](code/frontend/src/features/timeline/autoEdit.ts) · [`autoEdit.test.ts`](code/frontend/src/features/timeline/autoEdit.test.ts) | 무음·장면 자동 자르기와 겹치지 않는 새 클립 ID, 두 번 잘라도 ID가 겹치지 않는지 확인하는 시험 |
| [`backend/app/auth/auth_service.py`](code/backend/app/auth/auth_service.py) | 가입·로그인·재발급·기기별/전체 로그아웃, 이메일 정규화, 비밀번호 재설정 때 로그인 잠금 풀기 |
| [`backend/app/security/rate_limit.py`](code/backend/app/security/rate_limit.py) | IP별 요청 제한, 무거운 작업 동시 실행 제한, 시간당 한도(슬라이딩 창, 한글 안내 + `Retry-After`) |
| [`backend/app/security/resource_ownership.py`](code/backend/app/security/resource_ownership.py) | 작업·렌더·미디어 소유권 확인(남의 것은 404) |
| [`backend/app/longform_kit/upload.py`](code/backend/app/longform_kit/upload.py) · [`job_queue.py`](code/backend/app/longform_kit/job_queue.py) · [`jumpcut.py`](code/backend/app/longform_kit/jumpcut.py) · [`disk_maintenance.py`](code/backend/app/longform_kit/disk_maintenance.py) | 수 GB 나눠 올리기, SQLite 대기열, 무음·군더더기 자르기, 보관 기간 정리 |
| [`backend/app/services/openai_errors.py`](code/backend/app/services/openai_errors.py) · [`env_backup.py`](code/backend/app/services/env_backup.py) · [`sqlite_utils.py`](code/backend/app/services/sqlite_utils.py) | AI 오류 분류와 한글 안내, 안전한 백업·복원, 닫히는 SQLite 연결 |
| [`backend/app/launch_check.py`](code/backend/app/launch_check.py) | 출시 전 운영 설정 점검 — 빠진 값을 한글로, 값은 출력하지 않음 |
| [`frontend/src/lib/apiClient.ts`](code/frontend/src/lib/apiClient.ts) · [`useLongformUpload.tsx`](code/frontend/src/features/longform/useLongformUpload.tsx) · [`fcpXml.ts`](code/frontend/src/features/timeline/fcpXml.ts) · [`portfolioMode.tsx`](code/frontend/src/lib/portfolioMode.tsx) | 쿠키 인증·탭 간 재발급 잠금, 이어 올리기, FCPXML 내보내기, 포트폴리오 모드 |
| [`frontend/e2e/capture/readme.capture.ts`](code/frontend/e2e/capture/readme.capture.ts) · [`scripts/capture-screenshots.mjs`](code/scripts/capture-screenshots.mjs) | 이 README 화면을 Mock 모드로 자동 캡처하는 Playwright 스크립트 |
| [`docker-compose.yml`](code/docker-compose.yml) · [`scripts/deploy.sh`](code/scripts/deploy.sh) · [`scripts/server_setup.sh`](code/scripts/server_setup.sh) · [`ci.yml`](code/.github/workflows/ci.yml) | 서비스 구성, 실패하면 자동 되돌리는 배포, 새 서버 준비, CI |
| 시험 예시 | [`test_longform_disk.py`](code/backend/tests/test_longform_disk.py), [`test_env_backup_restore_empty.py`](code/backend/tests/test_env_backup_restore_empty.py), [`test_launch_check.py`](code/backend/tests/test_launch_check.py), [`fcpXml.test.ts`](code/frontend/src/features/timeline/fcpXml.test.ts), [E2E 세션·메일 시나리오](code/frontend/e2e/scenarios/26-session-and-mail.spec.ts) |

## 그 밖의 화면

| 긴 영상 처리 중 | 쇼츠 후보 고르기 |
|---|---|
| ![처리 중](screenshots/longform-processing.png) | ![후보](screenshots/longform-candidates.png) |

| 모바일 | 다크 모드 |
|---|---|
| ![모바일](screenshots/home-mobile.png) | ![다크](screenshots/home-dark.png) |

## 개발 방식

- **AI 코딩 도구로 설계·구현하고, 시험으로 검증했습니다.** Claude Code·Cursor로 코드를 쓰고, 기능마다 기대 동작을 시험으로 정했습니다. 미리보기·내보내기 일치처럼 눈으로 확인하기 어려운 부분은 실제 FFmpeg·브라우저로 그려 비교했습니다.
- **실제로 돌려 보고 확인합니다.** 운영과 같은 도커 환경에서 가입부터 탈퇴까지 직접 눌러 보며 버그를 찾았습니다(502·13분 오류가 그렇게 찾은 것).
- **사용자에게 보이는 문장은 모두 한글로, 원인과 다음 행동을 함께** 적습니다. 서버 오류 원문(HTML, 영어 SDK 메시지)이 화면에 나가지 않게 막습니다.
- **비밀값은 화면·로그·저장소 어디에도 남기지 않고, 비용이 드는 호출은 그 전에 막습니다.**

## 저작권

포트폴리오 열람용으로 공개합니다. 복제·수정·배포·상업적 이용은 허락 없이 할 수 없습니다([LICENSE](LICENSE)).
