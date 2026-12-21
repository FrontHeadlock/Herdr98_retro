# Herdr98_retro

![Herdr98_retro: Windows 98 데스크톱 위의 터미널 두 개와 System 탭](docs/overview.png)

[Herdr Desktop](https://herdr.dev)(herdr-app)을 Windows 98 화면으로 바꾸는 **macOS용** 레이아웃입니다. 터미널과 에이전트는 98 창 안에서 돌고, 오른쪽 패널에서 Mac 상태와 에이전트 사용량, Git을 함께 봅니다.

> **macOS 전용.** herdr-app 0.1.21(macOS)에서 만들고 확인했습니다. System 탭은 macOS 도구(`vm_stat`, `memory_pressure`, `ioreg`, `ps`, `scutil`, `ping`)로 재고, 단축키는 Cmd 기준입니다. Windows나 Linux에서는 System 탭과 단축키가 동작하지 않습니다.

## 화면 구성

- **데스크톱과 작업 표시줄**: 아이콘, Start 메뉴, 창 제목 막대, Notepad, 마크다운 뷰어, Clippy, 지뢰찾기와 카드놀이
- **Sessions**: space와 탭 목록. 에이전트가 일하는지 쉬는지 상태 칸에 표시
- **오른쪽 패널**: Explorer, System, Skillshare, Usage, Git 탭
- **Cmd+B 프리픽스**: tmux처럼 Cmd+B 뒤에 한 글자를 눌러 창을 나누고 옮기고 닫음
- **New Agent**: 에이전트와 폴더, worktree, 첫 메시지를 골라 새 탭이나 새 space에서 시작

![오른쪽 패널의 다섯 탭: Explorer, System, Skillshare, Usage, Git](docs/panels.png)

### System과 Usage

| System | Usage |
|---|---|
| ![System 탭](docs/system.png) | ![Usage 탭](docs/usage.png) |

**System**은 CPU, GPU, 메모리, 스왑, 디스크, CPU와 메모리를 많이 쓰는 앱, 네트워크 지연, CPU 온도를 스크롤 없이 한 화면에 보여 줍니다.

- 문제가 생긴 칸은 제목이 노랑(주의)이나 빨강(문제)으로 바뀌고, 맨 위 한 줄에 이유가 뜹니다.
- 네트워크 지연은 공유기, 1.1.1.1, DNS 서버를 1분마다 재고 30 ms 눈금으로 그립니다. 패킷이 빠진 구간은 분홍, 재지 못한 구간은 회색입니다. 위 그림은 인터넷 핑이 끊긴 순간이라 그 칸이 빨갛게 표시됐습니다.

**Usage**는 Claude, Codex 같은 에이전트의 사용 한도를 계정마다 카드로 보여 줍니다.

- 추세 범위는 1h, 6h, 24h, 7d, 30d 중에서 고릅니다. 선은 현재 창의 사용률(%), 막대는 구간마다 쓴 양, 점선 세로줄은 창이 시작된 시점입니다.
- 아래 줄에 지난 1시간, 고른 범위, 현재 창에서 쓴 양이 나옵니다. 한 시간 만에 한도를 거의 다 쓴 것처럼 몰아 쓴 구간도 막대로 바로 보입니다.
- 기록이 빈 구간은 연한 막대(추정)로 채웁니다. 두 출처의 값이 엇갈려 그래프가 오르내려도, 같은 높이까지 다시 오른 것은 한 번만 셉니다.
- `Open panes`는 지금 열린 에이전트 창의 계정만, `All accounts`는 이 Mac에 있는 계정을 모두 보여 줍니다.
- 한동안 쓰지 않은 에이전트는 마지막 기록을 흐리게 보여 주고 `stale ~…m ago`라고 적습니다. 위 그림의 Codex가 그런 경우로, 한 번 쓰면 새 값으로 바뀝니다.

> 에이전트 창이 `Open panes`에 안 보이면, Herdr가 그 창을 아직 에이전트로 인식하지 못한 것입니다. Codex가 처음 여는 폴더에서 "Trust this folder?"를 묻고 있을 때가 대표적입니다. 답하고 나면 바로 나타납니다.

### Git과 diff 창

![Git 탭에서 파일을 누르면 가운데에 diff 창이 열린다](docs/git-diff.png)

터미널이 있는 폴더의 저장소를 따라갑니다. 변경, 히스토리, 브랜치, PR을 보고 스테이지와 커밋, fetch, pull, push를 합니다. 파일을 누르면 가운데에 diff 창이 열립니다.

### Explorer와 마크다운 뷰어

![Explorer에서 고른 README가 마크다운 뷰어에 열린 모습](docs/viewer.png)

Explorer는 터미널의 현재 폴더를 보여 줍니다. 경로를 복사하거나 그 폴더에서 터미널이나 에이전트를 열 수 있고, `.md` 파일은 마크다운 뷰어로 엽니다.

### 화면 배치

![Cmd+Alt+1~4로 바꾸는 네 가지 배치](docs/screens.png)

`Cmd+Alt+1`은 양쪽 열, `2`는 오른쪽 열(Explorer)만, `3`은 왼쪽 열만, `4`는 터미널만 보여 줍니다.

### 그 밖에

| Cmd+B 프리픽스 | New Agent | Start 메뉴 |
|---|---|---|
| ![Cmd+B 뒤에 누를 키를 알려 주는 막대](docs/prefix.png) | ![New Agent 대화상자](docs/new-agent.png) | ![Start 메뉴](docs/start-menu.png) |

Notepad는 탭을 여러 개 열 수 있고, 메모는 `~/Desktop/docs/Notepad`에 저장됩니다.

## 설치

Herdr 안에서 에이전트에게 아래 프롬프트를 붙여 넣으면 설치까지 맡길 수 있습니다. `<이 저장소>`는 클론한 경로로 바꾸세요.

```text
Read ~/.config/herdr-app/AGENTS.md, then install the Herdr98_retro layout from <이 저장소>: copy layouts/, themes/ and mods/ into ~/.config/herdr-app/ (ask me before replacing a different file of the same name), merge the "layout:Herdr98_retro" section of its keys.json into ~/.config/herdr-app/keys.json, build the fonts with `uv run --with fonttools python tools/build-fonts.py`, run `herdr-app check` on mods/herdr-desk and mods/herdr-tools, and tell me to restart Herdr so the fonts load.
```

### 직접 설치

1. 파일을 복사합니다. 이름이 같은 파일이 있으면 덮어쓰기 전에 확인하세요.

   ```sh
   git clone https://github.com/FrontHeadlock/Herdr98_retro.git
   cd Herdr98_retro
   cp -R layouts themes mods ~/.config/herdr-app/
   ```

2. 폰트를 만듭니다. 원본 폰트를 합쳐 `~/.config/herdr-app/fonts/`에 넣습니다. [uv](https://docs.astral.sh/uv/)가 필요합니다.

   ```sh
   uv run --with fonttools python tools/build-fonts.py
   ```

   ![폰트 빌드 결과](docs/fonts.png)

3. `keys.json`의 `layout:Herdr98_retro` 구역을 `~/.config/herdr-app/keys.json`에 합칩니다.

   | 키 | 동작 |
   |---|---|
   | `cmd-alt-1` / `2` / `3` / `4` | 화면 배치 바꾸기 (위 그림) |
   | `cmd-b` 다음 키 | `%` 오른쪽 분할, `"` 아래 분할, 화살표 이동, `z` 확대, `x` 닫기, `c` 새 탭, `n`/`p` 다음·이전 탭, `Esc` 취소 |
   | `cmd-shift-n` | New Agent |
   | `cmd-alt-b` | 오른쪽 패널 열고 닫기 |

4. 모드를 검사하고 **Herdr를 다시 시작한 뒤** 레이아웃을 켭니다. 폰트는 Herdr가 시작할 때만 읽힙니다.

   ```sh
   herdr-app check ~/.config/herdr-app/mods/herdr-desk
   herdr-app check ~/.config/herdr-app/mods/herdr-tools
   herdr-app do layout.switch '{"name":"Herdr98_retro"}'
   ```

## 폰트

영문 픽셀 폰트에 한글 픽셀 폰트를 더해 두 벌을 만들어 씁니다.

| 폰트 | 쓰는 곳 | 영문 | 한글 |
|---|---|---|---|
| Herdr98 VGA | 터미널 | PxPlus IBM VGA 8x16 | NeoDunggeunmo |
| Herdr98 Sans | 패널과 메뉴 | Pixelated MS Sans Serif | Galmuri11 |

원본들은 라이선스(CC BY-SA, SIL OFL)가 서로 달라서 합친 파일을 그대로 나눠 줄 수 없습니다. 그래서 저장소에는 원본만 두고(영문은 `mods/herdr-desk/fonts/`, 한글은 `fonts-src/`) 설치할 때 `tools/build-fonts.py`로 합칩니다. 결과는 만든 사람의 Mac에 있는 폰트와 같습니다.

Herdr98 Sans에는 자주 쓰는 한글 2,350자(KS X 1001)만 넣었습니다. 나머지 글자는 시스템 폰트로 나옵니다. Herdr는 폰트 파일을 메모리에 두 벌씩 올리기 때문에 크기를 줄였습니다. Pixelated MS Sans Serif와 PxPlus는 Start 메뉴, 대화상자, 게임에 그대로 쓰고, 몇 군데 쓰는 Arial과 Courier New는 macOS 기본 폰트입니다.

## 필요한 프로그램

| 기능 | 필요한 것 | 없으면 |
|---|---|---|
| 폰트 빌드 | `uv` (fonttools는 uv가 받음) | 패널과 터미널이 기본 폰트로 나옴 |
| Skillshare 탭 | `skillshare` | "skillshare not found" 표시 |
| Usage 탭 | `~/.local/bin/usagebar` ([herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage) 릴리스) | 오류 표시 |
| Usage의 Claude 5h·7d 한도 | Claude Code의 statusLine을 usagebar로 연결 (아래) | Claude 카드에 한도가 안 나옴 |
| Git 탭 | `git`, PR을 보려면 로그인한 `gh` | 안내 문구 표시 |
| Explorer, System 탭 | `/usr/bin/python3`, macOS 기본 도구 | |

Claude Code는 한도를 statusLine으로만 알려 주므로, `~/.claude/settings.json`에 아래 항목을 넣어야 Usage 탭에 5h·7d 한도가 나옵니다. Codex는 따로 설정할 것이 없습니다.

```json
"statusLine": {
  "type": "command",
  "command": "HERDR_PLUGIN_CONFIG_DIR=$HOME/.config/agent-usage $HOME/.local/bin/usagebar statusline"
}
```

## 구성

| 경로 | 내용 |
|---|---|
| `layouts/Herdr98_retro.json`, `.png` | 레이아웃과 미리보기 |
| `themes/Herdr98_retro.json` | 테마 |
| `mods/herdr-desk` | 화면: `desk98`(데스크톱, 작업 표시줄, Notepad, 뷰어, Cmd+B), `base`(Win98 부품, Clippy, 대화상자, 게임), `frame`, `sessions`, `nav`, `explorer`, `system`, `fonts/` |
| `mods/herdr-tools` | 도구 탭: `skills`, `usage`, `git`, `agent` |
| `fonts-src/` | 한글 원본 폰트 (Galmuri11, NeoDunggeunmo) |
| `tools/build-fonts.py` | 폰트 빌드 스크립트 |
| `keys.json` | 단축키 구역 `layout:Herdr98_retro` |

레이아웃의 블록은 `part` 값으로 모드 안의 한 부분을 고릅니다. Herdr 기본 모드는 쓰지 않고, 기본 `win98` 모드는 `base`로 복제해 넣었습니다. 모드를 둘로 나눈 이유는 키보드 포커스(`focusable`)를 모드 단위로만 정할 수 있어서입니다. 도구 탭은 포커스를 받아야 하고, 작업 표시줄과 제목 막대는 받으면 안 됩니다.

## 알아 둘 점

- 레이아웃 이름을 `Herdr7`로 시작하게 바꾸지 마세요. 그 이름이면 System 7 스킨으로 그리려고 합니다.
- `w98.js`는 두 모드에 같은 파일로 하나씩 들어 있습니다. `mods/herdr-desk/w98.js`를 고쳤다면 `herdr-tools`에도 복사하세요.
- 리소스 사용: 네트워크 핑은 레이아웃이 켜져 있는 동안 1분마다 잽니다. System 탭이 가려지면 나머지 측정은 1분에 한 번으로 줄고, Skillshare는 탭이 보일 때만 확인합니다. 사용량 알림은 창이 가려지면 1분 간격입니다.

## 출처와 라이선스

- `mods/herdr-desk/base`와 `desk98`의 `kit.js`, `taskbar.js` 등: Herdr Desktop의 `win98` 모드([herdrdev/herdr-app](https://github.com/herdrdev/herdr-app), Apache-2.0). 전문은 `licenses/herdr-app-Apache-2.0.txt`
- `mods/herdr-tools/skills`: [runkids/skillshare](https://github.com/runkids/skillshare)의 Herdr 모드(v0.38.6)를 고친 것, MIT (`licenses/skillshare-MIT.txt`)
- `mods/herdr-tools/usage`, `mods/herdr-desk/nav/usage-model.js`: [senna-lang/herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage)를 고친 것, MIT (`licenses/herdr-agent-usage-MIT.txt`)
- `mods/herdr-tools/git`: `NOTICE`와 `LICENSE-Apache-2.0.txt` 참고
- 폰트: Pixelated MS Sans Serif(CC BY-SA 3.0), PxPlus IBM VGA 8x16(CC BY-SA 4.0), [Galmuri11](https://github.com/quiple/galmuri) v2.40.4와 [NeoDunggeunmo](https://github.com/neodgm/neodgm) v1.601(SIL OFL 1.1). 라이선스 전문은 `licenses/`와 `mods/herdr-desk/fonts/LICENSE-*.txt`
