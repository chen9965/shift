[CmdletBinding(DefaultParameterSetName='Provider')]
param(
  [Parameter(Mandatory)][string]$Executable,
  [Parameter(Mandatory,ParameterSetName='Provider')][string]$ProviderId,
  [Parameter(Mandatory,ParameterSetName='Endpoint')][uri]$BaseUrl,
  [Parameter(Mandatory,ParameterSetName='Endpoint')][string]$Label,
  [Parameter(ParameterSetName='Endpoint')][ValidateSet('openai-compatible','openai-responses','anthropic-messages','google-generative')][string]$Protocol='openai-compatible',
  [string]$Model,
  [string]$KeyEnvironmentVariable,
  [securestring]$ApiKey,
  [switch]$ConfigureOnly,
  [string]$DataDir=$env:SHIFT_DATA_DIR
)
$ErrorActionPreference='Stop'
$exe=(Get-Item -LiteralPath $Executable).FullName
if ($KeyEnvironmentVariable -and $ApiKey) { throw 'Choose one credential source.' }
if ($PSCmdlet.ParameterSetName -eq 'Endpoint') {
  $inputData=@{baseUrl=$BaseUrl.AbsoluteUri; label=$Label; kind=$Protocol}
} else { $inputData=@{providerId=$ProviderId} }
if ($Model) { $inputData.model=$Model }
if ($KeyEnvironmentVariable) {
  $credential=[Environment]::GetEnvironmentVariable($KeyEnvironmentVariable)
  if (!$credential) { throw "Missing environment variable $KeyEnvironmentVariable." }
  $inputData.apiKey=$credential
} elseif ($ApiKey) { $inputData.apiKey=([Net.NetworkCredential]::new('',$ApiKey)).Password }
$requestId=[Guid]::NewGuid().ToString()
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=$exe
$start.Arguments="--connect-stdin --setup-id=$requestId"
if ($ConfigureOnly) { $start.Arguments+=' --setup-only' }
$start.UseShellExecute=$false
$start.RedirectStandardInput=$true
if ($DataDir) {
  $DataDir=[IO.Path]::GetFullPath($DataDir)
  $start.EnvironmentVariables['SHIFT_DATA_DIR']=$DataDir
} elseif ($env:SHIFT_DESKTOP_USER_DATA) {
  $DataDir=Join-Path $env:SHIFT_DESKTOP_USER_DATA 'data'
} else { $DataDir=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Shift\data' }
$receipt=Join-Path (Join-Path $DataDir 'setup-results') ($requestId+'.json')
$bytes=[Text.Encoding]::UTF8.GetBytes(($inputData|ConvertTo-Json -Compress))
$process=[Diagnostics.Process]::new()
$process.StartInfo=$start
try {
  $null=$process.Start()
  $process.StandardInput.BaseStream.Write($bytes,0,$bytes.Length)
  $process.StandardInput.BaseStream.Flush()
  $process.StandardInput.Close()
  $until=[DateTime]::UtcNow.AddSeconds(75)
  while (!(Test-Path -LiteralPath $receipt) -and [DateTime]::UtcNow -lt $until) { Start-Sleep -Milliseconds 250 }
  if (!(Test-Path -LiteralPath $receipt)) { throw "No setup receipt arrived. Check the running Shift version and data directory ($DataDir)." }
  $result=Get-Content -Raw -Encoding UTF8 -LiteralPath $receipt | ConvertFrom-Json
  if (!$result.ok) { throw $result.error }
  $result.configured
} finally {
  [Array]::Clear($bytes,0,$bytes.Length)
  $null=$inputData.Remove('apiKey')
  $credential=$null
  $process.Dispose()
}
