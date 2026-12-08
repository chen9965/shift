[CmdletBinding(DefaultParameterSetName='Directory')]
param(
  [Parameter(Mandatory,ParameterSetName='Directory')][string]$ReleaseDirectory,
  [Parameter(Mandatory,ParameterSetName='Published')][ValidatePattern('^[a-zA-Z0-9._-]+$')][string]$Tag,
  [Parameter(Mandatory,ParameterSetName='Published')][string]$DownloadDirectory,
  [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference='Stop'
if ($PSCmdlet.ParameterSetName -eq 'Published') {
  $release=Invoke-RestMethod ("https://api.github.com/repos/chen9965/shift/releases/tags/"+$Tag)
  $assets=@($release.assets | Where-Object { $_.name -match '^Shift-Setup-[0-9A-Za-z.-]+-x64\.exe$' })
  if ($assets.Count -ne 1) { throw 'The selected release must include one Windows x64 installer.' }
  $ReleaseDirectory=[IO.Path]::GetFullPath($DownloadDirectory)
  $null=[IO.Directory]::CreateDirectory($ReleaseDirectory)
  foreach ($name in @('SHA256SUMS','Connect-Shift.ps1',$assets[0].name)) {
    $asset=@($release.assets | Where-Object { $_.name -ceq $name })
    if ($asset.Count -ne 1) { throw "Missing release asset $name." }
    Invoke-WebRequest -UseBasicParsing -Uri $asset[0].browser_download_url -OutFile (Join-Path $ReleaseDirectory $name)
  }
}
$manifest=Get-Content -Encoding UTF8 -LiteralPath (Join-Path $ReleaseDirectory 'SHA256SUMS')
$matchesInstaller=@($manifest | Where-Object { $_ -cmatch '^[0-9a-f]{64}  Shift-Setup-[A-Za-z0-9.-]+-x64\.exe$' })
if ($matchesInstaller.Count -ne 1) { throw 'Cannot identify one installer in SHA256SUMS.' }
$installer=$matchesInstaller[0].Substring(66)
foreach ($name in @($installer,'Connect-Shift.ps1')) {
  $entry=@($manifest | Where-Object { $_.Length -gt 66 -and $_.Substring(66) -ceq $name })
  $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $ReleaseDirectory $name)).Hash
  if ($entry.Count -ne 1 -or $entry[0].Substring(0,64) -ine $hash) { throw "SHA-256 mismatch for $name." }
}
$destinationPath=[IO.Path]::GetFullPath($Destination)
if ($destinationPath -eq [IO.Path]::GetPathRoot($destinationPath)) { throw 'Choose an application folder.' }
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=(Join-Path ([IO.Path]::GetFullPath($ReleaseDirectory)) $installer)
# NSIS consumes the full remainder after /D=, including spaces.
$start.Arguments='/S /D='+$destinationPath
$start.UseShellExecute=$false
$process=[Diagnostics.Process]::Start($start)
try { $process.WaitForExit(); if ($process.ExitCode -ne 0) { throw "Installer exit $($process.ExitCode)." } }
finally { $process.Dispose() }
(Get-Item -LiteralPath (Join-Path $destinationPath 'Shift.exe')).FullName
