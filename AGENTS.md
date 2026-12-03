# 让已有的 Agent 安装和配置 Shift

这份指南适用于用户要求在 Windows x64 上安装 Shift，或把已有模型连接接入 Shift。用户提供发布页时，使用该页的版本和附件。开发源码请使用仓库 README 的构建命令。

## 安装桌面程序

1. 在用户指定的磁盘上选择下载目录和程序目录。如果已经安装了支持 `--connect-stdin` 的版本，直接使用现有的 `Shift.exe`。
2. 从同一条 GitHub Release 的 Assets 下载 `Install-Shift.ps1`、`Connect-Shift.ps1`、`SHA256SUMS` 和 `Shift-Setup-<版本>-x64.exe`。在执行脚本前，用 `Get-FileHash -Algorithm SHA256` 对照该版本的清单。
3. 在 PowerShell 中使用实际路径执行下列命令。脚本校验本版安装包与连接助手后安装，成功时返回程序的绝对路径。

```powershell
$shiftExe = & (Join-Path $releaseDir 'Install-Shift.ps1') -ReleaseDirectory $releaseDir -Destination $installDir
```

## 接入用户选择的模型

沿用已有 Shift 配置的 `SHIFT_DATA_DIR` 和 `SHIFT_DESKTOP_USER_DATA`。首次使用时，普通桌面安装使用当前用户的应用数据目录。约定了专用磁盘的环境应在启动程序前设置这两项和 `SHIFT_DESKTOP_CACHE_DIR`。已运行旧版时先保留草稿并正常退出，再打开新版。

使用本机已登录的原生客户端时，将 `$providerId` 设为用户选择的 `codex`、`claude`、`antigravity` 或 `opencode`。对已运行的 Magpie 使用 `magpie`。Models.dev 中通过 Shift 接入的 API 服务使用 `api:<服务商 ID>`。传入已知的 `-Model` 可以指定具体模型。

```powershell
$connect = Join-Path $releaseDir 'Connect-Shift.ps1'
& $connect -Executable $shiftExe -ProviderId $providerId
```

用户给出兼容端点时，使用其协议和实际地址。下例中 `$keyVariableName` 是用户已授权的环境变量名称。交互输入使用 `-ApiKey (Read-Host -AsSecureString)`。密钥通过标准输入传给桌面进程，由该实例的系统凭据存储加密保存。

```powershell
& $connect -Executable $shiftExe -BaseUrl $baseUrl -Label $label -Protocol $protocol -KeyEnvironmentVariable $keyVariableName
```

四种传输协议的参数值为 `openai-compatible`、`openai-responses`、`anthropic-messages` 和 `google-generative`。加上 `-ConfigureOnly` 可以完成接入后退出；已有窗口运行时继续使用该窗口。脚本返回连接名、所选模型和目录数量；读取目录无需生成模型回复。如果服务不提供账户目录，以返回的说明和用户给出的模型 ID 为准。用户要求仅安装时，启动程序即可。

源码构建、协议实现和授权方式见同版本的 [README](https://github.com/chen9965/shift#readme)。
