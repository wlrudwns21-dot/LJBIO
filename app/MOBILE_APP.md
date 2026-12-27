# LJ-BIO 모바일 앱 (Capacitor)

웹 포털을 안드로이드·iOS 앱으로 감싼 프로젝트입니다. 앱은 운영 포털
(`https://ljbio.vercel.app/portal`)을 그대로 불러오므로, **웹을 배포하면 앱에도 바로 반영**됩니다.
앱을 다시 빌드해야 하는 경우는 아이콘·앱 이름·권한·네이티브 기능을 바꿀 때뿐입니다.

| 항목 | 값 |
|---|---|
| 앱 ID | `com.ljbio.workspace` |
| 앱 이름 | LJ-BIO |
| 불러오는 주소 | `capacitor.config.ts` 의 `PORTAL_URL` |
| 안드로이드 프로젝트 | `android/` |
| iOS 프로젝트 | `ios/` |
| 아이콘 원본 | `assets/icon-only.png`, `assets/icon-foreground.png` |

## 안드로이드 — 설치 파일(APK) 받기

1. GitHub 저장소 → **Actions** → **Android APK** → **Run workflow**
2. 끝나면 실행 결과 아래 **Artifacts → ljbio-debug-apk** 다운로드
3. 압축을 풀어 `app-debug.apk` 를 휴대폰에 옮겨 설치
   (처음에는 "출처를 알 수 없는 앱 설치"를 허용해야 합니다)

직접 빌드하려면 Android Studio 설치 후:

```bash
cd app
npm ci && npm run build
npx cap sync android
npx cap open android      # Android Studio에서 ▶ 실행
```

## iOS — Mac 필요

```bash
cd app
npm ci && npm run build
npx cap sync ios
npx cap open ios          # Xcode에서 팀(서명) 선택 후 ▶ 실행
```

Xcode와 Apple 개발자 계정(연 $99)이 필요합니다. 계정이 없으면 본인 기기에 7일짜리로만 설치됩니다.

## 스토어 등록 전에 할 일

- **안드로이드**: 서명 키 생성 → `./gradlew bundleRelease` 로 AAB 생성 → Play Console 등록($25, 1회)
- **iOS**: Xcode Archive → App Store Connect 업로드. 사내 전용이면 TestFlight 배포가 간단합니다.
- 애플은 웹사이트를 그대로 감싼 앱을 거절하는 경우가 있습니다(심사 지침 4.2).
  사내용이면 TestFlight나 기업용 배포를 권합니다.

## 알려진 제한 (다음 단계)

- **파일 다운로드·PDF 저장**: 앱 안의 웹뷰는 브라우저와 달리 내려받기를 자체 처리하지 못합니다.
  파일 관리 다운로드, 주간보고 PDF 저장은 네이티브 저장 기능(Filesystem/Share 플러그인) 연결이 필요합니다.
- **Gmail 연결**: 구글은 앱 내 웹뷰에서의 로그인을 막습니다. 앱에서는 외부 브라우저로 여는 방식으로 바꿔야 합니다.
- **푸시 알림**: Firebase(안드로이드)·APNs(iOS) 설정과 서버 발송 기능이 필요합니다.

## 설정을 바꿨을 때

```bash
npx cap sync              # capacitor.config.ts · 플러그인 변경 반영
npx capacitor-assets generate --android --ios   # 아이콘 다시 생성 (assets/ 원본 수정 후)
```
