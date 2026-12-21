KartRider Web 3D PWA — 2단계: 3D 그래픽 및 트랙 구현
=======================================================

[터미널·빌드 없이 Cloudflare Pages 바로 배포하는 방법]
1. 이 ZIP 파일의 압축을 풉니다.
2. Cloudflare 대시보드 -> Workers & Pages -> Create -> Pages -> "Upload assets" 선택.
3. 압축을 푼 폴더를 드래그 앤 드롭하고 "Deploy site" 클릭.
4. 발급된 https://*.pages.dev 주소로 접속하면 즉시 3D 트랙·카트·캐릭터를 확인할 수 있습니다.

[폴더 구조]
- index.html                      : 메인 진입점 (Zero-Build ES Modules + Three.js)
- css/styles.css                  : 레이싱 HUD 및 3D 점검 컨트롤 UI 스타일
- js/main.js                      : 앱 오케스트레이터 및 실시간 성능 HUD
- js/modules/assetManager.js      : 온디맨드 지연 로딩 & Three.js GPU 메모리 해제
- js/modules/sceneManager.js      : 3D 씬, 테마 조명/안개/스카이돔, 그림자, 트랙 애니메이션, 노면 높이 샘플링
- js/modules/kartRig.js           : 카트 바퀴 회전/조향, SR 부스터 플랩/화염, 캐릭터 시트 탑승 & 표정/기울임
- js/modules/cameraController.js  : 4종 카메라 (3인칭 추적 / 자유 오빗 / 1인칭 운전석 / 트랙 투어)
- js/modules/previewDriver.js     : 2단계 자동/수동 주행 미리보기 (3단계 정식 물리·드리프트 엔진 교체 인터페이스)
- assets-web/                     : 웹용 glTF 2.0(.glb) 변환 에셋 (트랙 3종, 카트 5종, 캐릭터 3종, 충돌/체크포인트 JSON, 보정 Dynamics)
- assets-web/replaceable/         : 공개 배포 시 원본 리소스 대체용 권리 분리 매니페스트
- assets-original-ref/            : 원본 무손실 참조 영역 (<Dynamics> 원본 XML 6종, 손상 level1.txt 원형 보존)
- manifest.json / icons/          : PWA 기초 매니페스트 및 앱 아이콘 (6단계 오프라인 캐싱 확장 예정)
- _headers / wrangler.toml        : Cloudflare Pages 정적 호스팅 및 GLB MIME/캐시 설정
