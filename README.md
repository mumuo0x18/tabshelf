# TabShelf

[English](#english) · [中文](#中文) · [日本語](#日本語) · [한국어](#한국어)

A minimal Chrome extension: **stash extra tabs in one click, restore them when you need them.**

Manifest V3. No account. No cloud. Data stays on this computer. Optional AI uses Chrome’s on-device model.

**License:** MIT  
**Privacy:** [PRIVACY.md](PRIVACY.md)

---

## English

### What it does

- Stash every normal tab in the **current window**, except the active tab, pinned tabs, and tabs playing sound
- Group by domain. Groups stay collapsed until you expand them
- Click a domain name such as `google.com` to see that host across **all** batches
- Search titles, URLs, and hosts instantly
- Type `open all Grok` to preselect matching tabs. TabShelf does **not** open them until you confirm
- Optional **AI summarize** writes a short summary and 1–5 tags with Chrome’s local Gemini Nano

It does **not** decide what is important, auto-close tabs, sync to the cloud, or upload your browsing data.

### Install (developer / source)

1. Clone this repo
2. Open `chrome://extensions/`
3. Turn on **Developer mode**
4. **Load unpacked** and select this folder (the one with `manifest.json`)
5. Pin TabShelf to the toolbar

Chrome Web Store listing is not published yet. Source install is the supported way today.

### Use

1. Open many tabs as usual
2. Click TabShelf → **Stash the other N tabs**
3. Search, expand a domain, or click a page to restore it
4. To restore only some pages in a batch: **Select** → check items → **Restore selected**
5. For a natural-language query such as `open all Grok`, press Enter or **AI search**. Clear targets are matched locally and should be instant. Vague memory queries may use the on-device model
6. **Delete** asks for a second click. Deleted batches cannot be recovered

### Permissions

| Permission | Why |
| --- | --- |
| `tabs` | Read title/URL/pinned/audible state; close and open tabs |
| `storage` | Save the shelf in `chrome.storage.local` |

No extra hosts, no content scripts, no API keys.

### Optional AI

- Uses Chrome Prompt API (Gemini Nano) on the device
- Sends only titles, hostnames, and paths (no query string, no page body)
- First use may download Chrome’s local model
- If AI says `unavailable`, enable **On-device AI** at `chrome://settings/ai`
- Core stash/search/restore still works when AI is off

### Develop

```bash
git clone https://github.com/mumuo0x18/tabshelf.git
cd tabshelf
node --test tests/*.test.mjs
```

Requires Node.js 18+.

### Limits

- Current window only
- Duplicate detection is exact URL match
- Chrome tab groups are not preserved
- No export/import; uninstall clears the shelf
- On-device AI may be missing on some machines or Chrome versions

---

## 中文

### 它解决什么

标签页太多时，真正的负担是：**关不掉、找不回、挑不出重点。**  
TabShelf 只做一件事：先收起来，需要时再打开。重点仍由你决定。

### 安装（源码 / 开发者模式）

1. 克隆本仓库
2. 打开 `chrome://extensions/`
3. 打开右上角 **开发者模式**
4. **加载已解压的扩展程序**，选择包含 `manifest.json` 的本目录
5. 把 TabShelf 固定到工具栏

尚未上架 Chrome 网上应用店，目前请用源码安装。

### 使用

1. 像平时一样打开很多页面
2. 点工具栏 TabShelf → **收起另外 N 个标签**
3. 用搜索、点域名，或直接点页面恢复
4. 只恢复一批中的一部分：点 **选择** → 勾选 → **恢复所选**
5. 输入 `打开所有 Grok`，按 Enter 或点 **AI 检索**。明确目标走本地匹配，几乎立刻出结果，**不会自动打开**，需你确认
6. **删除** 要点两次，删除后无法恢复

点域名分组的箭头：展开**当前这一批**里该域名的页面。  
点 `google.com` 这个域名本身：查看**所有批次**里这个域名的历史。

### 权限

- `tabs`：读取当前窗口标题/网址，并关闭、打开标签页
- `storage`：把货架存在本机

不读取页面正文，不上传浏览数据，不需要账号。

### 可选 AI

使用 Chrome 内置设备端模型。只有你主动点 AI 时，才会把标题、域名和路径交给本地模型。  
若提示不可用，到 `chrome://settings/ai` 打开 **设备端 AI**。收起和搜索不依赖 AI。

### 开发

```bash
git clone https://github.com/mumuo0x18/tabshelf.git
cd tabshelf
node --test tests/*.test.mjs
```

需要 Node.js 18+。

### 边界

- 只处理当前窗口
- 按完整 URL 去重
- 不保留 Chrome 原生标签页分组
- 没有导出/导入，卸载即清空
- 部分设备或 Chrome 版本可能没有内置模型

---

## 日本語

### なにをするか

多すぎるタブを **1クリックで棚にしまい、必要なときだけ戻す** 拡張機能です。  
重要かどうかは AI ではなく、あなたが決めます。

### インストール（ソース）

1. このリポジトリを clone
2. `chrome://extensions/` を開く
3. **デベロッパーモード** をオン
4. **パッケージ化されていない拡張機能を読み込む** で、`manifest.json` があるこのフォルダを選ぶ
5. ツールバーに固定する

Chrome ウェブストア未公開です。現在はソースからの導入です。

### 使い方

1. いつもどおりタブを開く
2. TabShelf → **他の N 個をしまう**
3. 検索、ドメイン、またはページをクリックして復元
4. 一部だけ戻すときは **選択** → チェック → **選択を復元**
5. `Grok をすべて開く` のように入力して Enter、または **AI 検索**。はっきりした対象はローカル照合でほぼ即時。**自動では開きません**
6. **削除** は再確認が必要で、元に戻せません

ドメイン名（例: `google.com`）をクリックすると、すべてのバッチを横断した履歴を見られます。矢印は現在のバッチだけ開きます。

### 権限

`tabs` と `storage` のみ。本文は読みません。サーバーへは送りません。

### 任意の AI

Chrome 内蔵のオンデバイスモデルを使います。AI を実行したときだけ、タイトル・ホスト・パスをローカルモデルに渡します。  
使えないときは `chrome://settings/ai` で **デバイス上の AI** をオンにしてください。

```bash
git clone https://github.com/mumuo0x18/tabshelf.git
cd tabshelf
node --test tests/*.test.mjs
```

---

## 한국어

### 무엇을 하나요

탭이 너무 많을 때 **한 번에 치워 두고, 필요할 때만 다시 엽니다.**  
무엇이 중요한지는 AI가 아니라 사용자가 정합니다.

### 설치 (소스)

1. 이 저장소를 clone
2. `chrome://extensions/` 열기
3. **개발자 모드** 켜기
4. **압축해제된 확장 프로그램을 로드**하고 `manifest.json`이 있는 이 폴더 선택
5. 툴바에 고정

Chrome 웹 스토어에는 아직 없습니다. 지금은 소스 설치만 지원합니다.

### 사용법

1. 평소처럼 탭을 많이 엽니다
2. TabShelf → **나머지 N개 치우기**
3. 검색, 도메인, 또는 항목을 눌러 복원
4. 일부만 복원: **선택** → 체크 → **선택 항목 복원**
5. `Grok 모두 열기`처럼 입력한 뒤 Enter 또는 **AI 검색**. 분명한 대상은 로컬 매칭이라 거의 즉시 나옵니다. **자동으로 열리지 않습니다**
6. **삭제**는 두 번 확인하며, 되돌릴 수 없습니다

도메인 이름(`google.com`)을 누르면 **모든 묶음**에서 그 사이트의 기록을 봅니다. 화살표는 **현재 묶음**만 펼칩니다.

### 권한

`tabs`와 `storage`만 사용합니다. 페이지 본문은 읽지 않고, 개발자 서버로 보내지 않습니다.

### 선택적 AI

Chrome 내장 온디바이스 모델을 사용합니다. AI를 직접 실행할 때만 제목·호스트·경로를 로컬 모델에 전달합니다.  
사용할 수 없으면 `chrome://settings/ai`에서 **기기 내 AI**를 켜세요.

```bash
git clone https://github.com/mumuo0x18/tabshelf.git
cd tabshelf
node --test tests/*.test.mjs
```
