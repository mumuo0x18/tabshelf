# Privacy Policy / 隐私政策

Last updated: 2026-12-19

TabShelf is a Chrome extension that stashes and restores browser tabs on your device.

## English

TabShelf does **not** operate a server, create accounts, or collect analytics.

- Tab titles and URLs are stored only in `chrome.storage.local` on this computer.
- Permissions used: `tabs` (read titles/URLs and open or close tabs in the current window) and `storage` (save the shelf).
- The extension source does not make network requests and does not load remote code.
- Optional AI features use Chrome’s built-in on-device model (Gemini Nano / Prompt API). When you explicitly run AI, only titles, hostnames, and URL paths (no query strings, no page body) are sent to that local model. TabShelf does not upload this data to a developer-operated service.
- Uninstalling the extension deletes the local shelf. There is no cloud backup.

Contact: open an issue at https://github.com/mumuo0x18/tabshelf

## 中文

TabShelf **没有**自己的服务器，不注册账号，不做统计分析。

- 标签页标题和网址只保存在这台电脑的 `chrome.storage.local`。
- 权限只有 `tabs`（读取当前窗口标题/网址并打开或关闭标签）和 `storage`（保存货架）。
- 扩展源码不发起网络请求，也不加载远程代码。
- 可选 AI 使用 Chrome 内置的设备端模型。只有你主动点 AI 时，才会把标题、域名和路径（不含查询参数、不含正文）交给本地模型。TabShelf 不会把这些数据上传到开发者的服务器。
- 卸载扩展即删除本地货架，没有云备份。

## 日本語

TabShelf はサーバーを運営せず、アカウントも解析もありません。

- タブのタイトルと URL は、このパソコンの `chrome.storage.local` にだけ保存します。
- 権限は `tabs` と `storage` のみです。
- 拡張機能のソースはネットワークリクエストを送らず、リモートコードも読み込みません。
- 任意の AI は Chrome 内蔵のオンデバイスモデルを使います。明示的に実行したときだけ、タイトル・ホスト名・パス（クエリと本文は含みません）をローカルモデルに渡します。開発者のサーバーへは送信しません。
- 拡張機能を削除すると、ローカルの棚も消えます。

## 한국어

TabShelf는 서버를 운영하지 않으며 계정이나 분석도 없습니다.

- 탭 제목과 URL은 이 컴퓨터의 `chrome.storage.local`에만 저장됩니다.
- 권한은 `tabs`와 `storage`뿐입니다.
- 확장 소스코드는 네트워크 요청을 보내지 않으며 원격 코드도 불러오지 않습니다.
- 선택적 AI는 Chrome 내장 온디바이스 모델을 사용합니다. 사용자가 직접 실행할 때만 제목·호스트·경로(쿼리와 본문 제외)를 로컬 모델에 전달합니다. 개발자 서버로는 전송하지 않습니다.
- 확장 프로그램을 제거하면 로컬 보관함도 삭제됩니다.
