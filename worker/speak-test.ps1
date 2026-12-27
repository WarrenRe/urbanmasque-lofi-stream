# Smoke-test UrbanMasque Cloudflare Worker (/api/speak-test): Gemini Flash + ElevenLabs Voice
# Keeps STREAM_ACCESS_TOKEN strictly in memory (never written to disk or shell history).
param(
  [string]$WorkerUrl = "https://urbanmasque-lofi-worker.warrencreid.workers.dev",
  [string]$Author = "MayaXR",
  [string]$Message = "Yo Warren this Low Fidelity Saints beat is fire! Shoutout from Brooklyn!",
  [string]$Amount = "`$10.00",
  [switch]$Superchat = $true
)

$sec = Read-Host -Prompt "Enter your STREAM_ACCESS_TOKEN (hidden)" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$token = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

$body = @{
  author      = $Author
  message     = $Message
  isSuperchat = [bool]$Superchat
  amount      = $Amount
} | ConvertTo-Json

Write-Host "`nCalling $WorkerUrl/api/speak-test (takes ~3-5s for Gemini + ElevenLabs)..." -ForegroundColor Cyan

try {
  $res = Invoke-RestMethod -Method Post -Uri "$WorkerUrl/api/speak-test" `
    -Headers @{ Authorization = "Bearer $token"; "Content-Type" = "application/json" } `
    -Body $body -TimeoutSec 25
} catch {
  $errBody = ""
  if ($_.Exception.Response) {
    $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
    $errBody = $reader.ReadToEnd()
  }
  Write-Host "`n[ERROR] Request failed: $($_.Exception.Message)" -ForegroundColor Red
  if ($errBody) { Write-Host "Server detail: $errBody" -ForegroundColor Yellow }
  exit 1
}

Write-Host "`n--- GEMINI PERSONA REPLY ($($res.usedModel)) ---" -ForegroundColor Green
Write-Host "Spoken : $($res.spokenText)"
Write-Host "Chat   : $($res.chatText)"

if ($res.audioBase64) {
  $mp3Path = Join-Path $env:TEMP "urbanmasque_speak_test.mp3"
  [System.IO.File]::WriteAllBytes($mp3Path, [System.Convert]::FromBase64String($res.audioBase64))
  $kb = [math]::Round((Get-Item $mp3Path).Length / 1KB, 1)
  Write-Host "`n--- ELEVENLABS AUDIO OK ($kb KB) ---" -ForegroundColor Green
  Write-Host "Playing $mp3Path ..."
  Start-Process $mp3Path
} else {
  Write-Host "`n[WARN] Gemini replied, but audioBase64 was null." -ForegroundColor Yellow
  if ($res.elevenLabsError) {
    Write-Host "ElevenLabs detail: $($res.elevenLabsError)" -ForegroundColor Red
  }
}
