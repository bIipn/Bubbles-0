# Bubbles: puts the desktop app on a Windows computer, or brings the one that's
# there up to date.
#
#   irm https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.ps1 | iex
#
# It finds the download for this computer on the newest release, checks it
# against the release's own list of fingerprints, installs it for you alone
# (no administrator needed) and opens it. Your chats, memory and sign-ins
# (the Bubbles folder in your home) aren't touched.
#
#   $env:BUBBLES_VERSION = "v0.4.0"   a certain release, not the newest
#   $env:BUBBLES_NO_OPEN = "1"        don't open the app when it's in place
#   $env:BUBBLES_FROM = "<address>"   where the downloads are, for the checks that try this script

# Everything is in one block that runs at the very end, so a script that
# arrived only half is never run half.
& {
  $ErrorActionPreference = "Stop"
  # Without this, Windows PowerShell draws a progress bar that makes a download many times slower.
  $ProgressPreference = "SilentlyContinue"
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = "https://github.com/bIipn/Bubbles-0"
  $work = $null
  try {
    $chip = $env:PROCESSOR_ARCHITEW6432
    if (-not $chip) { $chip = $env:PROCESSOR_ARCHITECTURE }
    if ($chip -eq "ARM64") { $arch = "arm64" }
    elseif ($chip -eq "AMD64") { $arch = "x64" }
    else { throw "Bubbles isn't made for this kind of chip ($chip)." }

    if ($env:BUBBLES_FROM) { $from = $env:BUBBLES_FROM.TrimEnd("/") }
    elseif ($env:BUBBLES_VERSION) { $from = "$repo/releases/download/v$($env:BUBBLES_VERSION.TrimStart('v'))" }
    else { $from = "$repo/releases/latest/download" }

    $file = "Bubbles-Setup-windows-$arch.exe"
    $work = Join-Path ([IO.Path]::GetTempPath()) ("bubbles-install-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
    New-Item -ItemType Directory -Path $work | Out-Null
    $setup = Join-Path $work $file

    Write-Host "Getting Bubbles ($file)"
    try { $sums = (Invoke-WebRequest -UseBasicParsing "$from/SHA256SUMS.txt").Content }
    catch { throw "The list of downloads couldn't be fetched from $from. Check that this computer is online. If there's no release yet, there's nothing to install." }
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
    try { Invoke-WebRequest -UseBasicParsing "$from/$file" -OutFile $setup }
    catch { throw "The download didn't arrive. Run this again." }

    # The file has to be the one the release describes.
    $want = $null
    foreach ($line in ($sums -split "`n")) {
      $parts = $line.Trim() -split "\s+", 2
      if ($parts.Count -eq 2 -and $parts[1].TrimStart("*") -eq $file) { $want = $parts[0].ToLower() }
    }
    if (-not $want) { throw "The release doesn't list $file, so it wasn't used." }
    $got = (Get-FileHash -Algorithm SHA256 -Path $setup).Hash.ToLower()
    if ($got -ne $want) { throw "The download isn't the file the release describes, so it wasn't used. Run this again." }

    $running = Get-Process -Name "Bubbles" -ErrorAction SilentlyContinue
    if ($running) {
      Write-Host "Bubbles is open, so it's closed first."
      $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
      Start-Sleep -Seconds 3
      Get-Process -Name "Bubbles" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    }

    Write-Host "Installing it"
    $done = Start-Process -FilePath $setup -ArgumentList "/S" -Wait -PassThru
    if ($done.ExitCode -ne 0) { throw "The installer ended with an error ($($done.ExitCode))." }

    $app = Join-Path $env:LOCALAPPDATA "Programs\Bubbles\Bubbles.exe"
    if (-not (Test-Path $app)) { throw "The installer ran, but the app isn't where it should be ($app)." }
    $version = (Get-Item $app).VersionInfo.ProductVersion
    Write-Host ""
    Write-Host "Bubbles $version is in place. It's in the Start menu."
    if (-not $env:BUBBLES_NO_OPEN) { Start-Process -FilePath $app }
  }
  catch {
    Write-Host ""
    Write-Host $_.Exception.Message -ForegroundColor Red
    # Run as a file by the checks, a failure has to count as one. Pasted into a window, the window stays open.
    if ($env:BUBBLES_FROM -or $env:CI) { exit 1 }
  }
  finally {
    if ($work -and (Test-Path $work)) { Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue }
  }
}
